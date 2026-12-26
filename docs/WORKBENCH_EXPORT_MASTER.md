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
future frames that the real-time recorder missed. No loudness normalization is
performed.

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
node --test tests/workbench-recording.test.mjs
node --test tests/workbench-master.test.mjs
```

The media test has real FFmpeg/FFprobe prerequisites and never replaces encoding
with fixtures. It checks actual pixels, audible test tone, every frame timestamp,
silent input and rejection of malformed input/overwrite. The full Workbench
browser harness also accepts `WORKBENCH_FULL_HD=1` and
`WORKBENCH_FORCE_MP4=1` to exercise the actual 1080p MP4 path.

H.264/AAC is a compatibility-oriented master format, not certification for
a specific OS/player. Safari, QuickTime, physical mobile and other native player
tests remain separate. Browser capture is still variable-frame-rate.
