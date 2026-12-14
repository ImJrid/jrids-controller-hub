using System.Diagnostics;
using System.IO.Pipes;
using System.Text.Json;
using Microsoft.Diagnostics.Tracing;
using Microsoft.Diagnostics.Tracing.Session;

namespace JridsControllerHub;

// Observes successful completions on a verified controller interrupt-IN pipe.
// Completion timing is neither button latency nor the physical USB bus schedule.
internal static class LiveUsbPoll
{
    private const string PipePrefix = "JridsLivePoll-";
    internal const int RefreshMs = 50;
    private static readonly Guid Ucx = TraceEventProviders.GetProviderGuidByName("Microsoft-Windows-USB-UCX");
    private static readonly Guid Hub = TraceEventProviders.GetProviderGuidByName("Microsoft-Windows-USB-USBHUB3");
    private const ulong Keywords = 0x8041; // Default + rundown + transfer summaries; no report payloads.

    public static void Run(string pipeName, CancellationToken cancellation = default)
    {
        if (!pipeName.StartsWith(PipePrefix, StringComparison.Ordinal) ||
            !Guid.TryParseExact(pipeName[PipePrefix.Length..], "N", out _)) return;
        try
        {
            using var pipe = new NamedPipeClientStream(".", pipeName, PipeDirection.Out);
            pipe.ConnectAsync(45000, cancellation).GetAwaiter().GetResult();
            using var writer = new StreamWriter(pipe) { AutoFlush = true };
            void Send(object value) => writer.WriteLine(JsonSerializer.Serialize(value));
            if (!UsbKernelPoll.IsAdministrator())
            {
                Send(new { type = "live-poll-error", message = "Administrator permission is required. Close the hub, right-click Jrids Controller Hub and choose Run as administrator, then reopen LivePoll." });
                return;
            }
            try { Capture(Send, cancellation); }
            catch (IOException) { } // Parent closed the pipe: dispose the ETW session.
            catch (Exception ex)
            {
                try { Send(new { type = "live-poll-error", message = "USB capture failed: " + ex.Message + " Close the hub and reopen it with Run as administrator, then retry LivePoll." }); }
                catch (IOException) { }
            }
        }
        catch (IOException) { }
        catch (TimeoutException) { }
        catch (OperationCanceledException) when (cancellation.IsCancellationRequested) { }
    }

    private sealed record Descriptor(byte Address, ulong Handle);
    private sealed class Endpoint(long id, string instance)
    {
        public long Id { get; } = id;
        public string Instance { get; } = instance;
        public LivePollWindow Window { get; } = new();
    }
    private static double Now => Stopwatch.GetTimestamp() * 1000.0 / Stopwatch.Frequency;

    private static void Capture(Action<object> send, CancellationToken cancellation)
    {
        var gate = new object();
        var topology = new LivePollTopology();
        var inventory = new LivePollRundown();
        int retiredRegistrations = 0;
        var configurations = new Dictionary<string, Dictionary<byte, int>>();
        var descriptors = new Dictionary<(ulong Device, ulong Pipe), Descriptor>();
        var endpoints = new Dictionary<(ulong Device, ulong Pipe), Endpoint>();
        var gamepads = new HashSet<LivePollDevices.Gamepad>();
        long failedTransfers = 0, missingStatus = 0, generation = 0;
        int lost = 0;
        double acceptAfter = Now;
        using var session = new TraceEventSession(PipePrefix + Guid.NewGuid().ToString("N"))
        {
            StopOnDispose = true,
            BufferSizeMB = 64
        };
        var source = session.Source;

        bool Verified((ulong Device, ulong Pipe) key, out string instance)
        {
            instance = "";
            var id = topology.Resolve(key.Device, gamepads);
            if (id is null || !descriptors.TryGetValue(key, out var descriptor) ||
                !configurations.TryGetValue(id, out var interfaces) ||
                !interfaces.TryGetValue(descriptor.Address, out var iface) ||
                !gamepads.Contains(new LivePollDevices.Gamepad(id, iface))) return false;
            instance = id;
            return true;
        }

        source.Dynamic.All += data =>
        {
            if (data.ProviderGuid != Ucx && data.ProviderGuid != Hub) return;
            lock (gate)
            {
                if (data.ProviderGuid == Ucx && (int)data.ID == 1)
                { inventory.Begin(); return; }
                if (data.ProviderGuid == Ucx && (int)data.ID == 2)
                {
                    var snapshot = inventory.End();
                    if (snapshot is not null)
                    {
                        foreach (var key in descriptors.Keys.Where(k => !snapshot.Pipes.Contains(k)).ToArray())
                        { descriptors.Remove(key); endpoints.Remove(key); retiredRegistrations++; }
                        topology.RetainDevices(snapshot.Devices);
                    }
                    return;
                }
                var device = Number(data, "fid_UsbDevice");
                if (data.ProviderGuid == Hub)
                {
                    if ((int)data.ID != 6) return;
                    var metadata = LivePollNativeEvents.ReadHub(data.EventData(), data.PointerSize, data.Version);
                    if (metadata is null) return;
                    var instance = LivePollAttribution.InstanceFromPath(metadata.Path);
                    if (!instance.StartsWith(@"USB\VID_")) return;
                    if (configurations.Count >= 4096) throw new InvalidOperationException("USB configuration limit reached; reconnect LivePoll.");
                    topology.ObserveHub(instance, metadata.Topology.GetValueOrDefault);
                    var mapping = LivePollAttribution.Interfaces(metadata.Configuration);
                    if (configurations.TryGetValue(instance, out var priorMapping) &&
                        !priorMapping.OrderBy(p => p.Key).SequenceEqual(mapping.OrderBy(p => p.Key)))
                        foreach (var key in endpoints.Keys.Where(k => topology.Resolve(k.Device, gamepads) == instance).ToArray())
                            endpoints.Remove(key);
                    configurations[instance] = mapping;
                    return;
                }
                if ((int)data.ID is 3 or 5 or 8 or 9 or 14 or 15)
                    topology.ObserveUcx((int)data.ID, field => Field(data, field));
                if (device is null or 0) return;
                if ((int)data.ID is 5 or 14) inventory.Device(device.Value);
                var pipe = Number(data, "fid_PipeHandle");
                if ((int)data.ID == 15) // UCX_DEVICE_DELETE
                {
                    foreach (var key in descriptors.Keys.Where(k => k.Device == device.Value).ToArray())
                    { descriptors.Remove(key); endpoints.Remove(key); }
                    return;
                }
                if (pipe is null or 0) return;
                var endpointKey = (Device: device.Value, Pipe: pipe.Value);
                if ((int)data.ID is 6 or 16 or 17) // Endpoint rundown/create/delete.
                {
                    if ((int)data.ID == 17)
                    { descriptors.Remove(endpointKey); endpoints.Remove(endpointKey); return; }
                    inventory.Pipe(device.Value, pipe.Value);
                    var address = LivePollNativeEvents.ReadInterruptInEndpoint(data.EventData(), data.PointerSize, data.Version);
                    if (address.HasValue)
                    {
                        if (descriptors.Count >= 4096) throw new InvalidOperationException("USB endpoint limit reached; reconnect LivePoll.");
                        if ((int)data.ID == 16) endpoints.Remove(endpointKey);
                        var descriptor = new Descriptor(address.Value, Number(data, "fid_Endpoint") ?? 0);
                        if (descriptors.TryGetValue(endpointKey, out var old) && old != descriptor) endpoints.Remove(endpointKey);
                        descriptors[endpointKey] = descriptor;
                    }
                    else { descriptors.Remove(endpointKey); endpoints.Remove(endpointKey); }
                    return;
                }
                // One completion event per URB; do not count start or payload variants.
                if ((int)data.ID != 27 || !Verified(endpointKey, out var matchedInstance)) return;
                var completion = LivePollNativeEvents.ReadCompletion(data.EventData(), data.PointerSize, data.Version);
                if (completion is null) { missingStatus++; return; }
                if (completion.NtStatus != 0 || completion.UrbStatus != 0) { failedTransfers++; return; }
                if ((completion.Flags & 1) == 0) return;
                if (!endpoints.TryGetValue(endpointKey, out var endpoint) || endpoint.Instance != matchedInstance)
                {
                    if (endpoints.Count >= 128) throw new InvalidOperationException("Controller sample limit reached; reconnect LivePoll.");
                    endpoints[endpointKey] = endpoint = new Endpoint(++generation, matchedInstance);
                }
                // Same monotonic QPC clock as Stopwatch, so wall-clock gaps remain visible.
#pragma warning disable CS0618
                var timestamp = data.TimeStampQPC * 1000.0 / Stopwatch.Frequency;
#pragma warning restore CS0618
                if (timestamp >= acceptAfter) endpoint.Window.Add(timestamp);
            }
        };

        session.EnableProvider(Ucx, TraceEventLevel.Informational, Keywords);
        session.EnableProvider(Hub, TraceEventLevel.Informational, 0xffffffffffffffff);
        var processing = Task.Run(() => source.Process());
        var refresh = Stopwatch.StartNew();
        var rundown = Stopwatch.StartNew();
        bool first = true;
        var nextUpdate = Now;
        try
        {
            while (!processing.IsCompleted && !cancellation.IsCancellationRequested)
            {
                if (first || refresh.ElapsedMilliseconds >= 1000)
                {
                    var connected = LivePollDevices.Connected();
                    lock (gate)
                    {
                        gamepads = connected;
                        foreach (var key in endpoints.Keys.Where(k => (!Verified(k, out var id) || endpoints[k].Instance != id)).ToArray()) endpoints.Remove(key);
                    }
                    refresh.Restart();
                }
                if (first || rundown.ElapsedMilliseconds >= 5000)
                {
                    // Request metadata for devices already connected before capture began.
                    session.CaptureState(Ucx, Keywords);
                    session.CaptureState(Hub, ulong.MaxValue);
                    rundown.Restart();
                }
                first = false;
                session.Flush(); // Deliver buffers promptly; timestamps remain the event QPCs.
                var currentLost = session.EventsLost; // Source.EventsLost is only a startup snapshot.
                List<object> streams = new();
                int ambiguous = 0, detected;
                List<string> conflicts = new();
                long failures, unknown;
                lock (gate)
                {
                    if (currentLost > lost)
                    {
                        lost = currentLost;
                        endpoints.Clear(); // Fresh samples after incomplete capture, with sticky loss count.
                        topology.Clear(); descriptors.Clear(); configurations.Clear(); inventory.Clear();
                        first = true; // A lost delete/create event could make cached attribution unsafe.
                        generation++;
                        acceptAfter = Now;
                    }
                    var now = Now;
                    // Keep verified input endpoints separate; the UI must never sum or pick the busiest one.
                    var groups = descriptors.Keys.Where(k => Verified(k, out _)).GroupBy(k => topology.Resolve(k.Device, gamepads)!);
                    foreach (var group in groups)
                    {
                        var keys = group.ToArray();
                        // Duplicate handles for one USB address cannot be distinguished safely.
                        var duplicates = keys.GroupBy(k => descriptors[k].Address).Where(g => g.Count() > 1).ToArray();
                        if (duplicates.Length > 0)
                        {
                            ambiguous++;
                            foreach (var duplicate in duplicates)
                                conflicts.Add($"Input 0x{duplicate.Key:X2}: {duplicate.Count()} registrations, {duplicate.Select(k => k.Device).Distinct().Count()} device objects, {duplicate.Select(k => descriptors[k].Handle).Distinct().Count()} endpoint objects");
                            continue;
                        }
                        foreach (var key in keys.OrderBy(k => descriptors[k].Address))
                        {
                            if (!endpoints.TryGetValue(key, out var endpoint))
                            {
                                if (endpoints.Count >= 128) throw new InvalidOperationException("Controller sample limit reached; reconnect LivePoll.");
                                endpoints[key] = endpoint = new Endpoint(++generation, group.Key);
                            }
                            var address = descriptors[key].Address;
                            var iface = configurations[group.Key][address];
                            // Fixed wall-clock lag allows ETW buffers to arrive without treating delivery latency
                            // as missing controller reports. It never follows the last event, so stalls still decay.
                            var reading = endpoint.Window.Read(now - 500, now);
                            streams.Add(new
                            {
                                key = group.Key,
                                endpointKey = $"{key.Device:X}-{key.Pipe:X}-{endpoint.Id}",
                                label = "Gamepad " + group.Key.Split('\\')[1].Replace("VID_", "").Replace("&PID_", ":"),
                                inputLabel = $"Interface {iface} · Input 0x{address:X2}",
                                controller = true, verified = true,
                                hz = reading.Hz, interval = reading.Mean, jitter = reading.Jitter,
                                median = reading.Median, p95 = reading.P95, maxGap = reading.Max,
                                ties = reading.Ties, samples = reading.Samples,
                                available = reading.Available, ready = reading.Ready, coverageMs = reading.CoverageMs,
                                lastReportAgeMs = reading.LastReportAgeMs, overflows = reading.Overflows
                            });
                        }
                    }
                    detected = gamepads.Select(g => g.Instance).Distinct().Count();
                    failures = failedTransfers; unknown = missingStatus;
                }
                send(new { type = "live-poll-data", streams, gamepadsDetected = detected,
                    lostEvents = lost, failedTransfers = failures, missingStatus = unknown, ambiguous,
                    conflictDetails = string.Join("; ", conflicts), inventoryPasses = inventory.Completed, retiredRegistrations });
                // Keep a deadline across frames so timer rounding does not add
                // drift every refresh. Skip missed deadlines instead of bursting.
                nextUpdate += RefreshMs;
                var completedAt = Now;
                if (nextUpdate <= completedAt) nextUpdate = completedAt + RefreshMs;
                var remaining = nextUpdate - completedAt;
                if (remaining > 0) cancellation.WaitHandle.WaitOne((int)Math.Ceiling(remaining));
            }
            if (processing.IsCompleted) processing.GetAwaiter().GetResult();
        }
        finally
        {
            // Parent pipe closes on navigation, reconnect or app exit, even during silent capture.
            try { session.Stop(); } catch { }
            try { processing.Wait(TimeSpan.FromSeconds(2)); } catch { }
        }
    }

    private static object? Field(TraceEvent data, string field, string? structure = null)
    {
        try
        {
            if (structure is not null && data.PayloadByName(structure) is IDictionary<string, object> values)
                return values.TryGetValue(field, out var value) ? value : null;
            return data.PayloadByName(field);
        }
        catch { return null; }
    }

    private static ulong? Number(TraceEvent data, string field, string? structure = null)
    {
        try
        {
            return Field(data, field, structure) switch
            {
                null => null,
                IntPtr p => unchecked((ulong)p.ToInt64()),
                UIntPtr p => p.ToUInt64(),
                int n => unchecked((uint)n),
                long n => unchecked((ulong)n),
                object v => Convert.ToUInt64(v)
            };
        }
        catch { return null; }
    }
}
