-- Security meta-tests (task 2.7). They stay valid as later steps add objects:
-- extend tests.function_allowlist / tests.table_grant_allowlist in 00001_allowlist.test.sql.
begin;
select plan(8);

-- Every SECURITY DEFINER function in public/private pins search_path to ''.
select is_empty($$
  select p.oid::regprocedure::text
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  where n.nspname in ('public', 'private') and p.prosecdef
    and not coalesce(p.proconfig @> array['search_path=""'], false)
$$, 'every SECURITY DEFINER function sets search_path to the empty string');

-- Function EXECUTE for anon/authenticated equals the allow-list exactly.
create temp view actual_function_grants as
  select r.role_name, p.oid::regprocedure::text as signature
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
  cross join (values ('anon'), ('authenticated')) as r(role_name)
  where n.nspname = 'public'
    and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
    and has_function_privilege(r.role_name, p.oid, 'execute');
select set_eq(
  'select role_name, signature from actual_function_grants',
  'select role_name, signature from tests.function_allowlist',
  'anon/authenticated function privileges match the allow-list exactly');

-- Table privileges for anon/authenticated equal the allow-list exactly.
select set_eq($$
  select g.grantee::text, g.table_schema || '.' || g.table_name, g.privilege_type::text
  from information_schema.role_table_grants g
  where g.table_schema = 'public' and g.grantee in ('anon', 'authenticated')
$$, 'select role_name, table_name, privilege from tests.table_grant_allowlist',
  'anon/authenticated table privileges match the allow-list exactly');

-- RLS is enabled on every table in public.
select is_empty($$
  select c.oid::regclass::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity
$$, 'RLS is enabled on every public table');

-- No public view or materialized view is readable by API roles unless security_invoker is set.
select is_empty($$
  select c.oid::regclass::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('v', 'm')
    and (has_table_privilege('anon', c.oid, 'select') or has_table_privilege('authenticated', c.oid, 'select'))
    and not coalesce(c.reloptions @> array['security_invoker=true'], false)
$$, 'no API-readable public view bypasses RLS');

-- No public view reads profile, settings, design or auth user data.
select is_empty($$
  select view_name::text from information_schema.view_table_usage
  where view_schema = 'public'
    and ((table_schema = 'public' and table_name in ('profiles', 'user_settings', 'user_pin_designs'))
         or (table_schema = 'auth' and table_name = 'users'))
$$, 'no public view reads profiles, user_settings, user_pin_designs or auth.users');

-- The private schema is not exposed to API roles.
select ok(not has_schema_privilege('anon', 'private', 'usage') and not has_schema_privilege('authenticated', 'private', 'usage'),
  'private schema is not usable by anon or authenticated');

-- favorite_count equals the real number of favourite copies (Property 16 meta-test).
select is_empty($$
  select r.pin_id from public.pin_registry r
   where r.favorite_count <> (select count(*) from public.pins c where c.pin_type = 'favorite' and c.original_pin_id = r.pin_id)
$$, 'favorite_count equals the real count for every pin');

select * from finish();
rollback;