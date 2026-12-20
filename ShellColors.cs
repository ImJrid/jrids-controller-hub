using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace JridsControllerHub;

// The instance path includes the device's serial when supplied, otherwise
// Windows may identify a USB port. Never share a color by model or XInput slot.
internal sealed class ShellColors(string directory)
{
    internal static string Identifier(ControllerBoards.Device device)
    {
        var key = device.Key.ToUpperInvariant();
        if (!Regex.IsMatch(key, @"^USB\\VID_[0-9A-F]{4}&PID_[0-9A-F]{4}\\[^\\]+\z")) return "";
        return Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(key)));
    }

    // Optional constructor defaults also apply to finishes saved by shell.1.
    internal sealed record Finish(string Layout = "auto", string Color = "",
        string Style = "solid", int Transparency = 60, string StickColor = "#000000",
        string PhysicalLayout = "")
    {
        internal bool Valid => (Layout is "auto" or "ps4" or "ps5" or "xbox")
            && (PhysicalLayout is "" or "ps4" or "ps5" or "xbox")
            && (Style is "solid" or "blossom" or "translucent")
            && StickColor != null && Regex.IsMatch(StickColor, @"^#[0-9a-fA-F]{6}\z")
            && Transparency is >= 0 and <= 100
            && (Color == "" || (Color != null && Regex.IsMatch(Color, @"^#[0-9a-fA-F]{6}\z")));
    }

    private string FileFor(string id)
    {
        if (!Regex.IsMatch(id, @"^[A-F0-9]{64}\z")) throw new ArgumentException("Invalid board identifier.");
        return Path.Combine(directory, id + ".json");
    }

    internal Finish Read(string id)
    {
        var file = new FileInfo(FileFor(id));
        if (!file.Exists || file.Length > 256) return new();
        try
        {
            using var document = JsonDocument.Parse(File.ReadAllText(file.FullName));
            var root = document.RootElement;
            var saved = root.Deserialize<Finish>();
            if (saved is not { Valid: true }) return new();
            if (root.TryGetProperty("Style", out _)) return saved;
            // Previous previews allowed simultaneous effects. Keep the print
            // when both were on and retain the slider level for Translucent.
            bool Enabled(string key) => root.TryGetProperty(key, out var flag) && flag.ValueKind == JsonValueKind.True;
            return saved with { Style = Enabled("Blossom") ? "blossom" : Enabled("Translucent") ? "translucent" : "solid" };
        }
        catch (JsonException) { return new(); }
    }

    internal void Save(string id, Finish finish)
    {
        var path = FileFor(id);
        if (!finish.Valid) throw new ArgumentException("Invalid shell settings.");
        if (finish == new Finish())
        {
            if (File.Exists(path)) File.Delete(path);
            return;
        }
        Directory.CreateDirectory(directory);
        var temporary = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
        try
        {
            File.WriteAllText(temporary, JsonSerializer.Serialize(finish));
            File.Move(temporary, path, true);
        }
        finally { if (File.Exists(temporary)) File.Delete(temporary); }
    }
}
