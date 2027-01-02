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
