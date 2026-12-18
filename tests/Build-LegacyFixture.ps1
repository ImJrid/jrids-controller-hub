param([Parameter(Mandatory)][string]$BuildDirectory, [Parameter(Mandatory)][string]$UpdateApi)
$ErrorActionPreference = 'Stop'
$repo = Split-Path $PSScriptRoot -Parent
$build = (Resolve-Path -LiteralPath $BuildDirectory).Path
$source = Join-Path $build 'legacy-source'
if (Test-Path $source) { throw 'Legacy fixture source already exists.' }
Push-Location $repo
try {
    $archive = Join-Path $build 'legacy-source.zip'
    # Pin the v1.0.22 source tree independently of the commit's author and history.
    git archive cd2ff7bedba5c7d9ade955c375e0faad2a9093e1 --format=zip "--output=$archive"
    if ($LASTEXITCODE) { throw 'Could not obtain the exact 1.0.22 source.' }
    Expand-Archive -LiteralPath $archive -DestinationPath $source
    $programPath = Join-Path $source 'Program.cs'
    $program = Get-Content -LiteralPath $programPath -Raw
    $program = $program.Replace('"JridsControllerHub",', '"JridsControllerHubMigrationTest",')
    $program = $program.Replace('https://api.github.com/repos/ImJrid/jrids-controller-hub/releases/latest', $UpdateApi)
    $program = $program.Replace('{8F3C2A91-4B6E-4D1A-9C7F-2E5A8B0D1C44}', '{09B115BC-3E52-4F08-912A-3913E258001F}')
    $program = $program.Replace('Path.Combine(Path.GetTempPath(), "JridsControllerHubSetup.exe")', 'Path.Combine(Path.GetTempPath(), "JridsMigrationFixtureSetup.exe")')
    $program = $program.Replace('Text = "Jrids Controller Hub";', 'Text = "Jrids Controller Hub Migration Test"; Opacity = 0; ShowInTaskbar = false;')
    $needle = '        _webView.CoreWebView2.Navigate($"https://{AppHost}/index.html");'
    if (!$program.Contains($needle)) { throw 'Legacy navigation source changed.' }
    $probe = @'
        _webView.CoreWebView2.NavigationCompleted += async (_, e) =>
        {
            if (!e.IsSuccess) return;
            await _webView.CoreWebView2.ExecuteScriptAsync("""
                applyTheme('#7c5cff'); applyBackground('#121826');
                localStorage.setItem('jrids-test-sentinel','preserve-across-update');
                localStorage.setItem('jrids-welcome-seen','true');
                document.getElementById('update-check').click();
                """);
        };
'@
    $program = $program.Replace($needle, $probe + "`n" + $needle)
    Set-Content -LiteralPath $programPath -Value $program -Encoding utf8
    $publish = Join-Path $build 'legacy-app'
    dotnet publish (Join-Path $source 'JridsControllerHub.csproj') -c Release -o $publish -v quiet
    if ($LASTEXITCODE) { throw 'Legacy fixture compilation failed.' }
    $issPath = Join-Path $source 'installer/JridsControllerHub.iss'
    $iss = (Get-Content -LiteralPath $issPath -Raw).Replace('"Jrids Controller Hub"', '"Jrids Controller Hub Migration Test"')
    $iss = $iss.Replace('{8F3C2A91-4B6E-4D1A-9C7F-2E5A8B0D1C44}', '{09B115BC-3E52-4F08-912A-3913E258001F}')
    Set-Content -LiteralPath $issPath -Value $iss -Encoding utf8
    $iscc = "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe"
    if (!(Test-Path $iscc)) { $iscc = Join-Path $env:LOCALAPPDATA 'Programs/Inno Setup 6/ISCC.exe' }
    & $iscc "/DMyReleaseDir=$publish" "/O$build/legacy-setup" $issPath
    if ($LASTEXITCODE) { throw 'Legacy fixture installer failed.' }
}
finally { Pop-Location }
