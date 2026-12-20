namespace JridsControllerHub;

// Used on the serialized board scan worker. A confirmed reply is valid for
// this USB instance until disconnect. Never poll a setup interface every second.
internal sealed class BoardLayouts
{
    private readonly Dictionary<ControllerBoards.Device, (string Layout, int Attempts)> _seen = [];

    internal void Refresh(IReadOnlyList<ControllerBoards.Device> devices, bool canQuery,
        Func<ControllerBoards.Device, string>? query = null)
    {
        foreach (var old in _seen.Keys.Where(d => !devices.Contains(d)).ToArray()) _seen.Remove(old);
        if (!canQuery) return;
        foreach (var device in devices)
        {
            if (!SuiovoiLayout.Supports(device)) continue;
            var previous = _seen.GetValueOrDefault(device);
            if (previous.Attempts >= 2 || !string.IsNullOrEmpty(previous.Layout)) continue;
            var layout = "";
            try { layout = (query ?? SuiovoiLayout.Read)(device); }
            catch (Exception ex) when (ex is IOException or UnauthorizedAccessException or
                DllNotFoundException or EntryPointNotFoundException or BadImageFormatException)
            {
                // Preserve the board name and manual selection if the driver is unavailable.
            }
            _seen[device] = (layout, previous.Attempts + 1);
        }
    }

    internal string For(ControllerBoards.Device device) =>
        _seen.TryGetValue(device, out var saved) ? saved.Layout : "";
}
