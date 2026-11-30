-- Allow-lists for the security meta-tests (task 2.7).
-- Later steps ONLY add rows here when they add an exposed function or a table grant.
create table if not exists tests.function_allowlist (
  role_name text not null check (role_name in ('anon', 'authenticated')),
  signature text not null,  -- regprocedure text, e.g. 'public.search_species(text)'
  primary key (role_name, signature)
);
create table if not exists tests.table_grant_allowlist (
  role_name  text not null check (role_name in ('anon', 'authenticated')),
  table_name text not null,  -- e.g. 'public.pins'
  privilege  text not null check (privilege in ('SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE', 'REFERENCES', 'TRIGGER')),
  primary key (role_name, table_name, privilege)
);
truncate tests.function_allowlist, tests.table_grant_allowlist;

-- Step A: no function or table is exposed to anon or authenticated yet.
-- Step B
insert into tests.function_allowlist values
  ('authenticated', 'is_valid_pin_design(jsonb)'),
  ('authenticated', 'change_username(text)'),
  ('anon', 'get_public_profile(text)'),
  ('authenticated', 'get_public_profile(text)');
insert into tests.table_grant_allowlist values
  ('authenticated', 'public.profiles', 'SELECT'),
  ('authenticated', 'public.user_settings', 'SELECT'),
  ('authenticated', 'public.user_pin_designs', 'SELECT');
-- Step C
insert into tests.function_allowlist values
  ('authenticated', 'is_own_pin(uuid)'),
  ('authenticated', 'create_pin(text,double precision,double precision,text,text,text,text,integer[],text)'),
  ('authenticated', 'set_pin_visibility(uuid,text)'),
  ('authenticated', 'delete_own_pin(uuid)'),  -- D-41: the boolean parameter was dropped (task 30.1)
  ('authenticated', 'list_pin_edit_photos(uuid)'),
  ('authenticated', 'save_pin_edit(uuid,uuid,timestamp with time zone,text,jsonb,uuid[],integer[],integer[])'),
  ('authenticated', 'resume_pin_upload(uuid,uuid)'),
  ('anon', 'search_species(text,text)'), ('authenticated', 'search_species(text,text)'),
  ('anon', 'get_profile_favorite_total(uuid)'), ('authenticated', 'get_profile_favorite_total(uuid)'),
  ('anon', 'list_profile_pins(uuid,text,integer,timestamp with time zone,uuid)'),
  ('authenticated', 'list_profile_pins(uuid,text,integer,timestamp with time zone,uuid)'),
  ('anon', 'get_pin_owner_info(uuid[])'), ('authenticated', 'get_pin_owner_info(uuid[])'),
  ('anon', 'get_public_profile_by_id(uuid)'), ('authenticated', 'get_public_profile_by_id(uuid)');
insert into tests.table_grant_allowlist values
  ('authenticated', 'public.pin_private_notes', 'SELECT'), ('authenticated', 'public.pin_private_notes', 'INSERT'),
  ('authenticated', 'public.pin_private_notes', 'UPDATE'), ('authenticated', 'public.pin_private_notes', 'DELETE'),
  ('anon', 'public.pin_species', 'SELECT'), ('authenticated', 'public.pin_species', 'SELECT'),
  ('anon', 'public.restricted_zones', 'SELECT'), ('authenticated', 'public.restricted_zones', 'SELECT'),
  ('anon', 'public.species', 'SELECT'), ('authenticated', 'public.species', 'SELECT'),
  ('anon', 'public.species_aliases', 'SELECT'), ('authenticated', 'public.species_aliases', 'SELECT');
-- Map discovery: summaries and area pages are read-only for both caller roles.
insert into tests.function_allowlist values
  ('anon','get_map_zones(jsonb,integer)'), ('authenticated','get_map_zones(jsonb,integer)'),
  ('anon','get_map_zone_detail(jsonb,integer,integer,uuid)'), ('authenticated','get_map_zone_detail(jsonb,integer,integer,uuid)');
-- Step D
insert into tests.function_allowlist values
  ('authenticated', 'favorite_pin(uuid)'),
  ('authenticated', 'get_my_favorite(uuid)'), ('authenticated', 'list_my_favorites(uuid,integer)'),
  ('authenticated', 'set_owned_favorite(uuid,boolean)'),
  ('authenticated', 'toggle_own_favorite(uuid)'),
  ('anon', 'is_active_image(uuid)'), ('authenticated', 'is_active_image(uuid)');
insert into tests.table_grant_allowlist values
  ('anon', 'public.pin_images', 'SELECT'), ('authenticated', 'public.pin_images', 'SELECT');
-- Step E (service_role functions claim_image_processing, activate_image, fail_image,
-- release_image_processing, claim/finish/fail/refuse_deletion_job are intentionally absent: neither anon nor authenticated may run them)
insert into tests.function_allowlist values
  ('authenticated', 'request_upload(uuid,text,bigint)'),
  ('authenticated', 'remove_image_from_pin(uuid,uuid)'),
  ('authenticated', 'delete_image_everywhere(uuid)');
-- Deletion and retention alignment (D-41 to D-44, tasks 30.1 and 30.2):
-- delete_own_pin lost its boolean parameter (D-41), list_own_pins is new (own public and private pins).
insert into tests.function_allowlist values
  ('authenticated', 'list_own_pins(integer,uuid,text,text)');
-- Profile backend (M1, D-49): id-keyed profile RPCs and image listings.
insert into tests.function_allowlist values
  ('anon', 'list_profile_images(uuid,uuid,integer,integer)'), ('authenticated', 'list_profile_images(uuid,uuid,integer,integer)'),
  ('authenticated', 'list_own_images(uuid,integer,integer)');
-- insert into tests.function_allowlist values ('anon', 'public.example(text)');
-- insert into tests.table_grant_allowlist values ('authenticated', 'public.example', 'SELECT');

insert into tests.function_allowlist values
  ('anon','report_guest_ticket(uuid,uuid)'),
  ('anon','submit_content_report(uuid,uuid,text,text,text,integer)'),
  ('authenticated','submit_content_report(uuid,uuid,text,text,text,integer)'),
  ('authenticated','moderation_status()'), ('authenticated','moderation_cases(text,bigint)'),
  ('authenticated','moderation_case(bigint,bigint)'), ('authenticated','moderation_review(bigint,integer,text,text)'),
  ('authenticated','moderation_prepare(bigint,text,integer,text)'), ('authenticated','moderation_execute(bigint,uuid,text,text)'),
  ('authenticated','moderation_set_moderator(uuid,boolean,text)'), ('authenticated','moderation_audit(bigint)');

-- B1 public catalogue readers.
insert into tests.function_allowlist values
  ('anon','list_compendium_species(integer,integer)'),('authenticated','list_compendium_species(integer,integer)'),
  ('anon','get_compendium_profile(integer)'),('authenticated','get_compendium_profile(integer)');

select plan(1);
select pass('allow-lists installed');
select * from finish();