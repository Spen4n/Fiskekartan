# Full verification in a new, disposable Supabase project. Run from the app root
# with Docker Desktop available. Existing app data and ports are never selected.
[CmdletBinding()]
param([switch]$KeepStack)
$ErrorActionPreference = 'Stop'
$project = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$cli = Join-Path $project 'node_modules/.bin/supabase.cmd'
if (!(Test-Path $cli)) { throw 'Install the project dependencies with npm ci first.' }
$names = @('FL5_TEST_STACK','FL5_TEST_DB_URL','SUPABASE_DB_URL_LOCAL','COMPENDIUM_DATABASE_URL')
$saved = @{}
foreach ($name in $names) { $saved[$name] = [Environment]::GetEnvironmentVariable($name,'Process') }
$failed = [Collections.Generic.List[string]]::new()
$stack = $null
$pushed = $false

function Test-Group([string]$Name, [scriptblock]$Run) {
    $log = Join-Path $stack ("verification-" + $Name + ".log")
    Write-Host ("Running " + $Name)
    try {
        $ErrorActionPreference = 'Continue'
        & $Run 2>&1 | Out-File -LiteralPath $log -Encoding utf8
        if ($LASTEXITCODE -ne 0) { throw "Exit code $LASTEXITCODE" }
        Write-Host ("PASS  " + $Name)
    } catch {
        $failed.Add($Name)
        Write-Host ("FAIL  " + $Name + "  " + $log)
    }
}

try {
    $output = @(& (Join-Path $PSScriptRoot 'New-FL5TestStack.ps1'))
    $candidate = [string]($output | Select-Object -Last 1)
    $leaf = Split-Path $candidate -Leaf
    if ($leaf -notmatch '^fl5-test-[a-f0-9]{10}$' -or
        (Get-Content -Raw (Join-Path $candidate 'supabase/config.toml')) -notmatch ('(?m)^project_id\s*=\s*"' + $leaf + '"\s*$')) {
        throw 'The new disposable project could not be identified.'
    }
    $stack = (Resolve-Path $candidate).Path
    # Older HTTP tests run "supabase status" in their cwd. Run all test clients
    # inside the lab so its HTTP gateway and its SQL database agree.
    foreach ($path in @('package.json','package-lock.json','vite.config.ts','vitest.db.config.ts','src','scripts')) {
        Copy-Item -LiteralPath (Join-Path $project $path) -Destination $stack -Recurse
    }
    New-Item -ItemType Junction -Path (Join-Path $stack 'node_modules') -Target (Join-Path $project 'node_modules') | Out-Null
    $status = @(& $cli --workdir $stack status -o env)
    if ($LASTEXITCODE -ne 0) { throw 'Could not read the disposable database settings.' }
    $match = [regex]::Match(($status -join [Environment]::NewLine),'(?m)^DB_URL="([^"]+)"\s*$')
    if (!$match.Success) { throw 'Missing disposable database URL.' }
    $db = [Uri]$match.Groups[1].Value
    if ($db.Host -notin @('localhost','127.0.0.1') -or $db.Port -ne 55322 -or $db.AbsolutePath -ne '/postgres') {
        throw 'The database URL does not match the disposable stack.'
    }
    $env:FL5_TEST_STACK = $stack
    $env:FL5_TEST_DB_URL = $match.Groups[1].Value
    $env:SUPABASE_DB_URL_LOCAL = $env:FL5_TEST_DB_URL
    $env:COMPENDIUM_DATABASE_URL = $env:FL5_TEST_DB_URL
    Push-Location $stack
    $pushed = $true
    Test-Group 'pgtap-all' { & $cli --workdir $stack test db }
    Test-Group 'b1-import-db' { & npm.cmd run test:compendium:db }
    Test-Group 'property-and-http-all' { & npm.cmd run test:db }
} finally {
    if ($pushed) { Pop-Location }
    foreach ($name in $names) { [Environment]::SetEnvironmentVariable($name,$saved[$name],'Process') }
    if ($stack) {
        Write-Host ("Verification logs: " + $stack)
        if (!$KeepStack) {
            & $cli --workdir $stack stop --no-backup | Out-Null
            if ($LASTEXITCODE -ne 0) { $failed.Add('stop-disposable-stack') }
        }
    }
}
if ($failed.Count) { throw ('Verification failed: ' + ($failed -join ', ')) }
Write-Host 'Full disposable database verification passed.'
