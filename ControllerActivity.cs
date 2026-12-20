using Windows.Gaming.Input;

namespace JridsControllerHub;

internal static class ControllerActivity
{
    // WebView can report exactly the same generic XInput name for different boards.
    // Take one Windows snapshot on deliberate input. Never equate a Gamepad API
    // slot with a position in the USB inventory or pass button data to a site.
    internal static string? CurrentHardware()
    {
        try
        {
            var readings = new List<(string Hardware, bool Active, bool Wireless)>();
            foreach (var raw in RawGameController.RawGameControllers)
            {
                var pad = Gamepad.FromGameController(raw);
                var active = pad != null && IsActive(pad.GetCurrentReading());
                readings.Add(($"{raw.HardwareVendorId:x4}:{raw.HardwareProductId:x4}", active, raw.IsWireless));
            }
            return UniqueWiredInput(readings);
        }
        catch (Exception ex)
        {
            // Devices can disappear between enumeration and GetCurrentReading.
            // Keep the manual picker available if Windows can't identify the input.
            System.Diagnostics.Debug.WriteLine(ex);
            return null;
        }
    }

    internal static bool IsActive(GamepadReading value) =>
        value.Buttons != GamepadButtons.None || value.LeftTrigger > .5 || value.RightTrigger > .5 ||
        Math.Abs(value.LeftThumbstickX) > .5 || Math.Abs(value.LeftThumbstickY) > .5 ||
        Math.Abs(value.RightThumbstickX) > .5 || Math.Abs(value.RightThumbstickY) > .5;

    internal static string? UniqueWiredInput(IReadOnlyList<(string Hardware, bool Active, bool Wireless)> readings)
    {
        var active = readings.Where(r => r.Active).ToArray();
        if (active.Length != 1 || active[0].Wireless) return null;
        var hardware = active[0].Hardware;
        return readings.Count(r => r.Hardware == hardware) == 1 ? hardware : null;
    }
}
