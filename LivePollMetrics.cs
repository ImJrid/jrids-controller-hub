namespace JridsControllerHub;

// Pure measurement logic, shared with the synthetic regression tests.
internal sealed class LivePollWindow
{
    public const double WindowMs = 5000;
    private const int Capacity = 100000; // > 5 seconds at 8 kHz; never silently truncate.
    private readonly List<double> times = new();
    private double first = double.NaN;
    private double latest = double.NaN;
    public long Overflows { get; private set; }

    public void Add(double time)
    {
        if (!double.IsFinite(time)) return;
        first = double.IsNaN(first) ? time : Math.Min(first, time);
        latest = double.IsNaN(latest) ? time : Math.Max(latest, time);
        if (times.Count >= Capacity) { Overflows++; return; }
        times.Add(time);
    }

    public Reading Read(double now, double? observedNow = null)
    {
        times.RemoveAll(t => t < now - WindowMs);
        var sorted = times.Where(t => t <= now).Order().ToArray();
        var elapsed = double.IsNaN(first) ? 0 : Math.Clamp(now - first, 0, WindowMs);
        var intervals = sorted.Zip(sorted.Skip(1), (a, b) => b - a).Order().ToArray();
        var mean = intervals.Length == 0 ? 0 : intervals.Average();
        double Percentile(double p) => intervals.Length == 0 ? 0 :
            intervals[(int)Math.Ceiling((intervals.Length - 1) * p)];
        var median = intervals.Length == 0 ? 0 :
            (intervals[(intervals.Length - 1) / 2] + intervals[intervals.Length / 2]) / 2;
        // Count over wall-clock exposure: a stalled endpoint must not retain its last Hz.
        // No trimming of large gaps or zero-length intervals (ETW timestamp ties).
        return new Reading(elapsed >= WindowMs, elapsed, sorted.Length * 1000 / Math.Max(1, elapsed),
            mean, intervals.Length == 0 ? 0 : Math.Sqrt(intervals.Average(v => (v - mean) * (v - mean))),
            median, Percentile(.95), intervals.LastOrDefault(), intervals.Count(v => v == 0),
            sorted.Length, double.IsNaN(latest) ? 0 : Math.Max(0, (observedNow ?? now) - latest), Overflows);
    }

    internal sealed record Reading(bool Ready, double CoverageMs, double Hz, double Mean,
        double Jitter, double Median, double P95, double Max, int Ties, int Samples,
        double LastReportAgeMs, long Overflows);
}

internal static class LivePollAttribution
{
    public static string InstanceFromPath(string path)
    {
        if (path.StartsWith(@"\\?\", StringComparison.Ordinal) || path.StartsWith(@"\??\", StringComparison.Ordinal))
            path = path[4..];
        var parts = path.Split('#');
        return parts.Length >= 3 ? string.Join("\\", parts.Take(3)).ToUpperInvariant() : "";
    }

    public static bool InterruptIn(ulong? address, ulong? attributes) =>
        address.HasValue && attributes.HasValue && (address.Value & 0x80) != 0 &&
        (address.Value & 0x0f) != 0 && (attributes.Value & 3) == 3;

    // Only default alternate settings are safe without observing SET_INTERFACE.
    // Ambiguous endpoint addresses are excluded, never chosen by traffic volume.
    public static Dictionary<byte, int> Interfaces(byte[] descriptor)
    {
        var result = new Dictionary<byte, int>();
        var ambiguous = new HashSet<byte>();
        int iface = -1, alternate = -1;
        bool controllerInterface = false;
        for (int offset = 0; offset + 2 <= descriptor.Length;)
        {
            int length = descriptor[offset], type = descriptor[offset + 1];
            if (length < 2 || offset + length > descriptor.Length) return new();
            if (type == 4 && length >= 9)
            {
                iface = descriptor[offset + 2]; alternate = descriptor[offset + 3];
                // HID or the Xbox-compatible gamepad interface, excluding audio/accessory interfaces.
                controllerInterface = descriptor[offset + 5] == 3 ||
                    (descriptor[offset + 5] == 255 && descriptor[offset + 6] == 0x5d && descriptor[offset + 7] == 1);
            }
            if (type == 5 && length >= 7 && iface >= 0 &&
                InterruptIn(descriptor[offset + 2], descriptor[offset + 3]))
            {
                var address = descriptor[offset + 2];
                if (alternate != 0 || !controllerInterface || result.ContainsKey(address)) ambiguous.Add(address);
                else result[address] = iface;
            }
            offset += length;
        }
        foreach (var address in ambiguous) result.Remove(address);
        return result;
    }
}
