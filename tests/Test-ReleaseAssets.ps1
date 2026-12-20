param(
    [Parameter(Mandatory)][string]$AssetDirectory,
    [Parameter(Mandatory)][string]$Version,
    [switch]$CompareAcrossCheckouts
)
$ErrorActionPreference = 'Stop'
$feed = Get-Content -LiteralPath (Join-Path $AssetDirectory 'releases.win.json') -Raw | ConvertFrom-Json
if (@($feed.Assets).Count -ne 1) { throw 'Expected one full package in the initial stable feed.' }
foreach ($asset in $feed.Assets) {
    if ($asset.PackageId -ne 'ImJrid.ControllerHub' -or $asset.Version -ne $Version -or $asset.Type -ne 'Full') {
        throw 'Unexpected stable package identity/version/type.'
    }
    if ([IO.Path]::GetFileName($asset.FileName) -ne $asset.FileName) { throw 'Invalid package filename.' }
    $package = Join-Path $AssetDirectory $asset.FileName
    if ((Get-FileHash -LiteralPath $package -Algorithm SHA256).Hash -ne $asset.SHA256) { throw 'Package hash mismatch.' }
    if ((Get-Item -LiteralPath $package).Length -ne $asset.Size) { throw 'Package size mismatch.' }
    $zip = [IO.Compression.ZipFile]::OpenRead((Resolve-Path $package))
    try {
        if ($zip.Entries | Where-Object { $_.FullName -like '*/test-feed/*' }) { throw 'Private test feed found in production package.' }
        if (!($zip.Entries | Where-Object { $_.FullName -like '*/Velopack.dll' })) { throw 'Updater library missing.' }
        if (!($zip.Entries | Where-Object { $_.FullName -like '*/wwwroot/app.js' })) { throw 'Hub UI missing.' }
        foreach ($relative in @('index.html', 'styles.css', 'app.js', 'dashboard.js', 'controller-art.js',
            'shell-paint.js', 'shell-effects.js', 'shell-color.js',
            'assets/overview-controller.png', 'assets/overview-ps5.png', 'assets/overview-ps4.png', 'assets/overview-xbox.png',
            'assets/cluck-hub.svg', 'assets/sellers/battlebeaver.png')) {
            $entry = $zip.GetEntry('lib/app/wwwroot/' + $relative)
            if (!$entry) { throw "Missing dashboard asset: $relative" }
            $stream = $entry.Open()
            try { $packagedHash = [Convert]::ToHexString([Security.Cryptography.SHA256]::HashData($stream)) }
            finally { $stream.Dispose() }
            $source = Join-Path (Split-Path $PSScriptRoot -Parent) $relative
            if ($packagedHash -eq (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash) { continue }
            # The Windows runner and publisher can check out the same text with different line endings.
            # Same-machine packaging and all binary comparisons stay byte-for-byte.
            if ($CompareAcrossCheckouts -and $relative -match '\.(html|css|js|svg)$') {
                $utf8 = [Text.UTF8Encoding]::new($false, $true)
                $reader = [IO.StreamReader]::new($entry.Open(), $utf8, $false)
                try { $remoteText = $reader.ReadToEnd() } finally { $reader.Dispose() }
                $localText = $utf8.GetString([IO.File]::ReadAllBytes($source))
                if ($remoteText.Replace("`r`n", "`n").Equals($localText.Replace("`r`n", "`n"), [StringComparison]::Ordinal)) { continue }
            }
            throw "Stale dashboard asset: $relative"
        }
    }
    finally { $zip.Dispose() }
}
foreach ($name in @('JridsControllerHubSetup.exe', "JridsControllerHub-$Version-portable.zip")) {
    if (!(Test-Path -LiteralPath (Join-Path $AssetDirectory $name))) { throw "Missing release asset: $name" }
}
Write-Output 'PASS: stable identity, version, package checksum, packaged UI, no test feed, compatible installer and portable archive.'
