using System.Diagnostics;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Diagnostics.Tracing;
using Microsoft.Diagnostics.Tracing.Session;

namespace JridsControllerHub;

// Live UCX transfer-completion observer. It never reads the contents of input reports
// and never claims that a USB transfer's completion time is button-to-PC latency.
internal static class LiveUsbPoll
{
    private const string PipePrefix = "JridsLivePoll-";
    private static readonly Regex VidPid = new(
        @"VID_([0-9A-F]{4})&PID_([0-9A-F]{4})", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    public static void Run(string pipeName)
    {
        if (!pipeName.StartsWith(PipePrefix, StringComparison.Ordinal)
            || !Guid.TryParseExact(pipeName[PipePrefix.Length..], "N", out _)) return;
        try
        {
            using var pipe = new NamedPipeClientStream(".", pipeName, PipeDirection.Out);
            pipe.Connect(45000);
            using var writer = new StreamWriter(pipe) { AutoFlush = true };
            void Send(object value) => writer.WriteLine(JsonSerializer.Serialize(value));
            if (!UsbKernelPoll.IsAdministrator())
            {
                Send(new { type = "live-poll-error", message = "Administrator rights are required for USB ETW tracing." });
                return;
            }
            try { Capture(Send); }
            catch (IOException) { } // Hub closed the pipe: stop tracing.
            catch (Exception ex)
            {
                try { Send(new { type = "live-poll-error", message = ex.Message }); }
                catch (IOException) { }
            }
        }
        catch (IOException) { }
        catch (TimeoutException) { }
    }

    private sealed class Endpoint
    {
        public Queue<double> Times { get; } = new();
        public long LastSeen { get; set; }
    }

    private sealed record ControllerReading(ulong Device, ulong Pipe, string Label,
        double Hz, double Interval, double Jitter, int Samples);

    private static void Capture(Action<object> send)
    {
        var gate = new object();
        var pending = new Dictionary<ulong, (ulong Device, ulong Pipe)>();
        var names = new Dictionary<ulong, (ushort Vid, ushort Pid)>();
        var endpoints = new Dictionary<(ulong Device, ulong Pipe), Endpoint>();
        // Keep the best active report pipe per controller, not a list of raw USB endpoints.
        var preferredPipes = new Dictionary<ulong, ulong>();

        using var session = new TraceEventSession("JridsLivePoll-" + Guid.NewGuid().ToString("N"));
        session.StopOnDispose = true;
        var source = session.Source;
        source.Dynamic.All += data =>
        {
            var provider = data.ProviderName ?? "";
            if (provider.Contains("USBHUB3", StringComparison.OrdinalIgnoreCase))
            {
                var device = Number(data, "fid_UsbDevice");
                var path = Field(data, "fid_DeviceInterfacePath")?.ToString() ?? "";
                var match = VidPid.Match(path);
                if (device != 0 && match.Success)
                {
                    lock (gate)
                    {
                        if (names.Count >= 1024) names.Clear();
                        names[device] = (Convert.ToUInt16(match.Groups[1].Value, 16),
                                         Convert.ToUInt16(match.Groups[2].Value, 16));
                    }
                }
                return;
            }
            if (!provider.Contains("USB-UCX", StringComparison.OrdinalIgnoreCase)) return;
            var name = data.EventName ?? "";
            if (!name.Contains("BULK_OR_INTERRUPT", StringComparison.OrdinalIgnoreCase)) return;
            var urb = Number(data, "fid_URB_Ptr");
            if (urb == 0) return;
            lock (gate)
            {
                if (name.Contains("/Start", StringComparison.OrdinalIgnoreCase))
                {
                    var device = Number(data, "fid_UsbDevice");
                    var pipe = Number(data, "fid_PipeHandle");
                    if (device == 0 || pipe == 0) return;
                    var vid = (ushort)Number(data, "fid_idVendor");
                    var pid = (ushort)Number(data, "fid_idProduct");
                    if (vid != 0) names[device] = (vid, pid);
                    // When present, USB transfer flags identify the IN direction.
                    var flags = Field(data, "fid_TransferFlags");
                    if (flags is not null && (Number(data, "fid_TransferFlags") & 1UL) == 0)
                    {
                        pending.Remove(urb);
                        return;
                    }
                    if (pending.Count >= 65536) pending.Clear();
                    pending[urb] = (device, pipe);
                }
                else if (name.Contains("/Stop", StringComparison.OrdinalIgnoreCase))
                {
                    if (!pending.Remove(urb, out var key)) return;
                    if (Number(data, "fid_IRP_NtStatus") != 0) return;
                    if (!endpoints.TryGetValue(key, out var endpoint))
                    {
                        if (endpoints.Count >= 128) return;
                        endpoints[key] = endpoint = new Endpoint();
                    }
                    var t = data.TimeStampRelativeMSec;
                    endpoint.LastSeen = Stopwatch.GetTimestamp();
                    endpoint.Times.Enqueue(t);
                    while (endpoint.Times.Count > 16000 ||
                           (endpoint.Times.Count > 0 && endpoint.Times.Peek() < t - 1300))
                        endpoint.Times.Dequeue();
                }
            }
        };

        session.EnableProvider("Microsoft-Windows-USB-UCX", TraceEventLevel.Verbose, ulong.MaxValue);
        try
        {
            session.EnableProvider("Microsoft-Windows-USB-USBHUB3", TraceEventLevel.Verbose, ulong.MaxValue);
        }
        catch { /* Without identification, no unverified USB devices are displayed. */ }
        var processing = Task.Run(() => source.Process());
        var hid = new HashSet<(ushort, ushort)>();
        var refreshHid = Stopwatch.StartNew();
        var first = true;
        try
        {
            while (!processing.IsCompleted)
            {
                if (first || refreshHid.ElapsedMilliseconds >= 1000)
                {
                    hid = ConnectedGamepads();
                    refreshHid.Restart();
                    first = false;
                }
                List<ControllerReading> candidates = new();
                List<object> streams = new();
                lock (gate)
                {
                    foreach (var key in endpoints.Keys.ToArray())
                    {
                        var e = endpoints[key];
                        if (Stopwatch.GetElapsedTime(e.LastSeen).TotalMilliseconds > 1800)
                        {
                            endpoints.Remove(key);
                            continue;
                        }
                        // Only include USB devices whose VID:PID matches a gamepad/joystick
                        // HID collection currently enumerated by Windows. Never guess from Hz.
                        if (!names.TryGetValue(key.Device, out var vp) || !hid.Contains(vp))
                            continue;
                        if (e.Times.Count < 4) continue;
                        var sorted = e.Times.Order().ToArray();
                        var cutoff = sorted[^1] - 1000;
                        var intervals = new List<double>(sorted.Length);
                        for (int i = 1; i < sorted.Length; ++i)
                        {
                            if (sorted[i - 1] < cutoff) continue;
                            var delta = sorted[i] - sorted[i - 1];
                            if (delta > 0) intervals.Add(delta);
                        }
                        if (intervals.Count < 3) continue;
                        var mean = intervals.Average();
                        var jitter = Math.Sqrt(intervals.Average(v => (v - mean) * (v - mean)));
                        candidates.Add(new ControllerReading(key.Device, key.Pipe,
                            $"Gamepad {vp.Vid:X4}:{vp.Pid:X4}",
                            Math.Round(1000.0 / mean, 1),
                            Math.Round(mean, 6), Math.Round(jitter, 6), intervals.Count));
                    }

                    // A composite controller can expose multiple USB pipes. Like the original
                    // benchmark, use its busiest candidate pipe, with hysteresis so similar
                    // pipes do not cause the display to jump between them.
                    var active = new HashSet<ulong>();
                    foreach (var group in candidates.GroupBy(c => c.Device).OrderBy(g => g.Key))
                    {
                        var best = group.OrderByDescending(c => c.Samples).ThenBy(c => c.Pipe).First();
                        if (preferredPipes.TryGetValue(group.Key, out var previous))
                        {
                            var prior = group.FirstOrDefault(c => c.Pipe == previous);
                            if (prior is not null && prior.Samples >= best.Samples * 0.8)
                                best = prior;
                        }
                        preferredPipes[group.Key] = best.Pipe;
                        active.Add(group.Key);
                        streams.Add(new
                        {
                            key = $"{best.Device:X}",
                            endpointKey = $"{best.Device:X}-{best.Pipe:X}",
                            label = best.Label,
                            controller = true,
                            hz = best.Hz,
                            interval = best.Interval,
                            jitter = best.Jitter,
                            samples = best.Samples
                        });
                    }
                    foreach (var key in preferredPipes.Keys.Where(key => !active.Contains(key)).ToArray())
                        preferredPipes.Remove(key);
                }
                send(new { type = "live-poll-data", streams, gamepadsDetected = hid.Count });
                Thread.Sleep(100);
            }
            processing.GetAwaiter().GetResult();
        }
        finally
        {
            // Closing the client stream or leaving the page stops the unique ETW session.
            try { session.Stop(); } catch { }
            try { processing.Wait(TimeSpan.FromSeconds(2)); } catch { }
        }
    }

    private static object? Field(TraceEvent data, string field)
    {
        try { return data.PayloadByName(field); }
        catch { return null; }
    }

    private static ulong Number(TraceEvent data, string field)
    {
        try
        {
            return Field(data, field) switch
            {
                null => 0,
                IntPtr p => unchecked((ulong)p.ToInt64()),
                UIntPtr p => p.ToUInt64(),
                int n => unchecked((ulong)n),
                long n => unchecked((ulong)n),
                object v => Convert.ToUInt64(v)
            };
        }
        catch { return 0; }
    }

    // Only auto-identify a stream when its VID:PID matches a gamepad/joystick
    // HID collection actually enumerated by Windows. Unidentified streams are excluded.
    private static HashSet<(ushort, ushort)> ConnectedGamepads()
    {
        var result = new HashSet<(ushort, ushort)>();
        var size = (uint)Marshal.SizeOf<RawDevice>();
        uint count = 0;
        if (GetRawInputDeviceList(null, ref count, size) == uint.MaxValue || count == 0 || count > 4096)
            return result;
        var devices = new RawDevice[count];
        var returned = GetRawInputDeviceList(devices, ref count, size);
        if (returned == uint.MaxValue) return result;
        foreach (var d in devices.Take((int)returned))
        {
            if (d.Type != 2) continue;
            var info = new RawInfo { Size = 32 };
            uint bytes = 32;
            if (GetRawInputDeviceInfo(d.Handle, 0x2000000b, ref info, ref bytes) == uint.MaxValue) continue;
            if (info.Type == 2 && info.UsagePage == 1 && info.Usage is 4 or 5)
                result.Add(((ushort)info.Vendor, (ushort)info.Product));
        }
        return result;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct RawDevice
    {
        public IntPtr Handle;
        public uint Type;
    }

    [StructLayout(LayoutKind.Explicit, Size = 32)]
    private struct RawInfo
    {
        [FieldOffset(0)] public uint Size;
        [FieldOffset(4)] public uint Type;
        [FieldOffset(8)] public uint Vendor;
        [FieldOffset(12)] public uint Product;
        [FieldOffset(20)] public ushort UsagePage;
        [FieldOffset(22)] public ushort Usage;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern uint GetRawInputDeviceList([Out] RawDevice[]? devices, ref uint count, uint size);

    [DllImport("user32.dll", EntryPoint = "GetRawInputDeviceInfoW", SetLastError = true)]
    private static extern uint GetRawInputDeviceInfo(IntPtr device, uint command, ref RawInfo data, ref uint size);
}
