# PV-9: blocking email change for direct Auth API calls

Requirement 3.11, 3.12, 29.23 and owner decision D-23: email change is unavailable in v1, also for direct Supabase Auth API calls. Hiding the feature in the UI is not enough.

Verified on the local stack: Supabase CLI 3.2.0, PostgreSQL 17.12.

## Candidate checks

| # | Check | Result |
|---|---|---|
| 1 | Direct `PUT /auth/v1/user` with `{ "email": ... }` and a valid session, without a guard | **Accepted** (HTTP 200). Auth stored the new address in `auth.users.email_change` and sent a confirmation email. So the API alone does not block the change. |
| 2 | Auth configuration options (`supabase/config.toml`) | No option disables email change. `double_confirm_changes` and `secure_password_change` only add confirmation steps. |
| 3 | Auth hooks | The `send_email` hook could refuse the `email_change` email, but it replaces all Auth email sending (sign-up confirmation and password reset as well). That would need our own mail delivery, which is an architecture change. Not used. |
| 4 | Database-level guard on `auth.users` | **Works.** Migration `*_block_email_change.sql` adds a `BEFORE UPDATE OF email, email_change` trigger that rejects a new pending address or a changed `email`. The direct API call then fails and nothing is stored. Sign-up, email confirmation and clearing a pending change still work. |
| 5 | Local versus cloud parity | The guard is a normal migration and uses the same `supabase/migrations/` folder as any later cloud project (D-1). Not verified against a cloud project, because no cloud project exists. Re-check when one is created. |

## Outcome

A mechanism exists (check 4), so no product or architecture change is needed. The automated test `supabase/tests/property/emailChange.test.ts` signs up, confirms and logs in a user through the local Auth API, calls `updateUser({ email })`, and asserts that the request fails and `email` and `email_change` are unchanged.

## Limitations

- The rejected request returns a generic Auth error (Auth reports a database error), not a stable error code. The Web_Client offers no email-change action, so users do not see it.
- The guard also blocks email changes by the service role and the Studio. A later, approved email-change feature must replace the guard.
- The trigger lives on a Supabase-managed table. Re-run the test after Supabase CLI or Auth upgrades.