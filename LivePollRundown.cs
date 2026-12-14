namespace JridsControllerHub;

// UCX events 1/2 bracket a full inventory. Only a complete, non-overlapping
// inventory can retire cached registrations; silence/traffic volume cannot.
internal sealed class LivePollRundown
{
    internal sealed record Snapshot(HashSet<ulong> Devices, HashSet<(ulong Device, ulong Pipe)> Pipes);
    private Snapshot? pending;
    private int depth;
    private bool overlapping;
    public int Completed { get; private set; }

    public void Begin()
    {
        if (depth++ != 0) { overlapping = true; return; }
        pending = new(new(), new());
        overlapping = false;
    }

    public void Device(ulong device)
    {
        pending?.Devices.Add(device);
        if (pending?.Devices.Count > 4096) throw new InvalidOperationException("USB inventory limit reached; reconnect LivePoll.");
    }
    public void Pipe(ulong device, ulong pipe)
    {
        Device(device);
        pending?.Pipes.Add((device, pipe));
        if (pending?.Pipes.Count > 16384) throw new InvalidOperationException("USB inventory limit reached; reconnect LivePoll.");
    }

    public Snapshot? End()
    {
        if (depth == 0 || --depth != 0) return null;
        var complete = overlapping ? null : pending;
        pending = null;
        if (complete is not null) Completed++;
        return complete;
    }

    public void Clear() { pending = null; depth = 0; overlapping = false; Completed = 0; }
}
