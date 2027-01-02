# REALITY AUDIT — `SagaArchitect`

**Audited:** 2026-11-27 03:11 UTC
**Governing Standard:** Zero Illusion Engineering Standard (ZIES v1.0 — see `ZERO_ILLUSION_STANDARD.md`)
**Desktop Artifact:** `dist_windows/PhoenixCreatorBench.exe`
**Overall Desktop Evidence Classification:** `PARTIAL / BLOCKED (Local Offline Universe Bible Real; Upstream Next.js+Postgres Server Blocked on DB)`
**UI / Runtime Source:** Zero-demo local-first Universe Bible & Markdown export workbench persisted in %APPDATA%

## Verified Real Capabilities
- **[REAL]** Real local JSON persistence in %APPDATA%\BobbysNextWaveApps\phoenix-creator-bench with zero pre-seeded demo entries
- **[REAL]** Live Markdown Universe Bible compilation from real user entries

## Unresolved Blockers, Limitations & Unverified Scope
- **[LIMITATION / PARTIAL / UNVERIFIED]** Upstream Next.js + Drizzle/PostgreSQL + OpenAI server (`src/`) requires external DATABASE_URL and API keys — PARTIAL / BLOCKED in standalone offline .exe


---

## Locations page, story editing, cloud demo (web app) — branch `feat/locations-story-edit-20261226`

**Audited:** 2026-12-26 · Chromium 158 on Linux · local PostgreSQL 16 (all migrations, synthetic rows) · AI provider = local test fixture

| Item | Classification before → after | Evidence |
|---|---|---|
| Locations had no page: no add, edit or delete (only an overview list and Generate) | MISSING → REAL — INTEGRATION TESTED | `tests/e2e/locations-story-demo.e2e.mjs`: cloud add/edit (same row, version + 1, unseen field kept)/delete/generate; local add + edit in this browser |
| A saved AI story's title and text could not be edited | MISSING → REAL — INTEGRATION TESTED | edit updates the same `generated_stories` row; failed save (simulated HTTP 500) shown, row unchanged |
| Cloud "Explore the Demo Studio" **always failed** (demo project id `demo-ashen-veil-001` is not a UUID — Postgres rejects it) and the error went only to the console; the page then opened a project that did not exist. Only characters were ever sent to the cloud | INVALID → REAL — INTEGRATION TESTED | Postgres: `invalid input syntax for type uuid: "demo-ashen-veil-001"`. Now: server-created project + whole demo canon (5 factions, 8 characters, 8 locations, 10 events, 3 arcs, 5 lore rules) with remapped ids (`tests/demo-cloud.test.mjs`); failure shown ("Nothing was created" / "only partly loaded"), no navigation |

Regression on this branch: cloud-stories-character-edit 15/15, canon-edit-in-place 13/13, cloud-canon-editing 17/17, generation-truth 13/13, db-loaders-truth 14/14, Node 97, enterprise 88.

**Not changed / still open:** migration 0008 not applied to staging/production; live OpenAI/Gemini runs of the generators; non-Chromium browsers.

## Cloud AI drafts and character editing (web app) — branch `feat/cloud-stories-character-edit-20261226`

**Audited:** 2026-12-26 · Chromium 158 on Linux · local PostgreSQL 16 (all migrations, synthetic rows) · AI provider = local test fixture

| Item | Classification before → after | Evidence |
|---|---|---|
| AI Draft Generator stories of cloud projects were saved only in this browser (lost on another device), although the `generated_stories` table, backup and import already existed | MISLEADING / PARTIAL → REAL — INTEGRATION TESTED | `tests/e2e/cloud-stories-character-edit.e2e.mjs` 15/15: generated draft → `generated_stories` row + history; listed after reload with nothing in local storage; delete removes the row |
| Story list/delete failures | — → REAL — INTEGRATION TESTED | simulated HTTP 500: list outage shown; failed delete shown, row kept |
| Stories API validation / ownership | — → REAL — INTEGRATION TESTED | 400 empty content, 400 unknown format, 403 another owner's project |
| Characters could only be added or deleted | MISSING → REAL — INTEGRATION TESTED | Edit updates the same row (cloud) / entry (local); relationships, appearance and faction kept |
| An edit could erase fields when a form returned `undefined` | — → REAL — AUTOMATED TESTED | `mergeEdit` keeps originals for undefined values (`tests/merge-edit.test.mjs`), used by all edit forms |
| Modal had no dialog semantics; close button unlabeled | INVALID (a11y) → REAL — INTEGRATION TESTED | `role="dialog"`, `aria-modal`, `aria-label`; e2e waits on it |
| canon-edit-in-place e2e: lore check could pass/fail by timing (waited on text that also matched the open form) | test defect → fixed | waits for the dialog to close and expands the rule; 13/13 on two consecutive runs |

Regression on this branch: cloud-canon-editing 17/17, generation-truth 13/13, db-loaders-truth 14/14, Node 96, enterprise 88.

**Not changed / still open:** editing locations in place; editing a saved story's text; migration 0008 not applied to staging/production; live OpenAI/Gemini runs.

## Edit canon entries in place (web app) — branch `feat/canon-edit-in-place-20261226`

**Audited:** 2026-12-26 · Chromium 158 on Linux · local PostgreSQL 16 (all migrations, synthetic rows)

| Item | Classification before → after | Evidence |
|---|---|---|
| Factions, timeline events, story arcs and lore rules could only be added or deleted, not edited (local and cloud) | MISSING → REAL — INTEGRATION TESTED | `tests/e2e/canon-edit-in-place.e2e.mjs` 13/13: Edit opens a prefilled form; cloud saves update the same row (version + 1, history "update", no duplicate, survives reload); local saves update the same entry in this browser |
| Editing could lose fields the form does not show (faction symbol, hidden truths, turning points) | — → REAL — INTEGRATION TESTED | form output is merged over the original; e2e: faction `symbol` kept (cloud and local) |
| Arcs with a stored type outside the current list (e.g. imported `main`) could not be saved at all | INVALID → REAL — INTEGRATION TESTED / AUTOMATED TESTED | update may keep the stored type; new types still validated (`tests/canon-entry-mapping.test.mjs`) |
| Failed save/delete banner said "nothing was deleted" | MISLEADING → REAL — INTEGRATION TESTED | now "Nothing was changed."; e2e (simulated HTTP 500): form stays open, row unchanged |

Regression: cloud-canon-editing 17/17, generation-truth 13/13, db-loaders-truth 14/14, Node 95, enterprise 88.

**Not changed / still open:** editing locations (no locations page; overview lists them) and characters in place; Writing Room stories remain browser-local for cloud projects; migration 0008 not applied to staging/production.

## Cloud canon editing (web app) — branch `feat/cloud-canon-editing-20261226`

**Audited:** 2026-12-26 · Chromium 158 on Linux · local PostgreSQL 16 (all repo migrations incl. 0008, synthetic rows) · AI provider = local test fixture (`tests/e2e/mock_provider.js`), no paid API

| Item | Classification before → after | Evidence |
|---|---|---|
| Factions, lore rules, timeline events, story arcs and locations of cloud projects could not be added, deleted or generated (read-only) | MISSING → REAL — INTEGRATION TESTED | `tests/e2e/cloud-canon-editing.e2e.mjs` 17/17: form add → Postgres row (survives reload), delete → row gone, generate → appended rows, version history rows written |
| Canon reference columns (allies, enemies, affected_*, involved_*, applies_to, featured_*) were `uuid[]` while the app records references by **name** — cloud saves of names would fail | INVALID → REAL — INTEGRATION TESTED | migration `0008_canon_reference_text` (uuid[] → text[]); verified on PostgreSQL 16 with existing uuid values kept (`{4444…}` → text `{4444…}`); e2e: names stored exactly |
| Local → cloud import silently **dropped** every name reference (kept only ids it could remap) | INVALID (data loss) → REAL — AUTOMATED TESTED (static) | `tests/canon-entry-mapping.test.mjs`; ids are remapped, names kept |
| Backup restore rejected any non-id reference | INVALID → REAL — AUTOMATED TESTED | `tests/enterprise-foundation-sprint-5.test.ts` new case fails on the previous code, passes now; ids outside the backup still rejected |
| Save/delete API: validation, ownership | — → REAL — INTEGRATION TESTED | e2e: 400 with reason (bad arc type, empty name), 404 unknown section, 403 other owner's project, 400 updating another project's entry by id, 404 deleting it; rows unchanged |
| Failed cloud delete | — → REAL — INTEGRATION TESTED | Playwright-routed HTTP 500 (labelled simulation): error shown, entry kept on screen and in Postgres |
| Delete buttons had no accessible name | INVALID (a11y) → REAL — INTEGRATION TESTED | `aria-label="Delete faction …"` etc., used by the e2e |

CI-equivalent run on this branch (local PostgreSQL 16, `APP_ENV=test`): `drizzle-kit push`, staging deployment migration script, build, `verify-auth-ownership.js`, `verify-canon-scan.js`, `verify-history-restore.js`, `verify-project-restore.js`, `npm run test:smoke`, `npm run test:enterprise` (88) — all pass. Earlier suites re-run: generation-truth live 13/13 and no-provider 7/7, db-loaders-truth 14/14.

**Not changed / still open:** editing existing entries in place (add/delete/generate only, as in local mode); migration not yet applied to staging/production databases; Writing Room stories remain browser-local for cloud projects; live OpenAI/Gemini runs of the canon generators.

## Truthful AI generation and cloud canon pages (web app) — branch `fix/truthful-generation-20261225`

**Audited:** 2026-12-25 · Chromium 158 on Linux · local PostgreSQL 16 (repo migrations, synthetic rows) · "live" provider = local OpenAI-compatible test fixture (`tests/e2e/mock_provider.js`), no paid API

| Defect (pre-fix) | Classification before → after | Evidence |
|---|---|---|
| Without an AI provider (dev), canon generators returned built-in sample characters/factions/locations/timeline/arcs/stories and the pages **saved them as canon** | SIMULATED / MISREPRESENTED → REAL — INTEGRATION TESTED | `requestGeneration()` accepts only `x-phoenix-generation-mode: live`; e2e (no provider): refusal shown, Postgres 4 → 4, local storage unchanged |
| Provider failures / 503 / 502 were ignored silently (button just stopped spinning) | INVALID → REAL — AUTOMATED TESTED | `tests/generation-client-truth.test.mjs` (server message + status surfaced, "Nothing was saved") |
| New-world page invented a placeholder foundation ("… is a world shaped by …") on any API failure and let it be saved | PLACEHOLDER → REAL — INTEGRATION TESTED | e2e: failure step, "Continue without AI" saves empty foundation sections |
| Generated characters (local), factions, timeline events and locations **replaced** all existing ones; cloud character list showed only the new ones until reload | INVALID (data loss) → REAL — INTEGRATION TESTED (characters cloud, factions local) / AUTOMATED TESTED (`appendGenerated`) | e2e: Kai Jax kept + 2 fixture characters (Postgres 2 → 4, survives reload); Old Guard kept + Fixture Faction |
| Cloud-mode generation used this browser's (empty) canon as context | INVALID → REAL — INTEGRATION TESTED | e2e: request carries cloud project name, cloud factions, lore rules and characters |
| Factions, Lore, Timeline, Arcs, Story Map redirected cloud projects to the dashboard | INVALID → REAL — INTEGRATION TESTED | e2e: each shows the cloud canon read-only (notice, no add/delete/generate controls) |
| Project overview showed false 0 counts for cloud factions/locations/timeline/arcs/lore; offered local-only faction/location generation for cloud projects | MISLEADING → REAL — INTEGRATION TESTED | e2e: "Factions (1)" from cloud canon; faction Generate disabled |

Live (fixture) e2e 14/14; no-provider e2e 7/7 (`tests/e2e/generation-truth.e2e.mjs`). Unit: `tests/generation-client-truth.test.mjs` 9/9 (static guards fail 3/3 on the previous code).

**Not changed / still open:** editing factions/lore/timeline/arcs for cloud projects (read-only only); live OpenAI/Gemini runs of these canon generators (fixture only); production-like 503 path verified by unit test only; stories page and overview locations/timeline/lore generation not browser-tested; Writing Room stories remain browser-local for cloud projects.

## Truthful database loaders (web app) — branch `fix/truthful-db-loaders-20261225`

**Audited:** 2026-12-25 · Chromium 158 on Linux · local PostgreSQL 16 (repo migrations, synthetic rows)

| Defect (pre-fix, on `main`) | Classification before → after | Evidence |
|---|---|---|
| `dbGetProjects/Characters/Scenes/StoryboardPanels/Assets` returned `[]` on any server/auth/network failure — outages looked like "no data" | INVALID / MISREPRESENTED → REAL — AUTOMATED TESTED | `tests/db-client-truthful-loaders.test.mjs` fails 2/3 on `main`, passes 3/3: throws `DbLoadError` (status + message) for 500/401/non-JSON/network/shape errors |
| Dashboard stuck on the loading screen (or showing the new-user "empty slate") when projects failed to load | INVALID → REAL — INTEGRATION TESTED | e2e: banner "Could not load projects", no empty-slate copy |
| Per-project character counts showed 0 on failure | INVALID → REAL — INTEGRATION TESTED | card shows "—" plus banner |
| Characters, Scenes, Storyboard pages redirected to the dashboard in cloud mode for any project not in this browser's local storage (unusable for cloud projects) | INVALID → REAL — INTEGRATION TESTED | probe: 3 pages redirected; after fix they list real Postgres rows |
| Save/delete failures on Characters/Scenes/Storyboard only logged to the console | INVALID → REAL — INTEGRATION TESTED (load paths); STATIC-ONLY (save/delete paths) | now shown in the banner |
| Project overview redirected to the dashboard if characters/assets failed; showed "0 characters" | INVALID → REAL — INTEGRATION TESTED | stays on the project, banner, "—" |
| Export preview counts showed a false 0 (server export itself unaffected) | MISLEADING → REAL — INTEGRATION TESTED | "—" plus banner |
| Motion page stopped loading on a scenes failure; studio asset-list failures aborted studio loads | INVALID → REAL — INTEGRATION TESTED (Motion, Image) / STATIC-ONLY (Comic, Design, Illustrate, Video, Audio — same edit) | banner, studio still loads |

`tests/e2e/db-loaders-truth.e2e.mjs`: 14/14 — success paths read real rows; failure paths replace one endpoint with HTTP 500 via Playwright routing (labelled simulation of an outage).

**Not changed / still open:** Characters "Generate" uses the local-storage project in cloud mode (generation context may be missing for cloud projects); dashboard "Load demo" logs failures to the console only; save/delete error banners on Characters/Scenes/Storyboard not exercised in a browser.

## Creator Workbench (web app) — `/universe/[id]/workbench`

**Audited:** 2026-12-25 · branch `feat/creator-workbench-20261224` · Chromium 158.0.8127.88 on Linux · synthetic data only
**Overall classification:** `PARTIAL / BLOCKED` — every tool below runs for real in the browser; AI tools are verified only against a local OpenAI-compatible test fixture, never against a live provider.

| Feature | Classification | Evidence |
|---|---|---|
| Brush, eraser, looks/adjustments, undo, PNG/JPEG export | REAL — AUTOMATED TESTED | `tests/e2e/workbench.e2e.mjs` (pixel reads, PNG magic bytes) |
| Magic Erase (multi-scale fill + exemplar texture) | REAL — AUTOMATED TESTED | unit: gradient MAE < 4, stripes beat smooth fill; e2e: red object removed, outside pixels unchanged |
| Magic Wand (colour flood select) | REAL — AUTOMATED TESTED | unit flood/global cases; e2e stroke selected then erased |
| Comic layouts, frames with art, lettering presets, stickers, cards | REAL — AUTOMATED TESTED | unit geometry/no-overlap; e2e layers + screenshots |
| Shipped fonts (Bangers, Comic Neue — OFL-1.1 via @fontsource) | REAL — AUTOMATED TESTED | `tests/e2e/workbench-materials.e2e.mjs`: `document.fonts.check` for every registered family |
| Sticker lettering as Bangers glyph outlines | REAL — AUTOMATED TESTED | unit: no `<text>` in any sticker; gate rule 2b |
| Canon character cards (real fields only, empty fields omitted) | REAL — AUTOMATED TESTED | unit `characterCardFill`; e2e full + sparse character |
| Motion comic camera + WebM export + dialogue timing | REAL — AUTOMATED TESTED | WebM EBML magic; auto 16.1 s vs fixed 8.5 s |
| Video edit export: audio + duration | REAL — AUTOMATED TESTED | ffprobe: video+audio streams; tone −21.3 dB mean (source −21.1 dB); container duration 3.22 s |
| Seeking exported WebM | REAL — AUTOMATED TESTED (Chromium + ffmpeg only) | Chromium `<video>`: duration 3.22 s, seek to 2.0 s in 122 ms; ffmpeg `-ss 2.0` decodes a frame |
| Cloud canon (`GET /api/db/projects/[id]/canon`) | REAL — INTEGRATION TESTED (real PostgreSQL 16) | `tests/e2e/workbench-cloud-canon.e2e.mjs` 13/13: all six collections from migrated DB, NULL → '' (nothing invented), 401 anonymous, 403 other user, unknown project refused, Workbench cloud mode counts + card faction from Postgres; outage shown as an error (Playwright-injected HTTP 500, labelled simulation) |
| Project save/load + validated project files | REAL — AUTOMATED TESTED | reload restore; invalid size and remote-image files rejected |
| AI Image (`POST /api/generate/image`) | REAL — RUNTIME-VERIFIED with live OpenAI (Gemini UNVERIFIED) | 2026-12-25, `tests/e2e/workbench-live-openai.e2e.mjs` 7/7: `gpt-image-2`, quality low, 1536×1024, 2,904,408 bytes, 16.1 s, placed in panel 1, response `x-phoenix-generation-mode: live`. Fixture suite also covers 502 on non-image output and HTTP 500, 401, 400, 429. Gemini image path never exercised. |
| AI Letterer (`POST /api/generate/lettering`) incl. canon context | REAL — RUNTIME-VERIFIED with live OpenAI (canon-in-prompt verified on fixture) | 2026-12-25 live: `gpt-4o-mini`, 8 items across 2 panels (caption, speech, thought, sfx) in 4.1 s, all placed as balloons. Canon context in the prompt verified against the fixture. |
| AI without a provider | REAL — AUTOMATED TESTED | 503 `AI_PROVIDER_NOT_CONFIGURED`, no output, buttons disabled, `/api/workbench/ai-status` truthful |

**Removed in this audit (were INVALID under the no-placeholder rule):** development-only MOCK image and `[MOCK]` lettering substitutes; unshipped system fonts (Impact, Arial Black, Comic Sans MS, Trebuchet MS, Courier New, Georgia, "Comic Neue" without the font file); font-dependent SVG `<text>` in stickers; video exports without a duration header.

**Live OpenAI smoke test findings (2026-12-25):**
- The previous default image model `gpt-image-1` is not offered to this OpenAI account (the account lists `gpt-image-2` and newer previews); the default is now `gpt-image-2`, overridable with `OPENAI_IMAGE_MODEL`.
- `OPENAI_IMAGE_QUALITY` (low|medium|high|auto) added to cap image cost; the smoke test used `low`.
- With up to 4 lettering items in one panel, auto-placed balloons overlapped (5 overlapping pairs on the live output). **Fixed** by `src/lib/workbench/balloon-layout.ts`: caption strip / two-column dialogue grid / sfx strip, sized by each shape's drawn extent, text fitted with the shipped fonts. Unit-tested on the live 8 items plus 168 generated mixes (no drawn-outline overlap, inside panel, tails clear of other balloons); browser replay of the live items via the test fixture shows a clean page.
- Container note (not an app defect): Node's built-in fetch ignores `HTTPS_PROXY`; in this cloud container the server had to run with `NODE_USE_ENV_PROXY=1` to reach OpenAI. The first attempt failed with "Connection error" before reaching OpenAI and the app correctly showed a 502 failure with nothing placed.

**Known limitations (not hidden):**
- Exported WebM has a duration header but no seek index (Cues); ffmpeg warns "Unknown-sized element". Seeking verified in Chromium's player and ffmpeg only; Firefox, Safari/QuickTime, VLC and mobile players untested.
- Cloud canon is read-only in the Workbench; it was integration-tested against a local PostgreSQL 16 with synthetic rows, not against the staging/production database.
- Pre-existing (outside the Workbench, not changed): `dbGetCharacters` in `src/lib/db-client.ts` returns `[]` on any error, which hides outages from the pages that use it.
- Exports record in real time and need the tab visible; long sequences take their full length to render.
- Only Chromium on Linux verified. Firefox/Safari, Windows/macOS browsers untested.
- Card templates start with layout guide text ("CHARACTER NAME") when not filled from canon; it is editable starter text, not data.

**Gate:** `python3 scripts/zies_gate.py` rule 2b scans the Workbench for placeholder AI output, unshipped fonts and font-dependent SVG text. Verified to FAIL (9 violations) on pre-audit commit `104f03a` and PASS after.

### Workbench recording format correction — 2026-12-25

Baseline: `4502837b72b827fca403cb8b90dba329ff8c7c54` (merged PR #191).
Both Workbench video downloads previously forced a `.webm` extension even for MP4
recordings. The shared `src/lib/workbench/recording.ts` now checks EBML DocType or
ISO BMFF File Type headers and real recorder/chunk MIME metadata, derives the
download name from the confirmed container, repairs duration only for WebM,
checks finite decoded duration before publication, and cancels interrupted exports
without replacing the prior download. Motion-to-Video imports create an independent
Blob URL so re-exporting Motion does not invalidate an imported clip.

Classification: **REAL — AUTOMATED TESTED (Linux Chromium only)**.
No production deployment or device qualification; this does not change any
approved artwork, canon, storage namespace or public product identity.

Validation on the candidate source (Node 24.24.0, Chromium 158.0.8127.0,
ffmpeg/ffprobe 7.1.6, local synthetic Workbench project):
- `npm run typecheck`, `npm run lint`, `python3 -B scripts/zies_gate.py` and
  `python3 -B scripts/verify_product_identity.py`: PASS (source identity only).
- `npm run test:release-foundation`: 36/36, including five new recording cases
  covering both filename stems, fallback negotiation, invalid/mismatched
  containers, missing MIME, and synthetic cancellation/error/track cleanup.
- `node --test tests/creator-workbench.test.mjs`: 17/17.
- `tests/e2e/workbench.e2e.mjs`: 33/33 default WebM and 33/33 forced MP4.
  MP4 negotiation override suppresses WebM support only; native MediaRecorder
  actually encodes the bytes. Both paths assert download name, Blob MIME,
  signature, independent ffprobe stream/container/duration, browser midpoint
  seeking, audio stream on edited video, and cancellation preserving prior output.
  The local runner used `WORKBENCH_BROWSER_PATH` and
  `WORKBENCH_FORCE_MP4=1` for the second run. No provider requests were made.
- Independent `ffmpeg -ss 1 -i <download> -map 0:v:0 -frames:v 1 -f framemd5 -`
  decoded a frame from all four browser downloads.

Synthetic exported artifact receipts (1280×720; hashes refer to the local
test downloads, not a shipped application):

| File | Codecs | Encoded duration | SHA-256 |
|---|---|---:|---|
| motion-comic.webm | VP9 | 10.365 s | 1f36f117f19625cb0e8ee30b51d700c643004514ccc87bbf4cb9b55380100355 |
| workbench-edit.webm | VP9 + Opus | 3.503 s | bc676bb9b84f02768f31bf07aa4cbef884525ee781a20f6a47a7ffe6147f4a71 |
| motion-comic.mp4 | VP9 | 10.292033 s | a36604771c8cb4f8cfd46678cf2566fccc62820b299d9e5545fc393de014b117 |
| workbench-edit.mp4 | VP9 + Opus | 3.494100 s | bae970557337b91f1ef8b6c399df388f66886a7199ae24f9c74e254e39da9db1 |

Remaining limitations: WebM still lacks a full seek index and ffmpeg warns about
unknown-sized EBML elements despite decoding and seeking successfully in this
test. MP4 is a container, not a codec guarantee; the tested Chromium MP4 used
VP9/Opus, not H.264/AAC. Safari, Firefox, QuickTime, VLC and mobile compatibility
are unverified. Recorder capture requests 30 fps in real time; it does not
guarantee constant frame rate. 1920×1080 at 24 fps CFR is not implemented or
qualified by this correction. Existing timeline and aspect options are preserved.

### Workbench next qualification wave — 2026-12-25 (local, unpublished)

Prior exact candidate: `01d01cc4efdc3918345fecc398f5e011fff04008`.
Kept the same isolated local review branch; remote `main` was still
`4502837b72b827fca403cb8b90dba329ff8c7c54` and no corresponding remote review
branch existed. No publishing, merge, deployment, paid provider operation or
user project mutation was performed.

**REAL — AUTOMATED TESTED:** Motion Comic and Video now offer selectable
1920×1080 native canvas capture (720p remains default). Both editors preserve
the prior recording safety checks. When negotiating MP4 fallback, native
AVC/AAC is preferred if reported supported, but generic MP4 remains valid.
Actual Chromium 1080p motion recording used H.264; edited recording used
VP9/Opus, so the native MP4 fallback is NOT a universal H.264/AAC guarantee.

**REAL — AUTOMATED TESTED:** `scripts/normalize-workbench-export.mjs` is a
local FFmpeg/FFprobe master conversion path, separate from the browser app.
It verifies every decoded frame timestamp, 24 fps CFR, full-HD raster,
H.264 video, AAC if source audio exists, duration and SHA-256. It rejects
malformed sources and existing destinations without replacing any file.
See `docs/WORKBENCH_EXPORT_MASTER.md`. The offline conversion resamples the
recorded frames (may repeat/drop frames) and can upscale/letterbox; it cannot
recover missing detail or missed animation frames. No loudness normalization.

Checks on local Linux executor (Node 24.24.0, Chromium 158.0.8127.0,
Firefox 153.0, FFmpeg/FFprobe 7.1.6):
- `npm run test:release-foundation`: 37/37 PASS;
  `node --test tests/creator-workbench.test.mjs`: 17/17 PASS.
- `node --test tests/workbench-master.test.mjs`: 2/2 PASS, with real
  VFR portrait/audio fixture, measured frame timing and source pixels,
  audible synthetic tone, silent video, malformed input and overwrite rejection.
- Workbench E2E: Chromium default 720p WebM 35/35; Chromium forced MP4 native
  1920×1080 35/35; Firefox native 720p WebM 35/35. Actual bytes, MIME,
  dimensions, duration, midpoint seek and cancellation checked.
- Master playback E2E: both native 1080p source-derived masters decoded and
  midpoint sought in both Chromium and Firefox (4/4 file/browser pairs).
- TypeScript, ESLint, ZIES and source-only product identity checks passed.
- Playwright WebKit downloaded but launch blocked by missing `libgtk-4.so.1`
  and `libgraphene-1.0.so.0`. Safari/QuickTime/mobile not qualified.

Synthetic native capture and actual master artifacts (not shipped builds):

| Artifact | Codec | Duration | SHA-256 |
|---|---|---:|---|
| Motion native 1080p MP4 | H.264 (browser variable frame timing) | 10.307033 s | 890128187757981b0b80757fd9286a2d9c818385617ba78d0db05a9b050a2cb8 |
| Edit native 1080p MP4 | VP9/Opus (browser variable frame timing) | 3.480833 s | 8ebd6e0c1dd7f575f23ef1ab8d40adeb9143fb6d6409d1da5e20ed6743932942 |
| Motion local master MP4 | H.264, 248 frames @ 24 CFR | 10.333333 s | bdce2ae3c9aae74e198c03651c80819e71b78821d0e5c29d044e391d14b2cf89 |
| Edit local master MP4 | H.264/AAC, 84 frames @ 24 CFR | 3.500000 s | 91b2acc47da6754303b0570d1c45da3df961272390a1c125c18717c559561fc4 |

Remaining: real-time browser capture is not guaranteed to generate a new
frame 24 times/s; the tested native Motion average was approximately 16.76 fps
while its offline master is precisely spaced at 24 fps. This concurrent
headless run is not a device performance benchmark. Full-HD WebM browser
capture, native Safari/QuickTime/mobile playback and deployment remain
unqualified; no claim of release readiness.

### Workbench pacing, audio and Windows device-host qualification — 2026-12-25

**Local review branch:** `fix/workbench-recording-container-20261225`.
The explicitly authorized prior commit was
`9a6ca43257d22a6050d7335c2dd3b487642eb3b7`. It remains unchanged. Its
incremental Git bundle was transferred byte-for-byte to DESKTOP-KS051V0,
SHA-256 `32666306fc671cb6b8d01a42d3717d1d89dacbd1f576c88a14a970481dcd5529`,
and fetched there as the exact Git object. The direct workspace push failed
with "could not read Username"; the Windows Git Credential Manager
noninteractive push failed (exit 128, terminal prompts disabled). A remote ref
lookup returned no matching ref. No substitute commit, draft PR, merge,
deployment or spending occurred. The next-wave development remains local
on that lineage, not implicitly authorized for a newer remote SHA.

**REAL — AUTOMATED TESTED:** Shared wall-clock 30-slot/s presentation
scheduler in Motion and Video. It skips expired slots on stalls, throttles
React progress to ~10 Hz, retains final timeline time, and removes Motion's
second state-effect draw while playing. These are canvas scheduling limits,
not fixed encoded frame rates. MediaRecorder still records real time.

**REAL — AUTOMATED TESTED:** Opt-in local two-pass audio mastering
(`--master-audio`) targets −16 LUFS, processes with −2 dBTP headroom,
verifies decoded AAC within ±1 LU and no higher than −1.5 dBTP, and rejects
decoded audio start/end drift above 50 ms. No audible audio is invented for
silent/gated/no-audio input. An initial timing check using container audio
start_time rejected browser Opus preroll; decoded audio timestamps replaced
that inaccurate proxy, retaining the timing tolerance.

- Release foundation 40/40; creator 17/17; real FFmpeg master 3/3.
  Frame scheduler tests cover 60/120/144 Hz callback streams, stalls,
  invalid intervals, endpoint and no catch-up. Synthetic tone verified
  separately by FFmpeg EBU R128 meter. Source hashes and no-clobber protected.
- Browser E2E 36/36 Chromium 158 full-HD forced native MP4, 36/36 Firefox
  153 native 720p WebM. Observed Motion canvas draws: 310 at 29.89/s
  (Chromium), 185 at 17.74/s (Firefox). Actual encoded Motion files:
  300 decoded frames / 10.298867 s (MP4), 164 / 10.355 s (WebM).
  Edited recordings: 86 / 3.499 s (MP4), 60 / 3.515 s (WebM).
  Draw rates are not encoded FPS; Firefox still has a performance limitation
  and WebM has an unknown-sized element warning while successfully decoding.
  Initial local dev runner attempts failed (unavailable Chromium binary,
  separate process localhost, stale Turbopack reload); successful runs used
  the existing Chromium executable and fresh local Next webpack dev server.
- All four new genuine Workbench downloads underwent the local master path:
  Motion MP4 247 frames, Motion WebM 248, edit MP4 and WebM 84 each, verified
  24 CFR / 1080p. Motion has no source audio; the edit tracks are below
  measurement gate, preserved with no new sound. Therefore the loudness
  target is verified on the distinct audible synthetic fixture only.
- Synthetic locally generated 640×360/30 test source with visible changing
  frame numbers and a quiet reference tone produced the exact 1920×1080
  H.264/AAC 72-frame, 3.000 s 24 CFR master:
  SHA256 `5fbc7e126e01f0c84d15ee25aa60dc36008c006822ba87cf9f7cf32bee3454cc`.
  −33.85 LUFS source, −16.01 LUFS decoded final, −11.60 dBTP.
  The final script reproduced the identical bytes after timing verification
  was tightened.
- The exact SHA was checked on both authorized Windows machines; their
  installed Edge 159 headless browsers performed real timed playback and
  midpoint seek, and decoded actual pixels. The synthetic fixture was
  played muted without opening or modifying the user's browser profile.

| Host | OS build / adapter | Wall time | Observed frame callbacks | Reported drops | p95 / max callback interval |
|---|---|---:|---:|---:|---|
| DESKTOP-KS051V0 | 26300 / Intel UHD | 3062.2 ms | 71 | 0 | 50.1 / 66.7 ms |
| bj-90 | 26200 / Microsoft Basic Display Adapter | 3062.8 ms | 71 | 0 | 50.1 / 66.6 ms |

The playback test succeeded on both hosts (exit 0). bj-90 retained the
isolated temporary browser profile due to a Windows permission/lock issue;
no user profile was used. Browser counter deltas are not a proof of all
72 decoded frame presentations; 71 compositor callbacks were observed.
This is real device-host playback of a format qualification fixture, not
physical display, GPU hardware-acceleration, speaker, mobile, Safari,
QuickTime, long-form source-derived film or release certification.

## 2026-12-25 ET — draft PR 194, Windows native source playback, Firefox follow-up

**REAL — REMOTE VERIFIED:** The owner explicitly authorized only SHA
`00202108728e7a0cfece3a165989bf20d13ce5f6`. Git Credential Manager sign-in
was restored on DESKTOP-KS051V0 for Bboy9090; exact bundle and fetched
commit verified. Independent remote reference check confirmed the same
SHA on `fix/workbench-recording-container-20261225` and unchanged main
`4502837b72b827fca403cb8b90dba329ff8c7c54`. Draft
[PR #194](https://github.com/Bboy9090/SagaArchitect/pull/194) is open,
unmerged, at the exact authorized SHA. All three observed PR workflows
(Fan-Favorite Foundation, Creative desktop record integrity and Product
identity source contract) completed successfully. No further SHA was
pushed, no deployment or merge requested, no spending initiated.

**REAL — NATIVE DEVICE-HOST TESTED:** Source-derived 3.5 s 1920×1080
H.264/AAC local master from exact 0020210, 84 frames at 24 CFR, SHA-256
`84a13eb0b833087723d5e2cf369bfa2ac57f59af5cd418d53ed844a52eb55b1f`.
Both named Windows hosts verified these exact bytes, decoded video pixels
in installed Edge, and completed native WinRT MediaClip metadata and
MediaPlayer seek/position progression to the terminal state.

| Host | Edge callbacks / dropped | Edge p95 interval | WinRT midpoint | WinRT wall time / position samples |
| --- | --- | --- | --- | --- |
| DESKTOP-KS051V0 | 83 / 0 | 50.3 ms | 1.75 s | 3.5564 s / 105 |
| bj-90 | 83 / 0 | 50.1 ms | 1.75 s | 3.5843 s / 106 |

Initial WinRT thumbnail COM collection and event subscription attempts
failed; the working test uses actual MediaClip metadata and polls native
PlaybackSession position/state, without claiming a MediaEnded event.
Legacy WPF reported a 3 s duration for the 3.5 s source master on both
hosts and failed the duration check. The separate exact 3.000 s audible
reference passed WPF MediaOpened, midpoint seek and MediaEnded on both
hosts, 3.066/3.060 s wall time, 47 position samples each.
Script-file execution policy denied invocation; authorized direct
PowerShell commands exercised the real APIs without changing policy.
Windows Firefox was not installed; no new software installed. Mac was
offline. All playback was muted and offscreen: physical display, speaker,
GPU hardware decode, mobile device, Safari/QuickTime, longer production
film and in-room audio acceptance are NOT certified.

**PARTIAL — LOCAL REVIEW ONLY:** Repeated exact-0020210 Firefox 720p
baseline: 195 draws / 18.68 draws/s, 175 decoded frames / 10.364 s =
16.89 encoded FPS. Timer-paced Motion paints plus change-driven capture
in preliminary trials improved draws to about 29/s; decoded rate peaked
at 20.94 FPS at 720p and 20.09 at 1080p, below 23 FPS. Independent capture
probe found fixed 30 Hz sampling encoded 103/150 drawn frames while
change-driven captured 147/147. Manual requestFrame unavailable on this
Firefox. Opaque canvas and 250 ms UI progress experiments did not
reliably improve encoding; they were reverted. The faster shared Video
capture experiment recorded black first-clip imagery behind visible
titles; rejected. Retained local Motion-only timer/capture mode; Video
keeps compositor scheduling and fixed sampling, preflights decoded
source frames at in-points, avoids a redundant initial seek, and cancels
pending preparation without replacing the previous download.

The strengthened actual-decoded-color test rejected the earlier bad
Firefox 720p and 1080p Video files at all first four sampled moments
(0 chromatic pixels out of 1024). Repaired candidate samples show
833/1024 colored pixels in the first clip and 768/1024 in the still.
These are synthetic-fixture source-presence samples, not a claim that
every possible source clip or frame has been verified.

| Local trial | Motion frames / seconds / FPS | Motion canvas draws/s | Edited FPS | Full browser verdict |
| --- | --- | --- | --- | --- |
| Firefox 720p | 187 / 10.303 / 18.15 | 28.96 | 16.34 | Performance FAIL; 43 other PASS then seek timeout |
| Firefox 1080p | 197 / 10.310 / 19.11 | 29.24 | 17.58 | 47 functional PASS, performance FAIL |
| Chromium forced MP4 1080p | 282 / 10.303400 / 27.37 | 27.69 | 21.09 | 48 PASS including performance |

The actual recorded 720p edited file that timed out was independently
reloaded and sought to 1.7745 s twice in fresh Firefox pages, both reaching
readyState 4. The exact baseline file also sought successfully. This
supports intermittent app/runtime seek behavior, not closure of the
initial full-browser failure. All tested local outputs above decoded
every listed chromatic sample. Firefox WebM continues to expose FFmpeg
unknown-size element warnings on Motion while decoding; no CFR claims
about raw MediaRecorder recordings. No runtime candidate is release-ready
until the 23 FPS performance gate and intermittent seek behavior are
closed; local mastering can normalize timestamps but not recover missing
source animation. Native host receipts apply only to pushed 0020210,
not to this unpushed follow-up. No hosted build/staging migration was run.

**REPEAT / STATIC CHECKS:** Full Firefox 720p retry completed all 47
functional checks, including midpoint seek, cancel preserving download,
all colored source sample gates and no uncaught page errors; 193 decoded
frames / 10.310 s = 18.72 FPS, 29.10 canvas draws/s, edit 65 / 3.529 s =
18.42 FPS. The 23 FPS performance gate still failed and the earlier
seek timeout is retained as an intermittent failure. Candidate static
qualification: release foundation 42/42, Creator Workbench 17/17,
real FFmpeg 3/3, typecheck, lint, ZIES, source metadata identity and
diff check all passed. Local review candidate only; no extra SHA pushed.

## 2026-12-26 ET — separated Motion capture, decoded seek admission, visible reference playback

**REAL — REMOTE VERIFIED:** Starting local SHA
`1690de915fb6111fdd3ac08c81e793d5f40d0031` (clean prior checkpoint).
PR #194 remains open, draft, unmerged and at exact authorized remote SHA
`00202108728e7a0cfece3a165989bf20d13ce5f6`; three observed workflows
success. Main remains `4502837b72b827fca403cb8b90dba329ff8c7c54`.
No new push, merge, deployment, spending or release promotion.

**REAL — AUTOMATED TESTED:** Firefox 153 Linux actually negotiates VP8,
not VP9 or H.264; WebCodecs VideoEncoder is unavailable. A real
5-second 1080p probe using an existing synthetic comic showed 142/144
visible canvas draws encoded, 140/142 detached, 140/142 detached with
preview, and 149/150 lower-bitrate detached. No unsupported codec, extra
dependency or lower production bitrate was adopted. Motion export now
uses a separate detached same-resolution canvas with change-driven capture
and independent timer deadlines, while visible preview updates at roughly
4 Hz. Actual encoded frame cadence improved **without offline frame
duplication or bitrate reduction**. Video retains fixed sampler and
original capture path; earlier black-source experiment stays rejected.

**REAL — AUTOMATED TESTED:** Preview no longer falsely succeeds when
an 800 ms timer fires. Cancellation supersedes pending preview requests,
and readiness requires real decoded frame data, valid dimensions, actual
target time and non-seeking state. Finalization rejects a recording unless
a real video element decodes it and seeks to midpoint and back. The new
test also verifies four independent seek targets on each exported blob;
rapid editor scrubbing compares the source imagery and actual drawn media
time. Unit negatives cover metadata-only, stuck seek, misleading early seek
event, and cancellation. No timeout is silently accepted.

| Actual full browser run | Decoded raw Motion frames / duration | Motion FPS (gate >=23) | Edited FPS | Functional result |
| --- | --- | --- | --- | --- |
| Firefox 720 initial | 282 / 10.308 s | 27.36 | 17.08 | 48/48 |
| Firefox 1080 initial | 267 / 10.334 s | 25.84 | 16.15 | 48/48 |
| Chromium 1080 forced MP4 initial | 279 / 10.294333 s | 27.10 | 21.17 | 48/48 |
| Firefox 720 final | 298 / 10.310 s | 28.90 | 17.25 | 50/50 |
| Firefox 1080 final | 283 / 10.321 s | 27.42 | 17.15 | 50/50 |
| Chromium 1080 forced MP4 final | 291 / 10.298233 s | 28.26 | 23.67 | 50/50 |

The intermediate repeat Motion trials met the 23 FPS gate at 28.33,
28.31 and 28.76 FPS, but their newly added rapid-scrub comparison timed out
on all three. The targeted Firefox diagnostic captured the actual last
draw at 0.75 seconds, readyState 4, no seeking; independently decoded
FFmpeg-downscaled pixels differed from the canvas-sampled pixels by mean
23.98, so FFmpeg's resampling was not a suitable exact canvas comparison.
The final test retained independent FFmpeg decoded-source checks and added
a separately loaded and sought browser reference through the same sampling
geometry plus a strict actual drawn timestamp/readyState assertion. Result:
mean pixel difference **0** at 0.75 s in all three final runs, each with
four verified seeks per exported file. No observed seek timeout in the final
matrix; arbitrary input/browser reliability is not certified. Prior failed
comparisons and diagnosis are retained. Raw WebM still issues unknown-size
element warnings while independently decoding. The named performance gate
is Motion; Firefox edited Video output remains below 23 FPS and is NOT
qualified at that rate.

**REAL — WINDOWED NATIVE REFERENCE RUNTIME:** Both named Windows hosts
verified exact reference bytes SHA-256
`5fbc7e126e01f0c84d15ee25aa60dc36008c006822ba87cf9f7cf32bee3454cc`,
3.000 s 1920×1080 H.264/AAC. WPF MediaElement in the interactive user's
session, visible window, unmuted at 25% player volume, three consecutive
MediaEnded events per host. Laptop initial process receipt could not be
collected (no session found), rerun persisted JSON to its temp path.

| Host | Opened / ended | Window reported visible | Samples | Wall |
| --- | --- | --- | --- | --- |
| DESKTOP-KS051V0 | true / 3 | true | 81 | 9.6787 s |
| bj-90 | true / 3 | true | 83 | 9.8445 s |

System volume unchanged. Owner indicated availability to observe both
machines and subsequently explicitly confirmed **moving video and clear
tone on both computers**. This closes physical display and audible output
for the exact reference playback on those two hosts, not calibration or GPU
decode. The input is a reference fixture, not a new source-derived film.
Mac offline. No iPhone USB transport detected (Bluetooth audio/device
entries only); no ADB located on Windows PATH or tested SDK path. Local
WebKit launch failed on libgtk-4 and libgraphene missing. Safari, QuickTime
and the full native mobile editor remain blocked unless actual device
access/observation becomes available. No new software installed.
Owner also explicitly reported moving video and audible tone on Android
using Chrome or a native player after receiving the exact reference MP4.
That is owner-observed reference playback only: exact device model, player
choice, downloaded byte readback and full editor recording are not verified.

Static checks: release foundation 43/43; creator 17/17; real FFmpeg 3/3;
typecheck, lint, ZIES, source metadata identity and diff check passed.
No hosted build or staging migration run.


**REAL — MOBILE VIEWPORT EMULATION:** Desktop Chromium at 390×844 touch
viewport passed 52/52 including actual dispatched touch strokes for Magic
Erase, authenticated tab taps, 720p forced MP4 Motion export at 28.95 FPS,
rapid scrubbing mean pixel difference zero, real decode, cancellation and
no uncaught page errors. First mobile viewport harness timed out because
the brush control scrolled below the canvas after coordinates were
calculated; corrected test scrolls the real canvas into view and uses
CDP touch events, rather than weakening the erase gate. This is an
emulated touch/viewport run, not Android or iOS hardware qualification.

**REAL — EXACT NEW SOURCE MASTER DEVICE-HOST PLAYBACK:** The final
1080p Firefox edits were normalized to H.264 24 CFR (Motion and Video).
Edited master `e487dec35a0d4cd0cf68a1bdd5c41701a0e0455b59abedf547f9e1ab74793bfe`,
286624 bytes; 85 frames / 3.541667 s, AAC under measurement gate (no
fabricated audio). Both Windows hosts verified exact bytes and native
WinRT geometry, midpoint 1.771 s, progression and terminal state.
DESKTOP-KS051V0 wall 3.5886 s, 107 distinct positions; bj-90 wall
3.5995 s, 105 distinct positions. bj-90 initially received incomplete
bytes due asynchronous append; checksum failed closed, no playback
attempted. Chunk hash diagnosis isolated missing second chunk; sent just
that chunk separately and reassembled a fresh path, full SHA verified,
then actual native playback passed. Failed original retained. WinRT
new-source run is muted/offscreen; the separate owner-observed audible
reference is deliberately not presented as sound from the silent edit.

The Mac remained offline on repeated device inventory checks after the
owner indicated intent to wake it. No genuine Safari, QuickTime or native
mobile editor session yet; hold release and keep candidate local.

## 2026-12-26 ET — edited-video performance, audio admission and exact owner-authorized push

**Authority:** Started at local `a4a41883761a02cf74a7e33ec0932b9d8e3c9cb4`,
remote `00202108728e7a0cfece3a165989bf20d13ce5f6`, draft PR #194.
The owner explicitly authorized that exact a4a4188 SHA only. Git Credential
Manager on DESKTOP-KS051V0 accepted the verified 26,245-byte incremental bundle
SHA-256 `135c2fe3199c96a7b69c7e6fbc1ae9456d5fc74ac71cfcd348ae3a058ed67092`.
The fast-forward push completed; its trailing PowerShell readback predicate
had a parameter-parsing error after the successful push. Independent
`git ls-remote` and GitHub PR readback both confirmed exact a4a4188, still draft,
open, unmerged, and unchanged main `4502837b72b827fca403cb8b90dba329ff8c7c54`.
All three exact-head observed PR workflows completed successfully (Fan-Favorite
Foundation 51903437812, Product identity source contract 51903437837,
Creative desktop record integrity 51903437747). GitHub reported one existing
low-severity default-branch advisory; not changed in this scope. The PR body
retains the earlier receipt and labels subsequent local work unpushed.

**REAL — AUTOMATED TESTED (LOCAL FOLLOW-UP, NOT ON REMOTE a4a4188):**
Edited Video records a separate native-dimension, opaque canvas using change
capture and compositor-paced decoded-media draws. Preview copies and export
progress update ~4 Hz; ordinary preview stays compositor-paced. Original
bitrates and source content preserved. Standalone early Firefox 720/1080
edits improved from ~17 FPS to 28.51/28.68 FPS. Do not conflate earlier
silent/no-audio-backend runs with audio-qualified runs. Chromium initial
22.72 FPS comparison failed the 23 gate; retry 25.86 FPS passed.

**REAL — PRODUCTION FAILURE CONTROL / EXECUTOR LIMITATION:** The new two-tone
test found Firefox's default-headless export contained entirely silent Opus,
despite the source having 440/700 Hz isolated tones. FFmpeg decoded mean/max
-91 dB (zero PCM); Chromium forced MP4 had actual signal. Removing CORS did
not solve it, so the unrelated change was reverted. An independent oscillator
and attached/detached media probes found AudioContext suspended at currentTime
0 with no available audio backend. /dev/snd and system PulseAudio were
unavailable. An explicit mock-context diagnostic did not resolve it and was
not retained. An existing local PulseAudio private loopback null sink enabled
genuine decoded-source WebAudio/MediaRecorder data (analyzer RMS ~0.088;
decoded mean -21.4 dB). No production mock, fake tone injection, installed
packages, system audio setting, or network service beyond the loopback test
executor. The temporary sink was stopped.

Production now starts and checks an advancing AudioContext clock within the
original user gesture; the start is bounded, abortable and rejects suspended,
blocked or stalled mixers. Audio graph interruption during recording fails
closed. An image-only sequence does not create a source audio stream. Muxed
audio is independently decoded via OfflineAudioContext before admitting the
download; invalid/absent coverage or decoded duration mismatch >150 ms rejects
the result. Audio-bearing input may legitimately be silent; duration and graph
clock are not proof of nonzero source audio. Full-file decoding requires
temporary memory and unsupported/too-large recordings fail rather than
being silently admitted. Real no-sink Firefox negative fixture passed 5/5
including no download and re-enabled export after failure. Unit negatives
cover never-settling resume, stalled clock, blocked resume and cancel, plus
truncated/invalid audio duration. This does not certify every input format,
device audio stack or long-duration edit.

### Exact local final recording logic, actual files

All browser tests are loopback dev, Linux desktop runners, synthetic user
and source fixtures only. Firefox tests here use an explicitly disclosed
private virtual audio sink; actual decoded media and actual recorder bytes,
not generated replacement samples. Browser FPS uses FFprobe decoded frame
count divided by actual media duration, never post-mastering. Full app suite
includes independent color samples, four actual seeks per export, rapid
scrub pixel/reference match and cancellation.

| Run | Motion FPS | Edited FPS | Verdict |
|---|---:|---:|---|
| Firefox 1080 full | 23.16 | 23.84 | 51/51 |
| Firefox 720 full | 29.49 | 24.81 | 51/51 |
| Chromium 1080 forced actual MP4 full | 25.85 | 27.88 | 51/51 |
| Chromium 1080 MP4 desktop touch viewport | 27.58 | 25.91 | 53/53 (not native mobile) |
| Firefox 1080 two real moving clips/two tones | n/a | 24.32 | 23/23 |
| Chromium 1080 two real moving clips/two tones | n/a | 29.39 | 23/23 |
| Firefox 720 two real moving clips/two tones repeat | n/a | 25.34 | 23/23 |

Earlier virtual-sink 1080 AV output had ~295 ms missing audio tail and failed;
the earlier full Firefox 1080 edited export missed FPS (21.94). Optimized
recording and actual audio verification corrected the admitted 1080 outputs.
Two final Firefox 720 AV trials were deliberately **not admitted**: one
decoded-audio-coverage failure and one runtime mixer-clock stall. A separate
repeat, 102 decoded frames / 4.026s, passed all AV checks. Therefore raw 23 FPS
was achieved on admitted tested files at both resolutions, but intermittent
audio/render-clock reliability in this environment remains an open gate, and
neither a universal FPS guarantee nor a release-ready claim is warranted.
All failures, including initial test CSP blocked blob fetch (test instrumentation
corrected to observe actual Blob MIME instead), are retained. No encoded files
were postprocessed to meet the raw FPS gate.

### REAL — INDEPENDENTLY VERIFIED: actual mastered editor export

The revised Firefox 1080 audio-cut raw source, 98 decoded frames / 4.03 s,
passed both source colors, moving marker comparisons at independently decoded
source times, actual spectral/RMS measures for both 440 and 700 Hz tones,
transition before/after intended 2.0s cut (last A 1.95, first B 2.10), four
nonmonotonic decoded seeks and no uncaught page errors. Real FFmpeg local
mastering produced exact 445,729-byte SHA-256
`c552f8857c372e1a45c5f494c04ac188761fa0711c84c6d8ff4f415e315cbec7`,
1920×1080 H.264/AAC, 96 decoded CFR frames, 4.000 s video, 4.020 s
container, -16.01 LUFS, -14.4 dBTP, source/output decoded audio interval
start 0.007/0 and endpoint 4.020/4.039 seconds (within 50 ms).
On both DESKTOP-KS051V0 and bj-90 exact source SHA and length were independently
verified prior to playback, with visible/unmuted native WPF media playback
at unchanged system volume and 25% player volume. Both opened, completed
three cycles, 1920×1080, 4 s reported native duration, 111/113 real position
samples, maximum 4 s, visible, no error. Both owners' observations: moving
red-to-blue picture and both clear tones. This proves actual visible/acoustic
playback of that exact local source-derived master on these hosts, not GPU
acceleration or native editor execution. Initial bj-90 path mismatch failed
transfer, then ten independently named chunks in the verified account path
were assembled and SHA-gated before playback; no failed transfer played.
Prior user-confirmed Android reference playback remains distinct from this
new source-derived artifact. Physical native Android/iOS editor and Mac
Safari/QuickTime unqualified: Mac offline through latest device inventory.
No merge, deployment, store action, new remote branch, push of this local
follow-up, or spending.

Static checks on final local source: release foundation 48/48, Creator
Workbench 17/17, real FFmpeg media 3/3, TypeScript, ESLint, ZIES, product
identity and whitespace checks all exited zero. No hosted build/migration,
distribution/signing or store qualification was invoked. The generated
Next AGENTS.md append and Python bytecode refresh were removed by restoring
only the original tracked baseline bytes.

## 2026-12-26 — next Firefox source/clock qualification wave (local review)

Authority: owner explicitly approved exact remote commit
`22682eacd120abeaadbf3eaf10a44c3bc523d767` only. Existing branch
`fix/workbench-recording-container-20261225`, draft PR #194 remains open,
unmerged; independent GitHub and Windows git ls-remote agreed; unchanged main
`4502837b72b827fca403cb8b90dba329ff8c7c54`.
Fan-Favorite Foundation 51907294375, Product identity 51907294363, desktop
integrity 51907294409 all passed on that exact remote head. The following
source changes are local-only. AGENTS, ZERO_ILLUSION_STANDARD, BRAND_POLICY
and identity read; separate INTEGRITY_POLICY.md was not present.

### Actual failure and correction

Two distinct prior Firefox failures were reproduced. Independent FFprobe on an
earlier nominal 4.015 s WebM found last audio packet endpoint ~3.719 s and
video endpoint ~3.698 s; both tracks were short despite repaired metadata.
In new admission-only 720p repeats the graph was running but advanced only
3.816/3.843 s over 4.032/4.015 s wall clock. Both were refused. Root cause of
intermittent backend/encoder starvation is not proved; private Linux PulseAudio
loopback sink is a test environment, not a physical speaker.

Require sustained 250 ms audio render progress, again after all seeks, preserve
existing 120 ms completion/150 ms decoded audio coverage gates, and expose
measured error values. Playback latency preference was evaluated (real 48 kHz
sink), not represented as a guaranteed performance fix. Its initial 1080p trial
admitted a nominal four-second file with the second source missing (15/23,
16.69 raw FPS; independent blue-pixel and 700 Hz checks failed). This exposes
the insufficiency of just the graph duration and container metadata. Added
per-source playback/decoded-frame/trim-end coverage admission; no repeated
capture-time drift seeks, and no successful output for skipped or stalled
video sources. Unit stubs are explicitly simulations; real E2E fault injection
held the second source play pending and on existing real decoder/recorder
returned "blue-700.webm: source playback clock stalled. No partial video was
saved." No download; export re-enabled. This does not certify arbitrary
content or eliminate all possible decoder defects.

### Exact retained code runtime evidence (local Firefox 153 / Chromium)

| Run | Raw encoded FPS | Checks |
|---|---:|---|
| Firefox 720p two-tone first | 24.41 | 23/23 |
| Firefox 720p two-tone repeat | 24.60 | 23/23 |
| Firefox 1080p two-tone first | 23.39 | 23/23 |
| Firefox 1080p two-tone repeat | 19.69 | 22/23; FPS FAIL |
| Chromium 1080p forced actual MP4 | 29.58 | 23/23 |
| Firefox injected source stall | n/a | 5/5 negative |
| Firefox real unavailable audio backend | n/a | 5/5 negative |
| Firefox full 720p | Motion 25.02, edited 24.96 | 51/51 |
| Firefox full 1080p | Motion 22.48, edited 20.02 | 49/51; two FPS FAIL |

All admitted two-tone guarded specimens passed independent pixel, motion,
actual decoded spectral cut and nonmonotonic seek checks, including the
low-FPS specimen. Full matrix rapid scrub and decoded seeks passed both
resolutions; cancellation retained the previous valid file. Initial full-test
harness attempt lacked its output directory (ENOENT); rerun used precreated
directory. Separate full-bleed copy optimization rejected two 1080p exports
for incomplete source trim coverage; reverted, remaining trial interrupted
rather than called a pass. All experiments and failures retained privately.
No raw FPS was raised by postprocessing, no test threshold relaxed. Firefox
720p target demonstrated in all retained-candidate runs; 1080p remains
intermittent and not release-qualified.

### Physical playback

Previous exact source-derived 1080p master
`c552f8857c372e1a45c5f494c04ac188761fa0711c84c6d8ff4f415e315cbec7`
(24 CFR, -16.01 LUFS) was re-hashed locally. In addition to earlier exact-hash
Windows visible/unmuted receipts, the owner confirmed the named exact master
played moving picture and both clear tones on Android and iPhone/iPad.
Mobile receipt is owner-observed, not independently hash-measured or native
editor instrumentation; player/version not established. Mac remained offline;
Safari/QuickTime/macOS and native mobile editor gate still open. No merge,
deployment, publication or spending. Release HOLD.

Static final source: 54/54 release foundation, 20/20 creator/media (17 creator
and 3 actual FFmpeg), TypeScript, lint, ZIES and source identity contract all
pass. No production build or live provider qualification performed.
New actual passed guarded Firefox 1080 source (94 decoded frames / 4.019 s)
was independently normalized and verified to 1920x1080 H.264/AAC,
96 frames at 24 CFR / 4.000 s, -16.02 LUFS, -14.6 dBTP, decoded audio
start/end timing within 50 ms. SHA-256
`97dc18d02ed0dc9a7cf9b54a0edc54c5668736b07b3ce4e3d916375a566d643e`.
Independent FFmpeg pixel and spectral samples of the actual master passed;
this new exact master was not physically played. The physically attested
previous artifact has a different SHA. No new release promotion.

## 2026-12-26 — optimized-build Firefox recording qualification

Baseline local `7130b032dd5a889e3d9d35b6948153a73e46f204`, exact remote
`22682eacd120abeaadbf3eaf10a44c3bc523d767`, existing draft PR #194, unchanged
main `4502837b72b827fca403cb8b90dba329ff8c7c54`. AGENTS, ZIES, brand and
identity checked; separate INTEGRITY_POLICY.md absent. No new exact push
authorization received. No merge, deployment, publication or spend.

The optimized Next.js build passed on baseline and both candidates with
APP_ENV=test, loopback synthetic authentication, no real DB/provider and
staging migration explicitly skipped. Baseline full Firefox 1080 passed
51/51 (27.35 Motion, 24.37 edit raw FPS), but both true two-tone edits were
rejected: decoded audio 3.713 s vs 4.027 s video; separate red-source trim
endpoint not covered. A 640x360 preview-only experiment (capture unchanged)
passed 720 full 55/55 and one actual 1080 audio edit (24.59), failed another
source trim, and 1080 full 54/55 (22.47 edited FPS below 23). Reverted that
experiment, retained diff and receipts. No lowered target/bitrate/resolution.

Final candidate requests one-second MediaRecorder chunk delivery instead of
250 ms, without modifying capture clocks, source/audio admission, or native
encoding settings. On the optimized compiled app and private 48 kHz Pulse
virtual sink (not hardware sound):

| Run | Actual decoded raw FPS | Checks |
|---|---:|---|
| Firefox full 1080 | Motion 23.64, edit 28.56 | 51/51 |
| Firefox full 720 | Motion 26.28, edit 24.40 | 51/51 |
| Firefox actual AV 1080 first | 25.58 | 23/23 |
| Firefox actual AV 1080 repeat | 23.62 | 23/23 |
| Firefox actual AV 1080 third | 23.60 | 23/23 |
| Chromium forced actual MP4 1080 | 26.62 | 23/23 |
| Firefox injected source stall | n/a | 5/5 negative |
| Firefox real absent audio backend | n/a | 5/5 negative |

Full seek, rapid scrub, cancellation preservation, actual container byte/MIME,
independent decoded colors, motion, actual two-source tones/transition and
nonmonotonic seeks passed. The observed correlation does not establish the
precise Firefox starvation root cause and does not certify every host/format.
Static 54/54 foundation, 20/20 creator/media, typecheck, lint, ZIES and source
identity passed; optimized local build passed. No production provider/DB
qualification. Actual 103-frame/4.026s raw AV was mastered to 96 frames
24 CFR 1920x1080 H.264/AAC, -16.00 LUFS, -14.63 dBTP, independent actual
pixel/tone checks and decoded timing within 50 ms. SHA-256
`260e81d14e6a639e6282ee9d0987939fe99a9e861570e46872fa5ae486ca0863`;
not physically played.

Separate baseline 7130b03 source-derived master SHA
`97dc18d02ed0dc9a7cf9b54a0edc54c5668736b07b3ce4e3d916375a566d643e`
(444638 bytes) verified on both physical Windows computers. Installed Edge
159 headless/muted native-host playback: 2s seek, 95 presentation callbacks,
0 reported drops, p95 50.2/50.1 ms, real 4s terminal state on
DESKTOP-KS051V0 and BJ-90. Native WinRT script blocked by Windows execution
policy (not changed/bypassed); Edge test used distinct existing browser route.
Temporary browser test profiles could not be removed due EPERM; retained.
No visible/speaker observation of this exact hash yet; mobile user
observation pending for new hash, Mac offline, Safari/QuickTime and native
mobile editor remain unqualified. Release HOLD despite demonstrated 23 FPS
on all retained-candidate test runs.
