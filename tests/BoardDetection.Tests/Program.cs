using System.Text.Json;
using JridsControllerHub;
using Windows.Gaming.Input;

if (args.Contains("--scan"))
{
    // Diagnostics deliberately omit physical instance keys and serial numbers.
    Console.WriteLine(JsonSerializer.Serialize(ControllerBoards.Read().Select(d => new {
        d.VendorId, d.ProductId, d.Product, d.Board, d.BoardLabel
    }), new JsonSerializerOptions { WriteIndented = true }));
    return;
}

static void Check(bool value, string description)
{
    if (!value) throw new Exception(description);
}
using var observations = JsonDocument.Parse(File.ReadAllText(Path.Combine(AppContext.BaseDirectory, "board-observations.json")));
foreach (var item in observations.RootElement.EnumerateArray())
{
    var board = item.GetProperty("board").GetString()!;
    var vendor = item.GetProperty("vendorId").GetString()!;
    var product = item.GetProperty("productId").GetString()!;
    var name = item.GetProperty("usbProduct").GetString()!;
    Check(ControllerBoards.Identify(vendor, product, name) == board, "Observed board must be recognised");
    Check(ControllerBoards.Identify(vendor.ToUpperInvariant(), product.ToUpperInvariant(), "  " + name.ToUpperInvariant() + "  ") == board, "Case and whitespace normalization");
    Check(ControllerBoards.Identify(vendor, product, "") == "", "Shared IDs alone must never identify a board");
    Check(ControllerBoards.Identify("ffff", product, name) == "", "Unexpected vendor must not match");
    Check(ControllerBoards.Identify(vendor, "ffff", name) == "", "Unexpected product must not match");
    foreach (var other in observations.RootElement.EnumerateArray().Where(o => o.GetProperty("board").GetString() != board))
        Check(ControllerBoards.Identify(vendor, product, other.GetProperty("usbProduct").GetString()!) == "", "A different board's product name must not match shared or unexpected IDs");
}
foreach (var name in new[] { "Xbox 360 Controller for Windows", "Wireless Controller", "Microsoft", "Suiovoi compatible adapter", "Not SuiOvOi Xinput", "<script>SuiOvOi Xinput</script>", "Marius / Suiovoi", "Firebird" })
    Check(ControllerBoards.Identify("1209", "4b14", name) == "", "Generic, conflicting or untested names must stay unknown");
Check(ControllerBoards.Label("untrusted") == "", "Unknown labels must not reach configuration links");
Check(!ControllerActivity.IsActive(new GamepadReading { LeftThumbstickY = .15, LeftTrigger = .04 }), "Idle stick noise");
Check(ControllerActivity.IsActive(new GamepadReading { Buttons = GamepadButtons.A }), "Button activity");
Check(ControllerActivity.IsActive(new GamepadReading { RightThumbstickX = -.8 }), "Negative stick activity");
Check(ControllerActivity.IsActive(new GamepadReading { LeftTrigger = .7 }), "Trigger activity");
Check(ControllerActivity.UniqueWiredInput([("1209:4b14", false, false), ("39ae:500a", true, false)]) == "39ae:500a", "One active wired controller");
Check(ControllerActivity.UniqueWiredInput([("1209:4b14", true, false), ("39ae:500a", true, false)]) == null, "Simultaneous activity");
Check(ControllerActivity.UniqueWiredInput([("1209:4b14", true, false), ("1209:4b14", false, false)]) == null, "Shared product IDs");
Check(ControllerActivity.UniqueWiredInput([("1209:4b14", true, true)]) == null, "Wireless cannot select USB");
Check(ControllerActivity.UniqueWiredInput([]) == null, "No active controller");
Console.WriteLine("Board identities, exact name matching, wired input selection and ambiguous controller tests passed.");
