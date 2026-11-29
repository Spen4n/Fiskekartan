-- Run destructive-path assertions only in the explicitly marked FL5 disposable test project.
\set ON_ERROR_STOP on
select to_regclass('tests.fl5_disposable') is not null as fl5_lab \gset
\if :fl5_lab
begin;
select no_plan();
create function tests.fl5_prepare(cid bigint, action text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare d jsonb:=public.moderation_case(cid);
begin return public.moderation_prepare(cid,action,(d->>'version')::int,d->>'target_stamp'); end $$;
grant execute on function tests.fl5_prepare(bigint,text) to authenticated;
select tests.create_user(gen_random_uuid()::text||'@example.test') own,
       tests.create_user(gen_random_uuid()::text||'@example.test') member,
       tests.create_user(gen_random_uuid()::text||'@example.test') another,
       tests.create_user(gen_random_uuid()::text||'@example.test') staff,
       tests.create_user(gen_random_uuid()::text||'@example.test') modid \gset
select tests.make_admin(:'staff');
-- A verified test factor is required even for grants made by a real administrator.
insert into auth.mfa_factors(id,user_id,factor_type,status,created_at,updated_at,secret)
values(gen_random_uuid(),:'modid','totp','verified',now(),now(),'disposable-fixture');
select tests.authenticate_as(:'staff','aal2');
select public.moderation_set_moderator(:'modid',true,'test assignment');
select throws_ok(format('select public.moderation_set_moderator(%L,true,%L)',:'another','test'),'P0001','verified_factor_required','role grants require a verified factor');
select species_id as fish from public.species where slug='abborre' \gset
select tests.authenticate_as(:'own');
select public.create_pin('FL5 original',53.9,-32,'no',null,'public description','public',array[:fish]) pin,
       public.create_pin('Unrelated',53.9,-32,'no',null,null,'public') other,
       public.create_pin('Hidden',53.9,-32,'no',null,null,'private') secret,
       public.create_pin('Cascade',53.9,-32,'no',null,null,'public') cascadepin,
       public.create_pin('Empty',53.9,-32,'no',null,null,'public') empty_pin \gset
select tests.add_active_image(:'pin',:'own') img, tests.add_active_image(:'other',:'own') unrelated_image,
       tests.add_active_image(:'cascadepin',:'own') cascade_image \gset
select tests.authenticate_as(:'member');
select public.favorite_pin(:'pin') copy,public.favorite_pin(:'cascadepin') child \gset
select tests.add_active_image(:'copy',:'member') own_img, tests.add_active_image(:'child',:'member') child_img \gset
select tests.clear_auth();
insert into public.pin_private_notes(pin_id,note) values(:'copy','PRIVATE COPY NOTE'),(:'child','CASCADE NOTE');
select tests.authenticate_as(:'member');
select public.submit_content_report(:'pin',null,'spam','First');
select public.submit_content_report(:'pin',null,'other','Duplicate');
select public.submit_content_report(:'secret',null,'privacy','No oracle');
select gen_random_uuid() missing_pin \gset
select public.submit_content_report(:'missing_pin',null,'privacy','Unavailable');
select public.submit_content_report(:'missing_pin',null,'privacy','Same unavailable target');
select public.submit_content_report(:'pin',:'unrelated_image','illegal','Mismatched slot');
select public.submit_content_report(:'pin',:'img','illegal','Exact photo');
select public.submit_content_report(:'cascadepin',null,'privacy','Cascade review');
select public.submit_content_report(:'empty_pin',null,'other','Empty review');
select tests.authenticate_as(:'another');
select public.submit_content_report(:'pin',null,'misleading','Second member');
select tests.clear_auth();
select id as cid from private.mod_cases where pin_id=:'pin' and image_id is null \gset
select id as photo from private.mod_cases where image_id=:'img' \gset
select id as cas from private.mod_cases where pin_id=:'cascadepin' \gset
select id as empty_case from private.mod_cases where pin_id=:'empty_pin' \gset
select is((select report_count from private.mod_cases where id=:cid),2,'distinct members group, duplicate suppressed');
select is((select count(*) from private.mod_cases where pin_id in (:'secret',:'missing_pin') or image_id=:'unrelated_image'),0::bigint,'private and mismatched targets create no cases');
select is((select count(*) from private.mod_member_attempts where member_id=:'member'),7::bigint,
  'member budget counts valid, private, absent and mismatched targets with identical duplicate handling');
select tests.as_anon();
select public.report_guest_ticket(:'pin',null) ticket \gset
select throws_ok(format('select public.submit_content_report(%L,null,%L,%L,%L,0)',:'pin','spam','',:'ticket'),
  '22023','invalid_request','guest categories enforced in the database');
select throws_ok(format('select public.submit_content_report(%L,null,%L,%L,null,null)',:'pin','illegal',''),
  'FK010','invalid_ticket','no guest submission without verified ticket');
select tests.clear_auth();
select n as nonce from generate_series(0,2000000)n where left(encode(extensions.digest(:'ticket'||':'||n,'sha256'),'hex'),3)='000' limit 1 \gset
select n as bad_proof from generate_series(0,100)n where left(encode(extensions.digest(:'ticket'||':'||n,'sha256'),'hex'),3)<>'000' limit 1 \gset
select tests.as_anon();
select throws_ok(format('select public.submit_content_report(%L,null,%L,%L,%L,%s)',:'other','privacy','',:'ticket',:nonce),
  'FK010','invalid_ticket','guest ticket is bound to the target');
select throws_ok(format('select public.submit_content_report(%L,null,%L,%L,%L,%s)',:'pin','privacy','',:'ticket',:bad_proof),
  'FK010','invalid_ticket','a real guest ticket still requires a valid proof');
select public.submit_content_report(:'pin',null,'privacy','Guest',:'ticket',:nonce);
select throws_ok(format('select public.submit_content_report(%L,null,%L,%L,%L,%s)',:'pin','privacy','',:'ticket',:nonce),
  'FK010','invalid_ticket','one-time ticket cannot be reused');
select ok(not has_schema_privilege(current_user,'private','usage'),'guest cannot browse reports or audit');
select ok(not has_function_privilege(current_user,'public.moderation_cases(text,bigint)','execute'),'guest cannot list cases');
select tests.clear_auth();
select is((select report_count from private.mod_cases where id=:cid),3,'guest included in same case');
select is((select visibility from public.pins where pin_id=:'pin'),'public','reports leave publication unchanged');
-- Empty challenge issuance consumes no spot budget. Only verified solutions count.
insert into private.mod_guest_tickets(token,pin_id) select gen_random_uuid(),:'pin' from generate_series(1,11);
select tests.as_anon();
select public.report_guest_ticket(:'pin',null) t2 \gset
select tests.clear_auth();
select n as proof2 from generate_series(0,2000000)n where left(encode(extensions.digest(:'t2'||':'||n,'sha256'),'hex'),3)='000' limit 1 \gset
select tests.as_anon();
select throws_ok(format('select public.submit_content_report(%L,null,%L,%L,%L,%s)',:'pin','illegal','',:'t2',:proof2),
  'FK001','quota_exceeded','server limits solved guest submissions');
select tests.authenticate_as(:'member','aal2');
select throws_ok('select public.moderation_cases()','42501','permission_denied','member cannot list cases even with MFA');
select throws_ok(format('select public.moderation_prepare(%s,%L,0,%L)',:cid,'delete_pin',''),'42501','permission_denied','member cannot prepare deletion');
select throws_ok(format('select public.moderation_set_moderator(%L,true,%L)',:'member','test'),'42501','permission_denied','member cannot assign themselves a role');
select ok(not has_function_privilege(current_user,'tests.make_admin(uuid)','EXECUTE'),'even the test-only admin bootstrap is unavailable to API roles');
select tests.clear_auth();
select ok(not has_table_privilege('authenticated','private.mod_audit','UPDATE'),'member cannot alter audit log');
select tests.authenticate_as(:'staff');
select is(public.moderation_status()->>'verified','false','admin with AAL1 only gets an MFA prompt');
select throws_ok(format('select public.moderation_case(%s)',:cid),'42501','permission_denied','AAL1 cannot read a report');
select tests.authenticate_as(:'modid','aal2');
select is(public.moderation_status()->>'role','moderator','moderator has a distinct role');
select ok((public.moderation_status()->'counts'->'new'->>'cases')::int>=4,'unhandled cases appear in the indicator');
select is(jsonb_array_length(public.moderation_case(:cid)->'reports'),3,'moderator sees grouped statements');
select ok(position('PRIVATE COPY NOTE' in public.moderation_case(:cid)::text)=0,'private notes are never review evidence');
select is(public.moderation_case(:photo)->>'image_id',:'img','image case identifies exact gallery image');
select is(public.moderation_case(:cid)->'content'->>'description','public description','context includes the public original');
select throws_ok(format('select public.moderation_prepare(%s,%L,0,%L)',:cid,'delete_copies',''),'42501','permission_denied','moderator cannot prepare cascade');
select throws_ok(format('select public.moderation_execute(%s,gen_random_uuid(),null,%L)',:cid,'test'),'42501','permission_denied','moderator cannot execute any removal');
select throws_ok('select public.moderation_audit()','42501','permission_denied','role-management log is admin-only');
select public.moderation_review(:cid,(public.moderation_case(:cid)->>'version')::int,'review','Checking');
select public.moderation_review(:cid,(public.moderation_case(:cid)->>'version')::int,'escalate','Needs admin');
select is(public.moderation_case(:cid)->>'escalated','true','moderator can escalate');
select throws_ok(format('select public.moderation_review(%s,1,%L,%L)',:cid,'dismiss','stale'),'P0001','case_changed','stale decisions rejected');
select tests.authenticate_as(:'staff','aal2');
select throws_ok(format('select tests.fl5_prepare(%s,%L)',:photo,'delete_pin'),'22023','invalid_action','photo case cannot delete the spot');
select tests.fl5_prepare(:photo,'unlink_image')->>'token' unlink \gset
select public.moderation_execute(:photo,:'unlink','','Remove just this public slot');
select tests.clear_auth();
select is((select count(*) from public.pin_images where image_id=:'img' and pin_id=:'copy'),1::bigint,'unlink keeps other authorized references');
select is((select status from public.images where image_id=:'img'),'active','referenced image is not purged');
select tests.authenticate_as(:'staff','aal2');
select tests.fl5_prepare(:cid,'delete_pin')->>'token' del \gset
select tests.clear_auth();
select tests.make_admin(:'another');
select tests.authenticate_as(:'another','aal2');
select throws_ok(format('select public.moderation_execute(%s,%L,%L,%L)',:cid,:'del','','test'),
  'P0001','confirmation_invalid','a confirmation is bound to the administrator who reviewed it');
select tests.clear_auth();
delete from public.admin_users where user_id=:'another';
select tests.authenticate_as(:'staff','aal2');
select public.moderation_execute(:cid,:'del','','Reported original only');
select public.moderation_execute(:cid,:'del','','Retry after lost response');
select tests.clear_auth();
select ok(not exists(select from public.pins where pin_id=:'pin'),'original is permanently erased');
select is((select visibility from public.pins where pin_id=:'copy'),'private','saved copy remains private');
select is((select name from public.pins where pin_id=:'copy'),'FL5 original','saved text survives');
select ok(exists(select from public.pin_species where pin_id=:'copy' and species_id=:fish),'saved species survive');
select ok((select pin_design_snapshot is not null from public.pins where pin_id=:'copy'),'saved 3D design survives');
select is((select note from public.pin_private_notes where pin_id=:'copy'),'PRIVATE COPY NOTE','copy private note survives');
select is((select status from public.images where image_id=:'own_img'),'active','copy owner’s personal upload survives');
select is((select status from public.images where image_id=:'img'),'blocked','source upload follows D-41 even when public slot had been unlinked');
select is((select count(*) from private.mod_audit where case_id=:cid and action='delete_pin'),1::bigint,'successful retry cannot delete or log twice');
select tests.authenticate_as(:'staff','aal2');
select tests.fl5_prepare(:cas,'delete_copies') impact \gset
select is((:'impact'::jsonb->>'copies')::int,1,'server counts actual copy rows');
select tests.authenticate_as(:'another');
select public.favorite_pin(:'cascadepin') newcopy \gset
select tests.authenticate_as(:'staff','aal2');
select throws_ok(format('select public.moderation_execute(%s,%L,%L,%L)',:cas,:'impact'::jsonb->>'token','DELETE '||:cas,'test'),
  'P0001','impact_changed','a new copy invalidates a previous confirmation');
select tests.fl5_prepare(:cas,'delete_copies') impact \gset
select throws_ok(format('select public.moderation_execute(%s,%L,%L,%L)',:cas,:'impact'::jsonb->>'token','wrong','test'),
  'P0001','confirmation_invalid','cascade requires the server phrase');
select public.moderation_execute(:cas,(:'impact'::jsonb->>'token')::uuid,'DELETE '||:cas,'Cascade confirmed');
select tests.clear_auth();
select is((select count(*) from public.pins where pin_id in (:'cascadepin',:'child',:'newcopy')),0::bigint,'only original and selected copies removed');
select is((select count(*) from public.pin_private_notes where pin_id=:'child'),0::bigint,'dependent copy note removed');
select is((select favorite_count from public.pin_registry where pin_id=:'cascadepin'),0,'active favourite counter follows copy deletions');
select is((select count(*) from public.storage_deletion_queue where image_id in (:'cascade_image',:'child_img') and job_type='image_purge'),2::bigint,'both source uploads are queued once');
select is((select status from public.images where image_id=:'unrelated_image'),'active','unrelated image remains active');
select tests.authenticate_as(:'staff','aal2');
select tests.fl5_prepare(:empty_case,'delete_copies') emptyimpact \gset
select is((:'emptyimpact'::jsonb->>'copies')::int,0,'cascade supports zero copies');
select public.moderation_execute(:empty_case,(:'emptyimpact'::jsonb->>'token')::uuid,'DELETE '||:empty_case,'No copies');
select ok(public.moderation_case(:cid)->'content'='null'::jsonb,'erased text is not kept as an evidence snapshot');
select is(public.moderation_case(:cid)->>'status','resolved','successful destruction closes the case');
select ok(not exists(select from jsonb_array_elements(public.moderation_cases('new')) j where (j->>'id')::bigint=:cid),'closed case leaves new queue');
select tests.authenticate_as(:'member');
select public.submit_content_report(:'other',:'unrelated_image','privacy','Global image review');
select public.submit_content_report(:'other',null,'other','Consider dismissing');
select public.favorite_pin(:'other') othercopy \gset
select tests.clear_auth();
select id as glob from private.mod_cases where image_id=:'unrelated_image' \gset
select id as dismiss from private.mod_cases where pin_id=:'other' and image_id is null \gset
select tests.authenticate_as(:'modid','aal2');
select public.moderation_review(:dismiss,(public.moderation_case(:dismiss)->>'version')::int,'dismiss','Insufficient grounds');
select is(public.moderation_case(:dismiss)->>'status','dismissed','moderator may dismiss without deletion');
select tests.authenticate_as(:'staff','aal2');
select tests.fl5_prepare(:glob,'delete_image') gi \gset
select is((:'gi'::jsonb->>'references')::int,2,'global image confirmation counts references');
select tests.clear_auth();
-- A database error AFTER content changes must roll back content, case, audit, and ticket together.
create function private.fl5_test_fail_audit() returns trigger language plpgsql as $$begin raise exception 'fixture_rollback'; end$$;
create trigger fl5_force_rollback before insert on private.mod_audit for each row execute function private.fl5_test_fail_audit();
select tests.authenticate_as(:'staff','aal2');
select throws_ok(format('select public.moderation_execute(%s,%L,%L,%L)',:glob,:'gi'::jsonb->>'token','DELETE '||:glob,'test'),
  'P0001','fixture_rollback','injected failure aborts whole destructive operation');
select tests.clear_auth();
drop trigger fl5_force_rollback on private.mod_audit;
select is((select count(*) from public.pin_images where image_id=:'unrelated_image'),2::bigint,'all image slots restored on rollback');
select is((select status from private.mod_cases where id=:glob),'new','case remains open after error');
select tests.authenticate_as(:'staff','aal2');
select public.moderation_execute(:glob,(:'gi'::jsonb->>'token')::uuid,'DELETE '||:glob,'Global removal');
select tests.clear_auth();
select is((select count(*) from public.pin_images where image_id=:'unrelated_image'),0::bigint,'global removal deletes only this image across copies');
select is((select count(*) from public.pins where pin_id in (:'other',:'othercopy')),2::bigint,'global image action leaves both pins');
select tests.authenticate_as(:'staff','aal2');
-- A reported original can be withdrawn. Reviewers do not receive the now-private revision.
select tests.authenticate_as(:'own');
select public.set_pin_visibility(:'other','private');
select tests.authenticate_as(:'staff','aal2');
select is(public.moderation_case(:dismiss)->'content','null'::jsonb,'withdrawn public evidence hides coordinates and gallery');
select tests.clear_auth();
-- A fresh public report binds an immutable object before visibility changes.
select tests.authenticate_as(:'own');
select public.create_pin('Withdrawn original',53.9,-32,'no',null,null,'public') withdrawn \gset
select tests.authenticate_as(:'member');
select public.favorite_pin(:'withdrawn') orphan \gset
select public.submit_content_report(:'withdrawn',null,'privacy','Reported while public');
select tests.clear_auth();
select id as withdrawn_case from private.mod_cases where pin_id=:'withdrawn' \gset
select tests.authenticate_as(:'staff','aal2');
select public.moderation_case(:withdrawn_case) visible_detail \gset
select tests.authenticate_as(:'own');
select public.set_pin_visibility(:'withdrawn','private');
select tests.authenticate_as(:'staff','aal2');
select throws_ok(format('select public.moderation_prepare(%s,%L,%s,%L)',:withdrawn_case,'delete_pin',
  (:'visible_detail'::jsonb->>'version')::int,:'visible_detail'::jsonb->>'target_stamp'),
  'P0001','case_changed','preparation requires the currently reviewed revision');
select tests.fl5_prepare(:withdrawn_case,'delete_pin') withdrawn_impact \gset
select is(:'withdrawn_impact'::jsonb->>'name',:'withdrawn','confirmation for withdrawn content exposes only its ID');
select is(:'withdrawn_impact'::jsonb->>'phrase','DELETE '||:withdrawn_case,'withdrawn target requires typed confirmation');
select tests.authenticate_as(:'own');
select public.delete_own_pin(:'withdrawn');
select tests.authenticate_as(:'staff','aal2');
select tests.fl5_prepare(:withdrawn_case,'delete_copies') orphan_impact \gset
select is(:'orphan_impact'::jsonb->>'state','removed','existing case distinguishes an already deleted original');
select is((:'orphan_impact'::jsonb->>'copies')::int,1,'only actual remaining copies appear in the confirmation');
select public.moderation_execute(:withdrawn_case,(:'orphan_impact'::jsonb->>'token')::uuid,'DELETE '||:withdrawn_case,'Remaining copy of reported original');
select tests.clear_auth();
select ok(not exists(select from public.pins where pin_id=:'orphan'),'case-bound cascade can remove the surviving copy');
-- A member who tried only unavailable objects must hit the same limit on every new target.
select tests.create_user(gen_random_uuid()::text||'@example.test') budget_user \gset
select tests.authenticate_as(:'budget_user');
select public.submit_content_report(gen_random_uuid(),null,'other','') from generate_series(1,12);
select throws_ok(format('select public.submit_content_report(%L,null,%L,%L)',:'other','other',''),
  'FK001','quota_exceeded','public target receives the uniform member rate limit');
select throws_ok(format('select public.submit_content_report(%L,null,%L,%L)',:'secret','other',''),
  'FK001','quota_exceeded','private target receives the uniform member rate limit');
select throws_ok(format('select public.submit_content_report(%L,null,%L,%L)',gen_random_uuid(),'other',''),
  'FK001','quota_exceeded','absent target receives the uniform member rate limit');
select tests.authenticate_as(:'staff','aal2');
select public.moderation_set_moderator(:'modid',false,'Test revocation');
select tests.authenticate_as(:'modid','aal2');
select throws_ok('select public.moderation_cases()','42501','permission_denied','same live session loses access on revocation');
select tests.clear_auth();
delete from public.admin_users where user_id=:'staff';
select tests.authenticate_as(:'staff','aal2');
select throws_ok(format('select public.moderation_execute(%s,%L,%L,%L)',:cid,:'del','','retry'),'42501','permission_denied','idempotent retries also recheck admin role');
select tests.clear_auth();
select * from finish();
rollback;
\else
select '1..0 # SKIP FL5 requires a separately marked disposable project. See docs/FL5-moderering.md.';
\endif
