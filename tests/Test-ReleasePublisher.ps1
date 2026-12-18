# Offline GitHub CLI fixture. No network requests, tags or releases are created.
# Run with pwsh -File tests/Test-ReleasePublisher.ps1 -AssetDirectory dist-velopack/assets
param([Parameter(Mandatory)][string]$AssetDirectory)
$ErrorActionPreference = 'Stop'
$source = (Resolve-Path -LiteralPath $AssetDirectory).Path
$publisher = Join-Path $PSScriptRoot '../installer/Publish-Release.ps1'
$project = [xml](Get-Content -LiteralPath (Join-Path $PSScriptRoot '../JridsControllerHub.csproj') -Raw)
$testVersion = @($project.Project.PropertyGroup.Version | Where-Object { $_ })[0]
$testSha = 'a' * 40
$repoApi = 'repos/ImJrid/jrids-controller-hub'
$identity = @{login='ImJrid';id=25500659}
$testAssets = @(Get-ChildItem -LiteralPath $source -File | ForEach-Object {
    @{name=$_.Name;size=$_.Length;state='uploaded';uploader=$identity;digest='sha256:'+(Get-FileHash -LiteralPath $_.FullName).Hash}
})

# Shadow both tools within this test script and its child scopes.
function git {
    $global:LASTEXITCODE = 0
    if ($args -contains 'rev-parse') { return $testSha }
    if ($args -notcontains 'status') { throw 'Unexpected Git call' }
}
function gh {
    $global:LASTEXITCODE = 0
    $command = $args -join ' '
    $response = switch -Wildcard ($command) {
        'api user' {
            if ($scenario -eq 'wrong-account') { @{login='somebody';id=1} } else { $identity }
        }
        "api $repoApi/commits/main" { @{sha=$testSha} }
        "api $repoApi/releases/latest" {
            if ($state.published -or $scenario -eq 'existing') { @{tag_name="v$testVersion";id=99} }
            else { @{tag_name='v0.0.1';id=7} }
        }
        "api $repoApi/git/matching-refs/*" { return '[]' }
        "api $repoApi/actions/runs/42" {
            @{path='.github/workflows/hub-release.yml';head_branch='main';event='push'
              head_sha=if ($scenario -eq 'stale') { 'b'*40 } else { $testSha }
              conclusion=if ($scenario -eq 'failed') { 'failure' } else { 'success' }}
        }
        'run download 42 *' {
            if ($args -notcontains "hub-windows-$testSha") { throw 'Expected artifact from the checked commit' }
            $folder = $args[-1]
            $state.staging = Split-Path $folder -Parent
            foreach ($file in Get-ChildItem -LiteralPath $source -File) {
                Copy-Item -LiteralPath $file.FullName -Destination $folder
            }
            return
        }
        "release create v$testVersion *" {
            if ($args -notcontains '--draft' -or $args -notcontains $testSha) { throw 'Expected draft for checked commit' }
            $state.created = $true
            return
        }
        "release view v$testVersion *" { return '99' }
        "api $repoApi/releases/99" {
            if (!$state.created) { throw 'No draft' }
            if ($scenario -eq 'bad-upload') { $record.assets = @($testAssets | Select-Object -Skip 1) }
            $record
        }
        "api --method PATCH $repoApi/releases/99 *" {
            if ($args -notcontains 'draft=false' -or $args -notcontains 'make_latest=true') { throw 'Invalid publish request' }
            $state.published = $true
            $record.draft = $false
            $record
        }
        default { throw "Unexpected GitHub CLI call $command" }
    }
    $response | ConvertTo-Json -Depth 8 -Compress
}

$cases = @{
    'wrong-account'='Sign in to GitHub CLI'
    'failed'='Select a successful'
    'stale'='Select a successful'
    'existing'='Refusing to replace'
    'bad-upload'='Unexpected release author'
    'verify'=''
    'publish'=''
}
foreach ($scenario in $cases.Keys) {
    $state = @{created=$false;published=$false}
    $record = @{draft=$true;author=$identity;target_commitish=$testSha;tag_name="v$testVersion";assets=$testAssets}
    $problem = ''
    try { & $publisher -RunId 42 -Publish:($scenario -ne 'verify') | Out-Null }
    catch { $problem = $_.Exception.Message }
    finally {
        if ($state.staging) {
            $stage = (Resolve-Path -LiteralPath $state.staging).Path
            $root = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
            if ((Split-Path $stage -Parent) -ne $root -or (Split-Path $stage -Leaf) -notmatch '^dist-publish-[a-f0-9]{32}$') {
                throw 'Unexpected test staging path'
            }
            Remove-Item -LiteralPath $stage -Recurse -Force
        }
    }
    if (($cases[$scenario] -and !$problem.StartsWith($cases[$scenario])) -or (!$cases[$scenario] -and $problem) -or
        $state.created -ne ($scenario -in @('publish','bad-upload')) -or $state.published -ne ($scenario -eq 'publish')) {
        throw "Publisher scenario $scenario failed ($problem)"
    }
    Write-Output "PASS $scenario"
}
