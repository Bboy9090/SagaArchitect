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
and update progress at roughly 10 Hz. Motion preview still follows the
compositor; Motion export uses timer deadlines and captures actual canvas
changes rather than independent 30 Hz sampling. Video keeps its existing
compositor-paced, fixed 30 Hz capture path and waits for source video frames at
clip in-points before starting the recorder; cancelled or failed preparation
does not replace the previous download. The alternative Video timer/change-mode
capture experiment produced missing source imagery and was not retained.
These are scheduling changes, **not** a guaranteed encoded FPS. The local 24 CFR verification remains separate.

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
decoding. Set `WORKBENCH_MIN_MOTION_FPS=23` for the explicit real-time
performance gate. A decoded frame-rate failure is not waived by a valid
container, good canvas draw rate, or later CFR normalization.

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
