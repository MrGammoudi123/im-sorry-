# Performance report (measured on the build machine: 2 CPU cores, 1.9 GB RAM, no GPU)

## Offline renderer
| Profile | Resolution / fps | Frames | Wall time (2 workers) | Source |
|---|---|---|---|---|
| fast | 360×640 / 30 | 900 | 178–179 s | run logs |
| cinematic | 1080×1920 / 30 | 900 | 787 s render, 847 s with final encode | `render-cinematic.json` |
| cinematic60 | 1080×1920 / 60 | 1800 | 1494 s render, 1582 s with final encode | `render-cinematic60.json` |
| standard | 540×960 / 30 | 900 | not run: the review copy was downscaled from the master | — |

* Average for the master: about 0.87 s of wall time per frame, roughly 1.75 s per frame per worker. Pile and interface frames are much faster than flower frames.
* Largest single child-process RSS: 589 MB (`ru_maxrss`). Two concurrent render pipelines fit in 1.9 GB.
* Peak scene in the preview counter: about 4,600 instances and 1.7 million triangles at medium level (stride 2). The full film draws about 8,800.
* Physics bake: about 8 s for 159 rigid bodies.

## Incidents
* The first two master attempts ran out of memory: first alongside a build, then because a stale render was still running beside a new one. The encoder now uses one thread with a short look-ahead, Node's heap is capped, and each chunk is retried up to three times.
* Vite builds were killed once the project held render output, because Tailwind scanned every file. Source detection is now limited to `src/`.

## Browser preview
* `dist/index.html`: 4.73 MB (1.22 MB gzipped), plus the 7.1 MB review MP4.
* `Film.evaluate()` in headless Chromium on this machine: 4 ms (pile), 21 ms (fireworks), 41 ms (finale) at medium level.
* **GPU frame rate was not measured.** The only WebGL available here is software emulation, which says nothing about phones or laptops. On CPU cost alone, the finale at medium level would top out near 24 fps on a CPU like this one. Phones start at the Low level (every third botanical glyph, no bloom or reflection), and Auto drops a level when frames are slow. The MP4 tab is the reliable way to watch on mobile.
