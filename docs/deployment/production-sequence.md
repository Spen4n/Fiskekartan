# Production sequence: compendium (100 species)

Target: Supabase project `eeqmbrzzbobbszhxqzbv` (Fiskekartan-Kiroween-2026), site `https://fiskekartan-eta.vercel.app/`.
Every step below that writes needs owner approval. No secret is written in this file; secrets are typed at a prompt and removed afterwards.
Every PowerShell session starts with:

```powershell
$env:Path = [Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')
Set-Location C:\Users\adamj\Fishingproject
```

Path placeholder: `<publication-copy>` is the generated 100-species publication copy outside the repo.

## a) Pre-flight checklist

- [ ] Backup exists outside the repo: `C:\Users\adamj\Fiskekartan-backups\prod-20261203-192620\` (`schema.sql`, `data.sql`, `roles.sql`, `SHA256SUMS.txt`). Check:
  ```powershell
  Get-ChildItem C:\Users\adamj\Fiskekartan-backups\prod-20261203-192620 -Filter *.sql | ForEach-Object { '{0}  {1}' -f (Get-FileHash $_.FullName -Algorithm SHA256).Hash.ToLower(), $_.Name }
  Get-Content C:\Users\adamj\Fiskekartan-backups\prod-20261203-192620\SHA256SUMS.txt
  ```
  The two lists must be identical. If production changed after 2026-12-03 19:26, take a new dump before continuing.
- [ ] Branch `feature/compendium-standard-integration`, clean for the files being pushed (`git status`). The three untracked items (`Fiskekartan-FL2-omradespopup.patch`, `Skargardsrelief_atlaspackare_fix_2026-11-25/`, `atlaspackare_fix.patch`) stay unstaged.
- [ ] `npm run build` and `npm run launch:preflight -- --require-env` pass (see `launch-checklist.md`).
- [ ] `npx supabase migration list --linked` shows exactly two pending: `20261203170000` then `20261204090000`.
- [ ] Vault check (owner SQL in section d, "Vault booleans") returns three `true`.
- [ ] Vercel dashboard checks (section e) done.

## b) Migrations

```powershell
npx supabase db push --linked --dry-run     # must list ONLY the two files below, in this order
#   20261203170000_service_role_images_select.sql
#   20261204090000_compendium_readiness.sql
npx supabase db push --linked               # owner approval first; confirm the prompt
npx supabase migration list --linked        # expect 36 rows, all with a Remote value
```

Status: applied on 2026-12-04. Production had 34 applied migrations before the push and 36 after it (latest `20261204090000`). Verified afterwards: `public.species` 100 rows, `private.compendium_publications` 0 rows, the three new columns present, `facts_reviewed_on` nullable, both new check constraints present, one `get_compendium_profile` overload that now returns `readiness`, `anon` execute on the profile and list functions unchanged, `service_role` SELECT on `public.images` granted, `anon` and `authenticated` still without SELECT on `public.images`, cron job `storage-worker-tick` active, 2 private storage buckets, 2 Vault secrets. The import (section c) has not been run.

Both are additive and re-runnable (`GRANT` is idempotent, columns use `add column if not exists`, constraints are added only if missing, `create or replace` keeps the `get_compendium_profile(integer)` signature and grants). `facts_reviewed_on` becomes nullable. The cloud table has 0 publication rows, so the new `readiness` default `'approved'` rewrites nothing of value.

## c) Import (100 profiles)

```powershell
$in = '<publication-copy>'
npm run compendium:import -- --check --input $in
#   expect 100 lines "<slug> · approved", 0 errors

# session pooler connection string: Dashboard -> Connect -> Session pooler. Paste at the hidden prompt.
$s = Read-Host 'COMPENDIUM_DATABASE_URL' -AsSecureString
$b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s)
$env:COMPENDIUM_DATABASE_URL = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($b)
[Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b)

npm run compendium:import -- --dry-run --input $in --public-dir public
#   expect 100 lines "<slug> · new · species_id N", ids 1-100, last line "Dry run. Profiles that would change: 100"
#   STOP on any "update", duplicate or error.
```

After the owner approves the dry-run output, run ONE apply:

```powershell
npm run compendium:import -- --apply --input $in --public-dir public
#   expect "Committed profiles: 100"
```

Cleanup (always, also after errors):

```powershell
Remove-Item Env:COMPENDIUM_DATABASE_URL; $s = $null
```

## d) Verification

Read-only SQL through the linked CLI (no secret needed beyond the existing CLI login):

```powershell
$q = @"
select count(*) as publications,
       count(*) filter (where readiness = 'approved') as approved,
       count(*) filter (where readiness = 'verified') as verified,
       count(*) filter (where facts_reviewed_on is null) as null_facts_dates,
       min(species_id) as min_id, max(species_id) as max_id,
       (select count(*) from private.compendium_publications p join public.species s using (species_id)) as joined_by_id
from private.compendium_publications
"@
npx supabase db query --remote --read-only $q
#   expect 100, 100, 0, 100, 1, 100, 100
```

Public API checks with the publishable key (type it at a hidden prompt, do not save it):

```powershell
$k = Read-Host 'VITE_SUPABASE_PUBLISHABLE_KEY' -AsSecureString
$kp = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($k))
$base = 'https://eeqmbrzzbobbszhxqzbv.supabase.co/rest/v1/rpc'
$h = @{ apikey = $kp; 'Content-Type' = 'application/json' }
$list = Invoke-RestMethod -Method Post -Uri "$base/list_compendium_species" -Headers $h -Body '{"p_after":0,"p_limit":100}'
"anon list: $($list.Count)"                       # expect 100
$p = Invoke-RestMethod -Method Post -Uri "$base/get_compendium_profile" -Headers $h -Body '{"p_species_id":2}'
$p.readiness                                       # expect approved
$p.artwork | ConvertTo-Json -Depth 6               # expect the ChatGPT credit and the "applicable OpenAI terms" rights text
$kp = $null; $k = $null
```

Vault booleans (owner runs this in Dashboard -> SQL editor; the CLI role may not read the Vault; this query never returns the secret):

```sql
select name,
       (decrypted_secret like 'sb_secret_%')  as is_sb_secret,
       (length(decrypted_secret) > 40)        as long_enough,
       (decrypted_secret = 'https://eeqmbrzzbobbszhxqzbv.supabase.co/functions/v1/storage-worker') as url_matches
from vault.decrypted_secrets
where name in ('storage_worker_url','storage_worker_service_key')
order by name;
-- storage_worker_service_key: is_sb_secret = true, long_enough = true (url_matches false is expected)
-- storage_worker_url: url_matches = true
```

Worker health (read-only, CLI works):

```powershell
npx supabase db query --remote --read-only "select jobname, active, schedule from cron.job where jobname='storage-worker-tick'"
npx supabase db query --remote --read-only "select status_code, created from net._http_response order by created desc limit 5"
```

## e) Git and Vercel

Vercel dashboard checks first (not possible from the CLI here: no `.vercel/project.json`, no Vercel CLI installed):

- Settings -> Git: repo `Spen4n/Fiskekartan`, Production Branch (expect `main`).
- Settings -> Environment Variables (Production): `VITE_SUPABASE_URL` = `https://eeqmbrzzbobbszhxqzbv.supabase.co`, `VITE_SUPABASE_PUBLISHABLE_KEY` set.
- Deployments: latest Production deployment commit is `0ab7ba8` (current `origin/main`).
- Settings -> Build & Development: Framework Vite, build `npm run build`, output `dist` (also set in `vercel.json`).

Push (no force):

```powershell
git status --short
git rev-list --count origin/main..HEAD                  # 15 at 9659e90
git push origin feature/compendium-standard-integration
git push origin feature/compendium-standard-integration:main    # fast-forward only; rejected if main moved
```

Watch the Production deployment in Vercel until Ready, then verify:

```powershell
$u = 'https://fiskekartan-eta.vercel.app'
$ok = 0
Get-ChildItem public\compendium\images -Filter *.webp | ForEach-Object {
  $r = Invoke-WebRequest "$u/compendium/images/$($_.Name)" -Method Head -UseBasicParsing
  if ($r.StatusCode -eq 200 -and $r.Headers['Cache-Control'] -match 'immutable') { $ok++ }
}
"images ok: $ok / 200"
```

Then smoke test as guest: Fish Compendium lists 100 species with images, a profile shows the readiness line and credit.

## f) Rollback

- Front end: Vercel -> Deployments -> previous Production deployment (`0ab7ba8`) -> Promote to Production.
- Unpublish (documented only, not run): in a transaction, check the count, then `delete from private.compendium_publications where species_id between 1 and 100;`. Never delete `public.species` rows, because pins reference them. Profiles disappear from the anon functions.
- Migrations are additive and are not reverted. The old front end keeps working with them: `get_compendium_profile` only gains a `readiness` key, and `service_role` only gains SELECT on `public.images`.
- Database: restore from the dump (section g) only for real data loss, into a clean project or after a controlled reset.

## g) Restore procedure (owner runs; not run against production)

Warning: loading into a project that already has the same tables produces "already exists" errors and duplicate-key errors. Use a clean target (new Supabase project with no migrations applied) or a controlled reset first. Storage files are not in the dump (only `storage.objects` rows). The planned changes do not touch Storage objects.

Tested on a disposable local stack on 2026-12-03: roles 0 errors, schema 0 errors, data 5 benign errors (see below). Row counts matched the dump (`auth.users` 1, `public.pins` 2, `public.images` 4, `public.pin_species` 4, `public.species` 100, `public.pin_registry` 2, `storage.objects` 4, `private.compendium_publications` 0).

```powershell
$d = 'C:\Users\adamj\Fiskekartan-backups\prod-20261203-192620'
# Target connection string for a CLEAN project (Dashboard -> Connect, session pooler). Type at a hidden prompt.
$s = Read-Host 'TARGET_DATABASE_URL' -AsSecureString
$t = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($s))
psql $t -X -f "$d\roles.sql"
psql $t -X -f "$d\schema.sql"
psql $t -X -f "$d\data.sql"
$t = $null; $s = $null
```

Expected noise in `data.sql`, harmless: `buckets_pkey` duplicate (buckets already exist from migrations), permission denied on `storage.buckets_vectors` and `storage.vector_indexes` (managed tables), and a column mismatch for `auth.custom_oauth_providers` when the auth service version differs (the table is empty). Anything else is a real failure: stop and investigate.
After the restore: re-create the Vault secrets (`storage_worker_url`, `storage_worker_service_key`, they are not in the dump), redeploy the `storage-worker` function, and re-upload Storage files from their own source.
