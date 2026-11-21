-- Step E tests (task 18.6): daily reconciliation and abandoned uploads
-- (Requirement 17.10, 17.27, 20.10, 20.11, 20.13, Property 25).
begin;
select plan(43);

select tests.create_user('rc_a@example.test', true, 'rc_a') as a \gset
select tests.authenticate_as(:'a');
select public.create_pin('Pin RC', 57.0, 16.0, 'no', null, null, 'private') as pa \gset
select public.create_pin('Pin RC2', 57.1, 16.1, 'no', null, null, 'private') as pb \gset
select tests.clear_auth();

create function pg_temp.mk_img(p_status text, p_with_raw boolean default true, p_uid uuid default null, p_pin uuid default null) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into public.images (image_id, uploader_id, uploaded_to_pin_id, raw_path, status, storage_path, upload_window_ends_at, blocked_reason, blocked_at)
  values (v, p_uid, p_pin,
          case when p_with_raw then p_uid::text || '/' || v::text end,
          p_status,
          case when p_status in ('active', 'unreferenced') then v::text || '/' || gen_random_uuid()::text || '.webp' end,
          now() - interval '1 hour',
          case when p_status = 'blocked' then 'admin' end, case when p_status = 'blocked' then now() end);
  return v;
end $$;

create function pg_temp.mk_obj(p_bucket text, p_name text, p_age interval default interval '25 hours') returns void language sql as $$
  insert into storage.objects (bucket_id, name, created_at, updated_at) values (p_bucket, p_name, now() - p_age, now() - p_age);
$$;

create function pg_temp.jobs(p_image uuid, p_type text) returns int language sql as $$
  select count(*)::int from public.storage_deletion_queue where image_id = p_image and job_type = p_type and done_at is null;
$$;

set local storage.allow_delete_query = 'true';
delete from public.storage_deletion_queue;
delete from storage.objects where bucket_id in ('pin-images', 'uploads-raw');

-- Images and objects -----------------------------------------------------------------
-- keep: active image, its own file
select pg_temp.mk_img('active', true, :'a', :'pa') as i_keep \gset
select pg_temp.mk_obj('pin-images', storage_path) from public.images where image_id = :'i_keep';
-- stray artifact of an earlier token of an active image, plus its current file
select pg_temp.mk_img('active', true, :'a', :'pa') as i_stray \gset
select pg_temp.mk_obj('pin-images', storage_path) from public.images where image_id = :'i_stray';
select :'i_stray' || '/' || gen_random_uuid()::text || '.webp' as stray_path \gset
select pg_temp.mk_obj('pin-images', :'stray_path');
-- pending image: current token with a valid lease is kept; an expired lease is not
select pg_temp.mk_img('pending', true, :'a', :'pa') as i_lease \gset
select gen_random_uuid() as tok_lease \gset
update public.images set processing_token = :'tok_lease', processing_lease_until = now() + interval '2 minutes' where image_id = :'i_lease';
select pg_temp.mk_obj('pin-images', :'i_lease' || '/' || :'tok_lease' || '.webp');
select pg_temp.mk_obj('uploads-raw', :'a' || '/' || :'i_lease');   -- raw of a pending image: keep
select pg_temp.mk_img('pending', true, :'a', :'pa') as i_exp \gset
select gen_random_uuid() as tok_exp \gset
update public.images set processing_token = :'tok_exp', processing_lease_until = now() - interval '1 minute' where image_id = :'i_exp';
select pg_temp.mk_obj('pin-images', :'i_exp' || '/' || :'tok_exp' || '.webp');
-- late raw file of an active image
select pg_temp.mk_img('active', true, :'a', :'pa') as i_raw \gset
select pg_temp.mk_obj('pin-images', storage_path) from public.images where image_id = :'i_raw';
select pg_temp.mk_obj('uploads-raw', :'a' || '/' || :'i_raw');
-- late raw file of an active image whose raw_path was cleared by an earlier raw_cleanup
select pg_temp.mk_img('active', false, :'a', :'pa') as i_late \gset
select pg_temp.mk_obj('pin-images', storage_path) from public.images where image_id = :'i_late';
select pg_temp.mk_obj('uploads-raw', :'a' || '/' || :'i_late');
-- retired images with files
select pg_temp.mk_img('unreferenced', true, :'a', :'pa') as i_unref \gset
select pg_temp.mk_obj('pin-images', storage_path) from public.images where image_id = :'i_unref';
select pg_temp.mk_img('failed', true, :'a', :'pa') as i_fail \gset
select pg_temp.mk_obj('uploads-raw', :'a' || '/' || :'i_fail');
select pg_temp.mk_img('blocked', true, :'a', :'pa') as i_block \gset
select pg_temp.mk_obj('pin-images', :'i_block' || '/' || gen_random_uuid()::text || '.webp');
select pg_temp.mk_img('deleted', false, :'a', :'pa') as i_del \gset
select pg_temp.mk_obj('pin-images', :'i_del' || '/' || gen_random_uuid()::text || '.webp');
-- retired image that still has a slot row: no job
select pg_temp.mk_img('active', true, :'a', :'pa') as i_slot \gset
insert into public.pin_images (pin_id, image_id, sort_order, slot_state) values (:'pa', :'i_slot', 0, 'active');
update public.images set status = 'unreferenced' where image_id = :'i_slot';
select pg_temp.mk_obj('pin-images', storage_path) from public.images where image_id = :'i_slot';
-- retired image, file younger than 24 hours: never scheduled
select pg_temp.mk_img('failed', true, :'a', :'pa') as i_young \gset
select pg_temp.mk_obj('uploads-raw', :'a' || '/' || :'i_young', interval '23 hours');
-- unknown objects
select gen_random_uuid() as unk \gset
select pg_temp.mk_obj('pin-images', :'unk' || '/' || gen_random_uuid()::text || '.webp');
select pg_temp.mk_obj('uploads-raw', :'a' || '/' || :'unk');
select pg_temp.mk_obj('pin-images', 'not-an-image-folder/file.webp');
select pg_temp.mk_obj('pin-images', :'i_keep' || '/not-a-token.webp');   -- known image, malformed name

select count(*)::int as obj_before from storage.objects where bucket_id in ('pin-images', 'uploads-raw') \gset

-- grants ------------------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'private.reconcile_storage()', 'execute')
      and not has_function_privilege('authenticated', 'private.reconcile_storage()', 'execute'), 'reconcile_storage is not callable by clients');
select ok(not has_function_privilege('anon', 'private.fail_abandoned_uploads()', 'execute')
      and not has_function_privilege('authenticated', 'private.fail_abandoned_uploads()', 'execute'), 'fail_abandoned_uploads is not callable by clients');
select is((select schedule from cron.job where jobname = 'reconcile-storage'), '17 3 * * *', 'reconcile-storage runs daily');
select is((select schedule from cron.job where jobname = 'abandoned-uploads'), '*/15 * * * *', 'abandoned-uploads runs every 15 minutes');

-- first run ---------------------------------------------------------------------------
select private.reconcile_storage() as r1 \gset
select is((select count(*)::int from storage.objects where bucket_id in ('pin-images', 'uploads-raw')), :obj_before, 'the reconciler deletes no object');

select is((select count(*)::int from public.storage_deletion_queue where image_id = :'i_keep'), 0, 'an image''s own file is kept');
select is(pg_temp.jobs(:'i_stray', 'artifact_cleanup'), 1, 'a stray artifact of an active image gets artifact_cleanup');
select is((select object_path from public.storage_deletion_queue where image_id = :'i_stray'), :'stray_path', 'artifact_cleanup names the exact stray path');
select is((select count(*)::int from public.storage_deletion_queue where image_id = :'i_stray'), 1, 'the current file of that image is not scheduled');
select is((select count(*)::int from public.storage_deletion_queue where image_id = :'i_lease'), 0, 'a file of the current token with a valid lease is kept, and so is the raw file of a pending image');
select is(pg_temp.jobs(:'i_exp', 'artifact_cleanup'), 1, 'a file of the current token with an expired lease gets artifact_cleanup');
select is(pg_temp.jobs(:'i_raw', 'raw_cleanup'), 1, 'a late raw file of an active image gets raw_cleanup');
select is(pg_temp.jobs(:'i_late', 'raw_cleanup'), 1, 'raw_cleanup is also scheduled when raw_path was already cleared');
select is((select raw_path from public.images where image_id = :'i_late'), :'a' || '/' || :'i_late', 'raw_path is restored so the worker can delete the late file');
select is(pg_temp.jobs(:'i_unref', 'image_purge'), 1, 'a file of an unreferenced image gets image_purge');
select is(pg_temp.jobs(:'i_fail', 'image_purge'), 1, 'a raw file of a failed image gets image_purge');
select is(pg_temp.jobs(:'i_block', 'image_purge'), 1, 'a file of a blocked image gets image_purge');
select is(pg_temp.jobs(:'i_del', 'image_purge'), 1, 'a file of a deleted image gets image_purge');
select is((select count(*)::int from public.storage_deletion_queue where image_id = :'i_slot'), 0, 'a retired image that still has a slot gets no job');
select is((select count(*)::int from public.storage_deletion_queue where image_id = :'i_young'), 0, 'files younger than 24 hours are never scheduled');
select is((select count(*)::int from public.storage_deletion_queue), 8, 'exactly the expected jobs exist');
select is((select count(*)::int from public.storage_deletion_queue where reason = 'orphan'), 8, 'reconciler jobs carry the reason orphan');
select is((select count(*)::int from public.storage_alerts where alert_type = 'unknown_image_object' and image_id is null and resolved_at is null), 4,
  'unknown ids, unparseable names and malformed names under a known image raise one alert each');
select is((select count(*)::int from public.storage_alerts where alert_type = 'unknown_image_object' and image_id in (:'i_keep', :'i_stray', :'i_lease', :'i_exp', :'i_raw', :'i_late', :'i_unref', :'i_slot')), 0, 'no missing-file alert for images that have their file');
select is((r1::jsonb ->> 'unknown_alerts')::int, 4, 'the result reports the new alerts') from (select :'r1' as r1) s;

-- idempotence -------------------------------------------------------------------------
select private.reconcile_storage() as r2 \gset
select is((select count(*)::int from public.storage_deletion_queue), 8, 'a second run adds no duplicate jobs');
select is((select count(*)::int from public.storage_alerts where alert_type = 'unknown_image_object' and image_id is null), 4, 'a second run adds no duplicate alerts');
select is((select count(*)::int from storage.objects where bucket_id in ('pin-images', 'uploads-raw')), :obj_before, 'nothing deleted by the second run');

-- alert resolution ---------------------------------------------------------------------
delete from storage.objects where bucket_id = 'uploads-raw' and name = :'a' || '/' || :'unk';
select private.reconcile_storage();
select is((select count(*)::int from public.storage_alerts where alert_type = 'unknown_image_object' and image_id is null and resolved_at is null), 3,
  'an alert is resolved when its object no longer exists');
select is((select count(*)::int from public.storage_alerts where alert_type = 'unknown_image_object' and resolved_at is not null), 1, 'exactly the alert of the removed object is resolved');

-- missing file of an active image ------------------------------------------------------
select pg_temp.mk_img('active', true, :'a', :'pa') as i_miss \gset
update public.images set created_at = now() - interval '25 hours' where image_id = :'i_miss';
select private.reconcile_storage();
select is((select count(*)::int from public.storage_alerts where image_id = :'i_miss' and resolved_at is null), 1, 'an active image without its file raises an alert');
select private.reconcile_storage();
select is((select count(*)::int from public.storage_alerts where image_id = :'i_miss'), 1, 'the missing-file alert is not repeated while open');
select pg_temp.mk_obj('pin-images', storage_path) from public.images where image_id = :'i_miss';
select private.reconcile_storage();
select is((select count(*)::int from public.storage_alerts where image_id = :'i_miss' and resolved_at is null), 0, 'the missing-file alert is resolved once the file exists');
select is((select count(*)::int from public.storage_deletion_queue where image_id = :'i_miss'), 0, 'no deletion job for a missing file');

-- Abandoned uploads --------------------------------------------------------------------
select tests.authenticate_as(:'a');
select image_id as u0 from public.request_upload(:'pb', 'image/jpeg', 1000) \gset
select image_id as u1 from public.request_upload(:'pb', 'image/jpeg', 1000) \gset
select image_id as u2 from public.request_upload(:'pb', 'image/jpeg', 1000) \gset
select image_id as u3 from public.request_upload(:'pb', 'image/jpeg', 1000) \gset
select image_id as u4 from public.request_upload(:'pb', 'image/jpeg', 1000) \gset
select image_id as u5 from public.request_upload(:'pb', 'image/jpeg', 1000) \gset
select image_id as u6 from public.request_upload(:'pb', 'image/jpeg', 1000) \gset
select tests.clear_auth();
select tests.authenticate_as(:'a');
select throws_ok(format('select * from public.request_upload(%L, ''image/jpeg'', 1000)', :'pb'), null, null, 'the pin is full before the cleanup');
select tests.clear_auth();

update public.images set created_at = now() - interval '2 hours 59 minutes' where image_id = :'u0';
update public.images set created_at = now() - interval '3 hours 1 minute' where image_id = :'u1';
update public.images set processing_token = gen_random_uuid(), processing_lease_until = now() + interval '1 minute' where image_id = :'u1';
-- The local database may hold old pending test images of other tests (more than 3 hours old).
-- Inside this rolled-back transaction they are made "young" so that only this test's images count.
update public.images set created_at = now() where status = 'pending' and created_at < now() - interval '3 hours'
  and image_id not in (:'u0', :'u1');
select private.fail_abandoned_uploads() as n_ab \gset
select is(:'n_ab'::int, 1, 'exactly one abandoned upload is failed');
select is((select status from public.images where image_id = :'u0'), 'pending', 'a pending image of 2 h 59 min is kept');
select is((select status from public.images where image_id = :'u1'), 'failed', 'a pending image of 3 h 1 min is failed');
select ok((select processing_lease_until <= now() from public.images where image_id = :'u1'), 'its lease is ended');
select is((select count(*)::int from public.pin_images where image_id = :'u1'), 0, 'its reserved slot is removed');
select is(pg_temp.jobs(:'u1', 'image_purge'), 1, 'image_purge is enqueued');
select is(private.fail_abandoned_uploads(), 0, 'a second run changes nothing');
select tests.authenticate_as(:'a');
select lives_ok(format('select * from public.request_upload(%L, ''image/jpeg'', 1000)', :'pb'), 'the freed slot can be used by a new request_upload');
select tests.clear_auth();

select * from finish();
rollback;
