# Creator Workbench — native 1080p and local film master

The browser Workbench records in real time. **Canvas resolution is not frame-rate
qualification**, and the selected encoding container is not a codec guarantee.

1. In Motion Comic, select **Landscape 1920×1080** under Output. In Video, select
   **1920×1080** under Output resolution. The preview canvas and recording use the
   selected real dimensions; the existing 720p default and other Motion aspect
   presets remain available.
2. Export and download the actual `.webm` or `.mp4` recording. Both browser
   recording modes preserve the container verified by the previous export fix.
   AVC/AAC is preferred when a browser must fall back to MP4 and advertises that
   codec combination; generic MP4 is still supported, but can contain VP9/Opus.
3. For a deterministic delivery timeline, run the following on a local workstation
   with Node.js and FFmpeg/FFprobe on PATH (FFmpeg 7.1.6 tested; requires libx264/AAC).

```bash
node scripts/normalize-workbench-export.mjs motion-comic.webm motion-comic-master.mp4
node scripts/normalize-workbench-export.mjs workbench-edit.mp4 workbench-edit-master.mp4
```

This is an **offline post-production step**, not a browser button, online service
or background upload. It does not need an account or API key. It generates a new
MP4 with H.264, 1920×1080, square pixels, 4:2:0 limited-range video, 24 fps CFR
and AAC 48 kHz audio if the source has audio. If multiple audio tracks exist,
the first is mapped (the receipt reports the original count). Silent source
stays silent; no audio/assets are invented. Non-landscape sources are fit inside
the frame with black letterboxing rather than cropped. A lower-resolution source
is upscaled, without recovering missing detail. Frame-rate normalization may
drop or repeat existing frames; this does not create new animation or restore
future frames that the real-time recorder missed. Loudness normalization is **opt-in**. To master a recording with audible
source audio, run:

```bash
node scripts/normalize-workbench-export.mjs workbench-edit.mp4 workbench-edit-master.mp4 --master-audio
```

This performs two-pass EBU R128 loudness normalization (target −16 LUFS,
processing true peak −2 dBTP, LRA target 11 LU), then independently measures
the decoded AAC output. Publication requires integrated loudness within
±1 LU of the target and true peak no higher than −1.5 dBTP. Decoded audio start/end drift over 50 ms is rejected; stream metadata
alone can conceal codec preroll. Under-gate
audio is not amplified; the receipt reports the absence of a measurable
integrated loudness. An input with no audio stream stays without one.
Neither mode generates sound, equalizes dialogue, or repairs missing audio.

Motion and Video now cap the wall-clock canvas presentation schedule at
30 paint slots per second, omit missed slots rather than burst catch-up,
and update ordinary progress at roughly 10 Hz (edited-video export at roughly 4 Hz). Motion preview still follows the
compositor; Motion export uses timer deadlines and captures actual canvas
changes on a dedicated, detached canvas at the selected native resolution.
The visible preview repaints at roughly 4 Hz during export so CSS layout and
compositor activity do not throttle the recording surface. Video also records
actual changes on a dedicated, detached, full-resolution canvas, but retains
compositor-paced drawing of decoded media instead of Motion's timer scheduler.
The preview copies the captured surface roughly four times per second during
recording; ordinary preview remains compositor-paced. The detached edited-video
canvas is opaque, but still composites source art onto black at the original
resolution and bitrate. Video waits for decoded source
frames at clip in-points before starting the recorder; cancelled or failed
preparation does not replace the previous download. A decoded-frame predicate
checks readyState, dimensions, actual time and no pending seek. Preview seeks
cancel superseded requests rather than accepting a timeout. A finalized
recording must decode, seek to the midpoint, and seek back before a new download
is admitted. For video-source sequences, WebAudio must actually resume and its
render clock must advance before recording; an interrupted or stalled graph is
rejected. An all-image sequence has no source audio, so does not require a mixer
or encode an invented silent track. When audio is recorded, an offline audio
context decodes the actual muxed output and rejects absent/invalid audio or
decoded audio/video duration skew over 150 ms. This bounds raw track coverage,
not sample-accurate synchronization or proof of nonzero signal for every input
(silence may be intentional). Large files can require significant temporary
audio decode memory; inability to validate rejects the output. The separate
mastering step retains its stricter decoded-audio interval checks. The earlier Video timer/change-mode experiment produced missing
source imagery and remains rejected: the new path keeps compositor scheduling.
These are scheduling changes, **not** a guaranteed encoded FPS. Qualification
measures raw Motion and edited Video separately; the local 24 CFR verification
remains separate and cannot restore lost animation.

The script independently probes the encoded media and decodes all video frame
timestamps before publishing to the requested local path. It requires exact
1,000-tick frame spacing in a 24,000-tick/s timebase and verifies decoded frame
count against video duration. It returns dimensions, codec, frame count,
duration, source dimensions and SHA-256 in JSON. It fails closed if the input
is invalid, the output already exists, the encode fails, the format/timing does
not match, or required media tools are unavailable. Output is linked atomically
from a temporary file in the destination folder; filesystems that disallow
hardlinks fail safely instead of overwriting.

## Qualification

```bash
node --test tests/workbench-recording.test.mjs tests/workbench-frame-pacing.test.mjs
node --test tests/workbench-master.test.mjs
```

The media test has real FFmpeg/FFprobe prerequisites and never replaces encoding
with fixtures. It checks actual pixels, audible test tone, every frame timestamp,
silent input and rejection of malformed input/overwrite. The full Workbench
browser harness also accepts `WORKBENCH_FULL_HD=1` and
`WORKBENCH_FORCE_MP4=1` to exercise the actual 1080p MP4 path. It counts
actual decoded frames and verifies colored fixture pixels at multiple points
in both clips, rather than equating titles or metadata with successful
decoding. Set `WORKBENCH_MIN_MOTION_FPS=23 WORKBENCH_MIN_VIDEO_FPS=23` for explicit
raw Motion and edited-video performance gates. A decoded frame-rate failure is not waived by a valid
container, good canvas draw rate, or later CFR normalization.

For a distinct moving-source and audio-cut qualification against a loopback
development server (use the same disposable authentication secret):

```bash
WORKBENCH_BROWSER=firefox WORKBENCH_FULL_HD=1 WORKBENCH_MIN_VIDEO_FPS=23 \
  node tests/e2e/workbench-audio-edit.e2e.mjs http://127.0.0.1:3200 /tmp/workbench-av-proof
```

The test generates two original moving-color/isolated-tone fixtures, imports
and trims both, compares actual decoded pixels and motion with the independent
source frames, measures decoded audio frequencies and amplitudes before and
after the cut, and checks nonmonotonic browser seeks. A silent audio stream
does not pass. This is a synthetic functional test, not a hardware speaker or
arbitrary-format guarantee. `WORKBENCH_EXPECT_AUDIO_BLOCKED=1` is an explicit
negative test for an executor with no working audio backend: an export must
report the blocked mixer and not publish a download. Do not use it on a working
audio backend. Linux headless Firefox on the available executor required an
existing, private PulseAudio loopback virtual sink to advance the genuine audio
render graph. The test used the real media/encoder; the virtual sink is
not a physical speaker, does not synthesize source audio, and is not a production
browser setting.

H.264/AAC is a compatibility-oriented master format, not certification for
a specific OS/player. Safari, QuickTime, physical mobile and other native player
tests remain separate. Browser capture is still variable-frame-rate.


To qualify the exact exported master on an existing Windows or other device
host, use Node.js ≥22 and an installed Chromium-family browser:

```powershell
node tests/e2e/workbench-device-playback.mjs "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" master.mp4
```

The standalone harness hashes the input, launches an isolated headless browser,
seeks and samples actual decoded pixels, then measures frame presentation
callbacks, dropped frames and real wall-clock playback. No packages are
installed and no user browser profile is reused. A pass qualifies only the
tested file, browser and host; muted headless testing cannot prove physical
display smoothness, hardware decoding or speaker output. The cadence threshold
is p95 ≤80 ms and ≤5% reported dropped frames (with a two-frame floor).


Windows native-player checks (separate from browser playback, with a locally
approved script invocation, independently verified SHA-256 values in the variables,
and unchanged execution policy):

```powershell
.\tests\e2e\workbench-native-windows-winrt.ps1 -Path master.mp4 -ExpectedSha256 $masterSha -ExpectedDuration 3.5
.\tests\e2e\workbench-native-windows-playback.ps1 -Path reference-master.mp4 -ExpectedSha256 $referenceSha -ExpectedDuration 3.0
```

WinRT checks actual MediaClip dimensions/duration, playback state, position
progress, midpoint seek and endpoint. WPF can provide actual MediaOpened and
MediaEnded events for the separately tested whole-second reference fixture,
but reported 3 s for the 3.5 s edited master on the tested hosts; that legacy
player mismatch is a real qualification failure. Neither muted, offscreen
test proves speaker loudness, hardware decode, or visible presentation.


### Mobile and visible player qualification

`WORKBENCH_MOBILE_VIEWPORT=1` selects a 390×844 touch viewport in the
desktop Chromium E2E harness. It is a layout/touch smoke, not native Android,
iOS or Safari qualification. The Mac, genuine Safari/QuickTime and USB-connected
mobile devices need separate, exact-source receipts. Local Playwright WebKit in
the available runner could not launch because GTK4 and Graphene libraries are
missing; no new dependencies were installed.

On an interactive Windows host running Windows PowerShell in STA mode:

```powershell
.\tests\e2e\workbench-native-windows-visible.ps1 -Path reference-master.mp4 -ExpectedSha256 $referenceSha -ReceiptPath $receiptPath -ExpectedDuration 3.0
```

This is an opt-in, visible, unmuted, up-to-three-play reference fixture test
at 25% **player** volume. It verifies exact bytes, native geometry, real
playback progression and completion in a visible window. It does not change
system volume. The person physically present must attest separately that
the moving picture and tone were actually visible/audible; the runtime receipt
alone does not prove the physical panel or acoustic speaker output.

### Per-source capture admission and repeat-run qualification

Audio startup now requires a sustained 250 ms real-time render-clock window
(within 75 ms of wall time), then repeats the health check after source seeks.
The playback-oriented AudioContext latency preference is a browser hint, not
a hardware clock guarantee. Mixer failures disclose measured audio/wall/decoded
durations rather than silently accepting a stalled or truncated track.

During edited recording, each predecoded video source must advance its own
playback clock, have current decoded data, and cover its trimmed endpoint
(within a bounded 200 ms tolerance). Capture does not repeatedly seek an
already-stalling decoder; a 250 ms stalled/unavailable source, missing source,
or unvisited video segment stops the entire export without a partial download.
Briefly unready frames are not painted. Existing preview seeks and independent
actual-file decoding remain separate. These checks cannot prove the visual or
acoustic content of arbitrary input, or guarantee frame-accurate cuts or 23 FPS
on all hosts. The negative E2E option WORKBENCH_EXPECT_SOURCE_BLOCKED=1
explicitly simulates an unresolved play on the second real fixture while
retaining native decoding/encoding; it must reject, never publish a blank cut.

In the latest retained Linux Firefox repeat, 720p passed both raw FPS gates and
the two real moving/tone repetitions. Native 1080p remained below target on
some runs (including a full matrix, 22.48 Motion / 20.02 editing). No resolution,
bitrate or independent raw FPS threshold was reduced. An attempted single-draw
compositing optimization was rejected and reverted after two incomplete-source
failures. The physical Windows and user-observed mobile playback of the previous
exact H.264/AAC master is not a native editor or new-master qualification.

### Optimized-build capture qualification

Recorder chunk delivery is requested every one second instead of 250 ms to
reduce frequent flush work while the encoder is busy. This is a MediaRecorder
delivery request, not a frame-rate setting; browsers may vary event timing.
Final data, container, decoded audio duration, per-source coverage, seek and
cancellation checks remain unchanged. Native resolution and bitrate remain
unchanged. The reduced-resolution preview experiment was reverted because it
did not consistently meet the target.

On the locally compiled app (APP_ENV=test, no staging migrations, private
48 kHz audio sink), three 1080p two-source/two-tone Firefox recordings passed
23/23 each at 25.58, 23.62 and 23.60 independently decoded raw FPS. Full 1080p
and 720p matrices each passed 51/51, including 23 FPS raw Motion/edit gates,
seek and cancellation. Actual Chromium MP4 negotiation passed 23/23 at
26.62 FPS. Neither the optimized build nor these synthetic local runs prove
production providers, arbitrary input formats, or native Safari/mobile editor
capability. Do not represent the tested minimum as a guarantee on all hosts.
