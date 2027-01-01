/** Rapier rigid-body bake. Output is a compact keyframe cache reused by the film and the browser preview. */
import RAPIER from "@dimforge/rapier3d-compat";
import fs from "node:fs";
import { loadNode } from "../rendering/node-load";
import { buildStory } from "../choreography/story";
import { GlyphLibrary } from "../typography/glyphs";
import { emotionOf } from "../core/config";
import { rng, qAxis, qRot, sub, type V3, smooth } from "../core/math";

const { cfg, fonts } = loadNode(process.argv[2]);
const lib = new GlyphLibrary(fonts, cfg.glyph.extrude, cfg.glyph.bevel);
const story = buildStory(cfg, lib);
await RAPIER.init();
const world = new RAPIER.World({ x: 0, y: cfg.physics.gravity, z: 0 });
const dt = cfg.physics.step;
world.timestep = dt;
world.integrationParameters.numSolverIterations = 12;
const fixed = (hx: number, hy: number, hz: number, x: number, y: number, z: number) =>
  world.createCollider(RAPIER.ColliderDesc.cuboid(hx, hy, hz).setTranslation(x, y, z).setFriction(0.8).setRestitution(0.15));
fixed(20, 1, 20, 0, -1, 0);                 // obsidian floor
fixed(0.3, 12, 4, -4.5, 12, 0.5);           // invisible well keeps the memories under the conversation
fixed(0.3, 12, 4, 4.5, 12, 0.5);
fixed(5, 12, 0.3, 0, 12, -1.5);
fixed(5, 12, 0.3, 0, 12, 2.6);

const r = rng(cfg.seed + 5);
const S = cfg.glyph.pileSize;
const live: { id: number; rb: RAPIER.RigidBody; drift: number; spawn: number }[] = [];
const keys: number[][][] = story.bodies.map(() => []); // [frame60, x,y,z, qx,qy,qz,qw]
const HZ = 60, T0 = -6.5, T1 = cfg.cues.midnight + 0.05;
const order = [...story.bodies].sort((a, b) => a.spawn - b.spawn);
let next = 0, t = T0, sample = Math.floor(T0 * HZ);

while (t < T1) {
  while (next < order.length && order[next].spawn <= t) {
    const b = order[next++];
    const em = emotionOf(cfg, b.emotion);
    const g = lib.get(b.ch, b.kind === "deleted" ? "semi" : "bold", 0);
    const size = b.kind === "sediment" ? S * 0.86 : S;
    const pts = new Float32Array(lib.meshes[g.mesh].pos.map((v) => v * size));
    const q = b.kind === "deleted" ? [0, 0, 0, 1] : qAxis([r() - 0.5, r() - 0.5, r() - 0.5], r() * 6.28);
    const desc = RAPIER.RigidBodyDesc.dynamic().setTranslation(b.x, b.y, b.z + (b.kind === "deleted" ? 0.25 : 0))
      .setRotation({ x: q[0], y: q[1], z: q[2], w: q[3] })
      .setLinearDamping(cfg.physics.linearDamping).setAngularDamping(cfg.physics.angularDamping).setCcdEnabled(true);
    if (b.kind === "deleted") {
      desc.setLinvel((r() - 0.5) * (0.9 + em.velocity * 0.7), -2.4 - em.velocity + (r() - 0.5) * 0.8, 0.5 + r() * 1.1)
        .setAngvel({ x: (r() - 0.5) * em.spin * 2, y: (r() - 0.5) * em.spin * 2, z: (r() - 0.5) * em.spin * 2 });
    }
    const rb = world.createRigidBody(desc);
    const col = (RAPIER.ColliderDesc.convexHull(pts) ?? RAPIER.ColliderDesc.cuboid(g.w * size / 2 + 0.02, g.h * size / 2 + 0.02, 0.07))
      .setRestitution(em.restitution).setFriction(em.friction).setDensity(2);
    world.createCollider(col, rb);
    live.push({ id: b.id, rb, drift: b.kind === "deleted" ? em.drift : 0, spawn: b.spawn });
  }
  // stillness before midnight: gravity and momentum drain away
  const still = smooth(cfg.cues.stillness, cfg.cues.stillness + 0.5, t);
  world.gravity = { x: 0, y: cfg.physics.gravity * (1 - still), z: 0 };
  for (const o of live) {
    const age = t - o.spawn;
    o.rb.setGravityScale(1 - o.drift * (1 - smooth(0.05, 0.5, age)) * 1.0, false);
    if (still > 0) {
      const v = o.rb.linvel(), w = o.rb.angvel(), k = Math.exp(-dt * 11 * still);
      o.rb.setLinvel({ x: v.x * k, y: v.y * k, z: v.z * k }, false);
      o.rb.setAngvel({ x: w.x * k, y: w.y * k, z: w.z * k }, false);
    }
  }
  world.step();
  t += dt;
  while ((sample + 1) / HZ <= t) {
    sample++;
    for (const o of live) {
      const p = o.rb.translation(), q = o.rb.rotation();
      const k = [sample, p.x, p.y, p.z, q.x, q.y, q.z, q.w].map((v, i) => (i ? Math.round(v * 2000) / 2000 : v));
      const list = keys[o.id], last = list[list.length - 1];
      // keep the moment of rest, drop redundant samples
      if (sample < -30) continue;
      if (!last || k.slice(1).some((v, i) => Math.abs(v - last[i + 1]) > 0.004)) {
        if (last && sample - last[0] > 1) list.push([sample - 1, ...last.slice(1)]);
        list.push(k);
      }
    }
  }
}
// validation metrics
let minY = 1e9, outside = 0, maxEndSpeed = 0;
for (const o of live) {
  const p = o.rb.translation(), v = o.rb.linvel();
  const g = lib.get(story.bodies[o.id].ch, "bold", 0);
  const q = o.rb.rotation();
  const m = lib.meshes[g.mesh];
  let low = 1e9;
  for (let i = 0; i < m.pos.length; i += 3) low = Math.min(low, p.y + qRot([q.x, q.y, q.z, q.w], [m.pos[i] * S * 0.86, m.pos[i + 1] * S * 0.86, m.pos[i + 2] * S * 0.86] as V3)[1]);
  minY = Math.min(minY, low);
  if (Math.abs(p.x) > 4.3 || p.y < -0.1) outside++;
  maxEndSpeed = Math.max(maxEndSpeed, Math.hypot(...sub([v.x, v.y, v.z], [0, 0, 0])));
}
fs.mkdirSync("src/physics/cache", { recursive: true });
fs.writeFileSync(process.env.BAKE_OUT ?? "src/physics/cache/bake.json", JSON.stringify({ hz: HZ, seed: cfg.seed, keys: keys.map((k) => k.flat()) }));
const report = { bodies: story.bodies.length, deleted: story.bodies.filter((b) => b.kind === "deleted").length, lowestVertexY: minY, escaped: outside, maxSpeedAtMidnight: maxEndSpeed };
fs.mkdirSync("reports", { recursive: true });
if (!process.env.BAKE_OUT) fs.writeFileSync("reports/physics.json", JSON.stringify(report, null, 2));
console.log(report);
