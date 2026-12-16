param(
    [string]$OutputRoot = (Join-Path $PSScriptRoot ('../../velopack-test-' + (Get-Date -Format 'yyyyMMdd-HHmmss'))),
    [string]$Vpk = (Join-Path $PSScriptRoot '../../velopack-tools/vpk.exe'),
    [switch]$MigrationTest
)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$packageId = if ($MigrationTest) { 'ImJrid.ControllerHub.MigrationTest' } else { 'ImJrid.ControllerHub.Test' }
$title = if ($MigrationTest) { 'Jrids Controller Hub Migration Test' } else { 'Jrids Controller Hub Test' }
$OutputRoot = [IO.Path]::GetFullPath($OutputRoot)
if (Test-Path -LiteralPath $OutputRoot) { throw 'Use a new output directory to avoid mixing test packages.' }
New-Item -ItemType Directory -Path $OutputRoot | Out-Null
if (!(Test-Path -LiteralPath $Vpk)) {
    dotnet tool install vpk --version 1.2.161 --tool-path (Split-Path $Vpk -Parent)
    if ($LASTEXITCODE) { throw 'Could not install the pinned packaging tool.' }
}

Push-Location $repo
try {
    dotnet restore JridsControllerHub.csproj -p:VelopackTest=true
    if ($LASTEXITCODE) { throw 'Restore failed.' }
    # Package the update first, then bundle that private feed in the first installer.
    # No uploads, GitHub publishing, stable version bumps or production feed changes.
    foreach ($iteration in @(2, 1)) {
        $version = "1.0.23-test.$iteration"
        $publish = Join-Path $OutputRoot "publish-$iteration"
        $feed = Join-Path $OutputRoot "feed-$iteration"
        dotnet publish JridsControllerHub.csproj -c Release -p:VelopackTest=true "-p:MigrationTest=$MigrationTest" "-p:Version=$version" -o $publish --no-restore -v quiet
        if ($LASTEXITCODE) { throw "Publishing $version failed." }
        if ($iteration -eq 1) {
            $bundled = Join-Path $publish 'test-feed'
            New-Item -ItemType Directory -Path $bundled | Out-Null
            Copy-Item -LiteralPath (Join-Path $OutputRoot 'feed-2/releases.win-preview.json') -Destination $bundled
            Get-ChildItem -LiteralPath (Join-Path $OutputRoot 'feed-2') -Filter '*-full.nupkg' | ForEach-Object {
                Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $bundled ($_.BaseName + '.payload'))
            }
        }
        & $Vpk pack --packId $packageId --packVersion $version --packDir $publish `
            --packTitle $title --packAuthors Jrids --mainExe 'Jrids Controller Hub.exe' `
            --icon assets/jrids.ico --framework webview2 --channel win-preview --runtime win-x64 `
            --outputDir $feed --delta None --noPortable --yes --skip-updates --legacyConsole
        if ($LASTEXITCODE) { throw "Packaging $version failed." }
        if ($iteration -eq 1) {
            $packages = @(Get-ChildItem -LiteralPath $feed -Filter '*-full.nupkg')
            if ($packages.Count -ne 1) { throw 'Expected exactly one test package.' }
            $package = $packages[0]
            $archive = [IO.Compression.ZipFile]::OpenRead($package.FullName)
            try {
                if (!($archive.Entries | Where-Object { $_.FullName -like '*/test-feed/*.payload' })) {
                    throw 'The installer is missing its bundled update payload.'
                }
                if (!($archive.Entries | Where-Object { $_.FullName -like '*/test-feed/releases.win-preview.json' })) {
                    throw 'The installer is missing its private update manifest.'
                }
            }
            finally { $archive.Dispose() }
        }
    }
    $setup = Join-Path $OutputRoot 'JridsControllerHubTestSetup.exe'
    Copy-Item -LiteralPath (Join-Path $OutputRoot "feed-1/$packageId-win-preview-Setup.exe") -Destination $setup
    Get-FileHash -Algorithm SHA256 -LiteralPath $setup
    Write-Output "Test installer: $setup"
}
finally { Pop-Location }
