# Kiroween launch checklist

Companion to `kiroween-launch-runbook.md`. Tick each item and note the date. Items marked **[OWNER APPROVAL]** need explicit approval.

## A. Pre-deploy (local, safe)

- [ ] On the release branch, `git status` is clean except the three known untracked items (`Fiskekartan-FL2-omradespopup.patch`, `Skargardsrelief_atlaspackare_fix_2026-11-25/`, `atlaspackare_fix.patch`).
- [ ] `npx tsc -b` and `npx oxlint` pass.
- [ ] `npx vitest run` passes.
- [ ] `npm run test:launch` passes.
- [ ] `npm run check:secrets` passes. Also `git grep -n "service_role"` shows no real key.
- [ ] Database tests in a disposable stack only (`scripts/New-FL5TestStack.ps1`, stop it afterwards): `npx supabase --workdir $lab test db`, then the property files with `$env:SUPABASE_WORKDIR=$lab; $env:SUPABASE_DB_URL_LOCAL='postgresql://postgres:postgres@127.0.0.1:55322/postgres'; npx vitest run --config vitest.db.config.ts <file>` (without these variables the tests would hit the default local stack). Stop it with `npx supabase --workdir $lab stop --no-backup`. Known open item: favourites Property 14 (subnormal float validation gap).
- [ ] Build with **dummy** env values (never your local `.env`). In PowerShell:
  `$env:VITE_SUPABASE_URL='https://example.supabase.co'; $env:VITE_SUPABASE_PUBLISHABLE_KEY='sb_publishable_dummy'; npm run build`
  then `npm run launch:preflight -- --require-env`. Expect OK. (Vite lets process env override `.env`; the preflight proves it.)
- [ ] `npm run launch:preflight` fails on a dist built from the local `.env`. That is intended. Never upload that dist.
- [ ] Rights and licence: code licence decided (AGPLv3, `LICENSE`), compendium text rights decided, artwork origin answered by the owner's confirmation of 2026-12-03 (all images made with ChatGPT from text descriptions, no external reference images; see `compendium-publication.md`), pilot profiles in `compendium/` decided.
- [ ] `git log --all --stat` shows no secrets or private catalogue files.
- [ ] README reviewed (licence section, image credits); `LICENSE` is the unmodified AGPLv3 text; `THIRD_PARTY_NOTICES.md` present.

## B. Cloud setup **[OWNER APPROVAL]**

- [ ] New Supabase project created, region and plan noted. Linked ref is the new project (`supabase/.temp/project-ref`).
- [ ] Auth: site URL and redirect URLs set, anonymous off, MFA TOTP on, password minimum raised, email path decided.
- [ ] `supabase db push --dry-run` lists 34 migrations, then `db push` succeeded.
- [ ] Extensions present, 5 cron jobs listed, `auth.users` trigger present.
- [ ] Edge Functions deployed: `request-upload`, `process-upload`, `storage-worker` only. `e0-image-spike` not deployed.
- [ ] Vault secrets `storage_worker_url` and `storage_worker_service_key` set. The key value is the project's **default `sb_secret_` key** (not the legacy `service_role` JWT); the tick sends it on the `apikey` header (migration `20261202090000_storage_worker_apikey.sql` applied).
- [ ] Rollout order followed: functions deployed, migration applied, Vault secret set/replaced, tick verified (runbook 4.7). `net._http_response` shows 200 for the worker, not 401.
- [ ] Legacy `anon`/`service_role` keys are disabled **only after** the tick verification and an upload smoke test (request-upload, process-upload) passed with the new keys. Re-test both afterwards.
- [ ] Buckets `pin-images` and `uploads-raw` exist and are private.
- [ ] Vercel project created from GitHub, env vars set for Production and Preview, first deploy is a Preview.

## C. Post-deploy smoke test (Preview, then Production)

Browser console open for errors. Use a desktop and a phone.

1. [ ] Guest: globe loads, map zooms, tiles/glyphs render (OpenFreeMap reachable). No private pins visible.
2. [ ] Guest: Fish Compendium opens, search works, species page shows (register only unless profiles were published).
3. [ ] Judge sign-in with a pre-created account works. Wrong password is rejected.
4. [ ] Sign-up is disabled or behaves as chosen (access model).
5. [ ] Create a private pin with a species.
6. [ ] Upload a photo. After processing, the image shows in the pin popup. In the network tab the image is a WebP from a signed URL.
7. [ ] Make the pin public. A second judge account sees it on the map and in the popup, including the photo.
8. [ ] The second judge favourites it. The copy appears in their spots.
9. [ ] Delete the pin. Its photos disappear for the owner.
10. [ ] Deletion queue drains: within a few minutes the image files are gone from Storage (Dashboard → Storage), and the queue is empty. If not, check that the Vault value is the default `sb_secret_` key (a 401 in `net._http_response` means it is not), the Vault secrets and the `storage-worker-tick` cron history (`select * from cron.job_run_details order by start_time desc limit 5;`).
11. [ ] Area (restricted area) panel opens on a marked area.
12. [ ] Profile: own profile, popular spots, edit pin design, another user's public profile.
13. [ ] A judge account shows **no** admin menu or moderation entry.
14. [ ] Optional owner admin account: TOTP enrolled and moderation reachable only at aal2.
15. [ ] Page reload on the production URL works (no router, no rewrites).
16. [ ] Response headers on `/` and a `/assets/*` file match `vercel.json` (check in the network tab).
17. [ ] Open the deployed main JS asset (network tab → Response) and search for `127.0.0.1`, `localhost:543` and `service_role`. None may be present. The deployed bundle must call `https://<PROJECT_REF>.supabase.co`.
18. [ ] Test data cleaned up (spots and accounts created during the smoke test).

## D. Rollback

- [ ] **Frontend:** Vercel → Deployments → promote the previous good deployment. Re-run smoke items 1, 3, 5.
- [ ] **Bad env var:** fix the variable in Vercel and redeploy (variables are build-time).
- [ ] **Bad migration:** do not edit applied migrations. Restore the pre-push backup, or ship an additive forward fix after approval.
- [ ] **Edge Function:** redeploy the previous commit of the function (`supabase functions deploy <name>`).
- [ ] **Sign-up or abuse problem:** disable sign-up in Auth settings, sign out all users if needed, rotate judge passwords.
- [ ] **Leaked key:** rotate keys in the Supabase dashboard, update the Vault secret and Vercel env var, redeploy.
- [ ] **Project paused (free plan):** restore it in the dashboard before judging.
- [ ] **Public repo problem:** switch the repository back to private, then fix history.
