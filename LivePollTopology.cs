namespace JridsControllerHub;

// UCX device events contain controller/port topology, NOT a device interface path.
// Join that topology to USBHUB3's path; never equate handles from different providers.
internal sealed class LivePollTopology
{
    private readonly Dictionary<ulong, string> controllers = new();
    private readonly Dictionary<ulong, (ulong Controller, string Ports)> devices = new();
    private readonly Dictionary<string, string> locations = new();

    public void Clear() { controllers.Clear(); devices.Clear(); locations.Clear(); }

    public void RetainDevices(ISet<ulong> present)
    {
        foreach (var device in devices.Keys.Where(d => !present.Contains(d)).ToArray()) devices.Remove(device);
    }

    public void ObserveUcx(int eventId, Func<string, object?> read)
    {
        var controller = Number(read("fid_UcxController"));
        var device = Number(read("fid_UsbDevice"));
        if (eventId is 3 or 8 && controller is > 0)
        {
            var address = ControllerAddress(read);
            if (address is not null) controllers[controller.Value] = address;
        }
        if (eventId == 9 && controller.HasValue) controllers.Remove(controller.Value);
        if (eventId is 5 or 14 && device is > 0 && controller is > 0)
        {
            var ports = PortPath(read("PortPathDepth"), read("PortPath"));
            if (ports is not null) devices[device.Value] = (controller.Value, ports);
            else devices.Remove(device.Value);
        }
        if (eventId == 15 && device.HasValue) devices.Remove(device.Value);
        CheckCapacity();
    }

    public void ObserveHub(string instance, Func<string, object?> read)
    {
        var controller = ControllerAddress(read);
        var ports = PortPath(read("fid_PortPathDepth"), read("fid_PortPath"));
        if (controller is not null && ports is not null) locations[instance] = controller + "/" + ports;
        else locations.Remove(instance);
        CheckCapacity();
    }

    public string? Resolve(ulong device, IEnumerable<LivePollDevices.Gamepad> connected)
    {
        if (!devices.TryGetValue(device, out var entry) || !controllers.TryGetValue(entry.Controller, out var controller)) return null;
        var location = controller + "/" + entry.Ports;
        string? match = null;
        foreach (var gamepad in connected)
        {
            if (locations.GetValueOrDefault(gamepad.Instance) != location) continue;
            if (match is not null && match != gamepad.Instance) return null;
            match = gamepad.Instance;
        }
        return match;
    }

    private void CheckCapacity()
    {
        if (controllers.Count > 256 || devices.Count > 4096 || locations.Count > 4096)
            throw new InvalidOperationException("USB topology limit reached; reconnect LivePoll.");
    }

    internal static string? ControllerAddress(Func<string, object?> read)
    {
        var vendor = Number(read("fid_PciVendorId"));
        var bus = Number(read("fid_PciBus"));
        var device = Number(read("fid_PciDevice"));
        var function = Number(read("fid_PciFunction"));
        // ACPI-only controllers do not expose a unique cross-provider address here.
        // Do not mistake their zero-filled PCI fields for a verified match.
        return vendor is > 0 and < 65535 && bus is <= 255 && device is <= 31 && function is <= 7
            ? $"PCI:{bus}:{device}:{function}:{vendor}" : null;
    }

    internal static string? PortPath(object? depthValue, object? pathValue)
    {
        var depth = Number(depthValue);
        if (depth is null or 0 or > 6 || pathValue is not Array path || path.Length < (int)depth.Value) return null;
        var ports = new List<ulong>();
        for (int i = 0; i < (int)depth.Value; i++)
        {
            var port = Number(path.GetValue(i));
            if (port is null or 0 or > 255) return null;
            ports.Add(port.Value);
        }
        return string.Join(".", ports);
    }

    private static ulong? Number(object? value)
    {
        try
        {
            return value switch
            {
                null => null,
                IntPtr p => unchecked((ulong)p.ToInt64()),
                UIntPtr p => p.ToUInt64(),
                long n => unchecked((ulong)n),
                int n => unchecked((uint)n),
                _ => Convert.ToUInt64(value)
            };
        }
        catch { return null; }
    }
}
