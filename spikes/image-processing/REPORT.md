# Spike E0: image processing in a local Edge Function (report, HEIC part pending)

Task 16. The spike function is `supabase/functions/e0-image-spike/` and must never be deployed. The runner is `spikes/image-processing/run.mjs`. Sample images and outputs are written to `samples/` and `out/`, which Git ignores; none are committed.

## Libraries (version-pinned, owner-approved for local E0 testing)

| Library | Version | Licence | Used for |
|---|---|---|---|
| @jsquash/jpeg (mozjpeg) | 1.6.0 | Apache-2.0 | JPEG decode (and sample encode) |
| @jsquash/png | 3.1.1 | Apache-2.0 | PNG decode (and sample encode) |
| @jsquash/webp (libwebp) | 1.5.0 | Apache-2.0 | WebP decode and encode |
| @jsquash/resize | 2.1.1 | Apache-2.0 | Lanczos3 resize |
| libheif-js | 1.23.5 | LGPL-3.0 | HEIC decode |

- **Pinning:** the npm modules are pinned in `supabase/functions/e0-image-spike/deno.json`, and the WASM files are fetched from jsDelivr at the same versions.
- **Runtime:** local Supabase edge runtime 1.79.1 (Deno 2.1.4).
- **Licence note:** libheif-js is LGPL-3.0. Using it unmodified as a separate module in a server function is normally fine, but the licence belongs in the GDPR/legal review before launch.

## Pipeline as tested

1. Check the magic bytes. JPEG, PNG, WebP and HEIC are accepted; anything else is rejected with 415.
2. Decode the image.
3. Apply the EXIF orientation (1 to 8) for JPEG, PNG (eXIf) and WebP (EXIF chunk). For HEIC, libheif applies the container transforms itself.
4. Resize so the longest side is at most 2048 px.
5. Encode WebP at quality 80, without metadata.

## Results (local, Windows laptop, warm worker)

The test images are synthetic and noisy, so their output sizes are larger than for real photos. Each image carries EXIF orientation and a GPS latitude.

| Input | Input size | Output | Output size | Total ms (warm runs) | Metadata removed | Orientation correct |
|---|---|---|---|---|---|---|
| JPEG 1200 x 900, orientation 1 | 300 kB | 1200 x 900 WebP | 193 kB | 195 / 194 | yes (no EXIF, XMP, ICCP or GPS bytes) | yes |
| JPEG 2048 x 1536, orientation 6 | about 0.9 MB | 1536 x 2048 | 558 kB | 707 / 951 | yes | yes |
| PNG 2048 x 1536, orientation 6 | 8.5 MB | 1536 x 2048 | 618 kB | 727 / 987 | yes | yes |
| WebP 2048 x 1536, orientation 6 | 0.95 MB | 1536 x 2048 | 633 kB | 724 / 1000 | yes | yes |
| JPEG 1536 x 2048, orientation 8 | 0.85 MB | 2048 x 1536 | 559 kB | 736 / 986 | yes | yes |
| WebP 3000 x 2250 (6.75 MP) | 2.0 MB | none | none | **failed: 546 WORKER_LIMIT, memory limit reached** | n/a | n/a |
| JPEG, PNG at 3000 x 2250 and JPEG at 4032 x 3024 (12 MP) | n/a | n/a | n/a | the function could not even create these samples: memory limit | n/a | n/a |
| HEIC (public libheif example, not an iPhone photo) | 718 kB | 1280 x 854 | 271 kB | 279 / 273 | yes | n/a (no transform in file) |

- **Time split for a 2048 px image:** decode about 100 to 170 ms, WebP encode about 550 to 650 ms. Loading the codecs costs about 240 ms on a cold worker.
- **Negative cases:** a text file labelled as an image is rejected (415, `unsupported_format`). A JPEG truncated to 4 kB is decoded partially and re-encoded (200); mozjpeg tolerates truncation. The output is still a clean WebP, but step E should reject truncated input explicitly.

## Limits and assumptions

| Item | Result |
|---|---|
| Edge Function memory | **256 MB per worker**, the same as the hosted limit ([Supabase docs](https://supabase.com/docs/guides/functions/limits)). The local runtime stops the worker with `memory limit reached` above roughly 3 to 6 MP. |
| CPU time (hosted) | **2 s per request** on the hosted platform (same docs). A 2048 px image takes about 0.7 to 1.0 s, which fits. A full-resolution phone photo (12 MP and up) needs at least a 12 MP decode and a large resize as well, and would probably exceed 2 s even with enough memory. The local runtime does not enforce the CPU limit, so this is an estimate. |
| Wall clock versus the 10-minute lease | Hosted wall clock is 150 s (free) or 400 s (paid), and the idle timeout is 150 s. Both are shorter than the 10-minute processing lease, as the design assumes. |
| Signed upload URL lifetime (PV-3) | **7200 s (2 h)**, read from the signed upload token. That matches the assumption. |
| `upsert: false` prevents overwrites | **Verified.** A second upload to the same path fails with 400 through the signed upload URL and through a service-role upload, and the original content stays unchanged. |
| Function bundle size | Within limits. The largest module is libheif at about 1.4 MB WASM, against 20 MB bundled through the CLI. |

## Main finding: full-size phone photos cannot be processed in an Edge Function

The approved design expects the Edge Function to decode the original upload (up to 10 MB, usually 12 MP or more from a phone), resize it to 2048 px and encode it as WebP. With pure WASM codecs, the 256 MB memory limit stops this at about 3 to 6 MP. The hosted 2 s CPU limit would probably stop 12 MP images too. Native libraries such as sharp or libvips are not supported in Edge Functions, and Supabase's built-in image transformations are a paid feature, which is excluded.

This changes the architecture, so it needs an owner decision (task 17). Possible directions; none is implemented:

1. **Resize in the browser before upload, and keep the server's sanitising step (recommended).**
   - The web client decodes the photo, applies the orientation, scales it to at most 2048 px and uploads a JPEG or WebP.
   - The Edge Function still checks the magic bytes, enforces a pixel limit (for example at most 2048 px per side, or about 4.2 MP), and decodes and re-encodes to WebP without metadata. That keeps the server as the trust boundary for format and metadata. The 2048 px path measured here fits within memory and within the 2 s CPU budget.
   - Requirements 17.5 and 17.6 ("scale to at most 2048 px", "remove EXIF/GPS on the server") would still hold on the server, but uploads larger than the pixel limit would be rejected instead of scaled down. That is a requirement change and needs approval.
   - HEIC: Safari decodes HEIC natively, other browsers need a WASM decoder in the client. This is the alternative already named in the baseline, with server re-encoding still mandatory.
2. **Process on a separate server or worker with native libraries.** This needs hosting outside Supabase Edge Functions. It is likely paid, or at least a new external resource, so it is excluded without approval.
3. **Lower the limits, for example 1024 px or only small uploads.** This would not handle normal phone photos and is not recommended.

## HEIC: what remains (pending the owner's iPhone photos)

- **Done:** HEIC is detected by magic bytes and the libheif bundle loads in the edge runtime. A real HEIC file (the public libheif example, 1280 x 854) decodes, converts to WebP without metadata and takes about 0.3 s.
- **Not verified, so HEIC support is not complete:**
  - real iPhone HEIC photos (12 MP, often stored as a grid of tiles), including whether they decode within the memory limit
  - orientation from the iPhone's `irot`/`imir` transforms
  - wide-gamut (Display P3) and 10-bit or HDR images
  - Live Photo and burst variants
  - EXIF/GPS removal on an iPhone file
- **Expectation:** with the finding above, a 12 MP iPhone HEIC will very likely exceed the memory limit on the server. The HEIC tests should therefore be run after the owner's decision, against the chosen direction (for example client-side HEIC decoding).

## Not committed

Sample images and outputs (`spikes/image-processing/samples/`, `out/`) are git-ignored. The temporary local bucket `e0-spike` was created and deleted by the runner. No cloud project or paid service was used.
## Owner decision (task 17) and follow-up verification at 2048 x 2048

**Decision:** the browser decodes the image, applies its orientation and scales it to at most 2048 px. The server still checks file type, dimensions and limits, rejects invalid, truncated or oversized input, and re-encodes approved images to WebP without EXIF, GPS or other metadata. Users can still pick normal phone photos up to the original 10 MB limit; originals are never public and do not remain in storage. Server-side processing of full-size originals is dropped.

**Production-like function.** After the first runs, the spike was changed to initialise each codec lazily, so a worker only holds the decoder it uses plus the WebP encoder, as `process-upload` would. Loading all codecs eagerly was the main cause of the first failures: with eager loading, a 10 MB PNG at 2048 x 2048 failed in 4 of 6 runs.

**Samples:** 2048 x 2048 photo-like noise images, the worst case for codecs:
- JPEG 1.7 MB and PNG 10.2 MB, made with Windows System.Drawing
- WebP 1.1 MB, from the function's own output
- 1920 x 1920 and 1600 x 1600 JPEG for comparison

| Test | Result |
|---|---|
| Warm worker, 6 runs per format (JPEG, PNG, WebP), fresh worker per format | 24 of 24 succeeded (JPEG twice). 1.08 to 1.37 s total per request |
| One worker, mixed sequence of 2048 JPEG, 10 MB PNG, WebP, HEIC and a 2048 x 1536 JPEG, 4 rounds | 19 of 20 succeeded. The very first request on the fresh worker (2048 JPEG) failed with 546 WORKER_LIMIT |
| Cold worker, first request only, 8 restarts each | 2048 JPEG 8 of 8; 2048 PNG (10 MB) 8 of 8; 1920 JPEG 7 of 8 (one 546); 1600 JPEG 8 of 8 |
| Time on a cold worker | 1.05 to 1.84 s (2048), 0.8 to 1.2 s (1600), including about 0.24 s codec initialisation |

**Assessment:**
- **Not fully reliable:** 2048 x 2048 works in 97 % of these runs (59 of 61 including 1920), but not reliably. Two of 61 requests failed. Both were on a fresh worker, at 2048 and at 1920, so the failures depend on the worker's first request rather than strictly on size. The likely cause is WASM compilation and first allocation while the worker starts.
- **Thin CPU margin:** the hosted CPU limit of 2 s per request is not enforced locally. Measured totals of 1.1 to 1.8 s leave little margin at 2048, so this cannot be confirmed locally.
- **Lease blocks retries:** a worker that is stopped by the limit leaves the image `pending` with a valid processing lease. With the approved 10-minute lease, a retry is refused with `processing_in_progress` until the lease expires. That is a design consequence of the failure mode above.

These points need an owner decision before `process-upload` and the lease handling are implemented (see the task 17 report to the owner).

## Remaining HEIC checks (pending iPhone originals)

Under the new direction, HEIC is decoded in the browser, where Safari decodes it natively and other browsers need a WASM decoder. The server only receives JPEG, PNG or WebP at 2048 px or less, plus HEIC as a fallback within the same pixel limit. Still to verify with real iPhone photos:
- client decoding of 12 MP (tiled) HEIC in Safari and Chrome
- orientation from `irot`/`imir`
- Display P3 and 10-bit/HDR colour (gain maps) mapped correctly to sRGB, with no washed-out or clipped colours
- Live Photo and burst files
- EXIF/GPS absent from the server's output