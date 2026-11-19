-- Step E tests (task 18.5): storage_alerts, private.raise_storage_alert,
-- sanitisation, resolution and the late_write_refused alert of activate_image.
begin;
select plan(26);

grant usage on schema tests to service_role;
grant execute on all functions in schema tests to service_role;

select tests.create_user('sa_a@example.test', true, 'sa_a') as a \gset
select tests.authenticate_as(:'a');
select public.create_pin('Pin SA', 57.0, 16.0, 'no', null, null, 'private') as pa \gset
select image_id as i1 from public.request_upload(:'pa', 'image/jpeg', 1000) \gset
select image_id as i2 from public.request_upload(:'pa', 'image/jpeg', 1000) \gset
select tests.clear_auth();

-- raise_storage_alert ---------------------------------------------------------------
select private.raise_storage_alert('processing_failed', :'i1', null, 'plain message about image ' || :'i1') as al1 \gset
select is((select row(alert_type, image_id, job_id, detail, reviewed_at, resolved_at)::text from public.storage_alerts where alert_id = :'al1'),
          format('(processing_failed,%s,,"plain message about image %s",,)', :'i1', :'i1'),
          'an alert stores type, image and detail; uuid-shaped image ids are kept; nothing is reviewed or resolved');
select ok((select created_at >= now() - interval '1 minute' from public.storage_alerts where alert_id = :'al1'), 'created_at is set');
select throws_ok($$select private.raise_storage_alert('bogus', null, null, 'x')$$, '23514', null, 'an unknown alert type is rejected');
select private.raise_storage_alert('unknown_image_object', gen_random_uuid(), 999999, null) as al2 \gset
select is((select row(image_id, job_id, detail)::text from public.storage_alerts where alert_id = :'al2'), '(,,)',
          'unknown image and job ids and a null detail are stored as null');

-- sanitisation ----------------------------------------------------------------------
select private.raise_storage_alert('processing_failed', null, null, repeat('word ', 400)) as al3 \gset
select is((select char_length(detail) from public.storage_alerts where alert_id = :'al3'), 500, 'detail is truncated to 500 characters');
select private.raise_storage_alert('processing_failed', null, null, 'x' || repeat('y', 495) || ' eyJhbGciOi.payload.sig') as al4 \gset
select ok((select char_length(detail) <= 500 and detail not like '%eyJ%' and detail not like '%payload%' from public.storage_alerts where alert_id = :'al4'),
          'a token at the truncation boundary does not survive');
select is(private.sanitize_alert_detail('jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.c2lnbmF0dXJl end'), 'jwt [redacted] end', 'a JWT is redacted');
select is(private.sanitize_alert_detail('header Authorization: Bearer abc.def-ghi_jkl rest'), 'header Authorization: [redacted] rest', 'a Bearer token is redacted');
select is(private.sanitize_alert_detail('GET /sign?download=1&token=abc123XYZ&x=2 failed'), 'GET /sign?download=1&token=[redacted]&x=2 failed', 'a signed URL token parameter is redacted');
select is(private.sanitize_alert_detail('key ' || repeat('ab', 32) || ' end'), 'key [redacted] end', 'a long hex string is redacted');
select is(private.sanitize_alert_detail('blob ' || repeat('Ab1+', 12) || '== end'), 'blob [redacted] end', 'a long base64 string is redacted');
select is(private.sanitize_alert_detail('key sb_' || 'secret_AbCdEf123456 end'), 'key [redacted] end', 'a Supabase secret key is redacted');
select is(private.sanitize_alert_detail('image 3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b not found after 3 attempts'),
          'image 3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b not found after 3 attempts', 'ordinary text and uuids are unchanged');
select is(private.sanitize_alert_detail(null), null, 'a null detail stays null');

-- resolution ------------------------------------------------------------------------
select private.enqueue_image_job(:'i2', 'image_purge', 'uploader');
select job_id as j1 from public.storage_deletion_queue where image_id = :'i2' and job_type = 'image_purge' \gset
select private.raise_storage_alert('job_max_attempts', :'i2', :'j1', 'job failed') as al5 \gset
select private.raise_storage_alert('job_precondition_refused', :'i2', :'j1', 'refused') as al6 \gset
update public.storage_alerts set reviewed_at = now() where alert_id = :'al6';
select is((select job_id from public.storage_alerts where alert_id = :'al5'), :'j1'::bigint, 'the alert is linked to its job');
select is(private.resolve_storage_alerts_for_job(:'j1'), 2, 'resolving a job resolves all its open alerts, reviewed or not');
select ok((select bool_and(resolved_at is not null) from public.storage_alerts where job_id = :'j1'), 'resolved_at is set');
select is(private.resolve_storage_alerts_for_job(:'j1'), 0, 'resolving again changes nothing');
select is((select resolved_at from public.storage_alerts where alert_id = :'al1'), null, 'alerts of other jobs stay unresolved');

-- no API access ---------------------------------------------------------------------
select ok(not (has_table_privilege('anon', 'public.storage_alerts', 'select') or has_table_privilege('authenticated', 'public.storage_alerts', 'select')
            or has_table_privilege('anon', 'public.storage_alerts', 'insert') or has_table_privilege('authenticated', 'public.storage_alerts', 'insert')
            or has_table_privilege('authenticated', 'public.storage_alerts', 'update') or has_table_privilege('authenticated', 'public.storage_alerts', 'delete')),
   'anon and authenticated hold no privilege on storage_alerts');
select tests.authenticate_as(:'a');
select throws_ok('select * from public.storage_alerts', '42501', null, 'authenticated cannot select alerts');
select throws_ok($$insert into public.storage_alerts (alert_type) values ('processing_failed')$$, '42501', null, 'authenticated cannot insert alerts');
select tests.as_anon();
select throws_ok('select * from public.storage_alerts', '42501', null, 'anon cannot select alerts');
select tests.clear_auth();

-- late_write_refused from activate_image ---------------------------------------------
set local role service_role;
select public.claim_image_processing(:'i1') ->> 'token' as t1 \gset
select tests.clear_auth();
update public.images set processing_lease_until = now() - interval '1 second' where image_id = :'i1';
set local role service_role;
select is(public.activate_image(:'i1', :'t1', :'i1' || '/' || :'t1' || '.webp') ->> 'result', 'refused', 'the expired lease is refused');
select public.activate_image(:'i1', gen_random_uuid(), :'i1' || '/x.webp');
select tests.clear_auth();
select is((select count(*)::int from public.storage_alerts where image_id = :'i1' and alert_type = 'late_write_refused'), 2,
          'each refused late write raises a late_write_refused alert');
select ok((select bool_and(detail like 'activate_image refused:%' and detail not like '%' || :'t1' || '%') from public.storage_alerts
            where image_id = :'i1' and alert_type = 'late_write_refused'), 'the alert detail names the reason and contains no token');

select * from finish();
rollback;
