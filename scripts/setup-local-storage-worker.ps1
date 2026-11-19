# Puts the local service key and the worker URL into the local Supabase Vault so the
# pg_cron tick (private.storage_worker_tick) can call the storage-worker Edge Function.
# The key is read from `npx supabase status -o env` at run time and piped to psql over
# stdin. It is never written to a file. Run again after `supabase db reset` (it wipes the vault).
$ErrorActionPreference = 'Continue'  # npx writes a notice to stderr
$line = npx supabase status -o env 2>$null | Where-Object { $_ -match '^SERVICE_ROLE_KEY=' } | Select-Object -First 1
$ErrorActionPreference = 'Stop'
if (-not $line) { throw 'SERVICE_ROLE_KEY not found. Is the local stack running (npm run db:start)?' }
$key = ($line -replace '^SERVICE_ROLE_KEY=', '').Trim('"')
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
$sql | docker exec -i supabase_db_Fishingproject psql -U postgres -q -v ON_ERROR_STOP=1 -f -
if ($LASTEXITCODE -ne 0) { throw 'psql failed' }
Write-Host 'storage_worker_service_key and storage_worker_url are set in the local vault.'


