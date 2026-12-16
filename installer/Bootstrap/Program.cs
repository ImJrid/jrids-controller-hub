namespace JridsInstaller;

internal static class Program
{
    [STAThread]
    private static void Main(string[] args)
    {
        ApplicationConfiguration.Initialize();
        using var mutex = new Mutex(true, @"Local\" + Identity.PackageId + ".Setup", out var first);
        if (!first)
        {
            MessageBox.Show("Another hub installation is running. Wait for it to finish, then try again.", Identity.Title);
            Environment.ExitCode = 1;
            return;
        }
        var silent = args.Any(a => a.Equals("/VERYSILENT", StringComparison.OrdinalIgnoreCase)
            || a.Equals("/SILENT", StringComparison.OrdinalIgnoreCase) || a == "--silent");
        Application.Run(new SetupForm(silent, !args.Contains("--no-launch")));
    }
}

internal sealed class SetupForm : Form
{
    private readonly Label _status = new() { AutoSize = false, Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter };

    internal SetupForm(bool silent, bool launch)
    {
        Text = Identity.Title + " Setup";
        Size = new(480, 160);
        StartPosition = FormStartPosition.CenterScreen;
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = MinimizeBox = false;
        ControlBox = false;
        BackColor = Color.FromArgb(11, 12, 14);
        ForeColor = Color.White;
        Font = new("Segoe UI", 11);
        Controls.Add(_status);
        Controls.Add(new ProgressBar { Dock = DockStyle.Bottom, Height = 7, Style = ProgressBarStyle.Marquee });
        if (silent) { Opacity = 0; ShowInTaskbar = false; }
        Load += async (_, _) =>
        {
            Migration? migration = null;
            var profile = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), Identity.Profile);
            Directory.CreateDirectory(profile);
            void Log(string message) => File.AppendAllText(Path.Combine(profile, "install.log"), DateTimeOffset.Now + " " + message + Environment.NewLine);
            try
            {
                Log("Starting compatibility installer " + Identity.Version);
                migration = new Migration(message => _status.Text = message, Log);
                await MigrationOrder.Run(migration, launch);
                Log("Installation completed.");
                Environment.ExitCode = 0;
            }
            catch (Exception ex)
            {
                Log(ex.ToString());
                var detail = migration?.Installed == true
                    ? "The new hub is installed, but the previous installation could not be fully removed. Remove the old version through Windows Settings > Apps. Your settings are preserved.\n\n"
                    : "Setup could not finish. Your previous hub has been kept.\n\n";
                MessageBox.Show(detail + ex.Message, Identity.Title, MessageBoxButtons.OK, MessageBoxIcon.Warning);
                Environment.ExitCode = 1;
            }
            finally { migration?.Cleanup(); Close(); }
        };
    }
}
