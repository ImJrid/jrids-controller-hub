param(
    [Parameter(Mandatory)][string]$BuildDirectory,
    [Parameter(Mandatory, ParameterSetName='Board')][ValidateSet('Marius', 'Suiovoi', 'Hyperstrike')][string]$ExpectedBoard,
    [Parameter(Mandatory, ParameterSetName='Cluck')][switch]$CluckHub,
    [Parameter(Mandatory, ParameterSetName='Drivers')][switch]$SuiovoiDrivers,
    [Parameter(ParameterSetName='Drivers')][switch]$ShellPreview,
    [Parameter(ParameterSetName='Cluck')][switch]$DesignPreview
)
$ErrorActionPreference = 'Stop'
$build = (Resolve-Path -LiteralPath $BuildDirectory).Path
$install = Join-Path $build 'smoke-install'
$profile = Join-Path $env:LOCALAPPDATA 'JridsControllerHubBoardPreviewSmoke'
if ($CluckHub) { $profile = Join-Path $env:LOCALAPPDATA 'JridsControllerHubCluckSmoke' }
if ($SuiovoiDrivers) { $profile = Join-Path $env:LOCALAPPDATA 'JridsControllerHubSuiSmoke' }
$packageId = 'ImJrid.ControllerHub.BoardPreview'
$channel = 'win-board'
$title = 'Jrids Controller Hub Board Preview'
$setupName = 'JridsControllerHubBoardPreviewSetup.exe'
$version = if ($CluckHub) { '1.0.26-cluck.1' } else { '1.0.29-board.1' }
if ($DesignPreview) {
    $profile = Join-Path $env:LOCALAPPDATA 'JridsControllerHubDesignPreviewSmoke'
    $packageId = 'ImJrid.ControllerHub.DesignPreview'
    $channel = 'win-design'
    $title = 'Jrids Controller Hub Preview'
    $setupName = 'JridsControllerHubDesignPreviewSetup.exe'
    $version = '1.0.26-design.2'
}
if ($ShellPreview) {
    $profile = Join-Path $env:LOCALAPPDATA 'JridsControllerHubShellSmoke'
    $packageId = 'ImJrid.ControllerHub.ShellPreview'
    $channel = 'win-shell'
    $title = 'Jrids Controller Hub Shell Preview'
    $setupName = 'JridsControllerHubShellPreviewSetup.exe'
    $version = '1.0.29-shell.2'
}
$resultPath = Join-Path $profile 'smoke-result.json'
$testKey = Join-Path 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall' $packageId
function Get-StableInstallState {
    @('HKCU:\', 'HKLM:\') | ForEach-Object {
        foreach ($name in @('ImJrid.ControllerHub', '{8F3C2A91-4B6E-4D1A-9C7F-2E5A8B0D1C44}_is1')) {
            $entry = Get-ItemProperty -LiteralPath ($_ + 'Software\Microsoft\Windows\CurrentVersion\Uninstall\' + $name) -ErrorAction SilentlyContinue
            if ($entry) {
                $exe = Join-Path $entry.InstallLocation 'Jrids Controller Hub.exe'
                $current = Join-Path $entry.InstallLocation 'current/Jrids Controller Hub.exe'
                if (Test-Path -LiteralPath $current) { $exe = $current }
                [PSCustomObject]@{ Registry = $entry.PSPath; Version = $entry.DisplayVersion; Location = $entry.InstallLocation;
                    Hash = if (Test-Path -LiteralPath $exe) { (Get-FileHash -LiteralPath $exe).Hash } else { '' } }
            }
        }
    } | ConvertTo-Json -Compress
}
if (Test-Path -LiteralPath $install) { throw 'Use a fresh smoke installation directory.' }
if (Test-Path -LiteralPath $testKey) { throw 'Preview is already installed. Do not replace a user installation with this test.' }
if ($ExpectedBoard -and (Test-Path -LiteralPath $resultPath)) { throw 'Archive the previous smoke result before another run.' }
$asset = (Get-Content -LiteralPath (Join-Path $build "assets/releases.$channel.json") -Raw | ConvertFrom-Json).Assets
if (@($asset).Count -ne 1 -or $asset.PackageId -ne $packageId -or $asset.Version -ne $version) { throw 'Wrong package identity.' }
if ([IO.Path]::GetFileName($asset.FileName) -ne $asset.FileName) { throw 'Invalid package filename.' }
$package = Join-Path $build ('assets/' + $asset.FileName)
if ((Get-FileHash -LiteralPath $package -Algorithm SHA256).Hash -ne $asset.SHA256 -or (Get-Item -LiteralPath $package).Length -ne $asset.Size) { throw 'Package checksum mismatch.' }
$before = Get-StableInstallState
$application = $null
try {
    $setup = Join-Path $build $setupName
    $arguments = '--silent --installto "{0}" --log "{1}"' -f $install, (Join-Path $build 'smoke-setup.log')
    $process = Start-Process -FilePath $setup -ArgumentList $arguments -WindowStyle Hidden -PassThru
    if (!$process.WaitForExit(30000) -or $process.ExitCode) { throw 'Preview installer failed or timed out.' }
    if ($ShellPreview) {
        $portable = Join-Path $build 'portable-check'
        if (!(Test-Path -LiteralPath $portable)) {
            [IO.Compression.ZipFile]::ExtractToDirectory((Join-Path $build "assets/$packageId-$channel-Portable.zip"), $portable)
        }
        foreach ($step in @('save', 'verify')) {
            $directory = if ($step -eq 'save') { $portable } else { $install }
            $startedAt = [DateTime]::UtcNow
            $application = Start-Process -FilePath (Join-Path $directory 'current/Jrids Controller Hub.exe') -ArgumentList "--test-shell-$step" -WindowStyle Hidden -PassThru
            if (!$application.WaitForExit(45000)) { throw "Shell $step timed out." }
            if ((Get-Item -LiteralPath $resultPath).LastWriteTimeUtc -lt $startedAt) { throw 'No fresh shell test result.' }
            $result = Get-Content -LiteralPath $resultPath -Raw | ConvertFrom-Json
            Copy-Item -LiteralPath $resultPath -Destination (Join-Path $build "shell-$step.json")
            if ($step -eq 'save') { $shellBoard = $result.board }
            if (!$result.ok -or $result.version -ne $version -or $result.board -notin @('Hyperstrike','Suiovoi','Marius') -or
                $result.board -ne $shellBoard -or
                ($step -eq 'save' -and !$result.saved) -or ($step -eq 'verify' -and !$result.restoredAndReset)) {
                throw "Shell $step failed: $($result | ConvertTo-Json -Depth 5 -Compress)"
            }
            Write-Output "PASS: physical $($result.board) shell $step with $version."
        }
    }
    $mode = if ($CluckHub) { '--test-cluck-hub' } elseif ($SuiovoiDrivers) { '--test-suiovoi' } else { '--test-board-smoke' }
    $startedAt = [DateTime]::UtcNow
    $application = Start-Process -FilePath (Join-Path $install 'current/Jrids Controller Hub.exe') -ArgumentList $mode -WindowStyle Hidden -PassThru
    if (!$application.WaitForExit(45000)) { throw 'Installed application did not complete its board test.' }
    if ((Get-Item -LiteralPath $resultPath).LastWriteTimeUtc -lt $startedAt) { throw 'No fresh test result.' }
    $result = Get-Content -LiteralPath $resultPath -Raw | ConvertFrom-Json
    Copy-Item -LiteralPath $resultPath -Destination (Join-Path $build 'smoke-result.json')
    if ($CluckHub) {
        if (!$result.ok -or $result.version -ne $version -or $result.state.url -ne 'https://gs.evua.cc/#/connect' -or $result.title -ne 'CLUCK HUB CONFIG') {
            throw "Cluck Hub test failed: $($result | ConvertTo-Json -Depth 5 -Compress)"
        }
        Write-Output "PASS: installed Cluck Hub tile opened the correct connection screen. WebHID available: $($result.state.hid)"
    } elseif ($SuiovoiDrivers) {
        if (!$result.ok -or $result.version -ne $version -or ($result.drivers -join ',') -ne 'Stable,Test') {
            throw "Suiovoi driver test failed: $($result | ConvertTo-Json -Depth 5 -Compress)"
        }
        Write-Output 'PASS: both official Suiovoi drivers loaded with USB tools in the installed preview.'
    } elseif (!$result.ok -or $result.state.board -ne "Board: $ExpectedBoard" -or $result.state.setup -ne $ExpectedBoard) {
        throw "Physical board did not reach the packaged dashboard: $($result | ConvertTo-Json -Depth 5 -Compress)"
    }
    $entry = Get-ItemProperty -LiteralPath $testKey
    if ($entry.DisplayName -ne $title -or $entry.DisplayVersion -ne $version.Split('-')[0]) { throw 'Wrong preview registration.' }
    if ((Get-StableInstallState) -ne $before) { throw 'Production installation changed.' }
    Write-Output 'PASS: package checksum, isolated installer and installed preview version.'
    if ($ExpectedBoard) { Write-Output "PASS: physical $ExpectedBoard identity reached the dashboard and setup shortcut." }
}
finally {
    if ($application -and !$application.HasExited) { Stop-Process -Id $application.Id }
    # Uninstall only the exact disposable installation inside this build folder.
    if (Test-Path -LiteralPath (Join-Path $install 'Update.exe')) {
        $resolved = (Resolve-Path -LiteralPath $install).Path
        if ($resolved -ne (Join-Path $build 'smoke-install') -or !$resolved.StartsWith($build + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Unexpected cleanup path.' }
        $uninstall = Start-Process -FilePath (Join-Path $resolved 'Update.exe') -ArgumentList 'uninstall --silent' -WindowStyle Hidden -PassThru
        if (!$uninstall.WaitForExit(30000) -or $uninstall.ExitCode) { throw 'Preview uninstall failed.' }
        $deadline = [DateTime]::UtcNow.AddSeconds(15)
        while ((Test-Path -LiteralPath $install) -and [DateTime]::UtcNow -lt $deadline) { Start-Sleep -Milliseconds 250 }
        if ((Test-Path -LiteralPath $install) -or (Test-Path -LiteralPath $testKey)) { throw 'Preview uninstall did not finish cleanup.' }
    }
    if ((Get-StableInstallState) -ne $before) { throw 'Production installation changed during uninstall.' }
}
Write-Output 'PASS: preview uninstalled and the existing Hub installation was preserved.'
