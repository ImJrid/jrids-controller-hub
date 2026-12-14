using System.IO.Pipes;
using System.Text.Json;
using System.Security.Principal;
using JridsControllerHub;
using Microsoft.Diagnostics.Tracing.Session;

static void Check(bool condition, string message)
{
    if (!condition) throw new Exception(message);
}
foreach (var hz in new[] { 125, 250, 1000, 8000 })
{
    var window = new LivePollWindow();
    for (int i = 0; i < hz * 5; i++) window.Add(i * 1000.0 / hz);
    var reading = window.Read(5000);
    Check(reading.Ready && Math.Abs(reading.Hz - hz) < .01, $"{hz} Hz rolling rate");
    Check(Math.Abs(reading.Median - 1000.0 / hz) < .0001, "median");
    Check(reading.Jitter < .0001, "steady jitter");
    Check(window.Read(6000).Hz < hz * .81, "silence must reduce rate");
    Check(window.Read(11000).Hz == 0, "stale rate must reach zero");
}
var warm = new LivePollWindow();
warm.Add(10); warm.Add(11);
Check(!warm.Read(4999).Ready, "full warmup required");
var even = new LivePollWindow();
even.Add(0); even.Add(1); even.Add(4);
Check(even.Read(5000).Median == 2, "even-count median averages the middle intervals");
Check(even.Read(12000).LastReportAgeMs == 11996, "ongoing silence remains visible beyond the rolling window");
var gaps = new LivePollWindow();
foreach (var t in new[] { 0d, 1, 2, 3, 1003, 1004, 1004 }) gaps.Add(t);
var g = gaps.Read(5000);
Check(g.Max == 1000 && g.P95 == 1000 && g.Ties == 1 && g.Samples == 7, "gaps and ties retained");
Check(g.Jitter > 100 && g.Hz < 2, "large gaps affect statistics");
var reordered = new LivePollWindow();
foreach (var t in new[] { 0d, 3, 1, 2 }) reordered.Add(t);
Check(reordered.Read(5000).Median == 1, "ETW delivery order is not timestamp order");
var bounded = new LivePollWindow();
for (int i = 0; i < 100001; i++) bounded.Add(i / 100.0);
Check(bounded.Read(5000).Overflows == 1, "overflow must be explicit");
Check(!LivePollAttribution.InterruptIn(null, 3), "unknown direction rejected");
Check(!LivePollAttribution.InterruptIn(0x81, 2), "bulk rejected");
Check(!LivePollAttribution.InterruptIn(1, 3), "OUT rejected");
Check(LivePollAttribution.InterruptIn(0x81, 3), "interrupt IN accepted");
byte[] config = [9,2,34,0,1,1,0,128,50, 9,4,2,0,1,3,0,0,0, 7,5,0x81,3,64,0,1];
Check(LivePollAttribution.Interfaces(config).GetValueOrDefault((byte)0x81, -1) == 2, "endpoint maps to HID interface");
Check(LivePollAttribution.Interfaces([..config, 1,5]).Count == 0, "malformed descriptor fails closed");
Check(LivePollAttribution.Interfaces([..config, 9,4,3,0,1,3,0,0,0, 7,5,0x81,3,64,0,1]).Count == 0, "ambiguous endpoint rejected");
Check(LivePollAttribution.Interfaces([..config, 9,4,2,1,1,3,0,0,0, 7,5,0x81,3,64,0,1]).Count == 0, "alternate setting rejected");
var id = LivePollAttribution.InstanceFromPath(@"\\?\USB#VID_1234&PID_5678#SERIAL1#{GUID}");
Check(id == @"USB\VID_1234&PID_5678\SERIAL1", "device instance parsing");
var pads = new HashSet<LivePollDevices.Gamepad> { new(id, 2) };
Check(!pads.Contains(new(id.Replace("SERIAL1", "SERIAL2"), 2)), "same VID/PID is not same device");
Check(!pads.Contains(new(id, 3)), "other composite interface is not a gamepad");
Console.WriteLine("LivePoll measurement and attribution tests passed.");

if (args.Contains("--smoke"))
{
    Check(UsbKernelPoll.IsAdministrator(), "Windows ETW smoke test requires administrator");
    var initialSessions = TraceEventSession.GetActiveSessionNames().ToHashSet();
    foreach (bool cancel in new[] { false, true })
    {
        var pipeName = "JridsLivePoll-" + Guid.NewGuid().ToString("N");
        using var cts = new CancellationTokenSource();
        var server = new NamedPipeServerStream(pipeName, PipeDirection.In, 1, PipeTransmissionMode.Byte, PipeOptions.Asynchronous);
        using var process = args.Contains("--helper") ? System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo
        {
            FileName = Path.GetFullPath(args[Array.IndexOf(args, "--helper") + 1]),
            Arguments = "--live-poll " + pipeName,
            UseShellExecute = false, CreateNoWindow = true, WindowStyle = System.Diagnostics.ProcessWindowStyle.Hidden
        }) : null;
        var helper = process is null ? Task.Run(() => LiveUsbPoll.Run(pipeName, cts.Token)) : process.WaitForExitAsync();
        await server.WaitForConnectionAsync().WaitAsync(TimeSpan.FromSeconds(10));
        using var reader = new StreamReader(server);
        for (int i = 0; i < 65; i++)
        {
            var line = await reader.ReadLineAsync().WaitAsync(TimeSpan.FromSeconds(10));
            Check(line is not null, "capture stays continuous beyond warmup");
            using var frame = JsonDocument.Parse(line!);
            Check(frame.RootElement.GetProperty("type").GetString() == "live-poll-data", line!);
        }
        if (cancel) cts.Cancel();
        server.Dispose();
        await helper.WaitAsync(TimeSpan.FromSeconds(5));
    }
    Check(!TraceEventSession.GetActiveSessionNames().Any(n => n.StartsWith("JridsLivePoll-") && !initialSessions.Contains(n)), "no orphan ETW session after shutdown");
    Console.WriteLine("Windows ETW continuous capture, pipe disconnect and cancellation smoke tests passed (no hardware accuracy claim).");
}

namespace JridsControllerHub
{
    internal static class UsbKernelPoll
    {
        public static bool IsAdministrator() => new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator);
    }
}

