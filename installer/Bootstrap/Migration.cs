using System.Diagnostics;
using System.Reflection;
using System.Xml.Linq;
using Microsoft.Win32;

namespace JridsInstaller;

internal static class Identity
{
#if MIGRATION_TEST
    internal const string Title = "Jrids Controller Hub Migration Test";
    internal const string PackageId = "ImJrid.ControllerHub.MigrationTest";
    internal const string LegacyId = "{09B115BC-3E52-4F08-912A-3913E258001F}_is1";
    internal const string Profile = "JridsControllerHubMigrationTest";
#else
    internal const string Title = "Jrids Controller Hub";
    internal const string PackageId = "ImJrid.ControllerHub";
    internal const string LegacyId = "{8F3C2A91-4B6E-4D1A-9C7F-2E5A8B0D1C44}_is1";
    internal const string Profile = "JridsControllerHub";
#endif
    internal const string Executable = "Jrids Controller Hub.exe";
    internal const string UninstallRoot = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\";
    internal static string Version => Assembly.GetExecutingAssembly().GetCustomAttribute<AssemblyInformationalVersionAttribute>()!
        .InformationalVersion.Split('+')[0];
}

internal sealed record LegacyInstall(RegistryHive Hive, RegistryView View, string Directory, string Uninstaller);

internal interface IMigrationSteps
{
    Task InstallAndVerify();
    Task RemoveLegacy();
    void RestoreShortcuts();
    void Launch();
}

internal static class MigrationOrder
{
    internal static async Task Run(IMigrationSteps steps, bool launch)
    {
        // Never remove the working legacy app until the replacement is verified.
        await steps.InstallAndVerify();
        try { await steps.RemoveLegacy(); }
        finally { steps.RestoreShortcuts(); }
        if (launch) steps.Launch();
    }
}

internal sealed class Migration : IMigrationSteps
{
    private readonly Action<string> _status;
    private readonly Action<string> _log;
    private readonly List<LegacyInstall> _legacy = FindLegacy();
    private readonly string _target = FindTarget();
    private readonly string _temporary = Path.Combine(Path.GetTempPath(), "JridsHubSetup-" + Guid.NewGuid().ToString("N"));
    private readonly Dictionary<string, byte[]> _shortcuts = new();
    internal bool Installed { get; private set; }
    internal string AppPath => Path.Combine(_target, "current", Identity.Executable);

    internal Migration(Action<string> status, Action<string> log) { _status = status; _log = log; }

    internal static string? ParseUninstaller(string? command)
    {
        if (string.IsNullOrWhiteSpace(command)) return null;
        command = command.Trim();
        if (command.StartsWith('"'))
        {
            var end = command.IndexOf('"', 1);
            return end > 1 ? command[1..end] : null;
        }
        var exe = command.IndexOf(".exe", StringComparison.OrdinalIgnoreCase);
        return exe >= 0 ? command[..(exe + 4)] : null;
    }

    internal static bool ValidLegacyPath(string directory, string uninstaller)
    {
        try
        {
            var root = Path.GetFullPath(directory).TrimEnd(Path.DirectorySeparatorChar);
            var file = Path.GetFullPath(uninstaller);
            return string.Equals(root, Path.GetDirectoryName(file), StringComparison.OrdinalIgnoreCase)
                && Path.GetFileName(file).StartsWith("unins", StringComparison.OrdinalIgnoreCase)
                && file.EndsWith(".exe", StringComparison.OrdinalIgnoreCase);
        }
        catch { return false; }
    }

    private static List<LegacyInstall> FindLegacy()
    {
        var installs = new List<LegacyInstall>();
        foreach (var hive in new[] { RegistryHive.CurrentUser, RegistryHive.LocalMachine })
        foreach (var view in new[] { RegistryView.Registry64, RegistryView.Registry32 })
        {
            using var baseKey = RegistryKey.OpenBaseKey(hive, view);
            using var key = baseKey.OpenSubKey(Identity.UninstallRoot + Identity.LegacyId);
            if (key == null) continue;
            var directory = key.GetValue("InstallLocation") as string;
            var executable = ParseUninstaller(key.GetValue("UninstallString") as string);
            if (key.GetValue("DisplayName") as string != Identity.Title || directory == null || executable == null
                || !ValidLegacyPath(directory, executable) || !File.Exists(executable))
                throw new InvalidOperationException("The previous installation has an invalid uninstall entry. Repair it or remove it through Windows Settings > Apps, then run Setup again.");
            if (!installs.Any(i => string.Equals(i.Uninstaller, executable, StringComparison.OrdinalIgnoreCase)))
                installs.Add(new(hive, view, Path.GetFullPath(directory).TrimEnd(Path.DirectorySeparatorChar), executable));
        }
        return installs;
    }

    private static string FindTarget()
    {
        using var key = Registry.CurrentUser.OpenSubKey(Identity.UninstallRoot + Identity.PackageId);
        var existing = key?.GetValue("InstallLocation") as string;
        if (!string.IsNullOrWhiteSpace(existing)) return Path.GetFullPath(existing);
        return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), Identity.PackageId);
    }

    internal static string? ReadVersion(string root)
    {
        var manifest = Path.Combine(root, "current", "sq.version");
        if (!File.Exists(manifest)) return null;
        var metadata = XDocument.Load(manifest).Root?.Elements().SingleOrDefault(e => e.Name.LocalName == "metadata");
        if (metadata?.Elements().SingleOrDefault(e => e.Name.LocalName == "id")?.Value != Identity.PackageId) return null;
        return metadata.Elements().SingleOrDefault(e => e.Name.LocalName == "version")?.Value;
    }

    public async Task InstallAndVerify()
    {
        if (_legacy.Any(i => string.Equals(i.Directory, _target.TrimEnd(Path.DirectorySeparatorChar), StringComparison.OrdinalIgnoreCase)))
            throw new InvalidOperationException("The new and old installation folders overlap. Remove the previous installation through Windows Settings > Apps, then run Setup again.");
        _status("Closing the hub and saving your settings…");
        await CloseApps(_legacy.Select(i => i.Directory).Append(_target));
        Directory.CreateDirectory(_temporary);
        var setup = Path.Combine(_temporary, "VelopackSetup.exe");
        await using (var source = Assembly.GetExecutingAssembly().GetManifestResourceStream("VelopackSetup.exe")!)
        await using (var output = File.Create(setup)) { await source.CopyToAsync(output); }

        _status("Installing Jrids Controller Hub…");
        // Avoid downgrading when an older compatibility installer is run again.
        var currentVersion = ReadVersion(_target);
        if (currentVersion == null || NumericVersion(currentVersion) <= NumericVersion(Identity.Version))
        {
            var start = new ProcessStartInfo(setup) { UseShellExecute = false, CreateNoWindow = true, WindowStyle = ProcessWindowStyle.Hidden };
            start.ArgumentList.Add("--silent");
            start.ArgumentList.Add("--installto");
            start.ArgumentList.Add(_target);
            start.ArgumentList.Add("--log");
            start.ArgumentList.Add(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), Identity.Profile, "velopack-install.log"));
            await RunProcess(start);
        }
        var installed = ReadVersion(_target);
        if (installed == null || NumericVersion(installed) < NumericVersion(Identity.Version)
            || !File.Exists(AppPath) || !File.Exists(Path.Combine(_target, "Update.exe")))
            throw new InvalidOperationException("The new installation did not pass verification. Your previous installation has been kept. Run Setup again.");
        Installed = true;
        _log("Verified Velopack installation " + installed);
        // Inno removes shortcuts by name. Preserve the new Velopack links across that
        // uninstall, including their AppUserModelID and shell metadata.
        foreach (var folder in new[] { Environment.SpecialFolder.DesktopDirectory, Environment.SpecialFolder.Programs })
        {
            var shortcut = Path.Combine(Environment.GetFolderPath(folder), Identity.Title + ".lnk");
            if (File.Exists(shortcut)) _shortcuts[shortcut] = File.ReadAllBytes(shortcut);
        }
    }

    internal static Version NumericVersion(string version) => Version.Parse(version.Split('-', '+')[0]);

    private async Task CloseApps(IEnumerable<string> roots)
    {
        var paths = roots.Select(r => Path.GetFullPath(r).TrimEnd(Path.DirectorySeparatorChar) + "\\").ToArray();
        foreach (var process in Process.GetProcessesByName(Path.GetFileNameWithoutExtension(Identity.Executable)))
        {
            using (process)
            {
                string? path;
                try { path = process.MainModule?.FileName; }
                catch { continue; }
                if (path == null || !paths.Any(p => path.StartsWith(p, StringComparison.OrdinalIgnoreCase))) continue;
                process.CloseMainWindow();
                using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(20));
                try { await process.WaitForExitAsync(timeout.Token); }
                catch (OperationCanceledException)
                { throw new InvalidOperationException("Close Jrids Controller Hub, LivePoll and DeepPoll, then run Setup again."); }
            }
        }
    }

    public async Task RemoveLegacy()
    {
        _status("Finishing the upgrade…");
        foreach (var old in _legacy)
        {
            var start = new ProcessStartInfo(old.Uninstaller)
            {
                UseShellExecute = true,
                Arguments = "/VERYSILENT /SUPPRESSMSGBOXES /NORESTART",
                WindowStyle = ProcessWindowStyle.Hidden
            };
            if (old.Hive == RegistryHive.LocalMachine) start.Verb = "runas";
            await RunProcess(start);
            using var hive = RegistryKey.OpenBaseKey(old.Hive, old.View);
            using var key = hive.OpenSubKey(Identity.UninstallRoot + Identity.LegacyId);
            if (key != null) throw new InvalidOperationException("Windows still lists the old installation. Remove the old version through Windows Settings > Apps.");
            _log("Removed previous Inno installation.");
        }
    }

    public void RestoreShortcuts()
    {
        foreach (var (path, bytes) in _shortcuts)
        {
            Directory.CreateDirectory(Path.GetDirectoryName(path)!);
            File.WriteAllBytes(path, bytes);
        }
    }

    public void Launch() => Process.Start(new ProcessStartInfo(AppPath) { UseShellExecute = true });

    private async Task RunProcess(ProcessStartInfo start)
    {
        using var process = Process.Start(start) ?? throw new InvalidOperationException("Windows could not start the installer.");
        await process.WaitForExitAsync();
        _log(Path.GetFileName(start.FileName) + " exited with " + process.ExitCode);
        if (process.ExitCode != 0) throw new InvalidOperationException("The installer returned an error. Close the hub and run Setup again.");
    }

    internal void Cleanup()
    {
        // Only remove the randomly allocated extraction directory owned by this run.
        if (Path.GetDirectoryName(_temporary) != Path.GetTempPath().TrimEnd(Path.DirectorySeparatorChar)) return;
        try { Directory.Delete(_temporary, true); } catch { }
    }
}
