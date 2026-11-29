-- Disposable accounts, locations and reports. This uses the same guard as the FL5 deletion suite.
\set ON_ERROR_STOP on
select to_regclass('tests.fl5_disposable') is not null as fl6_lab \gset
\if :fl6_lab
begin;
select plan(27);
select tests.create_user(gen_random_uuid()::text || '@example.test') as owner,
       tests.create_user(gen_random_uuid()::text || '@example.test') as fan,
       tests.create_user(gen_random_uuid()::text || '@example.test') as staff \gset
select tests.make_admin(:'staff');
select tests.authenticate_as(:'owner');
select is((select default_pin_visibility from public.user_settings where user_id=:'owner'), 'private',
  'a new account starts private');
select public.create_pin('FL6 original private',53.9,-32,'no') as existing \gset
update public.user_settings set default_pin_visibility='public' where user_id=:'owner';
select is((select default_pin_visibility from public.user_settings where user_id=:'owner'),'public','the account can save Public');
select is((select visibility from public.pins where pin_id=:'existing'),'private','changing the default preserves existing spots');
select throws_ok(format('update public.user_settings set default_pin_visibility=%L where user_id=%L','unknown',:'owner'),
  '23514',null,'the database rejects an undefined visibility');
select public.create_pin('FL6 club',53.9,-32,'yes','  Club card  ') as original,
       public.create_pin('FL6 override',53.9,-32,'unknown',null,null,'private') as personal,
       public.create_pin('FL6 reviewed',53.9,-32,'no',repeat('🐟',500)) as reviewed \gset
select is((select visibility from public.pins where pin_id=:'original'),'public','create_pin can use the stored default');
select is((select visibility from public.pins where pin_id=:'personal'),'private','an explicit Private overrides Public');
select is((select default_pin_visibility from public.user_settings where user_id=:'owner'),'public','one-off visibility does not change the setting');
select is((select permit_info from public.pins where pin_id=:'original'),'Club card','create saves trimmed permit information');
select is((select permit_info from public.pins where pin_id=:'personal'),null::text,'omitting permit text persists NULL');
select is((select char_length(permit_info) from public.pins where pin_id=:'reviewed'),500,'exactly 500 Unicode characters fit');
select throws_ok($$select public.create_pin('Too long',53.9,-32,'no',repeat('🐟',501))$$,
  '23514',null,'501 characters fail at the database boundary');
select tests.authenticate_as(:'fan');
select is((select count(*) from public.user_settings where user_id=:'owner'),0::bigint,'another member cannot read the preference');
with attempted as (
  update public.user_settings set default_pin_visibility='private' where user_id=:'owner' returning user_id
) select is((select count(*) from attempted),0::bigint,'another member cannot write the preference');
select public.favorite_pin(:'original') as copy, public.favorite_pin(:'reviewed') as reviewed_copy \gset
update public.user_settings set default_pin_visibility='public' where user_id=:'fan';
select is((select visibility from public.pins where pin_id=:'copy'),'private','a favourite stays private when its owner changes their default');
select is((select permit_info from public.pins where pin_id=:'copy'),'Club card','the favourite includes the permit snapshot');
select throws_ok(format('select tests.edit_pin(%L,%L)',:'original','{"permit_info":"not mine"}'),
  'FK002','not_owner','another member cannot edit a public original');
select public.submit_content_report(:'reviewed',null,'other','Disposable moderation fixture');
select tests.authenticate_as(:'owner');
select tests.edit_pin(:'original','{"permit_required":"unknown","permit_info":"Rules at pier"}');
select is((select permit_info from public.pins where pin_id=:'original'),'Rules at pier','the owner can edit permit details');
select is((select permit_required from public.pins where pin_id=:'original'),'unknown','the required choice and new information coexist');
select throws_ok(format('select tests.edit_pin(%L,%L)',:'original',jsonb_build_object('permit_info',repeat('å',501))::text),
  '23514',null,'edit also enforces 500 characters');
select is((select permit_info from public.pins where pin_id=:'original'),'Rules at pier','a rejected edit preserves the previous value');
select tests.edit_pin(:'original','{"permit_info":null}');
select is((select permit_info from public.pins where pin_id=:'original'),null::text,'clearing permit information stores NULL');
select tests.authenticate_as(:'fan');
select is((select permit_info from public.pins where pin_id=:'copy'),'Club card','editing and clearing the original leave the old snapshot intact');
select tests.edit_pin(:'copy','{"permit_info":"Personal rules"}');
select tests.authenticate_as(:'owner');
select is((select permit_info from public.pins where pin_id=:'original'),null::text,'editing the copy leaves the original unchanged');
select public.delete_own_pin(:'original');
select tests.authenticate_as(:'fan');
select is((select permit_info from public.pins where pin_id=:'copy'),'Personal rules','normal deletion preserves the copy and its own permit text');
select tests.as_anon();
select throws_ok($$select default_pin_visibility from public.user_settings$$,'42501',null,'guests cannot read settings');
select tests.clear_auth();
select id as cid from private.mod_cases where pin_id=:'reviewed' and image_id is null \gset
select tests.authenticate_as(:'staff','aal2');
select public.moderation_prepare(:cid,'delete_copies',(d->>'version')::int,d->>'target_stamp')->>'token' as confirm_token
from public.moderation_case(:cid) d \gset
select public.moderation_execute(:cid,:'confirm_token','DELETE '||:cid,'FL6 isolated regression');
select tests.clear_auth();
select is((select count(*) from public.pins where pin_id in (:'reviewed',:'reviewed_copy')),0::bigint,'moderation removes the reported original and its copy with their permit information');
select is((select permit_info from public.pins where pin_id=:'copy'),'Personal rules','moderation leaves unrelated snapshots intact');
select * from finish();
rollback;
\else
select '1..0 # SKIP FL6 requires the separately marked disposable test project.';
\endif
