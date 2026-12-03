# Compendium publication (100 species)

> Path placeholders: `<private-catalogue>` is the private 100-species catalogue folder (outside the repo); `<publication-copy>` is the generated publication copy folder (outside the repo). Use your own local paths.

## What was prepared

- `scripts/compendium/prepare-publication-copy.mjs` (`npm run compendium:prepare-publication`) reads the private catalogue and writes a publication copy outside the repository. The private catalogue is never modified.
- In the copy every species has `status: "approved"`, `review.facts` unchanged (null, so profiles read "Approved for publication · not separately fact-checked"), `review.art` unchanged, and `review.publication = {by: "Fiskekartan project owner", date: "2026-12-03"}`. Slugs, ids, names, texts, facts, sources, regions, waters, baits and `revision` are unchanged. Nothing is upgraded to `verified`.
- Every asset gets the owner-confirmed credit and rights text: "AI-generated illustration created for the Fiskekartan project using OpenAI's ChatGPT." / "Use subject to applicable OpenAI terms and applicable law."
- Artwork is copied byte-identically. SHA-256 is checked against each asset entry and against `delivery-lock.json`.
- The 200 WebP files (about 52 MB, largest 0.61 MB) are in `public/compendium/images/<sha256>.webp` and are tracked in Git. `vercel.json` gives `/compendium/images/*` an immutable one-year cache (file names are content hashes).

## Copy location and regeneration

Copy: `<publication-copy>` (outside the repo, not committed).

```
npm run compendium:prepare-publication -- --input <private-catalogue> --output <publication-copy> [--force]
```

`FISKEKARTAN_PRIVATE_CATALOGUE` can replace `--input`. The script refuses an output inside the repo, one that overlaps the input, and a non-empty output without `--force`. It writes `README.md` and `manifest.json` (counts, per-slug SHA-256 of each output JSON).

## Local verification

1. `npm run compendium:import -- --check --input <copy>`: expect 100 approved profiles, 0 errors.
2. Start a disposable stack with `scripts/New-FL5TestStack.ps1` (never the owner's 543xx stack). Set `COMPENDIUM_DATABASE_URL` to its loopback DB URL.
3. `npm run compendium:import -- --dry-run --input <copy>`: expect 100 `new`, ids 1-100.
4. `npm run compendium:import -- --apply --input <copy> --public-dir public`: expect 100 committed and 200 files. A second `--apply` commits 0.
5. SQL: `private.compendium_publications` has 100 rows, all `approved`, `facts_reviewed_on` null, species ids 1-100. As `anon`, `list_compendium_species` returns 100 and `get_compendium_profile` returns `approved` with the new credit and rights. A species without a publication row is not listed or readable.
6. Run the standard app (`npm run dev` with `VITE_SUPABASE_*` pointing at the disposable stack) and check Fish Compendium at 1440 and 390 px.
7. Stop the stack with `supabase stop --no-backup`.

## Production procedure (every step needs owner approval)

1. Back up the cloud database.
2. `supabase migration list` against the cloud project. Confirm `20261130030000`, `20261201090000` and `20261204090000` are applied in that order. Apply any missing ones first.
3. Dry run with the cloud `COMPENDIUM_DATABASE_URL`: `npm run compendium:import -- --dry-run --input <publication-copy>`. Expect 100 `new` and ids 1-100. Stop on any `update`, duplicate or error.
4. Owner approves the dry-run result.
5. `--apply` with the same input and `--public-dir public`. Images are already committed in the repo, so the apply should write no new files.
6. Verify with the SQL checks from "Local verification" step 5 against the cloud.
7. Commit and push the images and code through Git (`public/compendium/images` must be in the pushed commit before the deploy).
8. Deploy on Vercel with the production `VITE_SUPABASE_*` values. Run `npm run build` and `npm run launch:preflight -- --require-env` first, as in `launch-checklist.md`.
9. Smoke test as a guest: Fish Compendium lists 100 species with images, a profile shows the readiness line and credit, images load from `/compendium/images/`.

### Rollback (not run, document only)

- Unpublish everything: `delete from private.compendium_publications;` for the imported species ids (1-100), inside a transaction after checking the row count. Profiles then disappear from the anon functions. Do not delete `public.species` rows, because pins reference them.
- Unpublish one species: delete its row in `private.compendium_publications`.
- A corrected re-publication needs a `revision` bump in the catalogue JSON, then dry-run and apply again.
- Redeploying the previous Vercel build restores the old front end. The image files are harmless if unreferenced.

## Artwork rights

The project owner confirms (2026-12-03) that all illustrations and images in Fiskekartan were created with OpenAI's ChatGPT:

- the 100 fish illustrations (200 WebP files),
- the Atlantis background (`src/assets/compendium/atlantis.webp`),
- the theme art (`src/assets/themes/undervatten/*`, `lake-backdrop.webp`),
- the relief material atlases (`public/map-styles/relief/materials*.png`),
- the favicon,
- the concept images in `docs/design/`.

No ownership or exclusive copyright claim is made. Use is subject to OpenAI's terms and applicable law.

### Origin of the images (owner confirmation 2026-12-03)

All images were created with OpenAI's ChatGPT from text descriptions. No external reference images were uploaded or used as templates. This answers the earlier open question about external reference images with restrictive rights.

- Credit: "AI-generated illustration created for the Fiskekartan project using OpenAI's ChatGPT."
- Rights: "Use subject to applicable OpenAI terms and applicable law."
- The images are not covered by the AGPLv3 code licence (see `README.md`, Licence and Image credits).

### Remaining before public release

- The external reference image check is answered by the owner's confirmation above. Nothing remains for artwork origin.

### Note on regions

The 100 species were chosen with a European focus, so the Europe region filter matching most species is expected. Region data is not changed in this delivery and may be reviewed separately.
