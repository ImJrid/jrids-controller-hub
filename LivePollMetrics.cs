namespace JridsControllerHub;

// Pure measurement logic, shared with the synthetic regression tests.
internal sealed class LivePollWindow
{
    public const double WindowMs = 5000;
    private const int Capacity = 100000; // > 5 seconds at 8 kHz; never silently truncate.
    private readonly List<double> times = new();
    private double[] intervals = [];
    private bool needsSort;
    private double first = double.NaN;
    private double latest = double.NaN;
    public long Overflows { get; private set; }

    public void Add(double time)
    {
        if (!double.IsFinite(time)) return;
        first = double.IsNaN(first) ? time : Math.Min(first, time);
        latest = double.IsNaN(latest) ? time : Math.Max(latest, time);
        if (times.Count >= Capacity) { Overflows++; return; }
        if (times.Count > 0 && time < times[^1]) needsSort = true;
        times.Add(time);
    }

    public Reading Read(double now, double? observedNow = null)
    {
        // ETW can deliver buffers out of timestamp order. Sort only when needed,
        // then retain the same inclusive window without copying every timestamp.
        if (needsSort) { times.Sort(); needsSort = false; }
        int Bound(double value, bool inclusive)
        {
            int low = 0, high = times.Count;
            while (low < high)
            {
                int mid = low + (high - low) / 2;
                if (times[mid] < value || (inclusive && times[mid] == value)) low = mid + 1;
                else high = mid;
            }
            return low;
        }
        var expired = Bound(now - WindowMs, inclusive: false);
        if (expired > 0) times.RemoveRange(0, expired);
        var samples = Bound(now, inclusive: true);
        var elapsed = double.IsNaN(first) ? 0 : Math.Clamp(now - first, 0, WindowMs);
        var count = Math.Max(0, samples - 1);
        if (intervals.Length < count) Array.Resize(ref intervals, Math.Max(count, intervals.Length * 2));
        double sum = 0, variance = 0;
        int ties = 0;
        for (int i = 0; i < count; i++)
        {
            var interval = times[i + 1] - times[i];
            intervals[i] = interval;
            sum += interval;
            if (interval == 0) ties++;
        }
        var mean = count == 0 ? 0 : sum / count;
        for (int i = 0; i < count; i++) variance += (intervals[i] - mean) * (intervals[i] - mean);
        Array.Sort(intervals, 0, count);
        double Percentile(double p) => count == 0 ? 0 : intervals[(int)Math.Ceiling((count - 1) * p)];
        var median = count == 0 ? 0 : (intervals[(count - 1) / 2] + intervals[count / 2]) / 2;
        // Count over wall-clock exposure: a stalled endpoint must not retain its last Hz.
        // No trimming of large gaps or zero-length intervals (ETW timestamp ties).
        // The first observed report anchors the growing window; only subsequent
        // arrivals occurred during that exposure. Do not invent a 1 ms minimum
        // or count that anchor twice when showing the first short estimate.
        var measuredSamples = elapsed < WindowMs ? Math.Max(0, samples - 1) : samples;
        var hz = elapsed > 0 ? measuredSamples * 1000 / elapsed : 0;
        return new Reading(elapsed >= WindowMs, elapsed, hz,
            mean, count == 0 ? 0 : Math.Sqrt(variance / count),
            median, Percentile(.95), count == 0 ? 0 : intervals[count - 1], ties,
            samples, double.IsNaN(latest) ? 0 : Math.Max(0, (observedNow ?? now) - latest), Overflows);
    }

    internal sealed record Reading(bool Ready, double CoverageMs, double Hz, double Mean,
        double Jitter, double Median, double P95, double Max, int Ties, int Samples,
        double LastReportAgeMs, long Overflows)
    {
        // Ready means the full rolling window is populated. Earlier estimates
        // can be displayed once a nonzero report interval has been observed.
        public bool Available => Ready || (Samples >= 2 && CoverageMs > 0 && Mean > 0);
    }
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
