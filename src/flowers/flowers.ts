/** Botanical construction guides: golden-angle petal layers, Bezier stems, veined leaves. Only glyphs are ever drawn. */
import { add, sub, mul, dot, cross, norm, mix3, lerp, clamp, rng, type V3 } from "../core/math";
import type { FlowerConfig } from "../core/config";

export const MEMORY_SIZE = 0.37;
export const GOLDEN = Math.PI * (3 - Math.sqrt(5));
export type PartType = "petal" | "rim" | "center" | "stem" | "leaf" | "memory";
export interface Target {
  flower: number; type: PartType; u: number; v: number; petal: number; layer: number; jitter: number; size: number;
  /** arrival order 0..1: silhouettes first, then inner structure, then stems and leaves */ order: number;
  leaf?: number; char?: string; msg?: number; index?: number; /** offset along the sentence and down the petal */ dx?: number; dy?: number;
}
export interface Petal { az: number; layer: number; lambda: number; phase: number; lenScale: number; }
export interface Flower { cfg: FlowerConfig; X: V3; Y: V3; Z: V3; petals: Petal[]; targets: Target[]; stem: V3[]; }

export function bez(p: V3[], s: number): V3 {
  const u = 1 - s, a = u * u * u, b = 3 * u * u * s, c = 3 * u * s * s, d = s * s * s;
  return [a * p[0][0] + b * p[1][0] + c * p[2][0] + d * p[3][0], a * p[0][1] + b * p[1][1] + c * p[2][1] + d * p[3][1], a * p[0][2] + b * p[1][2] + c * p[2][2] + d * p[3][2]];
}
const halfWidth = (f: FlowerConfig, L: number, u: number) =>
  0.5 * f.width * L * Math.pow(Math.sin(Math.PI * clamp(0.11 + 0.78 * u)), 0.6) * (1 - f.point * u * u * u);

/** Point on a petal in flower-local space (y = face axis). bloom 0 = bud, 1 = open. */
export function petalPoint(f: FlowerConfig, p: Petal, u: number, v: number, bloom: number, flutter: number): V3 {
  const R = f.radius, lam = p.lambda;
  const L = R * (0.52 + 0.5 * lam) * p.lenScale;
  const b = clamp(bloom * 1.35 - (1 - lam) * 0.35);
  const open = f.openness;
  const base = lerp(lerp(88, 68, lam), lerp(90, lerp(76, 22, lam), open), b) + flutter;
  const tip = lerp(lerp(112, 100, lam), lerp(100, lerp(82, -8, lam), open), b) + flutter * 2;
  let r = R * 0.07 * (0.5 + lam), h = -lam * R * 0.07;
  const N = 7, du = u / N;
  let e = base;
  for (let i = 0; i < N; i++) {
    e = lerp(base, tip, Math.pow((i + 0.5) * du, 1.5));
    r += Math.cos((e * Math.PI) / 180) * L * du;
    h += Math.sin((e * Math.PI) / 180) * L * du;
  }
  e = lerp(base, tip, Math.pow(u, 1.5)) * (Math.PI / 180);
  const er: V3 = [Math.cos(p.az), 0, Math.sin(p.az)], et: V3 = [-Math.sin(p.az), 0, Math.cos(p.az)];
  const w = halfWidth(f, L, u) * (0.55 + 0.45 * b);
  const cup = f.cup * w * v * v;
  const ruffle = Math.sin(v * 5 + p.phase) * 0.045 * R * u * u;
  const nr = -Math.sin(e), ny = Math.cos(e);
  return [er[0] * (r + nr * (cup + ruffle)) + et[0] * v * w, h + ny * (cup + ruffle), er[2] * (r + nr * (cup + ruffle)) + et[2] * v * w];
}
export const toWorldDir = (fl: Flower, a: V3): V3 => add(add(mul(fl.X, a[0]), mul(fl.Y, a[1])), mul(fl.Z, a[2]));

export function buildFlower(cfg: FlowerConfig, fi: number, seed: number, memories: { msg: number; chars: string[]; xs: number[]; ys: number[] }[]): Flower {
  const r = rng(seed + 101 * (fi + 1));
  const Y = norm(cfg.face as V3);
  const X = norm(cross(Y, [0, 0, 1]));
  const Z = cross(X, Y);
  const petals: Petal[] = [];
  let n = 0;
  cfg.layers.forEach((count, layer) => {
    const lambda = layer / (cfg.layers.length - 1);
    const offset = layer * GOLDEN + r() * 0.3;
    for (let k = 0; k < count; k++, n++)
      petals.push({ az: offset + (k / count) * Math.PI * 2 + (r() - 0.5) * 0.22, layer, lambda, phase: r() * 6.28, lenScale: 0.9 + r() * 0.2 });
  });
  const c = cfg.center as V3;
  const head = sub(c, mul(Y, cfg.radius * 0.16));
  const base: V3 = [c[0] * 0.2, 0.05, c[2] * 0.35 - 0.2];
  const stem: V3[] = [base, [c[0] * 0.25 + cfg.stemBend, c[1] * 0.38, base[2] - 0.5], [c[0] - cfg.stemBend * 0.45, c[1] * 0.72, c[2] - 1.0], head];
  const fl: Flower = { cfg, X, Y, Z, petals, targets: [], stem };
  const T = fl.targets;
  const push = (t: Omit<Target, "flower" | "jitter">) => T.push({ ...t, flower: fi, jitter: r() - 0.5 });

  petals.forEach((p, pi) => {
    const L = cfg.radius * (0.52 + 0.5 * p.lambda) * p.lenScale;
    const dens = cfg.density;
    const rows = Math.max(4, Math.round((L / 0.2) * dens));
    for (let i = 0; i < rows; i++) {
      const u = 0.2 + (0.74 * (i + 0.5)) / rows;
      const w = halfWidth(cfg, L, u);
      const cols = Math.max(1, Math.round(((2 * w) / 0.205) * dens));
      for (let j = 0; j < cols; j++) {
        const v = cols === 1 ? 0 : -0.82 + (1.64 * (j + (i % 2) * 0.3)) / (cols - 0.7);
        push({ type: "petal", u: u + (r() - 0.5) * 0.05, v: clamp(v, -0.86, 0.86), petal: pi, layer: p.layer, size: 0.29 + 0.1 * u, order: 0.25 + 0.3 * (1 - p.lambda) + r() * 0.08 });
      }
    }
    // rim: a continuous lettered edge that carries the silhouette
    const rim = Math.round((L / 0.17) * dens);
    for (let i = 0; i < rim; i++) for (const s of [-1, 1]) push({ type: "rim", u: 0.24 + (0.76 * i) / rim, v: s, petal: pi, layer: p.layer, size: 0.2, order: 0.04 * r() + 0.2 * (1 - p.lambda) });
    const tipN = Math.max(1, Math.round((2 * halfWidth(cfg, L, 1)) / 0.11));
    for (let i = 0; i <= tipN; i++) push({ type: "rim", u: 1, v: -1 + (2 * i) / tipN, petal: pi, layer: p.layer, size: 0.2, order: 0.02 + 0.2 * (1 - p.lambda) });
  });
  for (let i = 0; i < 55; i++) push({ type: "center", u: Math.sqrt((i + 0.5) / 55), v: i * GOLDEN, petal: 0, layer: 0, size: 0.15, order: 0.55 });

  const stemN = Math.round(c[1] * 20);
  for (let i = 0; i < stemN; i++) push({ type: "stem", u: (i + 0.5) / stemN, v: i * GOLDEN, petal: 0, layer: 0, size: 0.25, order: 0.55 + 0.35 * (1 - i / stemN) });
  [0.52, 0.72].forEach((s, li) => {
    for (let i = 0; i < 20; i++) push({ type: "leaf", leaf: li, u: i / 19, v: 0, petal: 0, layer: s, size: 0.2, order: 0.75 + 0.2 * (i / 20) });
    for (const side of [-1, 1]) {
      for (let vein = 0; vein < 7; vein++) for (let i = 1; i <= 4; i++)
        push({ type: "leaf", leaf: li, u: 0.08 + vein * 0.115 + i * 0.035, v: side * (i / 4.4), petal: 0, layer: s, size: 0.2, order: 0.82 + r() * 0.15 });
      for (let i = 1; i < 16; i++) push({ type: "leaf", leaf: li, u: i / 16, v: side, petal: 0, layer: s, size: 0.15, order: 0.78 });
    }
  });

  // Memory petals: the deleted sentences reassemble, in order, across the front-most outer petals.
  const front = petals.map((p, i) => ({ i, p, s: dot(toWorldDir(fl, [Math.cos(p.az), 0.15, Math.sin(p.az)]), norm([0, -0.85, 0.5])) }))
    .filter((o) => o.p.lambda === 1).sort((a, b) => b.s - a.s);
  memories.forEach((m, mi) => {
    m.chars.forEach((ch, idx) => {
      if (ch === " ") return;
      push({ type: "memory", u: 0.8, v: 0, petal: front[0].i, layer: front[0].p.layer, size: MEMORY_SIZE, order: 0.5, char: ch, msg: m.msg, index: idx, dx: m.xs[idx], dy: (mi - (memories.length - 1) / 2) * 0.47 - m.ys[idx] });
    });
  });
  return fl;
}

export interface Pose { p: V3; n: V3; up: V3; }
export function targetPose(fl: Flower, t: Target, bloom: number, time: number, sway: V3): Pose {
  const cfg = fl.cfg;
  const c = add(cfg.center as V3, sway);
  if (t.type === "stem" || t.type === "leaf") {
    const st = [fl.stem[0], fl.stem[1], add(fl.stem[2], mul(sway, 0.6)), add(fl.stem[3], sway)];
    if (t.type === "stem") {
      const a = bez(st, t.u), tg = norm(sub(bez(st, Math.min(1, t.u + 0.01)), bez(st, Math.max(0, t.u - 0.01))));
      const e1 = norm(cross(tg, [0, 0, 1])), e2 = cross(tg, e1);
      const rad = add(mul(e1, Math.cos(t.v)), mul(e2, Math.sin(t.v)));
      return { p: add(a, mul(rad, 0.075)), n: rad, up: tg };
    }
    const a = bez(st, t.layer);
    const side = (t.leaf === 0 ? -1 : 1) * (cfg.center[0] > 0.5 ? -1 : 1);
    const axis = norm([side, 0.55, 0.35]);
    const lat = norm(cross(axis, [0, 0.35, 1]));
    const L = 1.25 * (cfg.radius / 1.7);
    const pt = (u: number, v: number): V3 => {
      const w = 0.36 * L * Math.sin(Math.PI * clamp(u * 0.94 + 0.03)) * (1 - 0.3 * u);
      const droop = -0.45 * u * u * L + Math.sin(time * 1.4 + cfg.radius * 9 + u * 2) * 0.03 * u;
      return add(add(add(a, mul(axis, u * L)), mul(lat, v * w)), [0, droop, v * v * w * 0.35]);
    };
    const p = pt(t.u, t.v);
    const du = sub(pt(t.u + 0.03, t.v), pt(t.u - 0.03, t.v));
    let n = norm(cross(lat, du));
    if (n[2] < 0) n = mul(n, -1);
    // lateral glyphs follow the vein direction
    const up = t.v === 0 || Math.abs(t.v) === 1 ? norm(du) : norm(add(mul(lat, Math.sign(t.v)), mul(axis, 0.7)));
    return { p, n, up };
  }
  if (t.type === "center") {
    const rad = 0.3 * cfg.radius / 1.7 * t.u * (0.6 + 0.4 * bloom);
    const local: V3 = [Math.cos(t.v) * rad, 0.2 * cfg.radius / 1.7 * (1 - t.u * t.u * 0.6) + 0.05, Math.sin(t.v) * rad];
    const n = norm(toWorldDir(fl, [local[0] * 2.5, 0.6, local[2] * 2.5]));
    return { p: add(c, toWorldDir(fl, local)), n, up: toWorldDir(fl, [-Math.sin(t.v), 0, Math.cos(t.v)]) };
  }
  const pet = fl.petals[t.petal];
  const flutter = Math.sin(time * 1.9 + pet.phase) * 1.6;
  const P = (u: number, v: number) => petalPoint(cfg, pet, u, v, bloom, flutter);
  const u = clamp(t.u, 0.02, 1), v = t.v;
  const p = P(u, v);
  const du = toWorldDir(fl, sub(P(Math.min(1, u + 0.03), v), P(u - 0.03, v)));
  const vv = clamp(v, -0.9, 0.9);
  const dv = toWorldDir(fl, sub(P(u, vv + 0.08), P(u, vv - 0.08)));
  let n = norm(cross(dv, du));
  if (n[2] < 0) n = mul(n, -1);
  let up = norm(du);
  let wp = add(c, toWorldDir(fl, p));
  if (t.type === "memory") {
    n = norm(mix3(cfg.face as V3, [0, 0.05, 1], 0.7));
    const right = norm(cross([0, 1, 0], n));
    up = cross(n, right);
    const x = t.dx!;
    wp = add(add(add(wp, mul(right, x)), mul(up, -t.dy! - 0.035 * x * x)), mul(n, 0.75));
  }
  if (t.type === "rim") up = norm(add(up, mul(norm(dv), Math.sign(v) * 0.15)));
  return { p: wp, n, up };
}
