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
Check(!warm.Read(4999).Ready && warm.Read(4999).Available, "short window is available before it is full");
var immediate = new LivePollWindow();
Check(!immediate.Read(0).Available, "no estimate before reports arrive");
immediate.Add(0);
Check(!immediate.Read(0).Available && !immediate.Read(1).Available, "one report cannot establish an interval");
immediate.Add(.125);
var firstReading = immediate.Read(.125);
Check(firstReading.Available && !firstReading.Ready && firstReading.Hz == 8000,
    "first timed 8K reports display without a five-second wait or 1ms denominator clamp");
Check(immediate.Read(250).Available && immediate.Read(250).Hz == 4, "early estimate includes silence instead of freezing its last rate");
Check(immediate.Read(6000).Available && immediate.Read(6000).Hz == 0, "full-window silence remains visible as zero");
var onlyTies = new LivePollWindow();
onlyTies.Add(0); onlyTies.Add(0);
Check(!onlyTies.Read(1).Available, "timestamp ties alone cannot establish an early timing estimate");
var notDelivered = new LivePollWindow();
notDelivered.Add(100); notDelivered.Add(100.125);
Check(!notDelivered.Read(99).Available, "delivery allowance still excludes future reports");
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
// Compare faster reads against a full-history reference while delivery is
// reordered, buffered, tied or paused. Window boundaries stay inclusive.
var fastWindow = new LivePollWindow();
var history = new List<double>();
var random = new Random(21);
for (int frame = 0; frame < 280; frame++)
{
    var batch = new List<double>();
    if (frame is < 160 or >= 170)
        for (int i = 0; i < 400; i++) batch.Add(frame * 50 + (i == 200 ? 199 : i) * .125);
    // Reverse some deliveries to exercise re-sorting after earlier reads.
    if (random.Next(3) == 0) batch.Reverse();
    foreach (var time in batch) { history.Add(time); fastWindow.Add(time); }
    var now = (frame + 1) * 50.0 - 500;
    var actual = fastWindow.Read(now, now + 500);
    var expected = history.Where(t => t >= now - 5000 && t <= now).Order().ToArray();
    var gapsInWindow = expected.Zip(expected.Skip(1), (a, b) => b - a).Order().ToArray();
    var count = gapsInWindow.Length;
    var mean = count == 0 ? 0 : gapsInWindow.Average();
    var jitter = count == 0 ? 0 : Math.Sqrt(gapsInWindow.Average(v => (v - mean) * (v - mean)));
    var median = count == 0 ? 0 : (gapsInWindow[(count - 1) / 2] + gapsInWindow[count / 2]) / 2;
    var p95 = count == 0 ? 0 : gapsInWindow[(int)Math.Ceiling((count - 1) * .95)];
    Check(actual.Samples == expected.Length, "50ms reads preserve buffered and boundary sample counts");
    Check(actual.Ready == (now >= 5000), "full-window flag tracks coverage without gating early estimates");
    var exposure = Math.Clamp(now, 0, 5000);
    var measured = exposure < 5000 ? Math.Max(0, expected.Length - 1) : expected.Length;
    var expectedRate = exposure > 0 ? measured * 1000 / exposure : 0;
    Check(Math.Abs(actual.Hz - expectedRate) < 1e-8, "50ms growing and rolling rate matches reference");
    Check(actual.Available == (actual.Ready || (expected.Length >= 2 && exposure > 0 && mean > 0)), "early reading availability matches timed report evidence");
    Check(Math.Abs(actual.Mean - mean) < 1e-8 && Math.Abs(actual.Jitter - jitter) < 1e-8, "optimized mean and jitter match reference with pauses");
    Check(actual.Median == median && actual.P95 == p95 && actual.Max == gapsInWindow.LastOrDefault(), "optimized interval percentiles match reference");
    Check(actual.Ties == gapsInWindow.Count(v => v == 0), "timestamp ties survive frequent reads");
}
fastWindow.Read(14000); // Warm reusable scratch storage before allocation check.
var allocatedBefore = GC.GetAllocatedBytesForCurrentThread();
for (int i = 0; i < 100; i++) fastWindow.Read(14000);
Check(GC.GetAllocatedBytesForCurrentThread() - allocatedBefore < 100000, "steady metric reads avoid full-window allocation per refresh");
Console.WriteLine("50ms rolling metrics, reordered delivery, gap preservation and allocation regression tests passed.");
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
// Windows UCX event 5 deliberately has no fid_DeviceInterfacePath.
// USBHUB3 supplies the device identity as well as topology; the hub handle is unrelated.
var ucxController = new Dictionary<string, object?> {
    ["fid_UcxController"] = 0x100UL, ["fid_PciBus"] = 0U, ["fid_PciDevice"] = 20U,
    ["fid_PciFunction"] = 0U, ["fid_PciVendorId"] = 0x8086U
};
var ucxDevice = new Dictionary<string, object?> {
    ["fid_UcxController"] = 0x100UL, ["fid_UsbDevice"] = 0x200UL,
    ["PortPathDepth"] = 2U, ["PortPath"] = new uint[] { 3, 2, 0, 0, 0, 0 }
};
var hubDevice = new Dictionary<string, object?>(ucxController) {
    ["fid_HubDevice"] = 0x999UL, ["fid_UsbDevice"] = 0x200UL, ["fid_PortPathDepth"] = 2U,
    ["fid_PortPath"] = new int[] { 3, 2, 0, 0, 0, 0 }
};
foreach (bool hubFirst in new[] { true, false })
{
    var topology = new LivePollTopology();
    if (hubFirst) topology.ObserveHub(id, hubDevice.GetValueOrDefault);
    topology.ObserveUcx(5, ucxDevice.GetValueOrDefault);
    Check(topology.Resolve(0x200, pads) is null, "cannot match until controller metadata arrives");
    topology.ObserveUcx(3, ucxController.GetValueOrDefault);
    if (!hubFirst) topology.ObserveHub(id, hubDevice.GetValueOrDefault);
    Check(topology.Resolve(0x200, pads) == id, "device with no UCX interface path matches through explicit hub identity and topology");
    Check(topology.Resolve(0x999, pads) is null, "HUB handle must not masquerade as a UCX device");
    var otherId = id.Replace("SERIAL1", "SERIAL2");
    var otherHub = new Dictionary<string, object?>(hubDevice) { ["fid_UsbDevice"] = 0x300UL, ["fid_PortPath"] = new uint[] { 3, 4, 0, 0, 0, 0 } };
    topology.ObserveHub(otherId, otherHub.GetValueOrDefault);
    var twoPads = pads.Append(new LivePollDevices.Gamepad(otherId, 2)).ToHashSet();
    Check(topology.Resolve(0x200, twoPads) == id, "same VID/PID on another port is not selected");
    topology.ObserveHub(otherId, hubDevice.GetValueOrDefault);
    Check(topology.Resolve(0x200, twoPads) is null, "ambiguous topology rejected");
    Check(topology.Resolve(0x200, new HashSet<LivePollDevices.Gamepad>()) is null, "disconnected controller rejected");
    topology.ObserveUcx(15, ucxDevice.GetValueOrDefault);
    Check(topology.Resolve(0x200, pads) is null, "device delete invalidates topology");
    topology.ObserveUcx(14, ucxDevice.GetValueOrDefault);
    Check(topology.Resolve(0x200, pads) is null, "device reuse requires fresh hub identity");
    topology.ObserveHub(id, hubDevice.GetValueOrDefault);
    Check(topology.Resolve(0x200, pads) == id, "fresh identity restores match");
    topology.Clear();
    Check(topology.Resolve(0x200, pads) is null, "ETW loss invalidates topology");
}
Check(LivePollTopology.PortPath(2U, new uint[] { 3, 0, 0, 0, 0, 0 }) is null, "incomplete topology rejected");
var noPci = new Dictionary<string, object?>(ucxController) { ["fid_PciVendorId"] = 0U };
Check(LivePollTopology.ControllerAddress(noPci.GetValueOrDefault) is null, "zero PCI metadata cannot create a false match");
// A replaced endpoint may remain cached if no delete event was observed.
// A full inventory is authoritative; partial or overlapping inventories are not.
var inventory = new LivePollRundown();
Check(inventory.End() is null, "unmatched end cannot retire registrations");
inventory.Begin();
inventory.Pipe(0x200, 0x1000);
inventory.Device(0x300);
var snapshot = inventory.End();
Check(snapshot is not null && snapshot.Pipes.SetEquals(new[] {(0x200UL,0x1000UL)}), "complete inventory identifies current pipe");
Check(snapshot!.Devices.SetEquals(new[] {0x200UL,0x300UL}), "device without input retained");
var cached = new HashSet<(ulong Device,ulong Pipe)> { (0x200,0x1000),(0x200,0x999),(0x999,0x123) };
cached.RemoveWhere(k=>!snapshot.Pipes.Contains(k));
Check(cached.SetEquals(new[] {(0x200UL,0x1000UL)}), "obsolete aliases and old device registrations retire after complete snapshot");
inventory.Begin(); inventory.Pipe(0x200,0x1000);
inventory.Pipe(0x200,0x2000); // Newly opened endpoint during inventory, even if quiet.
snapshot=inventory.End();
Check(snapshot!.Pipes.Count==2,"current quiet inputs are never pruned by lack of traffic");
inventory.Begin(); inventory.Pipe(0x200,0x1000); inventory.Begin();
Check(inventory.End() is null && inventory.End() is null,"overlapping rundown cannot prune from mixed snapshots");
inventory.Begin(); inventory.Pipe(0x200,0x1000); inventory.Clear();
Check(inventory.End() is null && inventory.Completed==0,"loss clears partial inventory");
inventory.Begin(); snapshot=inventory.End();
Check(snapshot is not null && snapshot.Pipes.Count==0,"complete empty inventory removes disconnected entries");
var staleTopology = new LivePollTopology();
staleTopology.ObserveUcx(3,ucxController.GetValueOrDefault);
staleTopology.ObserveHub(id,hubDevice.GetValueOrDefault);
staleTopology.ObserveUcx(5,ucxDevice.GetValueOrDefault);
var replacementDevice=new Dictionary<string,object?>(ucxDevice) {["fid_UsbDevice"]=0x201UL};
staleTopology.ObserveUcx(5,replacementDevice.GetValueOrDefault);
staleTopology.ObserveHub(id, new Dictionary<string,object?>(hubDevice) {["fid_UsbDevice"]=0x201UL}.GetValueOrDefault);
staleTopology.RetainDevices(new HashSet<ulong>{0x201});
Check(staleTopology.Resolve(0x200,pads) is null && staleTopology.Resolve(0x201,pads)==id,
    "completed inventory retires replaced UCX device without losing current controller");
// Reproduce two UCX device objects at the same reported controller/port location.
// Only the one explicitly named in the gamepad's hub record may match.
var identityTopology = new LivePollTopology();
identityTopology.ObserveUcx(3,ucxController.GetValueOrDefault);
identityTopology.ObserveUcx(5,ucxDevice.GetValueOrDefault);
identityTopology.ObserveUcx(5,replacementDevice.GetValueOrDefault);
identityTopology.ObserveHub(id,hubDevice.GetValueOrDefault);
Check(identityTopology.Resolve(0x200,pads)==id,"explicit controller device identity matches");
Check(identityTopology.Resolve(0x201,pads) is null,"same topology cannot attribute another device's endpoint to the controller");
var duplicateAddressCandidates = new[] { (Device:0x200UL, Address:(byte)0x84), (Device:0x201UL, Address:(byte)0x84) };
Check(duplicateAddressCandidates.Count(k=>identityTopology.Resolve(k.Device,pads)==id)==1,
    "two device objects exposing input 0x84 must resolve to only the explicitly identified controller");
var unrelated=id.Replace("SERIAL1","UNRELATED");
identityTopology.ObserveHub(unrelated,new Dictionary<string,object?>(hubDevice) {["fid_UsbDevice"]=0x201UL}.GetValueOrDefault);
Check(identityTopology.Resolve(0x201,pads) is null,"unrelated non-gamepad remains excluded despite identical port metadata");
var missingIdentity=new Dictionary<string,object?>(hubDevice); missingIdentity.Remove("fid_UsbDevice");
identityTopology.ObserveHub(id,missingIdentity.GetValueOrDefault);
Check(identityTopology.Resolve(0x200,pads) is null,"missing identity never falls back to location");
identityTopology.ObserveHub(id,new Dictionary<string,object?>(hubDevice) {["fid_PortPath"]=new uint[]{4,2,0,0,0,0}}.GetValueOrDefault);
Check(identityTopology.Resolve(0x200,pads) is null,"device identity cannot override conflicting topology");
identityTopology.ObserveHub(id,hubDevice.GetValueOrDefault);
identityTopology.ObserveHub(unrelated,hubDevice.GetValueOrDefault);
Check(identityTopology.Resolve(0x200,pads) is null,"conflicting hub identity claims fail closed even when only one is a gamepad");
Console.WriteLine("Exact USB device identity and shared-location collision tests passed.");
Console.WriteLine("Complete USB inventory, stale handle recovery and incomplete snapshot tests passed.");
Console.WriteLine("UCX/USBHUB3 device-detection regression tests passed.");

Check(LivePollAttribution.InstanceFromPath(@"\??\USB#VID_1234&PID_5678#SERIAL1#{GUID}") == id,
    "kernel device path prefix must match Raw Input Win32 path");
byte[] MakeCompletion(int pointerSize, uint flags = 1, uint ntStatus = 0, uint urbStatus = 0)
{
    using var memory = new MemoryStream();
    using var writer = new BinaryWriter(memory);
    writer.Write(new byte[5 * pointerSize]);
    writer.Write((ushort)(16 + 14 * pointerSize)); writer.Write((ushort)9); writer.Write(urbStatus);
    writer.Write(new byte[3 * pointerSize]); writer.Write(flags); writer.Write(64U);
    writer.Write(new byte[11 * pointerSize]); writer.Write(ntStatus);
    return memory.ToArray();
}
byte[] MakeHub(int pointerSize)
{
    using var memory = new MemoryStream();
    using var writer = new BinaryWriter(memory);
    void Text(string value) { writer.Write(System.Text.Encoding.Unicode.GetBytes(value)); writer.Write((ushort)0); }
    if (pointerSize == 8) { writer.Write(0x999UL); writer.Write(0x200UL); }
    else { writer.Write(0x999U); writer.Write(0x200U); }
    writer.Write(3U);
    Text("Gamepad"); Text(@"\??\USB#VID_1234&PID_5678#SERIAL1#{GUID}");
    writer.Write(new byte[] { 18,1,0,2,0,0,0,64,0x34,0x12,0x78,0x56,0,1,1,2,3,1 });
    byte[] configuration = [9,2,25,0,1,1,0,128,50, 9,4,2,0,1,3,0,0,0, 7,5,0x81,3,64,0,1];
    writer.Write((ushort)configuration.Length); writer.Write(configuration);
    Text(@"\Device\USBPDO-1"); writer.Write((byte)0);
    writer.Write(2U); foreach (uint port in new uint[] {3,2,0,0,0,0}) writer.Write(port);
    foreach (uint field in new uint[] {0,20,0,0x8086,0x1234,1,0,0}) writer.Write(field);
    return memory.ToArray();
}
foreach (int pointerSize in new[] {4,8})
{
    var bytes = MakeCompletion(pointerSize, 3);
    foreach (int version in new[] {0,1})
    {
        var completion = LivePollNativeEvents.ReadCompletion(bytes, pointerSize, version);
        Check(completion is { Flags: 3, NtStatus: 0, UrbStatus: 0 }, "raw completion fields decode without string projection");
        Check(LivePollNativeEvents.ReadCompletion(bytes[..^1], pointerSize, version) is null, "short completion rejected");
    }
    Check(LivePollNativeEvents.ReadCompletion(bytes, pointerSize, 2) is null, "unknown completion version rejected");
    Check(LivePollNativeEvents.ReadCompletion(MakeCompletion(pointerSize, 0, 0xc0000001, 0xc0000002),pointerSize,1)
        is {Flags:0,NtStatus:0xc0000001,UrbStatus:0xc0000002}, "OUT and error status remain distinguishable");
    var hubBytes = MakeHub(pointerSize);
    foreach (int version in new[] {0,1,2})
    {
        var hub = LivePollNativeEvents.ReadHub(hubBytes,pointerSize,version);
        Check(hub is not null, "raw hub record decoded");
        Check(Convert.ToUInt64(hub!.Topology["fid_UsbDevice"]) == 0x200, "USB device handle decoded separately from hub handle");
        Check(LivePollAttribution.InstanceFromPath(hub!.Path) == id, "raw kernel hub path normalized");
        Check(LivePollTopology.ControllerAddress(hub.Topology.GetValueOrDefault) == "PCI:0:20:0:32902",
            "fixed-size port array must not shift PCI metadata offsets");
        Check(LivePollAttribution.Interfaces(hub.Configuration).GetValueOrDefault((byte)0x81,-1)==2, "raw configuration maps input endpoint");
    }
    var missingDevice = (byte[])hubBytes.Clone();
    Array.Clear(missingDevice,pointerSize,pointerSize);
    Check(LivePollNativeEvents.ReadHub(missingDevice,pointerSize,2) is null,"zero USB device identity rejected");
    Check(LivePollNativeEvents.ReadHub(hubBytes[..30],pointerSize,2) is null, "short hub record rejected");
    Check(LivePollNativeEvents.ReadHub(hubBytes,pointerSize,3) is null, "unknown hub version rejected");
}
var continuous = new LivePollWindow();
var validCompletion = MakeCompletion(8);
int readyFrames = 0;
for (int frame = 0; frame < 120; frame++)
{
    for (int sample = 0; sample < 800; sample++)
    {
        var completion = LivePollNativeEvents.ReadCompletion(validCompletion,8,1);
        if (completion is {NtStatus:0,UrbStatus:0} && (completion.Flags & 1) != 0)
            continuous.Add(frame * 100 + sample * .125);
    }
    var reading = continuous.Read((frame + 1) * 100);
    if (reading.Ready) { readyFrames++; Check(Math.Abs(reading.Hz-8000)<1, "continuous 8K completion rate"); }
}
Check(readyFrames == 71, "100ms frames continue after the five-second window fills without ending capture");
Check(!LivePollDevices.IsPhysicalUsbDevice(@"USB\VID_1209&PID_4B14&IG_00\1"), "XInput virtual child must not end physical parent walk");
Check(!LivePollDevices.IsPhysicalUsbDevice(@"USB\VID_1209&PID_4B14&MI_00\1"), "composite interface must not end parent walk");
Check(LivePollDevices.IsPhysicalUsbDevice(@"USB\VID_1209&PID_4B14\1"), "physical USB parent accepted");
byte[] xinput = [9,4,0,0,2,255,0x5d,1,0, 7,5,0x81,3,32,0,1, 7,5,1,3,32,0,7];
Check(LivePollAttribution.Interfaces(xinput).GetValueOrDefault((byte)0x81,-1)==0, "XInput gamepad input mapped");
xinput[7]=3;
Check(LivePollAttribution.Interfaces(xinput).Count==0, "XInput audio/accessory interface rejected");
xinput[6]=0; xinput[7]=0;
Check(LivePollAttribution.Interfaces(xinput).Count==0, "generic vendor interface rejected");
foreach (var pointerSize in new[] {4,8}) {
    byte[] endpoint = [..new byte[3*pointerSize],7,5,0x81,3,32,0,1];
    Check(LivePollNativeEvents.ReadInterruptInEndpoint(endpoint,pointerSize,0)==0x81,"native endpoint decoded");
    Check(LivePollNativeEvents.ReadInterruptInEndpoint(endpoint[..^1],pointerSize,0) is null,"short endpoint rejected");
    Check(LivePollNativeEvents.ReadInterruptInEndpoint(endpoint,pointerSize,1) is null,"unknown endpoint version rejected");
    endpoint[3*pointerSize+2]=1;
    Check(LivePollNativeEvents.ReadInterruptInEndpoint(endpoint,pointerSize,0) is null,"native OUT endpoint rejected");
}
var delayed = new LivePollWindow();
for(int i=0;i<8000*6;i++) delayed.Add(i*.125);
var buffered=delayed.Read(5500,6000);
Check(Math.Abs(buffered.Hz-8000)<1,"fixed delivery allowance excludes future samples without depressing rate");
Check(delayed.Read(6500,7000).Hz<7201,"fixed allowance still counts a controller pause");
Check(delayed.Read(11500,12000).Hz==0,"fixed allowance cannot freeze stale rate");
Console.WriteLine("Native event decoding, kernel paths and continuous 8K regression tests passed.");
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
        var captureDuration = System.Diagnostics.Stopwatch.StartNew();
        int frames = 0;
        do
        {
            var line = await reader.ReadLineAsync().WaitAsync(TimeSpan.FromSeconds(10));
            Check(line is not null, "capture stays continuous as the five-second window fills");
            using var frame = JsonDocument.Parse(line!);
            Check(frame.RootElement.GetProperty("type").GetString() == "live-poll-data", line!);
            frames++;
        } while (captureDuration.Elapsed < TimeSpan.FromSeconds(7));
        Check(frames >= 65, "capture continues with frequent updates for at least seven seconds");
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

