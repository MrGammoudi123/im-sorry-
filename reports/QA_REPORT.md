# UNSENT — QA report

## Coverage (exactly what was and was not inspected)
* **Automated:** every decoded frame of the master (900/900), the review copy (900/900) and the 60 fps export (1800/1800). Data: `reports/<label>/qa.json` and `per_frame.csv`.
* **Visual:** *sampled frames only*. These were one frame per second (timeline contact sheet), 15 narrative keyframes, 12 transition frames and targeted full-resolution crops.
* **Not done:** no real-time playback was watched. Motion quality is inferred from sampled frames, per-frame differences and a glyph step-size test. Please watch the film once on a phone.
* The audit was performed by the same AI that built the film. It is not a third-party review.

## Master results (`reports/production/`)
H.264 High, yuv420p, BT.709 tagged, 1080×1920, 30 fps, 900 frames, 30.00 s, no audio stream.
* Black frames: 14, all in the first 0.5 s (intentional).
* Unexpected duplicate frames: 0. Discontinuity spikes: 0.
* Clipped pixels: at most 0.001 % of any frame. Mean luma 4–53 of 255.
* Largest frame difference: t = 23.87 s, the camera moving into the close-up.

## Tests (`tests/core.test.ts`, 6/6 pass)
Glyph area matches outline area within 4 % · every deleted visible character has one baked body of the same character · five flowers, every burst glyph derives from a message letter, stems green · no glyph moves more than 0.4 units per 1/60 s from 20.3 to 26 s · clock, closing text, signature, status order · choreography deterministic.
Physics bake run twice: byte-identical (SHA-256). Lowest resting vertex −0.004 units, 0 bodies escaped.

## Defects found and corrected
| # | Defect | Correction |
|---|---|---|
| 1 | Hard horizon line from fog on the far floor | floor depth and fade limited |
| 2 | Deleted letters hung in the field and collided with the next message | stronger ejection velocity, shorter drift |
| 3 | Pastel, candy-like pile; grey glass | darker, restrained palette |
| 4 | Broken N, W, Y, M, G (overlapping font contours) | overlaps merged in the fonts, winding-based counters, adaptive bevel, area test |
| 5 | Panel rendered as a solid grey slab | outline rings wound oppositely |
| 6 | Memory sentences collided, were hidden or unreadable | screen-facing rows, pushed forward, flowers respaced |
| 7 | Punctuation floated at mid-height on petals | baseline offsets |
| 8 | Camera lost the input field while messages were typed | retimed, stable framing, macros moved into gaps |
| 9 | Abrupt macro zooms (10 units in 0.3 s) | longer, shallower moves |
| 10 | White-hot first firework; flat pink petals | lower ignition and emission, layered shading |
| 11 | Clock overlapped the name and the top edge | faded through the move, repositioned |
| 12 | Colour primaries and transfer untagged | bitstream tags added losslessly |
| 13 | Tempo estimate was half the true BPM on a test track | octave check (120 BPM click → 119.6; mux offset 0.250 s exact) |
| 14 | Preview background washed out by double gamma | linear output colour space |
| 15 | Preview build and renders ran out of memory | limited Tailwind scan, encoder caps, retries |

## Browser preview smoke test (`tests/preview_smoke.py`, 390×844, headless Chromium, software WebGL)
MP4 loads (540×960, 30 s) · Live 3D composes · scrubbing, play, pause, restart work · no horizontal overflow · no console errors (`preview_smoke.json`). Re-run after the colour fix (#14) and a bloom reduction: background and glow now sit close to the film. Fullscreen, the soundtrack picker and real phones or GPUs were **not** tested.

## Remaining limitations
* Lighting is rasterised: no ray-traced global illumination, ambient occlusion or true subsurface scattering.
* Motion blur follows translation, not spin.
* The flowers read as lace-like letter structures rather than solid petals. This keeps the letters visible but looks less fleshy than a real flower.
* At phone size, the petal sentences in the final wide shot are small (the close-up at 24–25 s is where they read). The close-up also shows parts of neighbouring sentences at the frame edges.
* The pile is modest in the wide framing: 65 deleted letters, 84 older ones and the signature.
* At about 18.9 s the sent sentence briefly looks doubled as its echo letters peel away.
* Memory-petal letters keep their sentence's character even if the assigned pile letter differs.
* Fireworks and botanical flight are choreographed, not simulated. Physics applies to the falling and piled letters.
* The live preview uses simpler lighting (no shadows or depth of field) and has no measured GPU frame rate.
* Moving cues far from their defaults also requires editing the camera and exposure keyframes.
* The optional procedural sound-effects layer was not built.
