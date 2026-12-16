param([Parameter(Mandatory)][string]$BuildDirectory, [Parameter(Mandatory)][string]$Python, [int]$Port = 18723, [switch]$MachineLegacy)
$ErrorActionPreference = 'Stop'
$build = (Resolve-Path -LiteralPath $BuildDirectory).Path
$profile = Join-Path $env:LOCALAPPDATA 'JridsControllerHubMigrationTest'
$installed = Join-Path $env:LOCALAPPDATA 'ImJrid.ControllerHub.MigrationTest'
$testKey = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\ImJrid.ControllerHub.MigrationTest'
$legacyHive = if ($MachineLegacy) { 'HKLM:' } else { 'HKCU:' }
$legacyKey = $legacyHive + '\Software\Microsoft\Windows\CurrentVersion\Uninstall\{09B115BC-3E52-4F08-912A-3913E258001F}_is1'
if ((Test-Path $testKey) -or (Test-Path $legacyKey) -or (Test-Path $profile) -or (Test-Path $installed)) {
    throw 'Migration test identity/profile already exists; archive test diagnostics and uninstall that test identity first.'
}
function Uninstall-Test {
    $resolved = (Resolve-Path -LiteralPath $installed).Path
    if ($resolved -ne (Join-Path $env:LOCALAPPDATA 'ImJrid.ControllerHub.MigrationTest')) { throw 'Unexpected test installation path.' }
    $p = Start-Process -FilePath (Join-Path $resolved Update.exe) -ArgumentList 'uninstall --silent' -WindowStyle Hidden -PassThru
    if (!$p.WaitForExit(60000) -or $p.ExitCode) { throw 'Test uninstall failed.' }
    $deadline = [DateTime]::UtcNow.AddSeconds(15)
    while ((Test-Path -LiteralPath $installed) -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 250 }
    if ((Test-Path -LiteralPath $installed) -or (Test-Path $testKey)) { throw 'Test uninstall did not finish.' }
}
$bridge = Join-Path $build 'bridge/JridsControllerHubSetup.exe'
# Clean installation exercises the same compatibility executable with no legacy app.
$fresh = Start-Process -FilePath $bridge -ArgumentList '--silent --no-launch' -WindowStyle Hidden -PassThru
if (!$fresh.WaitForExit(60000) -or $fresh.ExitCode) { throw 'Clean bridge installation failed.' }
if (!(Test-Path (Join-Path $installed 'current/Jrids Controller Hub.exe'))) { throw 'Clean app missing.' }
Uninstall-Test
Write-Output 'PASS: clean install through the production compatibility entry point, then uninstall.'
New-Item -ItemType Directory -Path $profile -Force | Out-Null
'{}' | Set-Content -LiteralPath (Join-Path $profile 'migration-test.json')
$web = Join-Path $build 'web'
New-Item -ItemType Directory -Path $web | Out-Null
Copy-Item -LiteralPath $bridge -Destination $web
@{ tag_name = 'v1.0.23-test.1'; html_url = 'https://github.com/ImJrid/jrids-controller-hub/releases'; assets = @(
    @{ name = 'JridsControllerHubSetup.exe'; browser_download_url = "http://127.0.0.1:$Port/JridsControllerHubSetup.exe" }
) } | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath (Join-Path $web 'release.json') -Encoding utf8
$server = Start-Process -FilePath $Python -ArgumentList ('-m http.server {0} --bind 127.0.0.1 --directory "{1}"' -f $Port, $web) -WindowStyle Hidden -PassThru -RedirectStandardError (Join-Path $build 'http.log') -RedirectStandardOutput (Join-Path $build 'http-output.log')
try {
    $ready = $false
    for ($i = 0; $i -lt 30; $i++) {
        try { Invoke-RestMethod "http://127.0.0.1:$Port/release.json" | Out-Null; $ready = $true; break } catch { Start-Sleep -Milliseconds 200 }
    }
    if (!$ready) { throw 'Fixture update server did not start.' }
    $oldInstall = Join-Path $build 'legacy-install'
    $scope = if ($MachineLegacy) { '/ALLUSERS' } else { '/CURRENTUSER' }
    $legacy = Start-Process -FilePath (Join-Path $build 'legacy-setup/JridsControllerHubSetup.exe') `
        -ArgumentList ('/VERYSILENT /SUPPRESSMSGBOXES /NORESTART {0} /TASKS=desktopicon /DIR="{1}"' -f $scope, $oldInstall) -WindowStyle Hidden -PassThru
    if (!$legacy.WaitForExit(60000) -or $legacy.ExitCode) { throw 'Legacy fixture setup failed.' }
    $deadline = [DateTime]::UtcNow.AddSeconds(120)
    $result = $null
    while ([DateTime]::UtcNow -lt $deadline) {
        try { $result = Get-Content (Join-Path $profile 'smoke-result.json') -Raw -ErrorAction Stop | ConvertFrom-Json } catch { $result = $null }
        if ($result -and !$result.pending) { break }
        Start-Sleep -Milliseconds 500
    }
    if (!$result.ok) { throw "Migration/update failed: $($result | ConvertTo-Json -Depth 4 -Compress)" }
    $firstRun = Get-Content (Join-Path $profile 'migration-first-run.json') -Raw | ConvertFrom-Json
    if (!$firstRun.ok) { throw 'Legacy preferences were not verified before the next update.' }
    if ((Test-Path $legacyKey) -or (Test-Path (Join-Path $oldInstall 'Jrids Controller Hub.exe'))) { throw 'Legacy installation was not removed.' }
    $shell = New-Object -ComObject WScript.Shell
    foreach ($folder in @([Environment]::GetFolderPath('DesktopDirectory'), [Environment]::GetFolderPath('Programs'))) {
        $shortcut = $shell.CreateShortcut((Join-Path $folder 'Jrids Controller Hub Migration Test.lnk'))
        if ($shortcut.TargetPath -ne (Join-Path $installed 'current/Jrids Controller Hub.exe')) { throw 'Migrated shortcut has wrong target.' }
    }
    Copy-Item (Join-Path $profile 'smoke-result.json') (Join-Path $build 'migration-result.json')
    Write-Output 'PASS: 1.0.22 real Update button downloads compatible installer, migrates settings, removes Inno, restores shortcuts, launches Velopack, then updates again with settings preserved.'
    Uninstall-Test
    Write-Output 'PASS: migrated installation uninstalls cleanly.'
}
finally { if (!$server.HasExited) { Stop-Process -Id $server.Id } }
