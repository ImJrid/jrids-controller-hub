param(
    [string]$OutputRoot = (Join-Path $PSScriptRoot ('../../design-preview-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))),
    [string]$Vpk = (Join-Path $PSScriptRoot '../../velopack-tools/vpk.exe')
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$OutputRoot = [IO.Path]::GetFullPath($OutputRoot)
if (Test-Path -LiteralPath $OutputRoot) { throw 'Use a fresh output directory.' }
if (!(Test-Path -LiteralPath $Vpk)) { throw 'The pinned vpk 1.2.161 tool is required.' }
New-Item -ItemType Directory -Path $OutputRoot | Out-Null
Push-Location $repo
try {
    $publish = Join-Path $OutputRoot 'app'
    $assets = Join-Path $OutputRoot 'assets'
    $version = '1.0.26-design.1'
    dotnet publish JridsControllerHub.csproj -c Release -p:DesignPreview=true -p:BoardPreview=false -p:VelopackTest=true -p:MigrationTest=false "-p:Version=$version" -o $publish -v quiet
    if ($LASTEXITCODE) { throw 'Windows publish failed.' }
    & $Vpk pack --packId ImJrid.ControllerHub.DesignPreview --packVersion $version --packDir $publish `
        --packTitle 'Jrids Controller Hub Preview' --packAuthors Jrids --mainExe 'Jrids Controller Hub.exe' `
        --icon assets/jrids.ico --framework webview2 --channel win-design --runtime win-x64 `
        --outputDir $assets --delta None --yes --skip-updates --legacyConsole
    if ($LASTEXITCODE) { throw 'Preview packaging failed.' }
    $setup = Join-Path $OutputRoot 'JridsControllerHubDesignPreviewSetup.exe'
    Copy-Item -LiteralPath (Join-Path $assets 'ImJrid.ControllerHub.DesignPreview-win-design-Setup.exe') -Destination $setup
    Get-FileHash -Algorithm SHA256 -LiteralPath $setup
}
finally { Pop-Location }
