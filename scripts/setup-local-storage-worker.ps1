# Puts the local SECRET key (sb_secret_...) and the worker URL into the local Supabase Vault so the
# pg_cron tick (private.storage_worker_tick) can call the storage-worker Edge Function.
# The storage-worker accepts this key on the apikey header only. The key is read from `npx supabase status -o env` at run time and piped to psql over
# stdin. It is never written to a file. Run again after `supabase db reset` (it wipes the vault).
param([string]$WorkDir = (Get-Location).Path)
$configFile = Join-Path $WorkDir 'supabase/config.toml'
$configText = [IO.File]::ReadAllText((Resolve-Path $configFile).Path)
$match = [regex]::Match($configText, '(?m)^project_id\s*=\s*"([A-Za-z0-9_-]+)"')
if (!$match.Success) { throw 'Local Supabase project ID is missing or invalid.' }
$dbContainer = 'supabase_db_' + $match.Groups[1].Value
$ErrorActionPreference = 'Continue'  # npx writes a notice to stderr
$line = npx --no-install supabase --workdir $WorkDir status -o env 2>$null | Where-Object { $_ -match '^SECRET_KEY=' } | Select-Object -First 1
$ErrorActionPreference = 'Stop'
if (-not $line) { throw 'SECRET_KEY not found. Is the local stack running (npm run db:start)?' }
$key = ($line -replace '^SECRET_KEY=', '').Trim('"')
# Inside the Docker network kong resolves from the db container.
$url = 'http://kong:8000/functions/v1/storage-worker'
$sql = @"
do `$`$
declare
  v_id uuid;
begin
  select id into v_id from vault.secrets where name = 'storage_worker_service_key';
  if v_id is null then perform vault.create_secret('$key', 'storage_worker_service_key');
  else perform vault.update_secret(v_id, '$key'); end if;
  select id into v_id from vault.secrets where name = 'storage_worker_url';
  if v_id is null then perform vault.create_secret('$url', 'storage_worker_url');
  else perform vault.update_secret(v_id, '$url'); end if;
end `$`$;
"@
$sql | docker exec -i $dbContainer psql -U postgres -q -v ON_ERROR_STOP=1 -f -
if ($LASTEXITCODE -ne 0) { throw 'psql failed' }
Write-Host 'storage_worker_service_key (the sb_secret_ key) and storage_worker_url are set in the local vault.'


