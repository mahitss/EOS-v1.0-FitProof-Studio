# Demo video renderer (v2)

Source for the FitProof Studio live-verification video:

- **Rendered master:** [`docs/media/FitProof-Studio-Live-Demo.mp4`](../../docs/media/FitProof-Studio-Live-Demo.mp4)
  — 1920×1080, 30 fps, H.264 High + AAC stereo (192 kb/s), 1:52.70, 15.4 MB,
  with an embedded English `mov_text` subtitle track.
- **Sidecar captions:** [`captions.srt`](./captions.srt) (same 26 cues as the embedded track).
- **Scene / word timeline:** [`timeline.json`](./timeline.json) — authoritative scene starts,
  durations, frame counts and neural-narration word timings.
- **Renderer:** [`build_video_v2.py`](./build_video_v2.py).

## What the video shows

All numbers come from real live Clothsy try-ons started in the Brave browser against the local
FitProof Studio gateway on Jan 1, 2027 (see the project README and `docs/` for the deployed
demo-mode status of the hosted Render service):

| Fact | Value |
|---|---|
| Live runs / demo runs | 2 / 0 |
| Credits used / remaining | 2 / 98 (from 100) |
| Real photo smoke run | 8.54 s total (upload 2.65 s, generation 5.87 s) |
| Studio UI run | pre-flight 1.07 s, upload 0.67 s, generation 5.66 s, server 6.33 s, wall 6.34 s |
| Upstream rejection (built-in sample) | `PERSON_PHOTO_REJECTED`, 0 credits charged |

No API key or secret material appears on screen or in these files.

## Re-rendering

The renderer is a plain Pillow + numpy + `imageio-ffmpeg` script (no npm dependencies, and not a
project runtime dependency). It draws a logical 1280×720 layout at 1.5× so the output is true
1920×1080. It expects the build assets in its working directory (override with the
`FITPROOF_VIDEO_WORKDIR` environment variable):

- `timeline.json`, `captions.srt` (committed here)
- `narration-mix.wav` — final stereo mix (neural voice + original score + SFX; not committed)
- `brave/brave-01-uploaded.png`, `brave-02-streaming.png`, `brave-03-complete.png`,
  `brave-04-telemetry.png` — real Brave screenshots (not committed)
- `result-brave-ui.jpg`, `person-a.jpg`, `garment-b.jpg`, `sample-person-1.png`,
  `sample-garment-1.png` — real output + stock/sample inputs (not committed)

Fonts are read from `C:\Windows\Fonts` (Segoe UI, Georgia, Consolas).

```powershell
# Preview selected global timestamps (seconds) into ./preview-v2/
python build_video_v2.py --preview --times "6,29,45,67.5,76,91,107"

# Full render + mux (H.264 + AAC loudnorm to -16 LUFS, soft subtitles from captions.srt)
python build_video_v2.py
```

The default output is `FitProof-Studio-Brave-Live-v2.mp4` in the working directory; pass an
explicit output path as the first positional argument to change it.
