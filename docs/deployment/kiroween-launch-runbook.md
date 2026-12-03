# Kiroween 2026 launch runbook

Status: draft for owner review. Nothing in this document has been executed. Every step marked **[OWNER APPROVAL]** must be approved explicitly before it is run. No paid service or plan upgrade without separate approval.

## 1. Target architecture

| Part | Choice | Notes |
|---|---|---|
| Frontend | Vercel project, Vite SPA | Static `dist/`. No router, so no rewrites are needed. |
| Backend | A **new, separate** Supabase project for the competition | Never the owner's development or other projects. |
| Source | Public GitHub repository | Branch `main` plus a `release` branch (or tags) for production. |
| External services | OpenFreeMap (tiles, glyphs, sprite), jsDelivr (WASM) | Fetched by the browser. Not controlled by us. |

Browser traffic: Vercel (static files) and the Supabase API (REST, Auth, Storage, Edge Functions). Vercel never talks to the database.

## 2. Deployment order

1. **Decide** the open items in section 9 **[OWNER APPROVAL]**.
2. **Prepare the repository** (section 3) and run the pre-deploy part of `launch-checklist.md`.
3. **Create the Supabase project** (section 4.1) **[OWNER APPROVAL]** (creates a cloud resource; check the plan, free tier only).
4. **Configure Auth** (4.2) and the access model (section 6).
5. **Link and push migrations** to the new project only (4.3) **[OWNER APPROVAL]**.
6. **Verify extensions and triggers** (4.4).
7. **Deploy the three Edge Functions** (4.5) **[OWNER APPROVAL]**.
8. **Set the Vault secrets** (4.6) **[OWNER APPROVAL]**.
9. **Verify the key model** (4.7) and buckets (4.8).
10. **Push the repository to GitHub** (section 3) **[OWNER APPROVAL]**.
11. **Create the Vercel project** and env vars (section 5), first deploy as a preview **[OWNER APPROVAL]**.
12. **Run the smoke test** on the preview, then promote to production (checklist).
13. Create judge accounts (section 6) and share credentials privately.
14. Optional: **publish compendium profiles** (4.9) **[OWNER APPROVAL]**, only after rights are confirmed.

## 3. GitHub

- **Repository visibility:** public only after the pre-deploy checklist passes and the licence decision is made. Create it as private first, check, then switch to public **[OWNER APPROVAL]**.
- **Never push:**
  - the private Fish Compendium catalogue (`Fiskekartan-100-privat/`, `Fiskekartan-100-privat-katalog.zip`, `delivery-lock.json`, `art_och_bildmanifest_100.csv`, `Fiskekartan_Agent_Gimp_100_*.zip`). It lives outside the repo; `.gitignore` also lists the folder name and `*.zip`.
  - the three untracked items: `Fiskekartan-FL2-omradespopup.patch`, `Skargardsrelief_atlaspackare_fix_2026-11-25/`, `atlaspackare_fix.patch` (they must stay untracked; `launch:preflight` fails if any file under them is tracked).
  - `.env`, `.env.*` (only `.env.example` and `.env.production.example` are tracked), `dist/`, `supabase/.temp/`, `supabase/functions/.env`, `*.zip` backups, `node_modules/`.
- **`.kiro/` stays versioned** (project rule). It contains specs and steering, no secrets. Check once with `npm run check:secrets` and a manual look before going public.
- The tracked `compendium/` folder contains three pilot profiles (`gadda`, `roding`, `torsk`) and `TEMPORARY.svg`. These are draft texts. Decide whether they stay in the public repo (see section 9).
- **History check before going public:** `git log --all --stat` must not show removed secrets or private files. If it does, publish from a fresh history instead of rewriting the existing one (owner decision).
- **Licence:** owner decision: the source code is licensed under GNU AGPLv3 (`LICENSE`, SPDX `AGPL-3.0-only`, see README). Third-party components keep their own licences (`THIRD_PARTY_NOTICES.md`). Images are not covered by the code licence (README, Image credits). Check the Kiroween rules page that an OSI-approved licence plus separately documented assets is accepted. Compendium text rights remain a separate decision.
- Do not enable GitHub Actions secrets for this; nothing in the plan needs them.

## 4. Supabase (new competition project)

### 4.1 Create the project **[OWNER APPROVAL]**
- Name e.g. `fiskekartan-kiroween`. Region: nearest to the judges and the owner (EU, e.g. Stockholm `eu-north-1` if offered, otherwise Frankfurt). The region cannot be changed later.
- Free tier. Note the limits (project pauses after a week of inactivity on the free plan, 500 MB database, 1 GB storage). Un-pause before judging starts. No upgrade without approval.
- Save the database password in a password manager. Never in the repo.

### 4.2 Auth settings (Dashboard → Authentication)
- **URL Configuration:** Site URL = the production Vercel URL. Redirect URLs: the production URL, and `https://<project>-*.vercel.app/**` only if previews need sign-in. Remove nothing local from the repo's `config.toml`, it is not pushed (do not run `supabase config push` without review).
- **Sign-ups:** see the access model (section 6). Recommended: disabled after the judge accounts exist.
- **Email:** confirmation required stays on. Hosted default mailer is rate limited and for team members only, so either configure **custom SMTP** (any free-tier provider, no purchase without approval) or use pre-created confirmed judge accounts (recommended).
- **Anonymous sign-ins:** off.
- **Password policy:** minimum length 12 (local config uses 6, which is too weak for hosted), enable leaked-password protection if the plan offers it.
- **MFA:** TOTP enabled (enroll and verify). Phone MFA off.
- Check `secure_password_change` is on.
- Note: the sign-up trigger `private.handle_new_user` requires `raw_user_meta_data.username`. The dashboard "Add user" form does not send it and fails. Create judge accounts through the Auth API (section 6).

### 4.3 Link and push migrations **[OWNER APPROVAL]**
Check the target first, it must be the NEW project:

```powershell
npx supabase login                                  # interactive, owner's account
npx supabase projects list                          # confirm the new project ref
npx supabase link --project-ref <NEW_PROJECT_REF>   # asks for the DB password
npx supabase db push --dry-run                      # lists the 34 migrations, no changes
npx supabase db push                                # applies them to the linked (new) project
```

- `supabase/.temp/` (link state) is git-ignored. Run `npx supabase projects list` and `Get-Content supabase/.temp/project-ref` before `db push` to avoid pushing to a different linked project.
- The set includes `species_register_100` (register only, no profile texts). Take a backup first only if the project is not brand new.
- Migrations are additive after launch (section 7).

### 4.4 Verify extensions and triggers
In the SQL editor of the new project:

```sql
select extname from pg_extension where extname in ('pg_cron','pg_net','supabase_vault') order by 1;
select jobname, schedule from cron.job order by 1;   -- expect 5 jobs, see below
select tgname from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal;  -- expect the handle_new_user trigger
```

Expected cron jobs: `purge-activity-log`, `storage-worker-tick`, `reconcile-storage`, `abandoned-uploads`, `moderation-expired-tokens`. Migrations create `postgis`, `unaccent`, `pgcrypto`, `pg_cron` and `pg_net`. The Vault (`supabase_vault`) is not created by a migration; on hosted Supabase it is normally enabled already. If an extension is missing, enable it in Dashboard → Database → Extensions.

### 4.5 Edge Functions **[OWNER APPROVAL]**
Deploy only these three. `e0-image-spike` is a spike and must **not** be deployed.

```powershell
npx supabase functions deploy request-upload  --project-ref <NEW_PROJECT_REF>
npx supabase functions deploy process-upload  --project-ref <NEW_PROJECT_REF>
npx supabase functions deploy storage-worker  --project-ref <NEW_PROJECT_REF>
```

`supabase/config.toml` sets `verify_jwt = true` for `request-upload` and `process-upload`, and `verify_jwt = false` for `storage-worker` (it checks the project's default secret key on the `apikey` header itself and answers 401 to anything else, including the publishable key and a key sent as `Authorization: Bearer`). Confirm the same in Dashboard → Edge Functions after deploy.

### 4.6 Vault secrets for the deletion queue **[OWNER APPROVAL]**
Without them the `storage-worker-tick` cron job does nothing and deleted images are never removed from storage. SQL editor TEMPLATE (placeholders only; paste real values only in the editor, never in a file or chat):

```sql
select vault.create_secret('https://<NEW_PROJECT_REF>.supabase.co/functions/v1/storage-worker', 'storage_worker_url');
select vault.create_secret('<DEFAULT sb_secret_ KEY OF THE PROJECT>', 'storage_worker_service_key');
```

The secret name keeps the word "service_key" for history; its value is now the project's **default secret key** (`sb_secret_...`, Dashboard → Project Settings → API Keys → Secret keys → `default`). The tick sends it on the `apikey` header (migration `20261202090000_storage_worker_apikey.sql`). The function rejects a legacy `service_role` JWT, the publishable key and any key on `Authorization`. To replace an existing value use `select vault.update_secret((select id from vault.secrets where name = 'storage_worker_service_key'), '<DEFAULT sb_secret_ KEY>');`. See the key model check next, which also gives the rollout order.

### 4.7 Key model check and rollout order **[OWNER APPROVAL]**
Hosted projects offer publishable/secret keys (`sb_publishable_...`, `sb_secret_...`) next to the legacy `anon`/`service_role` JWT keys. Edge Functions receive `SUPABASE_SECRET_KEYS` and `SUPABASE_PUBLISHABLE_KEYS` automatically (JSON, e.g. `{"default":"sb_secret_..."}`). The functions read the `default` entry. `request-upload` and `process-upload` fall back to the legacy `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_ANON_KEY` only when the new variable is absent (transition code in `supabase/functions/_shared/keys.ts`, remove it after the cut-over). `storage-worker` has no legacy fallback. Never put any key in Vercel or a `VITE_*` variable other than the publishable key.

Rollout order (each step is a cloud action, so each needs owner approval):
1. Deploy the updated functions (4.5). Until step 3 is done the worker answers 401 to the old Bearer tick; deletion jobs stay due and are retried every minute, nothing is lost.
2. Apply the new migration (`supabase db push` as in section 4.3 for this project).
3. Set or replace the Vault secret `storage_worker_service_key` with the default `sb_secret_` key (4.6).
4. Verify the tick (below).
5. Only then consider disabling the legacy `anon`/`service_role` keys (Dashboard → API Keys → Legacy). Before that, re-run the verification and the upload smoke test (checklist step 10 and the photo upload).

Verify the tick (SQL editor, owner approval; never paste the key into chat or files). Use a spot with a photo you can delete, or a test spot:
```sql
select jobname, schedule, command from cron.job where jobname = 'storage-worker-tick';  -- command must be: select private.storage_worker_tick()
select pg_get_functiondef('private.storage_worker_tick()'::regprocedure) like '%''apikey''%' as sends_apikey;  -- true
select name, length(decrypted_secret) > 20 as has_value, left(decrypted_secret, 10) = 'sb_secret_' as is_secret_key from vault.decrypted_secrets where name in ('storage_worker_url', 'storage_worker_service_key');
-- after deleting a photo in the app, wait 1-2 minutes:
select status_code, created from net._http_response order by created desc limit 5;  -- 200, not 401
select count(*) filter (where done_at is null) as open_jobs from public.storage_deletion_queue;  -- falls to 0
```
A `401` in `net._http_response` means the Vault value is not the default secret key (or the function is the old version). Do not read `decrypted_secret` fully in a shared screen.

pg_net caveat: the key sits in the request headers. pg_net keeps a request in `net.http_request_queue` until it is sent (normally within a second) and keeps responses in `net._http_response` for `pg_net.ttl` (default 6 hours). Those two tables have default grants to every role, but the `net` schema is not exposed by the API (`api.schemas` is `public, graphql_public`; a test checks this). Never add `net` to the exposed schemas and never add SQL functions that return rows from `net.*`. The function does not echo the key in its responses.
### 4.8 Buckets
Migrations create `pin-images` and `uploads-raw`. Check in Dashboard → Storage that both exist and are **private** (not public buckets). Do not create other buckets.

### 4.9 Optional: compendium import **[OWNER APPROVAL]**
Profiles are published only by `npm run compendium:import -- --apply` with a local `COMPENDIUM_DATABASE_URL`. The texts are unreviewed drafts. The artwork origin question is answered: the owner confirmed on 2026-12-03 that all images were created with ChatGPT from text descriptions and no external reference images were used (see `compendium-publication.md`). Do not run it until the text drafts are resolved. Run `--dry-run` first. Without the import the compendium shows the species register only.

## 5. Vercel

- Import the GitHub repo. Framework preset **Vite**, build command `npm run build`, output directory `dist`, install `npm ci` (all set in `vercel.json`).
- Environment variables (Settings → Environment Variables), for **Production** and **Preview**:
  - `VITE_SUPABASE_URL` = `https://<NEW_PROJECT_REF>.supabase.co`
  - `VITE_SUPABASE_PUBLISHABLE_KEY` = publishable (anon) key. No other variables.
  - Preview may use the same project or a separate staging project. A staging project is cleaner (judges never see test data) but is a second cloud resource **[OWNER APPROVAL]**.
- The variables are inlined at build time. Changing them needs a redeploy.
- **Never** run `vercel deploy` or upload a locally built `dist/`: a local build inlines the local `.env` (localhost). Let Vercel build from Git. Run `npm run launch:preflight` locally on a dummy-env build to check the build output rules (checklist).
- Deployment protection: Vercel Authentication on Preview deployments is useful to hide work in progress. Protecting Production by password or Vercel login depends on the plan and may need a paid plan: check the plan limits, no upgrade without approval. Important: Vercel protection only protects the Vercel URLs. The Supabase API stays reachable by anyone who has the project URL and publishable key (both are in the public bundle).
- Headers and caching come from `vercel.json` (nosniff, referrer policy, frame denial, permissions policy with geolocation for self, immutable cache for `/assets/*`, no-cache for `index.html`).
- Optional CSP candidate (report-only first; not enabled because MapLibre workers, blob URLs and external tiles are easy to break). Add as a header in `vercel.json` only after testing in a Preview with the browser console open, and replace `<PROJECT_REF>`:

```
Content-Security-Policy-Report-Only:
  default-src 'self';
  script-src 'self' 'wasm-unsafe-eval' https://cdn.jsdelivr.net;
  worker-src 'self' blob:;
  child-src 'self' blob:;
  style-src 'self' 'unsafe-inline';
  img-src 'self' data: blob: https://tiles.openfreemap.org https://<PROJECT_REF>.supabase.co;
  font-src 'self' data:;
  connect-src 'self' https://<PROJECT_REF>.supabase.co https://tiles.openfreemap.org https://cdn.jsdelivr.net blob: data:;
  frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'
```

  Check the console for violations (tiles, glyphs, sprite, WASM, signed image URLs), widen or fix, then consider switching to an enforcing `Content-Security-Policy`. The exact OpenFreeMap hosts are in `public/map-styles/fiskekartan.json` and the app source; verify them.

## 6. Judge access model

| Option | Pros | Cons |
|---|---|---|
| A. Open sign-up with custom SMTP | Judges self-serve | Needs SMTP, no captcha, abuse risk, judges may not read mail |
| B. Sign-up disabled, pre-created confirmed judge accounts (**recommended**) | No mail dependency, no abuse, predictable | Owner creates accounts and shares credentials privately |
| C. Guest only | Nothing to manage | Judges cannot test pins, uploads or favourites |

**Recommendation: B plus guest mode.**
- Disable public sign-up (Auth settings) after creating accounts. Guest mode (read-only public data) stays unchanged. RLS is unchanged.
- Create 3 to 5 judge accounts through the Auth API (the username is required by the trigger). Use the publishable key as `apikey`, enable sign-up temporarily or create via the admin API with the secret key from your own machine (never stored in a file or chat), and confirm the e-mail address through `email_confirm`:

```powershell
# TEMPLATE. Run locally, paste values interactively. Do not save this with real values.
$secret = Read-Host 'Secret/service key' -AsSecureString   # not echoed
# POST https://<PROJECT_REF>.supabase.co/auth/v1/admin/users
# body: {"email":"judge1@example.test","password":"<long password>","email_confirm":true,"user_metadata":{"username":"judge_1"}}
```

- Share credentials privately (not in the repo, README or Devpost text; if they must be listed in the submission, say so and rotate them afterwards).
- **No admin accounts for judges.** Admin needs a row in `admin_users` and an aal2 session. Optionally the owner has one admin account with TOTP for moderation during judging.
- Judges see only their own private pins. Public pins are visible to all judges.

## 7. Update strategy during judging

- Production deploys only from the `release` branch or a tag. Everything else deploys as Preview and is tested there.
- Do not merge to `release` while judges are testing, except for approved fixes.
- Database migrations only additive (new tables, columns, functions) and only after owner approval. No renames, drops or data rewrites. Take a backup (Dashboard → Database → Backups, or `supabase db dump` with the DB URL, kept out of Git) before each push.
- Frontend rollback: Vercel → Deployments → promote the previous deployment (instant). Note that the frontend must stay compatible with the current database, so a migration is shipped before the frontend that needs it and never removed.
- Database rollback: restore the backup, or forward-fix with a new additive migration (preferred).

## 8. Security notes

- The Supabase API is public by design. The project URL and publishable key are in the bundle. Security rests on Row Level Security, RPC authorization and Storage policies, not on hiding the API.
- Secret/service keys exist only as Supabase-injected function variables and in the Vault. Never in Vercel, Git, the client or chat. `npm run check:secrets` scans tracked files.
- Image reads use signed URLs valid for 10 minutes. A URL issued while access existed stays valid until it expires, even if the pin becomes private (known limitation, Requirement 21.7).
- Guest reports are limited by a quota, but there is no captcha. `TURNSTILE_*` and `REPORT_IP_SALT` in `.env.example` are unused.
- Sign-up is open by default and has no captcha. This is why the recommended model disables sign-up.
- Known low-severity gap, not fixed in this step: the favourites property test (Property 14) finds that a subnormal float (-5e-324) is accepted by input validation. Document, fix later with approval.
- Vercel deployment protection does not protect the Supabase API.
- A local build inlines `.env`. Never upload a local `dist/`.
- External dependencies loaded by the browser: OpenFreeMap (tiles, glyphs, sprite) and jsDelivr (WASM). Availability is outside our control. Check them in the smoke test.

## 9. Open decisions for the owner

1. Licence for the repository: decided (AGPLv3). Open: `AGPL-3.0-only` vs `AGPL-3.0-or-later` in the SPDX note, and the Kiroween rule check.
2. Whether the three pilot compendium profiles and `TEMPORARY.svg` stay in the public repo.
3. Judge access model (recommended: B plus guest).
4. Staging Supabase project and Vercel Preview setup, or one project only.
5. Custom SMTP, or pre-created accounts only.
6. Supabase region and project name.
7. Compendium import: publish nothing, or publish selected profiles after rights are confirmed.
8. Whether to create the repository privately first (recommended) and switch to public after the checklist.
