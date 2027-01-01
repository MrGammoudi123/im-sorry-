# UNSENT
**A message that waited until midnight.** An original generative short film by **MrGammoudi**, made entirely from code.

30 s · 1080×1920 · 30 fps · H.264 yuv420p · silent by design

The included browser review copy is 540×960 at 30 fps. The public page autoplays real-time WebGL 3D in an edge-to-edge, control-free view, synchronized to recorded SFX. Devices without compatible WebGL use the rendered film. When browser policy blocks sound, tap once to restart with audio. The original editor controls remain available at `?studio`. The supplied ZIP did not include the full 1080×1920 master; regenerate it using the cinematic render command below.

## The film
| Time | Beat |
|---|---|
| 0–3.6 | a heartbeat cursor; the conversation appears |
| 3.6–15.5 | seven messages are typed and deleted; every letter falls and stays |
| 16–18 | "Happy New Year.", a moment of doubt, gravity stops |
| 18–20.6 | send, shockwave, typographic fireworks |
| 20.6–26 | the letters become five crimson flowers; close-up on the sentences inside them |
| 26–30 | online, typing…, the closing lines, the signature |

## Creative additions
1. **Sediment of other nights:** older letters already lie in the dark.
2. **Memory petals:** deleted sentences reassemble, in order, on the flowers.
3. **The almost-deletion:** two letters of the final message freeze in mid-air.
4. **The hidden signature:** the letters of *MrGammoudi* lie in the pile from the start and are the only ones that stay on the floor.
5. **Loop bridge:** the third typing dot stands up into the opening cursor.
6. **Heartbeat cursor:** a double beat that turns irregular in hesitation and holds still before midnight.
7. **Flower temperaments:** anger is pointed, regret droops, hope opens last and widest.
8. **An echo, not a loss:** the sent sentence stays; copies of its letters leave to grow Hope.

## Setup (once)
```bash
npm install
pip install numpy pillow imageio-ffmpeg        # add --break-system-packages on Debian
```
Needs Node 20+, Python 3.10+, g++.

## Build, render, test
```bash
npx tsx src/physics/bake.ts                    # physics cache (render.py also does this)
python3 scripts/render.py fast                 # 360×640 draft
python3 scripts/render.py standard             # 540×960 review copy
python3 scripts/render.py cinematic            # 1080×1920 master
python3 scripts/render.py cinematic60          # 1080×1920, 60 fps
python3 src/qa/qa.py exports/UNSENT_MrGammoudi_1080x1920_30fps.mp4 production 1080 1920 30
npx tsx --test tests/core.test.ts
npx tsx src/audio/markers.ts                   # exports/sync_markers.json + .csv
npx tsx src/rendering/export-scene.ts 29 scenes/unsent_final.glb   # open in Blender
npm run build && node scripts/serve.mjs        # browser preview on :4173
python3 tests/preview_smoke.py                 # needs: pip install playwright && playwright install chromium
```
Rendering is **resumable**: finished 2-second chunks live in `cache/<profile>-<input hash>/`; rerun the same command after an interruption.

## Configuration (`config/default.json`)
| Key | Controls |
|---|---|
| `title`, `subtitle`, `signature`, `recipient` | names and status words |
| `messages[]`, `final` | text, emotion, flower, timing, typos, hesitation word |
| `cleanLanguage` | uses each message's `cleanText` (`--config config/clean.json`) |
| `emotions` | velocity, spin, restitution, friction, roughness, glow, drift |
| `closing`, `clock`, `cues`, `duration` | texts and story timing |
| `render.msaa`, `glyph`, `physics`, `camera.fov`, `lighting`, `seed` | look and simulation |
| `flowers[]` | position, radius, petals per layer, width, point, cup, openness, colour, bloom window, stem bend |
| `audio.soundtrack/offset/markers` | offset for muxing; `markers: [{"cue":"midnight","t":18.0}]` overrides cues |

`config/production.json` holds render profiles; `config/preview.json` the live quality levels. A partial file passed with `--config` is merged over the default. Nothing reads the computer's clock.

**Retiming limits:** camera and exposure keyframes are authored in `src/camera/camera.ts` and `src/lighting/lighting.ts`. If you move message windows or cues substantially, adjust those too. The browser preview always shows the default configuration.

## Adding an authorised soundtrack
```bash
python3 src/audio/soundtrack.py my_licensed_track.wav --offset 0.4 \
  --mux exports/UNSENT_MrGammoudi_1080x1920_30fps.mp4 exports/UNSENT_with_audio.mp4
```
This writes onsets, energy, an estimated BPM (only when clearly periodic) and the nearest onset to key cues into `exports/audio_analysis.json`, then muxes without re-encoding the picture. Move cues with `audio.markers` and re-render. The recorded keyboard SFX edition is built using `python3 scripts/mix_keyboard.py` and the source samples in `assets/sfx/`; it uses the existing frame-accurate cue sheet and does not synthesize sounds.

## Layout
`src/{typography,physics,flowers,choreography,camera,lighting,audio,rendering,qa,preview,core}` · `config/` · `assets/fonts/` · `scenes/` · `scripts/` · `tests/` · `renders/` (drafts, stills) · `exports/` (deliverables) · `reports/`

Reports: `reports/ARCHITECTURE.md`, `reports/PERFORMANCE.md`, `reports/QA_REPORT.md`. Licences: `LICENSE`, `THIRD_PARTY_NOTICES.md`.
