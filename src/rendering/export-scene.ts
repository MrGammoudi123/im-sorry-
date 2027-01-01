/** Editable 3D scene: a GLB of any instant (every glyph is its own node sharing geometry). usage: export-scene.ts seconds out.glb */
import fs from "node:fs";
import { loadNode } from "./node-load";
import { Film } from "../choreography/film";

const { cfg, fonts } = loadNode();
const film = new Film(cfg, fonts, JSON.parse(fs.readFileSync("src/physics/cache/bake.json", "utf8")));
const frame = film.evaluate(+(process.argv[2] ?? 29));
const out = process.argv[3] ?? "scenes/unsent_final.glb";

const bins: Buffer[] = [];
let offset = 0;
const views: object[] = [], accessors: object[] = [], meshes: object[] = [], materials: object[] = [], nodes: object[] = [];
const accessor = (data: Float32Array | Uint32Array, type: string, target: number, minmax = false) => {
  const buf = Buffer.from(data.buffer);
  views.push({ buffer: 0, byteOffset: offset, byteLength: buf.length, target });
  bins.push(buf); offset += buf.length;
  const per = type === "VEC3" ? 3 : 1;
  const a: Record<string, unknown> = { bufferView: views.length - 1, componentType: data instanceof Float32Array ? 5126 : 5125, count: data.length / per, type };
  if (minmax) {
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    data.forEach((v, i) => { min[i % 3] = Math.min(min[i % 3], v); max[i % 3] = Math.max(max[i % 3], v); });
    Object.assign(a, { min, max });
  }
  accessors.push(a);
  return accessors.length - 1;
};
const geo = new Map<number, { p: number; n: number; i: number }>(), mats = new Map<string, number>(), combos = new Map<string, number>();
for (const inst of frame.inst) {
  if (inst.a < 0.05) continue;
  let g = geo.get(inst.mesh);
  if (!g) {
    const m = film.lib.meshes[inst.mesh];
    g = { p: accessor(new Float32Array(m.pos), "VEC3", 34962, true), n: accessor(new Float32Array(m.nrm), "VEC3", 34962), i: accessor(new Uint32Array(m.idx), "SCALAR", 34963) };
    geo.set(inst.mesh, g);
  }
  const c = inst.c.map((v) => Math.round(Math.min(1, v) * 12) / 12), a = Math.round(inst.a * 4) / 4 || 0.25, e = Math.round(Math.min(1, inst.em) * 4) / 4;
  const mk = [...c, a, e].join();
  let mat = mats.get(mk);
  if (mat === undefined) {
    materials.push({ name: `m${materials.length}`, pbrMetallicRoughness: { baseColorFactor: [...c, a], metallicFactor: 0.05, roughnessFactor: 0.4 }, emissiveFactor: c.map((v) => v * e * 0.6), alphaMode: a < 1 ? "BLEND" : "OPAQUE" });
    mats.set(mk, (mat = materials.length - 1));
  }
  const ck = `${inst.mesh}/${mat}`;
  let mesh = combos.get(ck);
  if (mesh === undefined) {
    meshes.push({ primitives: [{ attributes: { POSITION: g.p, NORMAL: g.n }, indices: g.i, material: mat }] });
    combos.set(ck, (mesh = meshes.length - 1));
  }
  const ql = Math.hypot(...inst.q) || 1;
  nodes.push({ name: `glyph_${inst.id}`, mesh, translation: inst.p, rotation: inst.q.map((v) => v / ql), scale: inst.s });
}
// camera node
const { pos, target, fov } = frame.cam;
const dir = [target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]];
const pitch = Math.atan2(dir[1], Math.hypot(dir[0], dir[2])), yaw = Math.atan2(-dir[0], -dir[2]);
const [sx, cx, sy, cy] = [Math.sin(pitch / 2), Math.cos(pitch / 2), Math.sin(yaw / 2), Math.cos(yaw / 2)];
nodes.push({ name: "director_camera", camera: 0, translation: pos, rotation: [cy * sx, sy * cx, -sy * sx, cy * cx] });
const json = { asset: { version: "2.0", generator: "UNSENT by MrGammoudi" }, scene: 0, scenes: [{ nodes: nodes.map((_, i) => i) }], nodes, meshes, materials, accessors, bufferViews: views, buffers: [{ byteLength: offset }], cameras: [{ type: "perspective", perspective: { yfov: (fov * Math.PI) / 180, aspectRatio: 9 / 16, znear: 0.3 } }] };
let j = Buffer.from(JSON.stringify(json));
j = Buffer.concat([j, Buffer.alloc((4 - (j.length % 4)) % 4, 0x20)]);
const bin = Buffer.concat(bins);
const u = (...v: number[]) => Buffer.from(new Uint32Array(v).buffer);
fs.mkdirSync("scenes", { recursive: true });
fs.writeFileSync(out, Buffer.concat([u(0x46546c67, 2, 12 + 8 + j.length + 8 + bin.length), u(j.length, 0x4e4f534a), j, u(bin.length, 0x004e4942), bin]));
console.log(out, nodes.length, "nodes", (bin.length / 1e6).toFixed(1), "MB geometry");
