-- Step E tests (task 18.4): deletion worker database functions (Requirement 20.1 to 20.9,
-- Properties 23 and 24). Concurrency with two real connections is task 18.11.
begin;
select plan(76);

grant usage on schema tests to service_role;
grant execute on all functions in schema tests to service_role;

select tests.create_user('dw_a@example.test', true, 'dw_a') as a \gset
select tests.authenticate_as(:'a');
select public.create_pin('Pin DW', 57.0, 16.0, 'no', null, null, 'private') as pa \gset
select tests.clear_auth();

-- Images in several states. The upload window ended an hour ago, so final_pass_after = now().
create function pg_temp.mk_img(p_status text, p_raw text default 'x') returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into public.images (image_id, uploader_id, uploaded_to_pin_id, raw_path, status, storage_path, upload_window_ends_at, blocked_reason, blocked_at)
  values (v, (select owner_id from public.pins limit 1), (select pin_id from public.pins limit 1),
          case when p_raw = 'x' then (select owner_id::text from public.pins limit 1) || '/' || v::text else null end,
          p_status,
          case when p_status in ('active', 'unreferenced') then v::text || '/' || gen_random_uuid()::text || '.webp' end,
          now() - interval '1 hour',
          case when p_status = 'blocked' then 'admin' end, case when p_status = 'blocked' then now() end);
  return v;
end $$;

select pg_temp.mk_img('active') as i_act \gset
select pg_temp.mk_img('active') as i_act2 \gset
select pg_temp.mk_img('pending') as i_pend \gset
select pg_temp.mk_img('unreferenced') as i_unref \gset
select pg_temp.mk_img('failed') as i_fail \gset
select pg_temp.mk_img('blocked') as i_block \gset
select pg_temp.mk_img('active') as i_slot \gset
insert into public.pin_images (pin_id, image_id, sort_order, slot_state) values (:'pa', :'i_slot', 0, 'active');
update public.images set status = 'unreferenced' where image_id = :'i_slot';  -- retired but a slot row is left behind

-- grants ----------------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'public.claim_deletion_jobs(int)', 'execute')
      and not has_function_privilege('authenticated', 'public.claim_deletion_jobs(int)', 'execute')
      and has_function_privilege('service_role', 'public.claim_deletion_jobs(int)', 'execute'), 'claim_deletion_jobs is service_role only');
select ok(not has_function_privilege('anon', 'public.finish_deletion_job(bigint,uuid)', 'execute')
      and not has_function_privilege('authenticated', 'public.finish_deletion_job(bigint,uuid)', 'execute')
      and has_function_privilege('service_role', 'public.finish_deletion_job(bigint,uuid)', 'execute'), 'finish_deletion_job is service_role only');
select ok(not has_function_privilege('anon', 'public.fail_deletion_job(bigint,uuid,text)', 'execute')
      and not has_function_privilege('authenticated', 'public.fail_deletion_job(bigint,uuid,text)', 'execute')
      and has_function_privilege('service_role', 'public.fail_deletion_job(bigint,uuid,text)', 'execute'), 'fail_deletion_job is service_role only');
select ok(not has_function_privilege('anon', 'public.refuse_deletion_job(bigint,uuid,text)', 'execute')
      and not has_function_privilege('authenticated', 'public.refuse_deletion_job(bigint,uuid,text)', 'execute')
      and has_function_privilege('service_role', 'public.refuse_deletion_job(bigint,uuid,text)', 'execute'), 'refuse_deletion_job is service_role only');
select ok(not has_function_privilege('authenticated', 'private.storage_worker_tick()', 'execute'), 'the tick function is not callable by clients');
select tests.authenticate_as(:'a');
select throws_ok('select * from public.claim_deletion_jobs(5)', '42501', null, 'authenticated cannot claim jobs');
select tests.as_anon();
select throws_ok('select * from public.claim_deletion_jobs(5)', '42501', null, 'anon cannot claim jobs');
select tests.clear_auth();

-- claiming ---------------------------------------------------------------------------
-- Start from an empty queue so counts are exact.
delete from public.storage_deletion_queue;
select private.enqueue_image_job(:'i_act', 'raw_cleanup', 'sanitized');
select job_id as j_raw, final_pass_after = now() as fp_now from public.storage_deletion_queue where image_id = :'i_act' \gset
select is(:'fp_now'::boolean, true, 'final_pass_after is now() when the window and lease are over');

set local role service_role;
select job_id as c1, lock_token as t1, attempts as a1, precondition_ok as ok1, raw_object as ro1, (pin_object is null and purge_prefix is null) as none1
  from public.claim_deletion_jobs(10) \gset
select is(:'c1'::bigint, :'j_raw'::bigint, 'the due job is claimed');
select is(:'a1'::int, 1, 'attempts is incremented by the claim');
select is(:'ok1'::boolean, true, 'raw_cleanup of an active image passes');
select is(:'ro1', (select raw_path from public.images where image_id = :'i_act'), 'raw_cleanup deletes only the raw file');
select is(:'none1'::boolean, true, 'raw_cleanup names no processed object');
select is((select count(*)::int from public.claim_deletion_jobs(10)), 0, 'a second claim in the same transaction does not return the locked job');
select tests.clear_auth();
select ok((select locked_until between now() + interval '4 minutes 59 seconds' and now() + interval '5 minutes 1 second' and lock_token = :'t1'::uuid
             from public.storage_deletion_queue where job_id = :'j_raw'), 'the job is locked for 5 minutes with the lock token');

-- lock expiry: a reclaim gets a fresh token and the old holder is stale
update public.storage_deletion_queue set locked_until = now() - interval '1 second' where job_id = :'j_raw';
set local role service_role;
select lock_token as t2, attempts as a2 from public.claim_deletion_jobs(10) \gset
select ok(:'t2'::uuid <> :'t1'::uuid and :'a2'::int = 2, 'an expired lock is reclaimed with a new token and attempts 2');
select is(public.finish_deletion_job(:'j_raw', :'t1'::uuid), 'stale', 'the old lock holder cannot finish the job');
select is(public.fail_deletion_job(:'j_raw', :'t1'::uuid, 'x'), 'stale', 'the old lock holder cannot fail the job');
select is(public.refuse_deletion_job(:'j_raw', :'t1'::uuid, 'x'), 'stale', 'the old lock holder cannot refuse the job');
select is(public.finish_deletion_job(:'j_raw', null), 'stale', 'a null token is stale');
select tests.clear_auth();
select is((select done_at from public.storage_deletion_queue where job_id = :'j_raw'), null, 'stale calls change nothing');

-- not due, and the limit -------------------------------------------------------------
update public.storage_deletion_queue set locked_until = null, next_attempt_at = now() + interval '1 hour' where job_id = :'j_raw';
set local role service_role;
select is((select count(*)::int from public.claim_deletion_jobs(10)), 0, 'a job that is not yet due is not claimed');
select tests.clear_auth();
update public.storage_deletion_queue set next_attempt_at = now() where job_id = :'j_raw';
select private.enqueue_image_job(:'i_act2', 'raw_cleanup', 'sanitized');
select private.enqueue_image_job(:'i_unref', 'image_purge', 'unreferenced');
set local role service_role;
select is((select count(*)::int from public.claim_deletion_jobs(2)), 2, 'p_limit bounds the batch');
select is((select count(*)::int from public.claim_deletion_jobs(0)), 0, 'p_limit 0 claims nothing');
select is((select count(*)::int from public.claim_deletion_jobs(10)), 1, 'the remaining due job is still claimable');
select tests.clear_auth();
delete from public.storage_deletion_queue;

-- precondition table ----------------------------------------------------------------
-- raw_cleanup: any status except pending
select private.enqueue_image_job(:'i_pend', 'raw_cleanup', 'sanitized');
select private.enqueue_image_job(:'i_fail', 'raw_cleanup', 'sanitized');
-- image_purge
select private.enqueue_image_job(:'i_unref', 'image_purge', 'unreferenced');
select private.enqueue_image_job(:'i_block', 'image_purge', 'admin');
select private.enqueue_image_job(:'i_fail', 'image_purge', 'processing_failed');
select private.enqueue_image_job(:'i_act2', 'image_purge', 'unreferenced');   -- image still active
select private.enqueue_image_job(:'i_pend', 'image_purge', 'unreferenced');   -- image still pending
select private.enqueue_image_job(:'i_slot', 'image_purge', 'unreferenced');   -- slot row remains
create temp table claimed on commit drop as select * from public.claim_deletion_jobs(0) where false;
grant all on claimed to service_role;
set local role service_role;
insert into claimed select * from public.claim_deletion_jobs(100);
select tests.clear_auth();
select is((select count(*)::int from claimed), 8, 'all eight jobs are claimed');
select is((select precondition_ok from claimed where image_id = :'i_pend' and job_type = 'raw_cleanup'), false, 'raw_cleanup of a pending image is refused');
select is((select raw_object from claimed where image_id = :'i_pend' and job_type = 'raw_cleanup'), null, 'a refused job names nothing to delete');
select is((select precondition_ok from claimed where image_id = :'i_fail' and job_type = 'raw_cleanup'), true, 'raw_cleanup of a failed image passes');
select is((select row(precondition_ok, raw_object is not null, pin_object, purge_prefix = :'i_unref' || '/')::text from claimed where image_id = :'i_unref'),
          '(t,t,,t)', 'image_purge of an unreferenced image deletes the raw file and the processed folder');
select is((select precondition_ok from claimed where image_id = :'i_block'), true, 'image_purge of a blocked image passes');
select is((select precondition_ok from claimed where image_id = :'i_fail' and job_type = 'image_purge'), true, 'image_purge of a failed image passes');
select is((select precondition_ok from claimed where image_id = :'i_act2' and job_type = 'image_purge'), false, 'image_purge of an active image is refused');
select is((select precondition_ok from claimed where image_id = :'i_pend' and job_type = 'image_purge'), false, 'image_purge of a pending image is refused');
select is((select row(precondition_ok, refusal_reason)::text from claimed where image_id = :'i_slot'),
          '(f,"image_purge requires an image without slots")', 'image_purge with a slot row is refused');
select ok((select bool_and(raw_object is null and pin_object is null and purge_prefix is null) from claimed where not precondition_ok),
          'no refused job names any object');
drop table claimed;
delete from public.storage_deletion_queue;

-- image_purge of a deleted image still passes (idempotent rerun at the final pass)
update public.images set status = 'deleted' where image_id = :'i_unref';
select private.enqueue_image_job(:'i_unref', 'image_purge', 'unreferenced');
set local role service_role;
select is((select precondition_ok from public.claim_deletion_jobs(10)), true, 'image_purge of a deleted image passes');
select tests.clear_auth();
delete from public.storage_deletion_queue;

-- artifact_cleanup ------------------------------------------------------------------
select gen_random_uuid() as tk_old, gen_random_uuid() as tk_cur \gset
update public.images set processing_token = :'tk_cur', processing_lease_until = now() + interval '2 minutes' where image_id = :'i_pend';
update public.images set processing_token = :'tk_cur', processing_lease_until = now() - interval '1 minute' where image_id = :'i_act2';
create function pg_temp.mk_art(p_image uuid, p_path text) returns bigint language sql as $$
  insert into public.storage_deletion_queue (image_id, job_type, object_path, reason)
  values (p_image, 'artifact_cleanup', p_path, 'orphan') returning job_id $$;
select pg_temp.mk_art(:'i_pend', :'i_pend' || '/' || :'tk_old' || '.webp') as ja_ok \gset
select pg_temp.mk_art(:'i_pend', :'i_pend' || '/' || :'tk_cur' || '.webp') as ja_live \gset
select pg_temp.mk_art(:'i_act2', :'i_act2' || '/' || :'tk_cur' || '.webp') as ja_expired \gset
select pg_temp.mk_art(:'i_act', (select storage_path from public.images where image_id = :'i_act')) as ja_storage \gset
select pg_temp.mk_art(:'i_pend', :'i_act' || '/' || :'tk_old' || '.webp') as ja_other \gset
select pg_temp.mk_art(:'i_pend', :'i_pend' || '/' || upper(:'tk_old') || '.webp') as ja_upper \gset
select pg_temp.mk_art(:'i_pend', :'i_pend' || '/' || :'tk_old' || '.png') as ja_ext \gset
select pg_temp.mk_art(:'i_pend', :'i_pend' || '/../' || :'tk_old' || '.webp') as ja_trav \gset
select pg_temp.mk_art(:'i_pend', :'i_pend' || '/' || :'tk_old') as ja_noext \gset
create temp table claimed2 on commit drop as select * from public.claim_deletion_jobs(0) where false;
grant all on claimed2 to service_role;
set local role service_role;
insert into claimed2 select * from public.claim_deletion_jobs(100);
select tests.clear_auth();
select is((select count(*)::int from claimed2), 9, 'all artifact jobs are claimed');
select is((select row(precondition_ok, pin_object = :'i_pend' || '/' || :'tk_old' || '.webp', raw_object, purge_prefix)::text from claimed2 where job_id = :'ja_ok'),
          '(t,t,,)', 'a stray file of an old token passes and exactly that object is named');
select is((select precondition_ok from claimed2 where job_id = :'ja_live'), false, 'the current token with a valid lease is refused');
select is((select precondition_ok from claimed2 where job_id = :'ja_expired'), true, 'the current token with an expired lease passes');
select is((select precondition_ok from claimed2 where job_id = :'ja_storage'), false, 'the image storage_path is refused');
select is((select precondition_ok from claimed2 where job_id = :'ja_other'), false, 'a path of another image is refused');
select is((select precondition_ok from claimed2 where job_id = :'ja_upper'), false, 'an upper-case token is refused');
select is((select precondition_ok from claimed2 where job_id = :'ja_ext'), false, 'a path without .webp is refused');
select is((select precondition_ok from claimed2 where job_id = :'ja_trav'), false, 'a path with .. is refused');
select is((select precondition_ok from claimed2 where job_id = :'ja_noext'), false, 'a path without extension is refused');
drop table claimed2;
delete from public.storage_deletion_queue;

-- refuse -----------------------------------------------------------------------------
select private.enqueue_image_job(:'i_act2', 'image_purge', 'unreferenced');
set local role service_role;
select job_id as jr, lock_token as tr from public.claim_deletion_jobs(10) \gset
select is(public.refuse_deletion_job(:'jr', :'tr'::uuid, 'image_purge requires status X'), 'refused', 'refuse_deletion_job refuses a claimed job');
select tests.clear_auth();
select is((select row(done_at is not null, locked_until, lock_token)::text from public.storage_deletion_queue where job_id = :'jr'), '(t,,)', 'the refused job is closed and unlocked');
select is((select row(alert_type, image_id, resolved_at)::text from public.storage_alerts where job_id = :'jr'),
          format('(job_precondition_refused,%s,)', :'i_act2'), 'a job_precondition_refused alert is raised');
select is((select status from public.images where image_id = :'i_act2'), 'active', 'a refused job changes nothing about the image');

-- finish and the final pass ---------------------------------------------------------
select private.enqueue_image_job(:'i_block', 'image_purge', 'admin');
update public.storage_deletion_queue set final_pass_after = now() + interval '1 hour' where image_id = :'i_block' and done_at is null;
select job_id as jf from public.storage_deletion_queue where image_id = :'i_block' and done_at is null \gset
select private.raise_storage_alert('job_max_attempts', :'i_block', :'jf', 'earlier failure');
set local role service_role;
select lock_token as tf from public.claim_deletion_jobs(10) \gset
select is(public.finish_deletion_job(:'jf', :'tf'::uuid), 'final_pass_pending', 'before final_pass_after the job is not completed');
select tests.clear_auth();
select is((select row(done_at, locked_until, lock_token, attempts, next_attempt_at = final_pass_after)::text from public.storage_deletion_queue where job_id = :'jf'),
          '(,,,0,t)', 'the job stays open, unlocked and is rescheduled for final_pass_after');
select is((select status from public.images where image_id = :'i_block'), 'blocked', 'the image is not marked deleted before the final pass');
select is((select resolved_at from public.storage_alerts where job_id = :'jf'), null, 'alerts stay open before the final pass');
set local role service_role;
select is((select count(*)::int from public.claim_deletion_jobs(10)), 0, 'the job is not due before final_pass_after');
select tests.clear_auth();
update public.storage_deletion_queue set final_pass_after = now() where job_id = :'jf';
update public.storage_deletion_queue set next_attempt_at = now() where job_id = :'jf';
set local role service_role;
select lock_token as tf2 from public.claim_deletion_jobs(10) \gset
select is(public.finish_deletion_job(:'jf', :'tf2'::uuid), 'completed', 'at final_pass_after the job completes');
select tests.clear_auth();
select is((select row(status, raw_path)::text from public.images where image_id = :'i_block'), '(deleted,)', 'image_purge sets the image to deleted and clears raw_path');
select ok((select done_at is not null and lock_token is null from public.storage_deletion_queue where job_id = :'jf'), 'done_at is set');
select ok((select resolved_at is not null from public.storage_alerts where job_id = :'jf'), 'completion resolves the job alerts');
select lives_ok(format('select private.enqueue_image_job(%L, ''image_purge'', ''admin'')', :'i_block'), 'a later job for the same image and type is allowed');
delete from public.storage_deletion_queue where done_at is null;

select private.enqueue_image_job(:'i_act', 'raw_cleanup', 'sanitized');
set local role service_role;
select job_id as jc, lock_token as tc from public.claim_deletion_jobs(10) \gset
select is(public.finish_deletion_job(:'jc', :'tc'::uuid), 'completed', 'raw_cleanup completes');
select tests.clear_auth();
select is((select row(status, raw_path)::text from public.images where image_id = :'i_act'), '(active,)', 'raw_cleanup clears raw_path and keeps the status');

-- failure, back-off and the alert after 10 attempts ----------------------------------
select private.enqueue_image_job(:'i_fail', 'image_purge', 'processing_failed');
select job_id as jb from public.storage_deletion_queue where image_id = :'i_fail' and done_at is null and job_type = 'image_purge' \gset
update public.storage_deletion_queue set attempts = 0 where job_id = :'jb';
set local role service_role;
select lock_token as tb from public.claim_deletion_jobs(10) \gset
select is(public.fail_deletion_job(:'jb', :'tb'::uuid, 'boom ' || 'Bearer abc.def.ghi'), 'rescheduled', 'a failed job is rescheduled');
select tests.clear_auth();
select is((select row(attempts, next_attempt_at = now() + interval '2 minutes', locked_until, lock_token)::text from public.storage_deletion_queue where job_id = :'jb'),
          '(1,t,,)', 'the first failure backs off 2 minutes and releases the lock');
select is((select last_error from public.storage_deletion_queue where job_id = :'jb'), 'boom [redacted]', 'last_error is sanitised');
select is((select count(*)::int from public.storage_alerts where job_id = :'jb'), 0, 'no alert before the 10th attempt');
update public.storage_deletion_queue set attempts = 2, next_attempt_at = now() where job_id = :'jb';
set local role service_role;
select lock_token as tb3 from public.claim_deletion_jobs(10) \gset
select public.fail_deletion_job(:'jb', :'tb3'::uuid, 'again');
select tests.clear_auth();
select is((select row(attempts, next_attempt_at = now() + interval '8 minutes')::text from public.storage_deletion_queue where job_id = :'jb'), '(3,t)', 'the back-off grows (attempt 3: 8 minutes)');
update public.storage_deletion_queue set attempts = 8, next_attempt_at = now() where job_id = :'jb';
set local role service_role;
select lock_token as tb9 from public.claim_deletion_jobs(10) \gset
select public.fail_deletion_job(:'jb', :'tb9'::uuid, 'again');
select tests.clear_auth();
select is((select count(*)::int from public.storage_alerts where job_id = :'jb'), 0, 'no alert after the 9th attempt');
update public.storage_deletion_queue set next_attempt_at = now() where job_id = :'jb';
set local role service_role;
select lock_token as tb10 from public.claim_deletion_jobs(10) \gset
select public.fail_deletion_job(:'jb', :'tb10'::uuid, 'again');
select tests.clear_auth();
select is((select row(alert_type, image_id)::text from public.storage_alerts where job_id = :'jb'), format('(job_max_attempts,%s)', :'i_fail'), 'the 10th attempt raises a job_max_attempts alert');
select is((select done_at from public.storage_deletion_queue where job_id = :'jb'), null, 'the job stays open after the alert');
update public.storage_deletion_queue set attempts = 20, next_attempt_at = now() where job_id = :'jb';
set local role service_role;
select lock_token as tb21 from public.claim_deletion_jobs(10) \gset
select public.fail_deletion_job(:'jb', :'tb21'::uuid, 'again');
select tests.clear_auth();
select is((select row(attempts, next_attempt_at = now() + interval '6 hours')::text from public.storage_deletion_queue where job_id = :'jb'), '(21,t)', 'the back-off is capped at 6 hours');
select is((select count(*)::int from public.storage_alerts where job_id = :'jb'), 1, 'the max-attempts alert is raised only once');

-- fail_image raises processing_failed ------------------------------------------------
select tests.authenticate_as(:'a');
select image_id as i_new from public.request_upload(:'pa', 'image/jpeg', 1000) \gset
select tests.clear_auth();
set local role service_role;
select public.claim_image_processing(:'i_new') ->> 'token' as tn \gset
select is(public.fail_image(:'i_new', :'tn'::uuid) ->> 'result', 'failed', 'fail_image still fails the image');
select is(public.fail_image(:'i_new', :'tn'::uuid) ->> 'result', 'already_failed', 'a repeated fail_image is idempotent');
select tests.clear_auth();
select is((select count(*)::int from public.storage_alerts where image_id = :'i_new' and alert_type = 'processing_failed' and detail not like '%' || :'tn' || '%'), 1,
          'fail_image raises exactly one processing_failed alert without a token');

select * from finish();
rollback;
