-- Step E (accounts-and-pins, task 18.4): deletion queue worker
-- (Baseline 6.6, design "Deletion Queue and Final Pass", Requirement 20.1 to 20.9,
-- Properties 23 and 24).
--
-- The database side of the Storage_Worker. The Edge Function storage-worker
-- (supabase/functions/storage-worker) claims jobs, deletes the objects and reports
-- back. Every function here is service_role only.
--
-- Job lifecycle
--   claim_deletion_jobs   locks due jobs (FOR UPDATE SKIP LOCKED, 5 minute lease, fresh
--                         lock token, attempts + 1) and re-checks the precondition table
--                         under lock. It returns what to delete, or a refusal reason.
--   finish_deletion_job   completes the job when now() >= final_pass_after, otherwise
--                         keeps it open for a final pass at final_pass_after.
--   fail_deletion_job     retry with growing back-off; alert after 10 attempts.
--   refuse_deletion_job   precondition violated: alert, nothing deleted, job closed.
-- Finish, fail and refuse only act while the caller still holds the job's lock token,
-- so a worker whose lease expired and was reclaimed cannot change the job.
--
-- attempts counts attempts since the last success: a successful run that has to wait
-- for the final pass resets it to 0.

alter table public.storage_deletion_queue add column lock_token uuid;

-- claim_deletion_jobs ---------------------------------------------------------------
-- Columns: raw_object is the object name in bucket uploads-raw, pin_object an exact object
-- name in bucket pin-images, purge_prefix a folder in pin-images whose objects are all
-- deleted. All three are null when precondition_ok is false.
create function public.claim_deletion_jobs(p_limit int default 10)
returns table (job_id bigint, image_id uuid, job_type text, lock_token uuid, attempts int,
               precondition_ok boolean, refusal_reason text,
               raw_object text, pin_object text, purge_prefix text)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  v_job public.storage_deletion_queue%rowtype;
  v_img public.images%rowtype;
  v_token uuid;
  v_attempts int;
  v_ok boolean;
  v_reason text;
  v_raw text;
  v_pin text;
  v_prefix text;
  v_path_token text;
begin
  for v_job in
    select q.* from public.storage_deletion_queue q
     where q.done_at is null
       and q.next_attempt_at <= now()
       and (q.locked_until is null or q.locked_until < now())
     order by q.next_attempt_at, q.job_id
     limit least(greatest(coalesce(p_limit, 10), 0), 100)
       for update skip locked
  loop
    v_token := gen_random_uuid();
    update public.storage_deletion_queue
       set locked_until = now() + interval '5 minutes', lock_token = v_token, attempts = attempts + 1
     where job_id = v_job.job_id
    returning attempts into v_attempts;

    v_ok := false; v_reason := null; v_raw := null; v_pin := null; v_prefix := null;
    -- Preconditions are checked with the image locked (FOR SHARE), so the check cannot
    -- race with retire_image or activate_image (FOR UPDATE).
    select * into v_img from public.images i where i.image_id = v_job.image_id for share;
    if not found then
      v_reason := 'image not found';
    elsif v_job.job_type = 'raw_cleanup' then
      if v_img.status = 'pending' then
        v_reason := 'raw_cleanup requires a non-pending image';
      else
        v_ok := true;
        v_raw := v_img.raw_path;
      end if;
    elsif v_job.job_type = 'image_purge' then
      if v_img.status not in ('unreferenced', 'blocked', 'failed', 'deleted') then
        v_reason := 'image_purge requires status unreferenced, blocked, failed or deleted';
      elsif exists (select 1 from public.pin_images s where s.image_id = v_job.image_id) then
        v_reason := 'image_purge requires an image without slots';
      else
        v_ok := true;
        v_raw := v_img.raw_path;
        v_prefix := v_job.image_id::text || '/';
      end if;
    else -- artifact_cleanup
      v_path_token := substring(v_job.object_path from
        '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\.webp$');
      if v_path_token is null or v_job.object_path not like v_job.image_id::text || '/%' then
        v_reason := 'artifact path is not {image_id}/{token}.webp for this image';
      elsif v_job.object_path is not distinct from v_img.storage_path then
        v_reason := 'artifact path is the image storage path';
      elsif v_img.processing_token is not null and v_img.processing_token::text = v_path_token
            and v_img.processing_lease_until is not null and v_img.processing_lease_until > now() then
        v_reason := 'artifact belongs to the current processing token with a valid lease';
      else
        v_ok := true;
        v_pin := v_job.object_path;
      end if;
    end if;

    return query select v_job.job_id, v_job.image_id, v_job.job_type, v_token, v_attempts,
                        v_ok, v_reason, v_raw, v_pin, v_prefix;
  end loop;
end $$;

-- finish_deletion_job ---------------------------------------------------------------
-- Results: completed, final_pass_pending, stale (lock token no longer current).
create function public.finish_deletion_job(p_job_id bigint, p_lock_token uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_job public.storage_deletion_queue%rowtype;
begin
  select * into v_job from public.storage_deletion_queue q
   where q.job_id = p_job_id and q.done_at is null
     and p_lock_token is not null and q.lock_token = p_lock_token
     for update;
  if not found then
    return 'stale';
  end if;
  if now() < v_job.final_pass_after then
    update public.storage_deletion_queue
       set locked_until = null, lock_token = null, attempts = 0, last_error = null,
           next_attempt_at = v_job.final_pass_after
     where job_id = p_job_id;
    return 'final_pass_pending';
  end if;
  if v_job.job_type = 'raw_cleanup' then
    update public.images set raw_path = null where image_id = v_job.image_id;
  elsif v_job.job_type = 'image_purge' then
    update public.images set status = 'deleted', raw_path = null
     where image_id = v_job.image_id and status in ('unreferenced', 'blocked', 'failed', 'deleted');
  end if;
  update public.storage_deletion_queue
     set done_at = now(), locked_until = null, lock_token = null, last_error = null
   where job_id = p_job_id;
  perform private.resolve_storage_alerts_for_job(p_job_id);
  return 'completed';
end $$;

-- fail_deletion_job -----------------------------------------------------------------
-- Back-off: 2^attempts minutes, at most 6 hours. The 10th attempt raises one
-- job_max_attempts alert; the job stays open and keeps retrying.
-- Results: rescheduled, stale.
create function public.fail_deletion_job(p_job_id bigint, p_lock_token uuid, p_error text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_job public.storage_deletion_queue%rowtype;
  v_error text := private.sanitize_alert_detail(p_error);
begin
  select * into v_job from public.storage_deletion_queue q
   where q.job_id = p_job_id and q.done_at is null
     and p_lock_token is not null and q.lock_token = p_lock_token
     for update;
  if not found then
    return 'stale';
  end if;
  update public.storage_deletion_queue
     set locked_until = null, lock_token = null, last_error = v_error,
         next_attempt_at = now() + least(interval '1 minute' * power(2, least(v_job.attempts, 20)), interval '6 hours')
   where job_id = p_job_id;
  if v_job.attempts >= 10 and not exists (
       select 1 from public.storage_alerts a where a.job_id = p_job_id and a.alert_type = 'job_max_attempts') then
    perform private.raise_storage_alert('job_max_attempts', v_job.image_id, p_job_id,
      'deletion job ' || v_job.job_type || ' failed ' || v_job.attempts || ' times: ' || coalesce(v_error, 'unknown error'));
  end if;
  return 'rescheduled';
end $$;

-- refuse_deletion_job ---------------------------------------------------------------
-- A precondition failed: raise an alert, delete nothing and close the job (it cannot
-- become valid by retrying; the reconciler schedules a correct job if one is needed).
-- Results: refused, stale.
create function public.refuse_deletion_job(p_job_id bigint, p_lock_token uuid, p_reason text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_job public.storage_deletion_queue%rowtype;
  v_reason text := private.sanitize_alert_detail(p_reason);
begin
  select * into v_job from public.storage_deletion_queue q
   where q.job_id = p_job_id and q.done_at is null
     and p_lock_token is not null and q.lock_token = p_lock_token
     for update;
  if not found then
    return 'stale';
  end if;
  update public.storage_deletion_queue
     set done_at = now(), locked_until = null, lock_token = null, last_error = 'refused: ' || coalesce(v_reason, 'precondition violated')
   where job_id = p_job_id;
  perform private.raise_storage_alert('job_precondition_refused', v_job.image_id, p_job_id,
    v_job.job_type || ' refused: ' || coalesce(v_reason, 'precondition violated'));
  return 'refused';
end $$;

revoke execute on function public.claim_deletion_jobs(int) from public, anon, authenticated;
revoke execute on function public.finish_deletion_job(bigint, uuid) from public, anon, authenticated;
revoke execute on function public.fail_deletion_job(bigint, uuid, text) from public, anon, authenticated;
revoke execute on function public.refuse_deletion_job(bigint, uuid, text) from public, anon, authenticated;
grant execute on function public.claim_deletion_jobs(int) to service_role;
grant execute on function public.finish_deletion_job(bigint, uuid) to service_role;
grant execute on function public.fail_deletion_job(bigint, uuid, text) to service_role;
grant execute on function public.refuse_deletion_job(bigint, uuid, text) to service_role;

-- fail_image: now raises a processing_failed alert (design "Processing failures") -------
-- Identical to the version in 20261119121000_upload_pipeline.sql except for the alert,
-- which is raised only when the image actually becomes failed. The detail holds no token.
create or replace function public.fail_image(p_image_id uuid, p_token uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_img public.images%rowtype;
begin
  select * into v_img from public.images i where i.image_id = p_image_id for update;
  if not found then
    return jsonb_build_object('result', 'not_found');
  end if;
  if v_img.status = 'failed' then
    return jsonb_build_object('result', 'already_failed');
  end if;
  if v_img.status <> 'pending' or p_token is null or v_img.processing_token is distinct from p_token then
    return jsonb_build_object('result', 'refused', 'status', v_img.status);
  end if;
  update public.images set status = 'failed', processing_lease_until = now() where image_id = p_image_id;
  delete from public.pin_images where image_id = p_image_id;
  perform private.enqueue_image_job(p_image_id, 'image_purge', 'processing_failed');
  perform private.raise_storage_alert('processing_failed', p_image_id, null, 'fail_image: permanent processing error');
  return jsonb_build_object('result', 'failed');
end $$;

-- Scheduled tick ---------------------------------------------------------------------
-- Every minute pg_cron calls the Edge Function through pg_net. The function URL and the
-- service key come from Supabase Vault (names storage_worker_url and
-- storage_worker_service_key); nothing is stored in git. If either secret is missing, or
-- no job is due, the tick does nothing. pg_net is asynchronous: a failed request is
-- not an error here, the next tick retries because the jobs stay due.
create function private.storage_worker_tick()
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
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
    timeout_milliseconds := 60000);
end $$;
revoke execute on function private.storage_worker_tick() from public, anon, authenticated;

select cron.schedule('storage-worker-tick', '* * * * *', 'select private.storage_worker_tick()');
