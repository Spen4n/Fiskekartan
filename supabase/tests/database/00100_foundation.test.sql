-- Foundation tests (task 2.6): identity guards, admin rule, error codes, deny-by-default.
begin;
select plan(24);

-- Private schema is not reachable for API roles.
select has_schema('private');
select ok(not has_schema_privilege('anon', 'private', 'usage'), 'anon cannot use the private schema');
select ok(not has_schema_privilege('authenticated', 'private', 'usage'), 'authenticated cannot use the private schema');
select ok(not has_function_privilege('anon', 'private.assert_user()', 'execute'), 'anon cannot execute assert_user');
select ok(not has_function_privilege('authenticated', 'private.assert_admin()', 'execute'), 'authenticated cannot execute assert_admin');

-- admin_users: RLS on, no API privileges.
select has_table('public', 'admin_users', 'admin_users exists');
select ok((select relrowsecurity from pg_class where oid = 'public.admin_users'::regclass), 'admin_users has RLS enabled');
select ok(not has_table_privilege('anon', 'public.admin_users', 'select'), 'anon cannot read admin_users');
select ok(not has_table_privilege('authenticated', 'public.admin_users', 'insert'), 'authenticated cannot insert into admin_users');

-- Users.
select tests.create_user('user@example.test') as u \gset
select tests.create_user('unverified@example.test', false) as unv \gset
select tests.create_user('admin@example.test') as adm \gset
select tests.make_admin(:'adm');

-- assert_user
select tests.clear_auth();
select throws_ok('select private.assert_user()', '28000', 'not_authenticated', 'assert_user rejects a missing user');
select tests.set_claims(:'unv');
select throws_ok('select private.assert_user()', '28000', 'not_authenticated', 'assert_user rejects an unverified account');
select tests.set_claims(:'u');
select is(private.assert_user(), :'u'::uuid, 'assert_user returns the confirmed user');

-- assert_admin
select tests.clear_auth();
select throws_ok('select private.assert_admin()', '28000', 'not_authenticated', 'assert_admin rejects anon');
select tests.set_claims(:'u', 'aal2');
select throws_ok('select private.assert_admin()', '42501', 'permission_denied', 'assert_admin rejects a normal user even with aal2');
select tests.set_claims(:'adm', 'aal1');
select throws_ok('select private.assert_admin()', '42501', 'permission_denied', 'assert_admin rejects an admin without MFA');
select tests.set_claims(:'adm', 'aal2');
select is(private.assert_admin(), :'adm'::uuid, 'assert_admin accepts an admin with aal2');

-- Stable error codes
select throws_ok($$select private.raise_error('quota_exceeded')$$, 'FK001', 'quota_exceeded', 'quota_exceeded uses FK001');
select throws_ok($$select private.raise_error('invalid_ticket')$$, 'FK010', 'invalid_ticket', 'extension code invalid_ticket uses FK010');
select throws_ok($$select private.raise_error('internal detail')$$, 'FK000', 'unknown error code', 'unknown codes reveal no detail');

-- Writes to admin_users through the API are rejected.
select tests.authenticate_as(:'u');
select throws_ok(format('insert into public.admin_users (user_id, granted_by) values (%L, %L)', :'u', 'self'), '42501', null, 'a user cannot grant admin rights');
select tests.as_anon();
select throws_ok('select * from public.admin_users', '42501', null, 'anon cannot read admin_users');
select tests.clear_auth();

-- Deny by default for objects created later in public.
create table public.__privilege_probe (id int);
create function public.__function_probe() returns int language sql as 'select 1';
select ok(not has_table_privilege('anon', 'public.__privilege_probe', 'select'), 'new tables get no anon privileges');
select ok(not has_table_privilege('authenticated', 'public.__privilege_probe', 'insert'), 'new tables get no authenticated privileges');
select ok(not has_function_privilege('anon', 'public.__function_probe()', 'execute'), 'new functions are not executable by anon');

select * from finish();
rollback;