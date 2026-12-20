param(
    [string]$OutputRoot = (Join-Path $PSScriptRoot '../dist-velopack'),
    [string]$Vpk = (Join-Path $PSScriptRoot '../../velopack-tools/vpk.exe')
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$OutputRoot = [IO.Path]::GetFullPath($OutputRoot)
if (Test-Path -LiteralPath $OutputRoot) { throw 'Use a new output directory; release artifacts must not be mixed.' }
New-Item -ItemType Directory -Path $OutputRoot | Out-Null
if (!(Test-Path -LiteralPath $Vpk)) {
    dotnet tool install vpk --version 1.2.161 --tool-path (Split-Path $Vpk -Parent)
    if ($LASTEXITCODE) { throw 'Velopack tool installation failed.' }
}
Push-Location $repo
try {
    [xml]$project = Get-Content JridsControllerHub.csproj -Raw
    $version = @($project.Project.PropertyGroup.Version | Where-Object { $_ })[0]
    $publish = Join-Path $OutputRoot 'app'
    $feed = Join-Path $OutputRoot 'assets'
    dotnet publish JridsControllerHub.csproj -c Release -p:ShellPreview=false -p:BoardPreview=false -p:DesignPreview=false -p:VelopackTest=false -p:MigrationTest=false -o $publish -v quiet
    if ($LASTEXITCODE) { throw 'Windows publish failed.' }
    & $Vpk pack --packId ImJrid.ControllerHub --packVersion $version --packDir $publish `
        --packTitle 'Jrids Controller Hub' --packAuthors Jrids --mainExe 'Jrids Controller Hub.exe' `
        --icon assets/jrids.ico --framework webview2 --channel win --runtime win-x64 `
        --outputDir $feed --delta None --yes --skip-updates --legacyConsole
    if ($LASTEXITCODE) { throw 'Velopack packaging failed.' }
    $nativeSetup = Join-Path $feed 'ImJrid.ControllerHub-win-Setup.exe'
    $bootstrap = Join-Path $OutputRoot 'bootstrap'
    dotnet publish installer/Bootstrap/Bootstrap.csproj -c Release "-p:Version=$version" "-p:VelopackSetup=$nativeSetup" -o $bootstrap -v quiet
    if ($LASTEXITCODE) { throw 'Compatibility installer compilation failed.' }
    Copy-Item -LiteralPath (Join-Path $bootstrap 'JridsControllerHubSetup.exe') -Destination $feed
    # Every future release must retain this asset name: old clients download it directly.
    $portable = Get-ChildItem -LiteralPath $feed -Filter '*Portable.zip' | Select-Object -First 1
    if (!$portable) { throw 'Portable package missing.' }
    Move-Item -LiteralPath $portable.FullName -Destination (Join-Path $feed "JridsControllerHub-$version-portable.zip")
    # Only publish the compatible installer. Direct native setup would bypass Inno migration.
    Remove-Item -LiteralPath $nativeSetup
    # vpk's upload inventory references the native setup and original portable name;
    # GitHubSource needs releases.win.json instead, so do not ship that stale inventory.
    Remove-Item -LiteralPath (Join-Path $feed 'assets.win.json')
    & (Join-Path $repo 'tests/Test-ReleaseAssets.ps1') -AssetDirectory $feed -Version $version
    Write-Output "Release assets: $feed"
}
finally { Pop-Location }
