using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;

namespace JridsControllerHub;

// Board identity is reported by firmware. Never infer it from the driver name,
// an Xbox/PlayStation mapping, or a VID/PID that different firmwares can share.
internal static class ControllerBoards
{
    internal sealed record Device(string Key, string VendorId, string ProductId,
        string Product, string Board, string BoardLabel);

    internal static string Identify(string vendorId, string productId, string product)
    {
        var name = Regex.Replace(product.Trim(), @"\s+", " ");
        if (vendorId.Equals("1209", StringComparison.OrdinalIgnoreCase)
            && productId.Equals("4b14", StringComparison.OrdinalIgnoreCase)
            && name.Equals("SuiOvOi Xinput", StringComparison.OrdinalIgnoreCase)) return "suiovoi";
        if (vendorId.Equals("0170", StringComparison.OrdinalIgnoreCase)
            && productId.Equals("bb80", StringComparison.OrdinalIgnoreCase)
            && name.Equals("HyperStrike XINPUT", StringComparison.OrdinalIgnoreCase)) return "hyperstrike";
        if (vendorId.Equals("39ae", StringComparison.OrdinalIgnoreCase)
            && productId.Equals("500a", StringComparison.OrdinalIgnoreCase)
            && name.Equals("MH5 Analog", StringComparison.OrdinalIgnoreCase)) return "marius";
        return "";
    }

    internal static string Label(string board) => board switch
    {
        "suiovoi" => "Suiovoi",
        "marius" => "Marius",
        "hyperstrike" => "Hyperstrike",
        _ => ""
    };

    internal static IReadOnlyList<Device> Read()
    {
        var devices = new List<Device>();
        // The existing controller-only scan follows each gamepad's actual PnP
        // parents to its physical USB device. Keyboards and other USB devices
        // cannot become board candidates just by having a matching product name.
        foreach (var key in LivePollDevices.Connected().Select(p => p.Instance)
            .Distinct(StringComparer.OrdinalIgnoreCase).Order(StringComparer.OrdinalIgnoreCase))
        {
            var ids = Regex.Match(key, @"^USB\\VID_([0-9A-F]{4})&PID_([0-9A-F]{4})\\", RegexOptions.IgnoreCase);
            if (!ids.Success || CM_Locate_DevNode(out var node, key, 0) != 0) continue;
            var product = ReadProduct(node);
            var vendorId = ids.Groups[1].Value.ToLowerInvariant();
            var productId = ids.Groups[2].Value.ToLowerInvariant();
            var board = Identify(vendorId, productId, product);
            devices.Add(new(key, vendorId, productId, product, board, Label(board)));
        }
        return devices;
    }

    private static string ReadProduct(uint node)
    {
        // DEVPKEY_Device_BusReportedDeviceDesc (Devpkey.h), not the generic
        // driver/manufacturer description. Read-only, no device handle or reports.
        var key = new PropertyKey { Format = new("540b947e-8b40-45bc-a8a2-6a0b894cbda2"), Id = 4 };
        uint bytes = 0;
        const uint bufferSmall = 0x1a;
        if (CM_Get_DevNode_Property(node, ref key, out var type, null, ref bytes, 0) != bufferSmall
            || type != 0x12 || bytes is < 2 or > 4096 || (bytes & 1) != 0) return "";
        var buffer = new byte[bytes];
        if (CM_Get_DevNode_Property(node, ref key, out type, buffer, ref bytes, 0) != 0
            || type != 0x12 || bytes > buffer.Length || (bytes & 1) != 0) return "";
        return new string(Encoding.Unicode.GetString(buffer, 0, (int)bytes).TrimEnd('\0')
            .Where(c => !char.IsControl(c)).Take(256).ToArray()).Trim();
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct PropertyKey { public Guid Format; public uint Id; }
    [DllImport("cfgmgr32.dll", EntryPoint = "CM_Locate_DevNodeW", CharSet = CharSet.Unicode)]
    private static extern int CM_Locate_DevNode(out uint node, string id, uint flags);
    [DllImport("cfgmgr32.dll", EntryPoint = "CM_Get_DevNode_PropertyW")]
    private static extern uint CM_Get_DevNode_Property(uint node, ref PropertyKey key,
        out uint type, [Out] byte[]? buffer, ref uint bytes, uint flags);
}
