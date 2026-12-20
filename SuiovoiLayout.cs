using System.Buffers.Binary;
using System.Runtime.InteropServices;
using System.Text;
using Microsoft.Win32.SafeHandles;

namespace JridsControllerHub;

// Read the board variant from the SuiOvOi Config V7 HELLO response, the
// same field used by https://sy2.suiovoi.cc/ (param_client / config_runtime).
// Only the configuration interface on the selected physical device is opened.
internal static class SuiovoiLayout
{
    private const byte Input = 0x84, Output = 0x07;
    private const uint PipeTransferTimeout = 3;
    private static readonly Guid ConfigInterface = new("1F14A9A6-4EC8-46C7-AF2D-BD3C74D8C547");

    internal static bool Supports(ControllerBoards.Device device) =>
        device.Board == "suiovoi" && device.Key.StartsWith(@"USB\VID_1209&PID_4B14\", StringComparison.OrdinalIgnoreCase)
        && ControllerBoards.Identify(device.VendorId, device.ProductId, device.Product) == "suiovoi";

    internal static byte[] Hello(ushort sequence)
    {
        // Empty payload, command 0 (HELLO). No configurable command or data.
        var frame = new byte[64];
        frame[0] = 0x53;
        frame[1] = 0x5A;
        frame[2] = 7;
        frame[3] = 1;
        BinaryPrimitives.WriteUInt16LittleEndian(frame.AsSpan(6), sequence);
        return frame;
    }

    internal static string Decode(ReadOnlySpan<byte> frame, ushort sequence)
    {
        if (sequence == 0 || frame.Length != 64 || !frame.StartsWith((ReadOnlySpan<byte>)[0x53, 0x5A, 7, 2, 0, 0])
            || BinaryPrimitives.ReadUInt16LittleEndian(frame[6..]) != sequence
            || frame[12] is < 22 or > 46) return "";
        var data = frame.Slice(18, frame[12]);
        if (data[0] != 7 || data[16] != 4 ||
            (data[1], data[17], BinaryPrimitives.ReadUInt16LittleEndian(data[2..])) is not ((5, 7, 870) or (6, 8, 871))) return "";
        return data[14] switch { 0 => "ps4", 1 => "ps5", _ => "" };
    }

    internal static string Read(ControllerBoards.Device device)
    {
        if (!Supports(device) || !OperatingSystem.IsWindows() || FindInterface(device.Key) is not { } path)
            return "";
        // Exclusive access fails immediately when the setup tool owns the interface.
        // WinUSB requires an overlapped file handle even for bounded synchronous calls.
        using var file = CreateFileW(path, 0xC0000000, 0, 0, 3, 0x40000000, 0);
        if (file.IsInvalid || !WinUsb_Initialize(file, out var usb)) return "";
        try
        {
            var settings = new byte[9];
            if (!WinUsb_QueryInterfaceSettings(usb, 0, settings)
                || settings is not [9, 4, 5, 0, 2, 0xFF, 0, 0, _]) return "";
            uint timeoutMs = 180;
            byte inputs = 0, outputs = 0;
            for (byte index = 0; index < 2; index++)
            {
                if (!WinUsb_QueryPipe(usb, 0, index, out var pipe) || pipe.Type != 2
                    || pipe.MaxPacketSize is not (64 or 512)) return "";
                if (pipe.Id == Input) inputs++;
                else if (pipe.Id == Output) outputs++;
                else return "";
                if (!WinUsb_SetPipePolicy(usb, pipe.Id, PipeTransferTimeout, 4, ref timeoutMs)) return "";
            }
            if (inputs != 1 || outputs != 1) return "";
            ushort sequence = (ushort)Random.Shared.Next(1, 65536);
            var request = Hello(sequence);
            if (!WinUsb_WritePipe(usb, Output, request, (uint)request.Length, out var sent, 0)
                || sent != request.Length) return "";
            var reply = new byte[512];
            return WinUsb_ReadPipe(usb, Input, reply, (uint)reply.Length, out var count, 0) && count == 64
                ? Decode(reply.AsSpan(0, 64), sequence) : "";
        }
        finally { WinUsb_Free(usb); }
    }

    private static string? FindInterface(string key)
    {
        if (CM_Locate_DevNodeW(out var node, key, 0) != 0 || CM_Get_Child(out var child, node, 0) != 0)
            return null;
        var id = new StringBuilder(512);
        var guid = ConfigInterface;
        do
        {
            if (CM_Get_Device_IDW(child, id, id.Capacity, 0) != 0 ||
                !id.ToString().StartsWith(@"USB\VID_1209&PID_4B14&MI_05\", StringComparison.OrdinalIgnoreCase)) continue;
            var buffer = new char[2048];
            if (CM_Get_Device_Interface_ListW(ref guid, id.ToString(), buffer, buffer.Length, 0) != 0)
                return null;
            var paths = new string(buffer).Split('\0', StringSplitOptions.RemoveEmptyEntries);
            return paths.Length == 1 ? paths[0] : null;
        } while (CM_Get_Sibling(out child, child, 0) == 0);
        return null;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct Pipe { public int Type; public byte Id; public ushort MaxPacketSize; public byte Interval; }

    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int CM_Locate_DevNodeW(out uint node, string key, uint flags);
    [DllImport("cfgmgr32.dll")] private static extern int CM_Get_Child(out uint child, uint parent, uint flags);
    [DllImport("cfgmgr32.dll")] private static extern int CM_Get_Sibling(out uint next, uint current, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int CM_Get_Device_IDW(uint node, StringBuilder id, int len, uint flags);
    [DllImport("cfgmgr32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern int CM_Get_Device_Interface_ListW(ref Guid guid, string id, [Out] char[] buffer, int len, uint flags);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, ExactSpelling = true)]
    private static extern SafeFileHandle CreateFileW(string path, uint access, uint share, nint sec, int disposition, uint flags, nint template);
    [DllImport("winusb.dll")] private static extern bool WinUsb_Initialize(SafeFileHandle file, out nint usb);
    [DllImport("winusb.dll")] private static extern bool WinUsb_Free(nint usb);
    [DllImport("winusb.dll")] private static extern bool WinUsb_QueryInterfaceSettings(nint usb, byte alt, [Out] byte[] settings);
    [DllImport("winusb.dll")] private static extern bool WinUsb_QueryPipe(nint usb, byte alt, byte index, out Pipe pipe);
    [DllImport("winusb.dll")] private static extern bool WinUsb_SetPipePolicy(nint usb, byte pipe, uint policy, uint len, ref uint value);
    [DllImport("winusb.dll")] private static extern bool WinUsb_WritePipe(nint usb, byte pipe, byte[] data, uint len, out uint sent, nint ov);
    [DllImport("winusb.dll")] private static extern bool WinUsb_ReadPipe(nint usb, byte pipe, [Out] byte[] data, uint len, out uint count, nint ov);
}
