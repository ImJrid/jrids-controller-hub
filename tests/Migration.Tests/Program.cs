using JridsInstaller;

static void Check(bool ok, string message) { if (!ok) throw new Exception(message); }
Check(Migration.ParseUninstaller("\"C:\\Old Hub\\unins000.exe\" /SILENT") == @"C:\Old Hub\unins000.exe", "quoted uninstall command");
Check(Migration.ParseUninstaller(@"C:\Old Hub\unins000.exe /SILENT") == @"C:\Old Hub\unins000.exe", "unquoted uninstall command");
Check(Migration.ParseUninstaller("\"broken") == null, "malformed command rejected");
Check(Migration.ValidLegacyPath(@"C:\Old Hub\", @"C:\Old Hub\unins000.exe"), "valid legacy uninstaller");
Check(!Migration.ValidLegacyPath(@"C:\Old Hub", @"C:\Other\unins000.exe"), "unrelated uninstaller rejected");
Check(!Migration.ValidLegacyPath(@"C:\Old Hub", @"C:\Old Hub\anything.exe"), "unexpected executable rejected");
Check(!Migration.ValidLegacyPath(@"C:\Old Hub", @"C:\Old Hub\..\unins000.exe"), "path escape rejected");
Check(Migration.NumericVersion("1.0.24-test.1") > Migration.NumericVersion("1.0.23"), "newer installation preserved");
var success = new Steps();
await MigrationOrder.Run(success, true);
Check(string.Join(',', success.Calls) == "install-verify,remove-old,shortcuts,launch", "migration order");
var installFailure = new Steps { FailInstall = true };
try { await MigrationOrder.Run(installFailure, true); } catch (InvalidOperationException) { }
Check(string.Join(',', installFailure.Calls) == "install-verify", "failed install must retain old version");
var uninstallFailure = new Steps { FailUninstall = true };
try { await MigrationOrder.Run(uninstallFailure, true); } catch (InvalidOperationException) { }
Check(string.Join(',', uninstallFailure.Calls) == "install-verify,remove-old,shortcuts", "failed legacy cleanup still restores new shortcuts");
var noLaunch = new Steps();
await MigrationOrder.Run(noLaunch, false);
Check(!noLaunch.Calls.Contains("launch"), "no-launch honored");
Console.WriteLine("Migration parsing, path validation, version protection, ordering, failure recovery and launch tests passed.");

sealed class Steps : IMigrationSteps
{
    internal readonly List<string> Calls = new();
    internal bool FailInstall, FailUninstall;
    public Task InstallAndVerify() { Calls.Add("install-verify"); if (FailInstall) throw new InvalidOperationException(); return Task.CompletedTask; }
    public Task RemoveLegacy() { Calls.Add("remove-old"); if (FailUninstall) throw new InvalidOperationException(); return Task.CompletedTask; }
    public void RestoreShortcuts() => Calls.Add("shortcuts");
    public void Launch() => Calls.Add("launch");
}
