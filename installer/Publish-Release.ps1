#requires -Version 7.2
# After updating the project version and installer/ReleaseNotes.md on main:
#   pwsh -File installer/Publish-Release.ps1 -RunId <successful hub-release run> [-Publish]
# Without -Publish this verifies the account and build without writing to GitHub.
[CmdletBinding()]
param(
    [Parameter(Mandatory)][ValidateRange(1, [long]::MaxValue)][long]$RunId,
    [switch]$Publish
)
$ErrorActionPreference = 'Stop'
$repo = 'ImJrid/jrids-controller-hub'
$root = Split-Path $PSScriptRoot -Parent

function Invoke-HubGitHub([string[]]$Arguments) {
    $result = & gh @Arguments
    if ($LASTEXITCODE) { throw "GitHub CLI failed ($($Arguments[0])). See the error above." }
    $result
}
function Get-HubResource([string]$Path) {
    Invoke-HubGitHub @('api', "repos/$repo/$Path") | ConvertFrom-Json
}
function Assert-HubPublisher {
    $account = Invoke-HubGitHub @('api','user') | ConvertFrom-Json
    if ($account.login -ne 'ImJrid' -or $account.id -ne 25500659) {
        throw 'Sign in to GitHub CLI as ImJrid before publishing.'
    }
}
function Assert-HubTarget {
    Assert-HubPublisher
    if ((Get-HubResource 'commits/main').sha -ne $sha) {
        throw 'The selected build must match the current main commit.'
    }
    if ($Publish) {
        $latest = (Get-HubResource 'releases/latest').tag_name
        if ($latest -notmatch '^v\d+\.\d+\.\d+$' -or [version]$version -le [version]$latest.Substring(1)) {
            throw "Refusing to replace or downgrade $latest."
        }
        if (Get-HubResource "git/matching-refs/tags/$tag" | Where-Object ref -eq "refs/tags/$tag") {
            throw "Tag $tag already exists."
        }
    }
}
function Assert-HubUploads($Release) {
    if ($Release.author.id -ne 25500659 -or $Release.tag_name -ne $tag -or
        $Release.target_commitish -ne $sha -or $Release.prerelease -or $Release.assets.Count -ne $files.Count) {
        throw 'Unexpected release author, target or file count.'
    }
    foreach ($file in $files) {
        $asset = @($Release.assets | Where-Object name -eq $file.Name)
        if ($asset.Count -ne 1 -or $asset[0].state -ne 'uploaded' -or $asset[0].uploader.id -ne 25500659 -or
            $asset[0].size -ne $file.Length -or $asset[0].digest -ne ('sha256:' + (Get-FileHash -LiteralPath $file.FullName).Hash)) {
            throw "Upload verification failed for $($file.Name)."
        }
    }
}

$sha = git -C $root rev-parse HEAD
if ($LASTEXITCODE -or $sha -notmatch '^[0-9a-f]{40}$') { throw 'Open the Hub release checkout.' }
$changes = git -C $root status --porcelain --untracked-files=no
if ($LASTEXITCODE -or ($Publish -and $changes)) { throw 'Use a clean checkout to publish a release.' }
[xml]$project = Get-Content -LiteralPath (Join-Path $root 'JridsControllerHub.csproj') -Raw
$version = @($project.Project.PropertyGroup.Version | Where-Object { $_ })[0]
$tag = "v$version"
$title = "Jrids Controller Hub $version"
$notes = @(Get-Content -LiteralPath (Join-Path $PSScriptRoot 'ReleaseNotes.md'))
$description = (($notes | Select-Object -Skip 1) -join [Environment]::NewLine).Trim()
if ($version -notmatch '^\d+\.\d+\.\d+$' -or $notes[0] -ne "# $title" -or !$description) {
    throw 'Check the stable version and release notes.'
}
Assert-HubTarget
$run = Get-HubResource "actions/runs/$RunId"
if ($run.path -ne '.github/workflows/hub-release.yml' -or $run.head_branch -ne 'main' -or
    $run.head_sha -ne $sha -or $run.conclusion -ne 'success' -or $run.event -notin @('push','workflow_dispatch')) {
    throw 'Select a successful Hub packaging run for this exact main commit.'
}
$stage = Join-Path $root ('dist-publish-' + [guid]::NewGuid().ToString('N'))
$assets = Join-Path $stage 'assets'
New-Item -ItemType Directory -Path $assets | Out-Null
Invoke-HubGitHub @('run','download',"$RunId",'--repo',$repo,'--name',"hub-windows-$sha",'--dir',$assets)
$files = @(Get-ChildItem -LiteralPath $assets -File)
$expected = @('JridsControllerHubSetup.exe',"JridsControllerHub-$version-portable.zip",
    "ImJrid.ControllerHub-$version-full.nupkg",'RELEASES','releases.win.json')
if (Compare-Object $expected $files.Name) { throw 'Unexpected release file list.' }
& (Join-Path $root 'tests/Test-ReleaseAssets.ps1') -AssetDirectory $assets -Version $version -CompareAcrossCheckouts
Write-Output "Verified $tag for ImJrid from run $RunId in $assets"
if (!$Publish) { return }

$body = Join-Path $stage 'notes.md'
$description | Set-Content -LiteralPath $body -Encoding utf8
Assert-HubTarget
Invoke-HubGitHub (@('release','create',$tag,'--repo',$repo,'--target',$sha,'--title',$title,
    '--notes-file',$body,'--draft') + $files.FullName)
$id = Invoke-HubGitHub @('release','view',$tag,'--repo',$repo,'--json','databaseId','--jq','.databaseId')
$draft = Get-HubResource "releases/$id"
if (!$draft.draft) { throw 'Expected an unpublished draft.' }
Assert-HubUploads $draft
Assert-HubTarget
$published = Invoke-HubGitHub @('api','--method','PATCH',"repos/$repo/releases/$id",
    '-F','draft=false','-f','make_latest=true') | ConvertFrom-Json
Assert-HubUploads $published
if ($published.draft -or (Get-HubResource 'releases/latest').id -ne $id) { throw 'Check the latest release on GitHub.' }
Write-Output "Published $tag as ImJrid at $($published.html_url)"
