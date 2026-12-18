param(
    [string]$OutputRoot = (Join-Path $PSScriptRoot ('../../board-preview-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))),
    [string]$Vpk = (Join-Path $PSScriptRoot '../../velopack-tools/vpk.exe'),
    [ValidatePattern('^\d+\.\d+\.\d+-[a-z]+\.\d+$')]
    [string]$Version = '1.0.25-board.1'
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
    dotnet publish JridsControllerHub.csproj -c Release -p:BoardPreview=true -p:DesignPreview=false -p:VelopackTest=true -p:MigrationTest=false "-p:Version=$Version" -o $publish -v quiet
    if ($LASTEXITCODE) { throw 'Windows publish failed.' }
    & $Vpk pack --packId ImJrid.ControllerHub.BoardPreview --packVersion $Version --packDir $publish `
        --packTitle 'Jrids Controller Hub Board Preview' --packAuthors Jrids --mainExe 'Jrids Controller Hub.exe' `
        --icon assets/jrids.ico --framework webview2 --channel win-board --runtime win-x64 `
        --outputDir $assets --delta None --yes --skip-updates --legacyConsole
    if ($LASTEXITCODE) { throw 'Board preview packaging failed.' }
    $setup = Join-Path $OutputRoot 'JridsControllerHubBoardPreviewSetup.exe'
    Copy-Item -LiteralPath (Join-Path $assets 'ImJrid.ControllerHub.BoardPreview-win-board-Setup.exe') -Destination $setup
    Get-FileHash -Algorithm SHA256 -LiteralPath $setup
}
finally { Pop-Location }
