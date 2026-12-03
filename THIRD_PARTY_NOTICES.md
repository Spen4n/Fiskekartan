# Third-party notices

Fiskekartan's own source code is licensed under the GNU AGPLv3 (see `LICENSE`). The components below keep their own licences. Licence names come from each package's `package.json` `license` field (installed versions as of `package-lock.json`). Full licence texts are in `node_modules/<package>/LICENSE` after `npm ci`, and in each upstream repository.

All listed licences are compatible with distributing the combined work under AGPLv3. They require that copyright and licence notices are kept. This file and the upstream licence texts serve that purpose; the minified bundle does not carry every package's notice (only some `@license` comments survive).

## Web application (bundled in the browser build)

| Component | Licence | Notes |
| --- | --- | --- |
| React, React DOM, scheduler | MIT | |
| three.js (including the `three/examples` addons used) | MIT | |
| MapLibre GL JS | BSD-3-Clause | Keep the copyright notice and licence text. |
| MapLibre helpers (`@maplibre/*`) | ISC, MIT, or (MIT OR Apache-2.0) | `maplibre-gl-style-spec`, `geojson-vt`: ISC. `vt-pbf`: MIT. `mlt`: MIT OR Apache-2.0. |
| `@mapbox/vector-tile`, `pbf` | BSD-3-Clause | |
| `@mapbox/tiny-sdf`, `@mapbox/unitbezier` | BSD-2-Clause | |
| `@mapbox/point-geometry`, `kdbush`, `quickselect`, `tinyqueue`, `earcut`, `potpack` | ISC | |
| `@mapbox/jsonlint-lines-primitives`, `gl-matrix`, `murmurhash-js`, `bidi-js`, `minimist`, `json-stringify-pretty-compact`, `require-from-string`, `protocol-buffers-schema`, `resolve-protobuf-schema`, `@types/geojson` | MIT | |
| `@supabase/supabase-js` and its packages (`auth-js`, `functions-js`, `postgrest-js`, `realtime-js`, `storage-js`, `phoenix`), `iceberg-js` | MIT | |
| `tslib` | 0BSD | |

A scan of the production dependency tree (23 MIT, 8 ISC, 5 0BSD, 3 BSD-3-Clause, 2 BSD-2-Clause, 1 MIT OR Apache-2.0) found no copyleft, proprietary or unknown licences.

## Edge Functions (server side, not part of the browser bundle)

Pinned in `supabase/functions/*/deno.json`:

| Component | Licence | Notes |
| --- | --- | --- |
| `@supabase/supabase-js` 2.119.2 | MIT | |
| `@jsquash/jpeg` 1.6.0 | Apache-2.0 | Wraps MozJPEG (BSD-style, IJG and zlib terms). |
| `@jsquash/png` 3.1.1 | Apache-2.0 | Wraps the Rust `png` crate (MIT or Apache-2.0) and OxiPNG (MIT). |
| `@jsquash/webp` 1.5.0 | Apache-2.0 | Wraps libwebp (BSD-3-Clause). Licence verified from the installed package. |

The `@jsquash` JPEG and PNG packages and the WASM licences are taken from the upstream project documentation and are not installed locally. Re-check them in `node_modules` or on npm when the functions are deployed.

## Not shipped

- `supabase/functions/e0-image-spike/` and `spikes/` are experiments. They are not part of the web build or of the deployed functions. The spike imports `libheif-js` 1.23.5 (LGPL-3.0, with libde265 under LGPL-3.0) and `@jsquash/resize` (Apache-2.0). LGPL-3.0 is compatible with AGPLv3, but it must not be added to a deployed function without keeping its notices.
- Development and test tools (Vite, Vitest, TypeScript, oxlint, fast-check, Playwright core, Supabase CLI, `postgres`, and others) are not distributed with the application.

## Map, data and fonts (served at runtime, not stored in this repository)

- **Map tiles, style sources, glyphs and sprites:** served by [OpenFreeMap](https://openfreemap.org), which uses the [OpenMapTiles](https://openmaptiles.org) schema. The OpenMapTiles vector schema and style are licensed under BSD-3-Clause (code) and CC BY 4.0 (design). Required attribution: "OpenFreeMap © OpenMapTiles Data from OpenStreetMap". The attribution is shown by the map's attribution control.
- **Map data:** © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), Open Database Licence (ODbL). This is data, not code. The AGPL does not apply to it.
- **Natural Earth** raster and country data: public domain. Credit is appreciated but not required.
- **GBIF Backbone Taxonomy** (GBIF Secretariat): CC BY 4.0, DOI [10.15468/39omei](https://doi.org/10.15468/39omei). Credited in the app (`src/config/dataCredits.ts`).
- **Fonts:** the application loads no web fonts. It uses the system font stack (for example Georgia), so no font licence applies.
- **Map style file:** `public/map-styles/fiskekartan.json` is the project's own style, which refers to the OpenFreeMap services above.

## Images

All images were created with OpenAI's ChatGPT and are not covered by the AGPL code licence. See "Image credits" in `README.md`.

## Vendored code

No third-party source files are copied into this repository. A search for licence headers (`SPDX`, `Copyright (c)`, `@license`, "licensed under") in tracked source files found none.
