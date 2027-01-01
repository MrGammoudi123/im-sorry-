/** Real font outlines -> triangulated, extruded, bevelled glyph meshes (holes preserved). */
import opentype from "opentype.js";
import earcut from "earcut";

export interface Mesh { pos: number[]; nrm: number[]; idx: number[]; }
export interface GlyphInfo { mesh: number; /** bbox centre relative to pen origin, em units */ cx: number; cy: number; w: number; h: number; adv: number; }
export type FontKey = "bold" | "semi" | "ui";
export type Fonts = Record<FontKey, opentype.Font>;

type P = [number, number];

function flatten(cmds: opentype.PathCommand[], segs: number): P[][] {
  const out: P[][] = [];
  let cur: P[] = [];
  let x = 0, y = 0;
  const push = (px: number, py: number) => {
    const l = cur[cur.length - 1];
    if (!l || Math.hypot(l[0] - px, l[1] - py) > 0.004) cur.push([px, py]);
  };
  const close = () => {
    if (cur.length > 2) {
      const a = cur[0], b = cur[cur.length - 1];
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.004) cur.pop();
      out.push(cur);
    }
    cur = [];
  };
  for (const c of cmds) {
    if (c.type === "M") { close(); x = c.x; y = -c.y; push(x, y); }
    else if (c.type === "L") { x = c.x; y = -c.y; push(x, y); }
    else if (c.type === "Q") {
      for (let i = 1; i <= segs; i++) { const t = i / segs, u = 1 - t; push(u * u * x + 2 * u * t * c.x1 + t * t * c.x, u * u * y - 2 * u * t * c.y1 - t * t * c.y); }
      x = c.x; y = -c.y;
    } else if (c.type === "C") {
      for (let i = 1; i <= segs; i++) {
        const t = i / segs, u = 1 - t;
        push(u * u * u * x + 3 * u * u * t * c.x1 + 3 * u * t * t * c.x2 + t * t * t * c.x,
          u * u * u * y - 3 * u * u * t * c.y1 - 3 * u * t * t * c.y2 - t * t * t * c.y);
      }
      x = c.x; y = -c.y;
    } else close();
  }
  close();
  return out;
}
const area = (r: P[]) => r.reduce((s, p, i) => { const q = r[(i + 1) % r.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0) / 2;
const inside = (p: P, r: P[]) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++)
    if (r[i][1] > p[1] !== r[j][1] > p[1] && p[0] < ((r[j][0] - r[i][0]) * (p[1] - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c;
  return c;
};

function selfIntersects(r: P[]) {
  const side = (a: P, b: P, c: P) => Math.sign((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  for (let i = 0; i < r.length; i++)
    for (let j = i + 2; j < r.length; j++) {
      if (i === 0 && j === r.length - 1) continue;
      const a = r[i], b = r[i + 1], c = r[j], d = r[(j + 1) % r.length];
      if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
    }
  return false;
}
export function extrude(rings: P[][], depth: number, bevel: number): Mesh {
  const m: Mesh = { pos: [], nrm: [], idx: [] };
  const vert = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
    m.pos.push(x, y, z); const l = Math.hypot(nx, ny, nz) || 1; m.nrm.push(nx / l, ny / l, nz / l); return m.pos.length / 3 - 1;
  };
  // TrueType winding decides solid vs. counter (static instances contain overlapping solid strokes, e.g. N, W, Y)
  const big = rings.reduce((m, r) => (Math.abs(area(r)) > Math.abs(area(m)) ? r : m), rings[0] ?? []);
  const outerSign = rings.length ? Math.sign(area(big)) : 1;
  const depthOf = rings.map((r) => (Math.sign(area(r)) === outerSign ? 0 : 1));
  const owner = rings.map((r, i) => {
    if (!depthOf[i]) return -1;
    let best = -1;
    rings.forEach((o, j) => { if (!depthOf[j] && inside(r[0], o) && (best < 0 || Math.abs(area(o)) < Math.abs(area(rings[best])))) best = j; });
    return best;
  });
  // normalise winding: outers CCW, holes CW
  rings = rings.map((r, i) => ((area(r) > 0) === (depthOf[i] % 2 === 0) ? r : [...r].reverse()));
  const hz = depth / 2;
  const edgeN = (r: P[], i: number): P => {
    const a = r[i], b = r[(i + 1) % r.length];
    const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1;
    return [dy / l, -dx / l];
  };
  const offset = (r: P[], amt: number) => r.map((p, i): P => {
    const a = edgeN(r, (i + r.length - 1) % r.length), b = edgeN(r, i);
    let nx = a[0] + b[0], ny = a[1] + b[1];
    const l = Math.hypot(nx, ny) || 1; nx /= l; ny /= l;
    const k = amt / Math.max(0.55, nx * b[0] + ny * b[1]);
    return [p[0] - nx * k, p[1] - ny * k];
  });
  // hairlines thinner than the bevel would fold the inset over itself: shrink the bevel there
  const insets = rings.map((r) => {
    if (bevel) for (const f of [1, 0.6, 0.35, 0.18]) { const o = offset(r, bevel * f); if (!selfIntersects(o)) return o; }
    return r;
  });
  // caps
  rings.forEach((outer, i) => {
    if (depthOf[i] % 2) return;
    void outer;
    const holes = rings.map((_, j) => j).filter((j) => owner[j] === i);
    const group = [i, ...holes];
    const flat: number[] = [], holeIdx: number[] = [];
    group.forEach((g, k) => { if (k) holeIdx.push(flat.length / 2); insets[g].forEach((p) => flat.push(p[0], p[1])); });
    const tris = earcut(flat, holeIdx);
    for (const side of [1, -1]) {
      const base = m.pos.length / 3;
      for (let v = 0; v < flat.length; v += 2) vert(flat[v], flat[v + 1], side * hz, 0, 0, side);
      for (let t = 0; t < tris.length; t += 3) {
        const a = tris[t], b = tris[t + 1], c = tris[t + 2];
        const cr = (flat[b * 2] - flat[a * 2]) * (flat[c * 2 + 1] - flat[a * 2 + 1]) - (flat[b * 2 + 1] - flat[a * 2 + 1]) * (flat[c * 2] - flat[a * 2]);
        if (cr > 0 === side > 0) m.idx.push(base + a, base + b, base + c); else m.idx.push(base + a, base + c, base + b);
      }
    }
  });
  // sides + bevels
  rings.forEach((r, ri) => {
    const ins = insets[ri];
    for (let i = 0; i < r.length; i++) {
      const j = (i + 1) % r.length, n = edgeN(r, i);
      const smoothN = (other: number): P => {
        const o = edgeN(r, other);
        return o[0] * n[0] + o[1] * n[1] > 0.7 ? [(o[0] + n[0]) / 2, (o[1] + n[1]) / 2] : n;
      };
      const ni = smoothN((i + r.length - 1) % r.length), nj = smoothN(j);
      const quad = (a: boolean, za: number, b: boolean, zb: number, nza: number, nzb: number) => {
        // a = ring toward +z, b = ring toward -z
        const v0 = vert(a ? r[i][0] : ins[i][0], a ? r[i][1] : ins[i][1], za, ni[0], ni[1], nza);
        const v1 = vert(a ? r[j][0] : ins[j][0], a ? r[j][1] : ins[j][1], za, nj[0], nj[1], nza);
        const v2 = vert(b ? r[i][0] : ins[i][0], b ? r[i][1] : ins[i][1], zb, ni[0], ni[1], nzb);
        const v3 = vert(b ? r[j][0] : ins[j][0], b ? r[j][1] : ins[j][1], zb, nj[0], nj[1], nzb);
        m.idx.push(v0, v2, v1, v1, v2, v3);
      };
      if (bevel) {
        quad(false, hz, true, hz - bevel, 1.6, 0.35);
        quad(true, hz - bevel, true, -hz + bevel, 0, 0);
        quad(true, -hz + bevel, false, -hz, -0.35, -1.6);
      } else quad(true, hz, true, -hz, 0, 0);
    }
  });
  return m;
}

export class GlyphLibrary {
  meshes: Mesh[] = [];
  private cache = new Map<string, GlyphInfo>();
  constructor(public fonts: Fonts, private depth: number, private bevel: number) {}
  addMesh(m: Mesh) { this.meshes.push(m); return this.meshes.length - 1; }
  /** lod 0: bevelled hero geometry; 1: light geometry for thousands of instances; 2: flat interface text */
  get(ch: string, font: FontKey = "bold", lod = 0): GlyphInfo {
    const key = `${ch}|${font}|${lod}`;
    let g = this.cache.get(key);
    if (g) return g;
    const f = this.fonts[font];
    const glyph = f.charToGlyph(ch);
    const path = glyph.getPath(0, 0, 1);
    const rings = flatten(path.commands, lod === 0 ? 7 : lod === 1 ? 3 : 6);
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    rings.forEach((r) => r.forEach(([x, y]) => { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }));
    if (!rings.length) x0 = y0 = x1 = y1 = 0;
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const centred = rings.map((r) => r.map(([x, y]): P => [x - cx, y - cy]));
    const mesh = extrude(centred, lod === 2 ? 0.03 : this.depth, lod === 0 ? this.bevel : 0);
    g = { mesh: this.addMesh(mesh), cx, cy, w: x1 - x0, h: y1 - y0, adv: (glyph.advanceWidth ?? 500) / f.unitsPerEm };
    this.cache.set(key, g);
    return g;
  }
  /** Pen positions (em units) with kerning. */
  layout(text: string, font: FontKey, tracking = 0) {
    const f = this.fonts[font];
    const chars = Array.from(text);
    let x = 0;
    const out = chars.map((ch, i) => {
      const g = f.charToGlyph(ch);
      const item = { ch, x };
      x += (g.advanceWidth ?? 500) / f.unitsPerEm + tracking;
      if (chars[i + 1]) x += f.getKerningValue(g, f.charToGlyph(chars[i + 1])) / f.unitsPerEm;
      return item;
    });
    return { items: out, width: x - tracking };
  }
}

export function roundedRect(w: number, h: number, r: number, depth = 0.04): Mesh {
  const ring: P[] = [];
  const corners: [number, number, number][] = [[w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, 90], [-w / 2 + r, -h / 2 + r, 180], [w / 2 - r, -h / 2 + r, 270]];
  for (const [cx, cy, a0] of corners)
    for (let i = 0; i <= 10; i++) { const a = ((a0 + i * 9) * Math.PI) / 180; ring.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
  return extrude([ring.filter((p, i) => { const q = ring[(i + 1) % ring.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-4; })], depth, 0);
}
/** Outline ring (used for the glass edge and send button). */
export function frame(w: number, h: number, r: number, t: number): Mesh {
  const make = (w: number, h: number, r: number) => {
    const ring: P[] = [];
    const corners: [number, number, number][] = [[w / 2 - r, h / 2 - r, 0], [-w / 2 + r, h / 2 - r, 90], [-w / 2 + r, -h / 2 + r, 180], [w / 2 - r, -h / 2 + r, 270]];
    for (const [cx, cy, a0] of corners)
      for (let i = 0; i <= 10; i++) { const a = ((a0 + i * 9) * Math.PI) / 180; ring.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
    return ring.filter((p, i) => { const q = ring[(i + 1) % ring.length]; return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-4; });
  };
  return extrude([make(w, h, r), make(w - 2 * t, h - 2 * t, Math.max(0.01, r - t)).reverse()], 0.02, 0);
}
export function sphere(seg = 10): Mesh {
  const m: Mesh = { pos: [], nrm: [], idx: [] };
  for (let i = 0; i <= seg; i++) for (let j = 0; j <= seg * 2; j++) {
    const a = (i / seg) * Math.PI, b = (j / seg) * Math.PI;
    const p = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)];
    m.pos.push(...p); m.nrm.push(...p);
  }
  const W = seg * 2 + 1;
  for (let i = 0; i < seg; i++) for (let j = 0; j < seg * 2; j++) {
    const a = i * W + j, b = a + W;
    m.idx.push(a, a + 1, b, a + 1, b + 1, b);
  }
  return m;
}
export function loadFonts(buffers: Record<FontKey, ArrayBuffer>): Fonts {
  return { bold: opentype.parse(buffers.bold), semi: opentype.parse(buffers.semi), ui: opentype.parse(buffers.ui) };
}
