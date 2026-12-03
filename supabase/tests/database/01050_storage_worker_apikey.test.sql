-- Supabase API key model: private.storage_worker_tick sends the secret key on the `apikey`
-- header and nothing on `Authorization` (migration 20261202090000_storage_worker_apikey.sql).
-- Disposable data only: rolled back. No real key is used; the test secret is a dummy value.
begin;
select plan(10);

select tests.create_user('swk_a@example.test', true, 'swk_a') as a \gset
select tests.authenticate_as(:'a');
select public.create_pin('Pin SWK', 57.0, 16.0, 'no', null, null, 'private') as pa \gset
select tests.clear_auth();

-- Start from an empty queue so that only this test's job is due.
delete from public.storage_deletion_queue;
-- A due job: a failed image with an image_purge job.
insert into public.images (image_id, uploader_id, uploaded_to_pin_id, raw_path, status, upload_window_ends_at)
values (gen_random_uuid(), :'a', :'pa', null, 'failed', now() - interval '1 hour') returning image_id as img \gset
select private.enqueue_image_job(:'img', 'image_purge', 'processing_failed');
update public.storage_deletion_queue set next_attempt_at = now() - interval '1 day', locked_until = null
 where image_id = :'img' and done_at is null;

-- definition and schedule ------------------------------------------------------------
select ok(pg_get_functiondef('private.storage_worker_tick()'::regprocedure) ~ '''apikey''',
  'the tick sends the key on the apikey header');
select ok(pg_get_functiondef('private.storage_worker_tick()'::regprocedure) !~* 'authorization',
  'the tick sends no Authorization header');
select ok(not has_function_privilege('anon', 'private.storage_worker_tick()', 'execute')
      and not has_function_privilege('authenticated', 'private.storage_worker_tick()', 'execute'),
  'the tick is not callable by clients');
select is((select command from cron.job where jobname = 'storage-worker-tick'),
  'select private.storage_worker_tick()', 'the cron command carries no key');
select is((select schedule from cron.job where jobname = 'storage-worker-tick'), '* * * * *', 'the schedule is every minute');

-- behaviour: dummy vault values, requests inspected in the same transaction ---------------
delete from vault.secrets where name in ('storage_worker_url', 'storage_worker_service_key');
select vault.create_secret('http://tick-test.invalid/storage-worker', 'storage_worker_url');

select private.storage_worker_tick();
select is((select count(*)::int from net.http_request_queue where url = 'http://tick-test.invalid/storage-worker'), 0,
  'no request without the key secret');

select vault.create_secret('dummy-key-for-test', 'storage_worker_service_key');
select private.storage_worker_tick();
select is((select count(*)::int from net.http_request_queue where url = 'http://tick-test.invalid/storage-worker'), 1,
  'one request with both secrets');
select is((select headers->>'apikey' from net.http_request_queue where url = 'http://tick-test.invalid/storage-worker'),
  'dummy-key-for-test', 'the Vault value is sent on apikey');
select ok((select not (headers ? 'Authorization') and not (headers ? 'authorization') and headers->>'Content-Type' = 'application/json'
             from net.http_request_queue where url = 'http://tick-test.invalid/storage-worker'),
  'no Authorization header, JSON content type');

update public.storage_deletion_queue set done_at = now() where image_id = :'img';
delete from net.http_request_queue where url = 'http://tick-test.invalid/storage-worker';
select private.storage_worker_tick();
select is((select count(*)::int from net.http_request_queue where url = 'http://tick-test.invalid/storage-worker'), 0,
  'no request when no job is due');

select * from finish();
rollback;
