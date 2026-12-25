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
| AI Image (`POST /api/generate/image`) | REAL — UNVERIFIED (live provider) / TEST FIXTURE verified | fixture: placement, 502 on non-image output and HTTP 500, 401, 400, 429 after 20/h. No live OpenAI/Gemini call made; Gemini image path never exercised. |
| AI Letterer (`POST /api/generate/lettering`) incl. canon context | REAL — UNVERIFIED (live provider) / TEST FIXTURE verified | fixture: balloons per panel; prompt contains canon character + faction |
| AI without a provider | REAL — AUTOMATED TESTED | 503 `AI_PROVIDER_NOT_CONFIGURED`, no output, buttons disabled, `/api/workbench/ai-status` truthful |

**Removed in this audit (were INVALID under the no-placeholder rule):** development-only MOCK image and `[MOCK]` lettering substitutes; unshipped system fonts (Impact, Arial Black, Comic Sans MS, Trebuchet MS, Courier New, Georgia, "Comic Neue" without the font file); font-dependent SVG `<text>` in stickers; video exports without a duration header.

**Known limitations (not hidden):**
- Exported WebM has a duration header but no seek index (Cues); ffmpeg warns "Unknown-sized element". Seeking verified in Chromium's player and ffmpeg only; Firefox, Safari/QuickTime, VLC and mobile players untested.
- Cloud canon is read-only in the Workbench; it was integration-tested against a local PostgreSQL 16 with synthetic rows, not against the staging/production database.
- Pre-existing (outside the Workbench, not changed): `dbGetCharacters` in `src/lib/db-client.ts` returns `[]` on any error, which hides outages from the pages that use it.
- Exports record in real time and need the tab visible; long sequences take their full length to render.
- Only Chromium on Linux verified. Firefox/Safari, Windows/macOS browsers untested.
- Card templates start with layout guide text ("CHARACTER NAME") when not filled from canon; it is editable starter text, not data.

**Gate:** `python3 scripts/zies_gate.py` rule 2b scans the Workbench for placeholder AI output, unshipped fonts and font-dependent SVG text. Verified to FAIL (9 violations) on pre-audit commit `104f03a` and PASS after.
