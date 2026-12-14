using System.Buffers.Binary;
using System.Text;

namespace JridsControllerHub;

// Windows provider manifests: USBHUB3 event 6 v0..2, UCX event 27 v0..1.
// TraceEvent 3.1.26 misprojects the URB structure as a string and computes
// incorrect offsets after USBHUB3's fixed-size port array. Read those bounded
// payloads directly; unknown versions/short records fail closed.
internal static class LivePollNativeEvents
{
    internal sealed record HubDevice(string Path, byte[] Configuration, Dictionary<string, object?> Topology);
    internal sealed record Completion(uint NtStatus, uint UrbStatus, uint Flags);

    public static byte? ReadInterruptInEndpoint(byte[] bytes, int pointerSize, int version)
    {
        if (pointerSize is not (4 or 8) || version != 0 || bytes.Length != 3 * pointerSize + 7) return null;
        var descriptor = bytes.AsSpan(3 * pointerSize);
        return descriptor[0] == 7 && descriptor[1] == 5 &&
            LivePollAttribution.InterruptIn(descriptor[2], descriptor[3]) ? descriptor[2] : null;
    }

    public static Completion? ReadCompletion(byte[] bytes, int pointerSize, int version)
    {
        if (pointerSize is not (4 or 8) || version is < 0 or > 1) return null;
        int urb = 5 * pointerSize, status = urb + 16 + 14 * pointerSize;
        if (bytes.Length != status + 4) return null;
        var data = bytes.AsSpan();
        if (BinaryPrimitives.ReadUInt16LittleEndian(data[urb..]) != 16 + 14 * pointerSize ||
            BinaryPrimitives.ReadUInt16LittleEndian(data[(urb + 2)..]) != 9) return null;
        return new Completion(BinaryPrimitives.ReadUInt32LittleEndian(data[status..]),
            BinaryPrimitives.ReadUInt32LittleEndian(data[(urb + 4)..]),
            BinaryPrimitives.ReadUInt32LittleEndian(data[(urb + 8 + 3 * pointerSize)..]));
    }

    public static HubDevice? ReadHub(byte[] bytes, int pointerSize, int version)
    {
        if (pointerSize is not (4 or 8) || version is < 0 or > 2) return null;
        try
        {
            using var reader = new BinaryReader(new MemoryStream(bytes), Encoding.Unicode);
            reader.BaseStream.Position = pointerSize; // Skip fid_HubDevice, not the device identity.
            ulong device = pointerSize == 8 ? reader.ReadUInt64() : reader.ReadUInt32();
            if (device == 0) return null;
            reader.ReadUInt32(); // Port number.
            string ReadString()
            {
                var chars = new List<char>();
                for (int i = 0; i < 4096; i++)
                {
                    var c = reader.ReadUInt16();
                    if (c == 0) return new string(chars.ToArray());
                    chars.Add((char)c);
                }
                throw new InvalidDataException();
            }
            ReadString(); // Description, not used for identification.
            var path = ReadString();
            var descriptor = reader.ReadBytes(18);
            if (descriptor.Length != 18 || descriptor[0] != 18 || descriptor[1] != 1) return null;
            var size = reader.ReadUInt16();
            var config = reader.ReadBytes(size);
            if (config.Length != size || size < 9 || config[0] != 9 || config[1] != 2 ||
                BinaryPrimitives.ReadUInt16LittleEndian(config.AsSpan(2)) != size) return null;
            ReadString(); // PDO name.
            reader.ReadByte(); // Suspended.
            var depth = reader.ReadUInt32();
            var ports = Enumerable.Range(0, 6).Select(_ => reader.ReadUInt32()).ToArray();
            var topology = new Dictionary<string, object?> {
                ["fid_UsbDevice"] = device,
                ["fid_PortPathDepth"] = depth, ["fid_PortPath"] = ports,
                ["fid_PciBus"] = reader.ReadUInt32(), ["fid_PciDevice"] = reader.ReadUInt32(),
                ["fid_PciFunction"] = reader.ReadUInt32(), ["fid_PciVendorId"] = reader.ReadUInt32()
            };
            return new HubDevice(path, config, topology);
        }
        catch (IOException) { return null; }
        catch (ArgumentException) { return null; }
    }
}
