/** Evaluates the film and streams binary frames to the renderer. usage: export.ts --width --height --fps --frames a,b,c | --from --to */
import { loadNode } from "./node-load";
import { Film } from "../choreography/film";
import fs from "node:fs";

const arg = (k: string, d: string) => { const i = process.argv.indexOf("--" + k); return i > 0 ? process.argv[i + 1] : d; };
const { cfg, fonts } = loadNode(arg("config", "config/default.json"));
const bake = JSON.parse(fs.readFileSync("src/physics/cache/bake.json", "utf8"));
const film = new Film(cfg, fonts, bake);
const W = +arg("width", String(cfg.render.width)), H = +arg("height", String(cfg.render.height)), fps = +arg("fps", String(cfg.render.fps));
const total = Math.round(cfg.duration * fps);
const list = process.argv.includes("--times")
  ? arg("times", "").split(",").map(Number)
  : Array.from({ length: +arg("to", String(total)) - +arg("from", "0") }, (_, i) => (i + +arg("from", "0")) / fps);

const write = (b: Buffer) => new Promise<void>((res) => { if (process.stdout.write(b)) res(); else process.stdout.once("drain", () => res()); });
const u32 = (...v: number[]) => Buffer.from(new Uint32Array(v).buffer);
const f32 = (v: number[] | Float32Array) => Buffer.from(new Float32Array(v).buffer);

let sentMeshes = 0;
await write(u32(0x554e5346, W, H, cfg.render.msaa));
for (const t of list) {
  const shutterT = Math.max(0, t - 1 / Math.max(fps, 30));
  const prevFrame = film.evaluate(shutterT);
  const prev = new Map(prevFrame.inst.map((i) => [i.id, i.p]));
  const fr = film.evaluate(t);
  const chunks: Buffer[] = [u32(0xf00d, film.lib.meshes.length - sentMeshes)];
  for (; sentMeshes < film.lib.meshes.length; sentMeshes++) {
    const m = film.lib.meshes[sentMeshes];
    chunks.push(u32(m.pos.length / 3, m.idx.length), f32(m.pos), f32(m.nrm), Buffer.from(new Uint32Array(m.idx).buffer));
  }
  const c = fr.cam, p = prevFrame.cam, l = fr.light;
  chunks.push(f32([...c.pos, ...c.target, c.fov, c.focus, c.aperture, ...p.pos, ...p.target, p.fov,
    l.exposure, l.key * cfg.lighting.key, l.rim * cfg.lighting.rim, l.flash, l.fog * cfg.lighting.fog, l.shafts, l.scrim, t, ...fr.glow, fr.glowI]));
  const data = new Float32Array(fr.inst.length * 21);
  fr.inst.forEach((i, k) => data.set([i.mesh, i.flags, ...i.p, ...i.q, ...i.s, ...i.c, i.a, i.em, i.ro, ...(prev.get(i.id) ?? i.p)], k * 21));
  chunks.push(u32(fr.inst.length), Buffer.from(data.buffer), u32(fr.lines.length), f32(fr.lines.flatMap((x) => [...x.a, ...x.b, ...x.c, x.w])));
  await write(Buffer.concat(chunks));
}
