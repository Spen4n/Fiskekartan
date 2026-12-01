# Run from the app root with Docker Desktop running. The existing stack is never selected.
[CmdletBinding()]
param()
$ErrorActionPreference = 'Stop'
$project = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$cli = Join-Path $project 'node_modules/.bin/supabase.cmd'
if (!(Test-Path $cli)) { throw 'Install the project dependencies with npm ci first.' }
$stackId = 'fl5-test-' + [Guid]::NewGuid().ToString('N').Substring(0,10)
$testRoot = Join-Path ([IO.Path]::GetTempPath()) $stackId
$dest = Join-Path $testRoot 'supabase'
New-Item -ItemType Directory -Path $dest | Out-Null
$source = Join-Path $project 'supabase'
foreach ($dir in @('migrations','functions','tests')) {
    Get-ChildItem (Join-Path $source $dir) -Recurse -File -Include '*.sql','*.ts','deno.json','deno.lock' | ForEach-Object {
        $path = Join-Path $dest ($_.FullName.Substring($source.Length + 1))
        New-Item -ItemType Directory -Force -Path (Split-Path $path) | Out-Null
        Copy-Item -LiteralPath $_.FullName -Destination $path
    }
}
$config = [IO.File]::ReadAllText((Join-Path $project 'supabase/config.toml'))
$config = $config -replace '(?m)^project_id\s*=\s*"[^"]+"', ('project_id = "' + $stackId + '"')
$config = $config -replace '\b5432([0-9])\b','5532$1' -replace '(?m)^inspector_port = 8083','inspector_port = 8183'
# Exclude project seed files from the disposable instance. The species catalogue is in migrations.
$config = $config -replace '(?ms)(^\[db\.seed\][^\[]*?^enabled\s*=\s*)true','${1}false'
[IO.File]::WriteAllText((Join-Path $dest 'config.toml'), $config, (New-Object Text.UTF8Encoding($false)))
# The CLI writes update notices to stderr; under 'Stop' that would abort before the marker is created.
$ErrorActionPreference = 'Continue'
& $cli --workdir $testRoot start -x vector,logflare 2>&1 | Out-Null
$ErrorActionPreference = 'Stop'
if ($LASTEXITCODE -ne 0) { throw "Failed to start the new isolated project $stackId. Test directory: $testRoot" }
$container = "supabase_db_$stackId"
$ports = @(docker port $container '5432/tcp')
if ($LASTEXITCODE -ne 0 -or @($ports -notmatch ':55322$').Count -gt 0 -or !$ports) { throw 'Disposable container port mapping did not match.' }
@'
create schema if not exists tests;
create table tests.fl5_disposable (created_at timestamptz not null default now());
'@ | docker exec -i $container psql -X -v ON_ERROR_STOP=1 -U postgres -d postgres | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Could not mark the newly created, isolated database.' }
& (Join-Path $PSScriptRoot 'setup-local-storage-worker.ps1') -WorkDir $testRoot
Write-Host "FL5 test project: $stackId"
Write-Host "Test directory: $testRoot"
Write-Host "Database container: $container"
Write-Output $testRoot
