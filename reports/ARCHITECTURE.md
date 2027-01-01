# UNSENT — technical architecture

## Environment found
2 CPU cores, 1.9 GB RAM, no swap, **no GPU**, 20 GB free disk, Debian 12, Node 20, Python 3.11, g++. No Blender, FFmpeg or browser pre-installed.

## Options weighed
| Approach | Verdict on this machine |
|---|---|
| A. NumPy/Pillow/OpenCV drawing | Portable, but no real 3D occlusion, shadows or depth of field. Rejected. |
| B. Blender (Cycles/EEVEE) | Best materials and global illumination, but EEVEE needs a GPU and Cycles on 2 CPU cores cannot finish 900 frames of ~9,000 glyph objects in the time available (an estimate, not benchmarked). Rejected. |
| C. Three.js/WebGL | Right for the live preview; headless software WebGL is too slow and less controllable for the master. Used for preview only. |
| D. ModernGL | Needs an OpenGL context that a GPU-less host does not provide reliably. Rejected. |
| **E. Custom C++ rasteriser + shared TypeScript choreography** | **Chosen.** Deterministic, dependency-light, about 1.6 s per 1080×1920 frame across two workers. |

## Pipeline
```
config/*.json ─┬─ choreography/story.ts   keystrokes, deletions, glyph identities
               ├─ physics/bake.ts         Rapier rigid bodies → cache/bake.json
               ├─ flowers/flowers.ts      botanical construction surfaces
               └─ choreography/film.ts    Film.evaluate(t): every glyph at time t
                        ├─ rendering/export.ts ─pipe→ renderer.cpp ─pipe→ FFmpeg   (master)
                        └─ preview/engine.ts (Three.js, same meshes and transforms) (live view)
```

## Key techniques
* **Typography:** real font outlines → flattened Béziers → winding-based counter detection → earcut → extrusion, smoothed side normals, bevel that shrinks on hairlines. Tested by comparing triangle area with outline area.
* **Physics:** Rapier, convex-hull collider per glyph, CCD, fixed 1/120 s step, 60 Hz keyframes. Per-emotion velocity, spin, restitution, friction and temporary reduced gravity ("drift"). Gravity and momentum drain away from 17.25 s.
* **Correspondence:** each pile letter is a parent. At midnight it climbs to its flower's burst point and visibly fragments into copies of itself. Targets are assigned by angular sector to keep paths coherent. The letter itself is one of the targets. Deleted letters that belong to a sentence return, in order, to spell it on a petal.
* **Flight → botany:** `position = mix(burstPath(t), petalTarget(t), C²-smootherstep)` plus a fading curl, orientation by quaternion slerp. A test bounds the largest per-frame step.
* **Flowers:** golden-angle layer offsets and seed head, parametric petals (elevation curve, width profile, cupping, ruffle), Bézier stems, leaves with midrib and veins. Rim glyphs carry the silhouette. No petal, stem or leaf surface mesh is ever drawn.
* **Renderer:** 4×MSAA, Blinn-Phong with Fresnel and a procedural environment, 1536² shadow map with 4-tap PCF, planar floor reflection, petal back-light approximation, ray-marched light cones, gather depth of field, per-instance motion blur, bloom pyramid, ACES-style tone curve, BT.709 output.
* **Camera and light:** monotone cubic keyframes (`camera/camera.ts`, `lighting/lighting.ts`).

## Trade-offs
No ray-traced global illumination, true subsurface scattering or screen-space ambient occlusion: hemisphere light, baked petal-depth shading and shadow mapping stand in. Motion blur follows each glyph's translation, not its spin. Glyph–glyph collision uses convex hulls, so concave letters rest on their hull.
