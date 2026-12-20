using System.Text.Json;
using JridsControllerHub;
using Windows.Gaming.Input;

if (args.Contains("--scan"))
{
    // Diagnostics deliberately omit physical instance keys and serial numbers.
    Console.WriteLine(JsonSerializer.Serialize(ControllerBoards.Read().Select(d => new {
        d.VendorId, d.ProductId, d.Product, d.Board, d.BoardLabel, Display = BoardModels.Describe(d)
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

var sample = new ControllerBoards.Device(@"USB\VID_0170&PID_BB80\UNIT01", "0170", "bb80", "HyperStrike XINPUT", "hyperstrike", "Hyperstrike");
static BoardModels.Description Model(string vendor, string pid, string name)
{
    var board = ControllerBoards.Identify(vendor,pid,name);
    return BoardModels.Describe(new("", vendor,pid,name,board,ControllerBoards.Label(board)));
}
Check(BoardModels.Describe(sample) == new BoardModels.Description("hyperstrike","HyperStrike"), "Keep detected HyperStrike with no assumed shell");
Check(Model("1209","4b14","SuiOvOi Xinput") == new BoardModels.Description("suiovoi","Suiovoi"), "Keep detected Suiovoi with no assumed shell");
Check(Model("054c","09cc","SuiOvOi DS4") == new BoardModels.Description("suiovoi","Suiovoi DS4"), "DS4 protocol on an emulated ID is not a confirmed physical shell");
Check(Model("057e","2009","SuiOvOi NS") == new BoardModels.Description("suiovoi","Suiovoi"), "NS mode does not determine the shell");
Check(Model("054c","09cc","Wireless Controller").Board == "" && Model("054c","0df2","DualSense Edge Wireless Controller").Board == "", "Keep genuine Sony detection");
Check(Model("1209","4b15","SuiOvOi Bootloader").Board == "", "Never treat bootloader USB records as controllers");
foreach (var id in new[]{"400a","400d","500a","500d"})
{
    var model = "MH" + id[0];
    var result = new BoardModels.Description("marius","Marius " + model,model);
    Check(Model("39AE",id,model + (id.EndsWith('a') ? " Analog" : " Digital")) == result, "Marius product mapping");
    Check(Model("39ae",id,"USB Gamepad") == result, "Marius dedicated gaming PID");
}
Check(Model("1a86","1235","MH-XSX").Model == "MHX", "Xbox model explicitly identified");
Check(Model("1a86","1235","Marius MHX").Model == "MHX", "MHX branding");
Check(Model("1a86","1235","XInput").Model == "", "Shared legacy identifier remains unresolved");
Check(Model("1a86","1235","MH4 Analog").Model == "MH4", "Legacy mode is not always Xbox");
Check(Model("39ae","500a","MH4 Analog").Model == "", "Reject conflict");
Check(Model("0170","bb80","HyperStrike HS-DS4").Model == "HS-DS4", "Specific HS-DS4");
Check(Model("0170","bb80","HS2-P4").Model == "HS2-P4", "HeliumStrike PS4");
foreach (var ds in new[]{"DS4","DS5"})
    Check(Model("1209","4b14","SuiOvOi 8K "+ds+" Xinput").Model == "Suiovoi "+ds, "Different Suiovoi shells");
Console.WriteLine("Board display, exact models, shared IDs and ambiguous XInput passed.");
var first = ShellColors.Identifier(sample);
var second = ShellColors.Identifier(sample with { Key = sample.Key + "B" });
Check(first.Length == 64 && first != second, "Distinct units of the same model");
Check(first == ShellColors.Identifier(sample with { Key = sample.Key.ToLowerInvariant() }), "Stable after reconnect");
foreach (var key in new[] { "", "XInput", @"USB\VID_0170&PID_BB80", @"HID\VID_0170&PID_BB80\UNIT01" })
    Check(ShellColors.Identifier(sample with { Key = key }) == "", "No shared fallback identity");
var folder = Directory.CreateTempSubdirectory("HubShellTests-");
try
{
    var store = new ShellColors(folder.FullName);
    var pink = new ShellColors.Finish("ps4", "#FFB4CE", "blossom", 73, "#5BA4EB");
    var blue = new ShellColors.Finish("xbox", "#386BFF");
    Check(store.Read(first) == new ShellColors.Finish(), "Default artwork");
    store.Save(second, blue);
    File.WriteAllText(folder.GetFiles().Single().FullName, """{"Layout":"xbox","Color":"#386BFF"}""");
    Check(store.Read(second) == blue, "Keep previous layout and color with effects off");
    File.WriteAllText(folder.GetFiles().Single().FullName, """{"Layout":"xbox","Color":"#386BFF","Blossom":true,"Translucent":true,"Transparency":71}""");
    Check(store.Read(second) == (blue with { Style = "blossom", Transparency = 71 }), "Migrate both legacy effects to a single style");
    File.WriteAllText(folder.GetFiles().Single().FullName, """{"Layout":"xbox","Color":"#386BFF","Translucent":true}""");
    Check(store.Read(second) == (blue with { Style = "translucent" }), "Migrate previous translucent shells");
    store.Save(second, blue);
    Check(!(pink with { Style = "unknown" }).Valid && !(pink with { StickColor = "red" }).Valid, "Validate the style and thumbstick color");
    Check(!(pink with { Transparency = 101 }).Valid && !(pink with { Transparency = -1 }).Valid, "Reject invalid transparency");
    foreach (var option in new[] { new ShellColors.Finish(Style: "blossom"), new ShellColors.Finish(Style: "translucent"),
        new ShellColors.Finish(Transparency: 0), pink })
    {
        store.Save(first, option);
        Check(new ShellColors(folder.FullName).Read(first) == option, "Restore each effect and slider setting");
    }
    store = new ShellColors(folder.FullName);
    Check(store.Read(first) == pink && store.Read(second) == blue, "Restore both units independently");
    var auto = new ShellColors.Finish(PhysicalLayout: "ps4");
    store.Save(first, auto);
    Check(new ShellColors(folder.FullName).Read(first) == auto && store.Read(second) == blue,
        "Keep a known shell when Auto and all appearance controls are at their defaults");
    Check(!(auto with { PhysicalLayout = "auto" }).Valid && !(auto with { PhysicalLayout = "XInput" }).Valid,
        "Only physical artwork names can be remembered");
    Check(folder.GetFiles().All(f => !(f.Name + File.ReadAllText(f.FullName)).Contains("UNIT01")), "No serial persisted");
    Check(!new ShellColors.Finish("auto", "red").Valid && !new ShellColors.Finish("xinput", "#000000").Valid, "Reject malformed choices");
    store.Save(first, new());
    Check(store.Read(first) == new ShellColors.Finish() && folder.GetFiles().Length == 1 && store.Read(second) == blue, "Reset only the active unit");
    File.WriteAllText(folder.GetFiles().Single().FullName, "{");
    Check(store.Read(second) == new ShellColors.Finish(), "Broken settings revert to original");
    Console.WriteLine("Per-board shell storage, privacy, restart, reset and validation passed.");
}
finally
{
    foreach (var file in folder.GetFiles()) file.Delete();
    folder.Delete();
}
