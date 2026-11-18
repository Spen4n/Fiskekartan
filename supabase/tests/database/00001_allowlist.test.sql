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
-- insert into tests.function_allowlist values ('anon', 'public.example(text)');
-- insert into tests.table_grant_allowlist values ('authenticated', 'public.example', 'SELECT');

select plan(1);
select pass('allow-lists installed');
select * from finish();