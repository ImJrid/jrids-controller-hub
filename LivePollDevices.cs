using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;

namespace JridsControllerHub;

internal static class LivePollDevices
{
    internal sealed record Gamepad(string Instance, int Interface);

    internal static bool IsPhysicalUsbDevice(string value) =>
        value.StartsWith(@"USB\VID_", StringComparison.OrdinalIgnoreCase) &&
        !Regex.IsMatch(value, @"&(MI|IG)_[0-9A-F]{2}", RegexOptions.IgnoreCase);

    public static HashSet<Gamepad> Connected()
    {
        var result = new HashSet<Gamepad>();
        uint count = 0, size = (uint)Marshal.SizeOf<RawDevice>();
        if (GetRawInputDeviceList(null, ref count, size) == uint.MaxValue || count == 0 || count > 4096) return result;
        var devices = new RawDevice[count];
        var returned = GetRawInputDeviceList(devices, ref count, size);
        if (returned == uint.MaxValue) return result;
        foreach (var device in devices.Take((int)returned))
        {
            var info = new RawInfo { Size = 32 };
            uint bytes = 32;
            if (device.Type != 2 || GetRawInputDeviceInfo(device.Handle, 0x2000000b, ref info, ref bytes) == uint.MaxValue ||
                info.UsagePage != 1 || info.Usage is not (4 or 5)) continue;
            uint chars = 0;
            GetRawInputDeviceName(device.Handle, 0x20000007, null, ref chars);
            if (chars == 0 || chars > 4096) continue;
            var path = new StringBuilder((int)chars);
            if (GetRawInputDeviceName(device.Handle, 0x20000007, path, ref chars) == uint.MaxValue) continue;
            var instance = LivePollAttribution.InstanceFromPath(path.ToString());
            if (CM_Locate_DevNode(out var node, instance, 0) != 0) continue;
            int iface = 0;
            for (int depth = 0; depth < 12; depth++)
            {
                var id = new StringBuilder(1024);
                if (CM_Get_Device_ID(node, id, id.Capacity, 0) != 0) break;
                var value = id.ToString().ToUpperInvariant();
                var match = Regex.Match(value, @"&MI_([0-9A-F]{2})");
                if (match.Success) iface = Convert.ToInt32(match.Groups[1].Value, 16);
                if (IsPhysicalUsbDevice(value))
                {
                    result.Add(new Gamepad(value, iface));
                    break;
                }
                if (CM_Get_Parent(out node, node, 0) != 0) break;
            }
        }
        return result;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct RawDevice { public IntPtr Handle; public uint Type; }
    [StructLayout(LayoutKind.Explicit, Size = 32)]
    private struct RawInfo
    {
        [FieldOffset(0)] public uint Size;
        [FieldOffset(20)] public ushort UsagePage;
        [FieldOffset(22)] public ushort Usage;
    }
    [DllImport("user32.dll")] private static extern uint GetRawInputDeviceList([Out] RawDevice[]? devices, ref uint count, uint size);
    [DllImport("user32.dll", EntryPoint = "GetRawInputDeviceInfoW")] private static extern uint GetRawInputDeviceInfo(IntPtr device, uint command, ref RawInfo data, ref uint size);
    [DllImport("user32.dll", EntryPoint = "GetRawInputDeviceInfoW", CharSet = CharSet.Unicode)] private static extern uint GetRawInputDeviceName(IntPtr device, uint command, StringBuilder? data, ref uint size);
    [DllImport("cfgmgr32.dll", EntryPoint = "CM_Locate_DevNodeW", CharSet = CharSet.Unicode)] private static extern int CM_Locate_DevNode(out uint node, string id, uint flags);
    [DllImport("cfgmgr32.dll")] private static extern int CM_Get_Parent(out uint parent, uint node, uint flags);
    [DllImport("cfgmgr32.dll", EntryPoint = "CM_Get_Device_IDW", CharSet = CharSet.Unicode)] private static extern int CM_Get_Device_ID(uint node, StringBuilder id, int length, uint flags);
}
