-- Supabase API key model: the storage-worker tick sends the secret key on the `apikey` header.
--
-- New API keys (sb_secret_...) are not JWTs. The storage-worker Edge Function (verify_jwt = false)
-- now accepts the project's default secret key ONLY on the `apikey` header and rejects a key on
-- `Authorization: Bearer`. This replaces private.storage_worker_tick (same name, signature,
-- schedule and grants); only the request headers change: no Authorization header.
--
-- The Vault secret names stay `storage_worker_url` and `storage_worker_service_key`. The value of
-- storage_worker_service_key must now be the project's default secret key (sb_secret_...), not the
-- legacy service_role JWT. No key appears in this file. If either secret is missing, or no job is
-- due, the tick does nothing, as before.
--
-- pg_net caveat: the request headers (including the decrypted key) stay in net.http_request_queue
-- until the request is sent, and pg_net keeps responses in net._http_response for a limited time
-- (pg_net.ttl, default 6 hours). Only roles with access to the net schema can read them; anon and
-- authenticated have none (checked by supabase/tests/database/01050_storage_worker_apikey.test.sql).
-- The key is never put in cron.job.command: the cron command is only `select private.storage_worker_tick()`.
create or replace function private.storage_worker_tick()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_key text;
begin
  if not exists (select 1 from public.storage_deletion_queue q
                  where q.done_at is null and q.next_attempt_at <= now()
                    and (q.locked_until is null or q.locked_until < now())) then
    return;
  end if;
  select s.decrypted_secret into v_url from vault.decrypted_secrets s where s.name = 'storage_worker_url';
  select s.decrypted_secret into v_key from vault.decrypted_secrets s where s.name = 'storage_worker_service_key';
  if coalesce(v_url, '') = '' or coalesce(v_key, '') = '' then
    return;
  end if;
  perform net.http_post(
    url := v_url,
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'apikey', v_key),
    timeout_milliseconds := 60000);
end $$;
revoke execute on function private.storage_worker_tick() from public, anon, authenticated;
