# Third-party notices

All tools and assets are free / open source. No paid APIs, stock media, generative image or video services, or commercial music are used. Every picture in the film is drawn by this repository's code.

## Fonts (SIL Open Font License 1.1)
| Font | Use | Source | Licence text |
|---|---|---|---|
| Cormorant Garamond 700 / 600, © 2015 The Cormorant Project Authors | film typography | `@fontsource/cormorant-garamond` 6.0.2 | `assets/fonts/OFL-CormorantGaramond.txt` |
| Inter 300, © 2020 The Inter Project Authors | clock and status | `@fontsource/inter` 6.0.2 | `assets/fonts/OFL-Inter.txt` |

**Modifications:** the Latin subsets were converted from WOFF2 to TTF and their overlapping contours merged (`fontTools.ttLib.removeOverlaps` with skia-pathops) so glyphs triangulate correctly. Neither licence header declares a Reserved Font Name. The modified files remain under the OFL.

## Libraries
| Package | Version | Licence |
|---|---|---|
| three | 0.170.0 | MIT |
| opentype.js | 1.3.4 | MIT |
| earcut | 3.x | ISC |
| @dimforge/rapier3d-compat | 0.21.0 | Apache-2.0 |
| react, react-dom | 19.2.6 | MIT |
| vite | 7.3.7 | MIT |
| vite-plugin-singlefile | 2.3.0 | MIT |
| tailwindcss | 4.1.17 | MIT |
| tsx | 4.x | MIT |
| NumPy | 2.4.6 | BSD-3-Clause |
| Pillow | 13.0.0 | MIT-CMU |
| imageio-ffmpeg | 0.8.2 | BSD-2-Clause |
| FFmpeg binary shipped by imageio-ffmpeg (includes libx264) | 9.0.2 | GPL; used as an external encoder, not redistributed here |
| fontTools / skia-pathops / brotli | 4.69 / 0.9 / 1.2 | MIT / BSD-3-Clause / MIT (font preparation only) |
| Playwright + Chromium | preview smoke test only | Apache-2.0 / BSD |

## Recorded keyboard sound effects (CC0-1.0)

The fullscreen SFX edition uses the recorded **Tactile** pack bundled by
[Clatterbox](https://github.com/zordhalo/clatterbox/tree/0b6049a7a1ce267c84f9c49d18b3ae2292914ea1/src-tauri/resources/packs/tactile).
Typing recordings: StavSounds. Deletion key recording: yottasounds.
Enter recording: alpinemesh. These are CC0 Freesound recordings. The exact
source pages and license are documented in `assets/sfx/CREDITS.md`.
Only trimming, gain, panning and mixing of existing recordings were applied.
