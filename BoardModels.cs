using System.Text.RegularExpressions;

namespace JridsControllerHub;

// Add model detail to the controller-only inventory. Never change the board
// scanner, infer a model from a serial or use a layout to identify a board.
internal static class BoardModels
{
    internal sealed record Description(string Board, string Name, string Model = "");

    internal static Description Describe(ControllerBoards.Device d)
    {
        var name = Regex.Replace(d.Product.Trim().ToUpperInvariant(), @"[\s_-]+", " ");
        var usb = (d.VendorId + ":" + d.ProductId).ToLowerInvariant();
        var known = d.Board;
        bool Allows(string board) => known == "" || known == board;
        // Marius Heier DeepPoll gaming mode table. 1A86:1235 is shared by
        // older MH4/MH5 firmware, so it must never select Xbox by itself.
        if (Allows("marius"))
        {
            var family = usb switch
            {
                "39ae:400a" or "39ae:400d" => "MH4",
                "39ae:500a" or "39ae:500d" => "MH5",
                _ => ""
            };
            var match = Regex.Match(name, @"^(?:MARIUS(?: HEIER)? )?(MH4|MH5|MHX|MH XSX|XSX)(?: ANALOG| DIGITAL)?(?: XINPUT)?$");
            var model = match.Success ? match.Groups[1].Value : "";
            if (model is "MH XSX" or "XSX") model = "MHX";
            if (family != "" && (model == family || name is "" or "USB CONTROLLER" or "XINPUT" or "GAMEPAD" or "USB GAMEPAD"))
                return new("marius", "Marius " + family, family);
            if (family == "" && model != "" && (known == "marius" || usb == "1a86:1235" || name.StartsWith("MARIUS ")))
                return new("marius", "Marius " + model, model);
            if (known == "marius") return new("marius", "Marius");
        }
        if (Allows("hyperstrike"))
        {
            if (Regex.IsMatch(name, @"^(?:HYPERSTRIKE )?HS DS4(?: XINPUT)?$"))
                return new("hyperstrike", "HyperStrike HS-DS4", "HS-DS4");
            if (Regex.IsMatch(name, @"^(?:HELIUMSTRIKE(?: 2)? )?HS2 P4(?: XINPUT)?$"))
                return new(known, "HeliumStrike HS2-P4", "HS2-P4");
            if (known == "hyperstrike") return new(known, "HyperStrike");
        }
        if (Allows("suiovoi"))
        {
            // The configurator lists these as USB modes. In particular the
            // "DS4" product on Sony's emulated ID is not a physical model.
            if (usb == "054c:09cc" && name == "SUIOVOI DS4")
                return new("suiovoi", "Suiovoi DS4");
            if (usb == "057e:2009" && name == "SUIOVOI NS")
                return new("suiovoi", "Suiovoi");
            var match = Regex.Match(name, @"^SUIOVOI (?:8K )?(DS4|DS5)(?: 8K)?(?: XINPUT)?$");
            if (match.Success)
            {
                var model = match.Groups[1].Value;
                return new("suiovoi", "Suiovoi " + model, "Suiovoi " + model);
            }
            if (known == "suiovoi") return new(known, "Suiovoi");
        }
        return new(known, d.BoardLabel);
    }
}
