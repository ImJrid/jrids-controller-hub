param([Parameter(Mandatory)][string]$BuildDirectory)
$ErrorActionPreference = 'Stop'
$build = (Resolve-Path -LiteralPath $BuildDirectory).Path
$install = Join-Path $build 'smoke-install'
$profile = Join-Path $env:LOCALAPPDATA 'JridsControllerHubTestSmoke'
$resultPath = Join-Path $profile 'smoke-result.json'
$testKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ImJrid.ControllerHub.Test'
$stableSuffix = 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{8F3C2A91-4B6E-4D1A-9C7F-2E5A8B0D1C44}_is1'
function Get-StableInstallState {
    @('HKCU:\', 'HKLM:\') | ForEach-Object {
        $entry = Get-ItemProperty -LiteralPath ($_ + $stableSuffix) -ErrorAction SilentlyContinue
        if ($entry) {
            $exe = Join-Path $entry.InstallLocation 'Jrids Controller Hub.exe'
            [PSCustomObject]@{ Registry = $entry.PSPath; Version = $entry.DisplayVersion; Location = $entry.InstallLocation;
                Hash = if (Test-Path -LiteralPath $exe) { (Get-FileHash -LiteralPath $exe).Hash } else { '' } }
        }
    } | ConvertTo-Json -Compress
}
if (Test-Path -LiteralPath $install) { throw 'Smoke installation already exists. Use a fresh build directory.' }
if (Test-Path -LiteralPath $testKey) { throw 'Test edition is already installed. Uninstall it before running this automated clean-install test.' }
if (Test-Path -LiteralPath $resultPath) { throw 'An old smoke result exists. Archive it before this test.' }
$before = Get-StableInstallState
$setup = Join-Path $build 'JridsControllerHubTestSetup.exe'
$setupLog = Join-Path $build 'smoke-setup.log'
$setupArguments = '--silent --installto "{0}" --log "{1}"' -f $install, $setupLog
$process = Start-Process -FilePath $setup -ArgumentList $setupArguments -WindowStyle Hidden -PassThru
if (!$process.WaitForExit(60000)) { throw 'Installer did not finish within 60 seconds.' }
if ($process.ExitCode -ne 0) { throw "Installer failed with exit code $($process.ExitCode). See $setupLog" }

# Silent setup installs without launching. Launch the actual installed executable.
$app = Join-Path $install 'current/Jrids Controller Hub.exe'
Start-Process -FilePath $app -ArgumentList '--test-update-smoke' -WindowStyle Hidden | Out-Null
# The hidden test app presses the real Update button,
# exits normally, and its updated version checks the persisted WebView settings.
$deadline = [DateTime]::UtcNow.AddSeconds(120)
$result = $null
while ([DateTime]::UtcNow -lt $deadline) {
    if (Test-Path -LiteralPath $resultPath) {
        try { $result = Get-Content -LiteralPath $resultPath -Raw | ConvertFrom-Json } catch { $result = $null }
        if ($result -and !$result.pending) { break }
    }
    Start-Sleep -Milliseconds 500
}
if (!$result -or !$result.ok) { throw "Update/restart/settings test failed: $($result | ConvertTo-Json -Depth 5 -Compress)" }
Copy-Item -LiteralPath $resultPath -Destination (Join-Path $build 'smoke-result.json')
$entry = Get-ItemProperty -LiteralPath $testKey
# Windows Apps intentionally displays only the numeric portion. The app and package
# manifest above must both report the full prerelease version, including test.2.
if ($entry.DisplayVersion -ne '1.0.23') { throw 'Incorrect Windows Apps version.' }
if ($entry.DisplayName -ne 'Jrids Controller Hub Test') { throw 'Incorrect test app name.' }
if ((Get-StableInstallState) -ne $before) { throw 'Production registration or executable changed.' }
Write-Output 'PASS: clean install, real Update button, automatic restart, theme/background storage, installed version, current-feed check, production isolation.'

# Only uninstall the exact temporary test installation created above.
$resolvedInstall = (Resolve-Path -LiteralPath $install).Path
if ($resolvedInstall -ne (Join-Path $build 'smoke-install')) { throw 'Unexpected test install path.' }
if (!$resolvedInstall.StartsWith($build + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Test install escaped the build directory.' }
$updater = Join-Path $resolvedInstall 'Update.exe'
$uninstall = Start-Process -FilePath $updater -ArgumentList 'uninstall --silent' -WindowStyle Hidden -PassThru
if (!$uninstall.WaitForExit(60000) -or $uninstall.ExitCode -ne 0) { throw 'Test uninstall failed.' }
# Update.exe schedules its own directory removal after exiting. Do not race that
# cleanup with a repeat installation into the same path.
$cleanupDeadline = [DateTime]::UtcNow.AddSeconds(15)
while ((Test-Path -LiteralPath $install) -and [DateTime]::UtcNow -lt $cleanupDeadline) {
    Start-Sleep -Milliseconds 250
}
if (Test-Path -LiteralPath $install) { throw 'Test install directory remains after delayed uninstall cleanup.' }
if (Test-Path -LiteralPath (Join-Path $install 'current/Jrids Controller Hub.exe')) { throw 'Test executable remains after uninstall.' }
if (Test-Path -LiteralPath $testKey) { throw 'Test registration remains after uninstall.' }
if (!(Test-Path -LiteralPath (Join-Path $profile 'WebView2'))) { throw 'Uninstall removed saved settings.' }
if ((Get-StableInstallState) -ne $before) { throw 'Production installation changed during test uninstall.' }
Write-Output 'PASS: uninstall removes the test app, retains its settings, leaves production installation unchanged.'
