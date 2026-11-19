-- Step E (accounts-and-pins, task 18.6): daily storage reconciliation and abandoned
-- uploads (Baseline 6.7, design "Scheduled Jobs" and Property 25, Requirement 17.10,
-- 17.27, 20.10, 20.11, 20.13).
--
-- Everything here works in SQL. The reconciler only reads storage.objects and writes
-- deletion jobs and alerts. It never deletes a file; the Storage_Worker does that, and
-- re-checks every precondition under lock.
--
-- Classification of one object older than 24 hours (the object's own created_at):
--   pin-images/{image_id}/{token}.webp
--     image unknown, or name not of that exact shape ............ alert unknown_image_object
--     image active or pending
--        name = storage_path ................................... keep
--        token = processing_token with a valid lease .............. keep (held by a processor)
--        anything else ......................................... artifact_cleanup (exact path)
--     image unreferenced, failed, blocked or deleted ............ image_purge
--   uploads-raw/{uploader_id}/{image_id}
--     image unknown, or name not of that shape .................. alert unknown_image_object
--     image pending ............................................. keep (abandoned-uploads handles it)
--     image active .............................................. raw_cleanup
--     image unreferenced, failed, blocked or deleted ............ image_purge
-- An image_purge is scheduled only while the image has no pin_images rows (the worker
-- would refuse it otherwise). A raw object whose image has raw_path null (for example a
-- late upload after raw_cleanup) gets raw_path restored to the object name so that the
-- worker can delete it; a raw_path naming a different object is reported as unknown.
--
-- Alerts: an unknown object raises one unknown_image_object alert (detail names bucket
-- and object; no second open alert for the same object). An active image older than
-- 24 hours whose processed file is missing raises one unknown_image_object alert with the
-- detail 'missing_file: ...' (the design defines no separate alert type) and is
-- deduplicated per image. Open alerts whose condition has gone are resolved by the system.

create function private.reconcile_storage()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  c_uuid constant text := '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  o record;
  m text[];
  v_img public.images%rowtype;
  v_detail text;
  v_job text;
  v_token uuid;
  n_artifact int := 0;
  n_raw int := 0;
  n_purge int := 0;
  n_unknown int := 0;
  n_missing int := 0;
  n_resolved int := 0;
  v_n int;
begin
  for o in
    select ob.bucket_id, ob.name from storage.objects ob
     where ob.bucket_id in ('pin-images', 'uploads-raw')
       and ob.created_at < now() - interval '24 hours'
     order by ob.bucket_id, ob.name
  loop
    m := case o.bucket_id
           when 'pin-images' then regexp_match(o.name, '^(' || c_uuid || ')/(' || c_uuid || ')\.webp$')
           else regexp_match(o.name, '^(' || c_uuid || ')/(' || c_uuid || ')$')
         end;
    v_img := null;
    if m is not null then
      select * into v_img from public.images i
       where i.image_id = (case o.bucket_id when 'pin-images' then m[1] else m[2] end)::uuid;
    end if;

    v_job := null;
    if v_img.image_id is null then
      v_job := 'unknown';
    elsif v_img.status in ('unreferenced', 'failed', 'blocked', 'deleted') then
      if not exists (select 1 from public.pin_images s where s.image_id = v_img.image_id) then
        v_job := 'image_purge';
      end if;
    elsif o.bucket_id = 'pin-images' then
      v_token := m[2]::uuid;
      if o.name is not distinct from v_img.storage_path
         or (v_img.processing_token = v_token
             and v_img.processing_lease_until is not null and v_img.processing_lease_until > now()) then
        v_job := null; -- keep
      else
        v_job := 'artifact_cleanup';
      end if;
    elsif v_img.status = 'active' then
      v_job := 'raw_cleanup';
    end if; -- pending raw object: keep

    -- A raw object that the worker could not find through images.raw_path.
    if v_job in ('raw_cleanup', 'image_purge') and o.bucket_id = 'uploads-raw'
       and v_img.raw_path is distinct from o.name then
      if v_img.raw_path is null then
        update public.images set raw_path = o.name where image_id = v_img.image_id and raw_path is null;
      else
        v_job := 'unknown';
      end if;
    end if;

    if v_job = 'unknown' then
      v_detail := 'unknown image object bucket=' || o.bucket_id || ' name=' || o.name;
      if not exists (select 1 from public.storage_alerts a
                      where a.alert_type = 'unknown_image_object' and a.resolved_at is null
                        and a.detail = private.sanitize_alert_detail(v_detail)) then
        perform private.raise_storage_alert('unknown_image_object', null, null, v_detail);
        n_unknown := n_unknown + 1;
      end if;
    elsif v_job = 'artifact_cleanup' then
      insert into public.storage_deletion_queue (image_id, job_type, object_path, reason, final_pass_after)
      values (v_img.image_id, 'artifact_cleanup', o.name, 'orphan',
              greatest(now(), v_img.upload_window_ends_at, coalesce(v_img.processing_lease_until, now())))
      on conflict (job_type, object_path) where done_at is null and job_type = 'artifact_cleanup' do nothing;
      get diagnostics v_n = row_count;
      n_artifact := n_artifact + v_n;
    elsif v_job in ('raw_cleanup', 'image_purge') then
      select count(*) into v_n from public.storage_deletion_queue q
       where q.image_id = v_img.image_id and q.job_type = v_job and q.done_at is null;
      perform private.enqueue_image_job(v_img.image_id, v_job, 'orphan');
      if v_n = 0 then
        if v_job = 'raw_cleanup' then n_raw := n_raw + 1; else n_purge := n_purge + 1; end if;
      end if;
    end if;
  end loop;

  -- Active images older than 24 hours whose processed file is missing.
  for v_img in
    select i.* from public.images i
     where i.status = 'active' and i.created_at < now() - interval '24 hours'
       and not exists (select 1 from storage.objects ob
                        where ob.bucket_id = 'pin-images' and ob.name = i.storage_path)
  loop
    if not exists (select 1 from public.storage_alerts a
                    where a.alert_type = 'unknown_image_object' and a.resolved_at is null
                      and a.image_id = v_img.image_id and a.detail like 'missing_file:%') then
      perform private.raise_storage_alert('unknown_image_object', v_img.image_id, null,
        'missing_file: active image has no file in pin-images');
      n_missing := n_missing + 1;
    end if;
  end loop;

  -- Resolve alerts whose condition is gone (system only, Requirement 20.20).
  update public.storage_alerts a set resolved_at = now()
   where a.alert_type = 'unknown_image_object' and a.resolved_at is null
     and a.detail like 'unknown image object bucket=%'
     and not exists (select 1 from storage.objects ob
                      where ob.bucket_id in ('pin-images', 'uploads-raw')
                        and private.sanitize_alert_detail('unknown image object bucket=' || ob.bucket_id || ' name=' || ob.name) = a.detail);
  get diagnostics v_n = row_count;
  n_resolved := v_n;
  update public.storage_alerts a set resolved_at = now()
   where a.alert_type = 'unknown_image_object' and a.resolved_at is null
     and a.detail like 'missing_file:%'
     and not exists (select 1 from public.images i
                      where i.image_id = a.image_id and i.status = 'active'
                        and not exists (select 1 from storage.objects ob
                                         where ob.bucket_id = 'pin-images' and ob.name = i.storage_path));
  get diagnostics v_n = row_count;
  n_resolved := n_resolved + v_n;

  return jsonb_build_object('artifact_cleanup', n_artifact, 'raw_cleanup', n_raw, 'image_purge', n_purge,
                            'unknown_alerts', n_unknown, 'missing_file_alerts', n_missing, 'resolved_alerts', n_resolved);
end $$;
revoke execute on function private.reconcile_storage() from public, anon, authenticated;

select cron.schedule('reconcile-storage', '17 3 * * *', 'select private.reconcile_storage()');

-- Abandoned uploads (Requirement 17.10, 17.27) ------------------------------------------
-- A pending image older than 3 hours becomes failed: lease ended, reserved slot removed,
-- image_purge enqueued (the same steps as fail_image, without an alert). Returns the count.
create function private.fail_abandoned_uploads()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_n integer := 0;
begin
  for v_id in
    select i.image_id from public.images i
     where i.status = 'pending' and i.created_at < now() - interval '3 hours'
     order by i.created_at
       for update skip locked
  loop
    update public.images set status = 'failed', processing_lease_until = now() where image_id = v_id;
    delete from public.pin_images where image_id = v_id;
    perform private.enqueue_image_job(v_id, 'image_purge', 'processing_failed');
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke execute on function private.fail_abandoned_uploads() from public, anon, authenticated;

select cron.schedule('abandoned-uploads', '*/15 * * * *', 'select private.fail_abandoned_uploads()');
