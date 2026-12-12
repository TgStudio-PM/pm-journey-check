[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$OutFile,
    [switch]$Offline
)
$ErrorActionPreference = 'Stop'
$repo = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$targetFile = [IO.Path]::GetFullPath($OutFile)
if (Test-Path -LiteralPath $targetFile) { throw "Output exists: $targetFile" }
$targetParent = [IO.Path]::GetDirectoryName($targetFile)
if (-not [IO.Directory]::Exists($targetParent)) { throw "Output directory does not exist: $targetParent" }
$tempRoot = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\','/')
$buildPath = Join-Path $tempRoot ('pm-journey-build-' + [guid]::NewGuid().ToString('N'))
$archiveTemp = Join-Path $targetParent ('pm-journey-' + [guid]::NewGuid().ToString('N') + '.zip')
New-Item -ItemType Directory -Path $buildPath | Out-Null
try {
    $revision = (git -C $repo rev-parse --verify HEAD).Trim()
    if ($LASTEXITCODE -ne 0) { throw 'Cannot read the source commit.' }
    $sourceZip = Join-Path $buildPath 'source.zip'
    git -C $repo archive --format=zip "--output=$sourceZip" $revision
    if ($LASTEXITCODE -ne 0) { throw 'git archive failed.' }
    $stage = Join-Path $buildPath 'stage'
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::ExtractToDirectory($sourceZip, $stage)
    if (-not (Test-Path -LiteralPath (Join-Path $stage 'Start-Journey.cmd'))) { throw 'The requested commit has no Windows entry point.' }
    Push-Location -LiteralPath $stage
    try {
        $npmArgs = @('ci', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund')
        if ($Offline) { $npmArgs += '--offline' }
        & npm.cmd @npmArgs
        if ($LASTEXITCODE -ne 0) { throw 'npm ci failed.' }
        node.exe -e "require('./runner');require('./studio')"
        if ($LASTEXITCODE -ne 0) { throw 'Could not load the packaged runner.' }
    } finally { Pop-Location }
    $info = [ordered]@{project = 'pm-journey-check'; commit = $revision; entry = 'Start-Journey.cmd'; requires = @('Node.js 20+', 'Chrome or Edge')}
    [IO.File]::WriteAllText((Join-Path $stage 'BUNDLE_INFO.json'), ($info | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
    [IO.Compression.ZipFile]::CreateFromDirectory($stage, $archiveTemp, [IO.Compression.CompressionLevel]::Optimal, $false)
    [IO.File]::Move($archiveTemp, $targetFile)
    Get-FileHash -LiteralPath $targetFile -Algorithm SHA256 | Select-Object Path,Hash
} finally {
    if ([IO.File]::Exists($archiveTemp)) { [IO.File]::Delete($archiveTemp) }
    $verified = [IO.Path]::GetFullPath((Resolve-Path -LiteralPath $buildPath).Path)
    if ([IO.Path]::GetDirectoryName($verified) -ne $tempRoot -or [IO.Path]::GetFileName($verified) -notmatch '^pm-journey-build-[0-9a-f]{32}$') {
        throw "Unexpected temporary path: $verified"
    }
    Remove-Item -LiteralPath $verified -Recurse -Force
}
