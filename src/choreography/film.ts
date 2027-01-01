/** The film as a pure function of time. Used by the offline renderer and the live browser preview. */
import { add, sub, mul, dot, cross, norm, mix3, lerp, clamp, smooth, smoother, rng, qAxis, qMul, slerp, qBasis, qRot, hex, len, type V3, type Q } from "../core/math";
import { emotionOf, type Config } from "../core/config";
import { GlyphLibrary, roundedRect, frame as ringMesh, sphere, type Fonts, type FontKey } from "../typography/glyphs";
import { buildStory, FIELD, type Story, type Body } from "./story";
import { buildFlower, targetPose, toWorldDir, MEMORY_SIZE, type Flower, type Target } from "../flowers/flowers";
import { cameraAt } from "../camera/camera";
import { lightAt } from "../lighting/lighting";

export const SHARP = 1, PETAL = 2, UNLIT = 4, NOREFLECT = 8, NOSHADOW = 16, GLASS = 32;
export interface Inst { id: number; mesh: number; flags: number; p: V3; q: Q; s: V3; c: V3; a: number; em: number; ro: number; }
export interface Line { a: V3; b: V3; c: V3; w: number; }
export interface Frame { t: number; cam: ReturnType<typeof cameraAt>; light: ReturnType<typeof lightAt>; glow: V3; glowI: number; inst: Inst[]; lines: Line[]; }
export interface Bake { hz: number; seed: number; keys: number[][]; }

interface Parent { flower: number; ch: string; body: Body | null; msg: number; index: number; lift: number; from: V3; q0: Q; size0: number; color0: V3; uid: number; echo: boolean; }
interface Child {
  uid: number; parent: Parent; tg: Target; mesh: number; tb: number; ts: number; te: number;
  dir: V3; radius: number; swirl: number; axis: V3; spin: number; curl: V3; color: V3; original: boolean;
}

const I: Q = [0, 0, 0, 1];
const tg0 = (c: { tg: Target }) => c.tg.type !== "memory";
const SEND: V3 = [3.4, FIELD.y, 0.1];

export class Film {
  lib: GlyphLibrary; story: Story; flowers: Flower[]; children: Child[] = []; parents: Parent[] = [];
  private m: Record<string, number> = {};
  private drops: { t: number; p: V3; r: number }[] = [];
  private sparks: { tb: number; c: V3; d: V3; s: number }[] = [];
  /** preview level-of-detail: draw every n-th botanical glyph (1 = the full film) */
  stride = 1;
  readonly col: Record<string, V3>;

  constructor(public cfg: Config, fonts: Fonts, public bake: Bake) {
    // manual synchronisation markers override authored cue times
    for (const m of cfg.audio.markers as unknown as { cue: string; t: number }[]) (cfg.cues as unknown as Record<string, number>)[m.cue] = m.t;
    this.lib = new GlyphLibrary(fonts, cfg.glyph.extrude, cfg.glyph.bevel);
    this.story = buildStory(cfg, this.lib);
    const P = cfg.palette;
    this.col = { crimson: hex(P.crimson), burgundy: hex(P.burgundy), rose: hex(P.rose), emerald: hex(P.emerald), forest: hex(P.forest), warm: hex(P.warmWhite), obsidian: hex(P.obsidian) };
    const M = (k: string, mesh: ReturnType<typeof sphere>) => (this.m[k] = this.lib.addMesh(mesh));
    M("panel", roundedRect(8.7, 10.9, 0.65)); M("panelEdge", ringMesh(8.7, 10.9, 0.65, 0.025));
    M("field", roundedRect(6.75, 1.18, 0.59)); M("fieldEdge", ringMesh(6.75, 1.18, 0.59, 0.022));
    M("send", roundedRect(1.12, 1.12, 0.56, 0.16)); M("sendEdge", ringMesh(1.3, 1.3, 0.65, 0.02));
    M("bar", roundedRect(0.09, 0.5, 0.045, 0.08)); M("cursor", roundedRect(0.055, 0.86, 0.027, 0.06));
    M("avatar", roundedRect(0.98, 0.98, 0.49)); M("rule", roundedRect(7.9, 0.018, 0.008));
    M("bubble", roundedRect(6.1, 1.2, 0.55)); M("dotsBubble", roundedRect(1.9, 0.84, 0.42)); M("sphere", sphere(8));
    this.flowers = this.buildFlowers();
    this.buildFireworks();
    const r = rng(cfg.seed + 77);
    const dr = this.story.bodies.filter((b) => b.kind === "deleted");
    dr.forEach((b, i) => { if (i % 2 === 0 && ["longing", "regret", "vulnerability", "affection", "hope"].includes(b.emotion)) this.drops.push({ t: b.spawn + 0.04, p: [b.x + (r() - 0.5) * 0.2, b.y - 0.4, 0.5 + r() * 0.9], r: 0.025 + r() * 0.035 }); });
  }

  private textOf(mi: number) {
    const m = this.cfg.messages[mi];
    return mi >= this.cfg.messages.length ? this.cfg.final.text : this.cfg.cleanLanguage && m.cleanText ? m.cleanText : m.text;
  }
  private buildFlowers() {
    const msgs = [...this.cfg.messages, this.cfg.final];
    return this.cfg.flowers.map((f, fi) => buildFlower(f, fi, this.cfg.seed, msgs.map((m, mi) => ({ m, mi })).filter((o) => o.m.flower === fi).map((o) => {
      const lay = this.lib.layout(this.textOf(o.mi), "bold", 0.02);
      return { msg: o.mi, chars: lay.items.map((i) => i.ch), ys: lay.items.map((i) => (this.lib.get(i.ch, "bold", 0).cy - 0.22) * MEMORY_SIZE), xs: lay.items.map((i) => (i.x - lay.width / 2 + this.lib.get(i.ch, "bold", 0).adv / 2) * MEMORY_SIZE) };
    })));
  }

  /** Bubble position of the sent message: rises from the conversation into the header. */
  private bubblePos(t: number): V3 {
    const up = smoother(18.9, 21.2, t);
    return [lerp(0.85, 0.55, up), lerp(10.4, 15.75, up), 0.25];
  }
  private finalGlyph(i: number, t: number): { p: V3; s: number } {
    const f = this.story.finalChars[i], size = this.cfg.glyph.uiSize;
    const g = this.lib.get(f.ch, "semi", 0);
    const w = this.lib.layout(this.cfg.final.text, "semi").width * size;
    const a: V3 = [f.x + g.cx * size, FIELD.baseline + g.cy * size, FIELD.z];
    const b = this.bubblePos(t);
    const bs = size * 0.9, k = bs / size;
    const dest: V3 = [b[0] - (w * k) / 2 + (f.x - FIELD.x0 + g.cx * size) * k, b[1] - 0.22 + g.cy * bs, b[2] + 0.1];
    const u = smoother(this.cfg.cues.send + i * 0.014, this.cfg.cues.send + 0.65 + i * 0.014, t);
    const p = mix3(a, dest, u);
    p[2] += Math.sin(Math.PI * u) * 1.3;
    p[1] += Math.sin(Math.PI * u) * 0.35;
    return { p, s: lerp(size, bs, u) };
  }

  /** Baked rigid-body pose at time t. */
  body(id: number, t: number): { p: V3; q: Q } {
    const k = this.bake.keys[id], n = k.length / 8, s = t * this.bake.hz;
    let lo = 0, hi = n - 1;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (k[mid * 8] <= s) lo = mid; else hi = mid - 1; }
    const a = lo * 8, b = Math.min(n - 1, lo + 1) * 8;
    const u = b === a ? 0 : clamp((s - k[a]) / (k[b] - k[a]));
    return {
      p: [lerp(k[a + 1], k[b + 1], u), lerp(k[a + 2], k[b + 2], u), lerp(k[a + 3], k[b + 3], u)],
      q: slerp([k[a + 4], k[a + 5], k[a + 6], k[a + 7]], [k[b + 4], k[b + 5], k[b + 6], k[b + 7]], u),
    };
  }

  private pileColor(b: Body): V3 {
    const tint: Record<string, string> = { longing: "#d9a9b4", regret: "#b7a6b8", vulnerability: "#e4bcae", desperation: "#e3d3c4", concern: "#c9c2bc", affection: "#e8949f", anger: "#c9283c", hope: "#f1dcc0" };
    const c = hex(tint[b.emotion] ?? "#d8c8c0");
    if (b.kind === "sediment") return mul(mix3(c, this.col.burgundy, 0.72), 0.34);
    if (b.kind === "signature") return mul(mix3(c, this.col.burgundy, 0.6), 0.42);
    return mul(mix3(c, this.col.burgundy, 0.22), 0.52);
  }

  private buildFireworks() {
    const { cfg, story } = this;
    const r = rng(cfg.seed + 303);
    let uid = 100000;
    const bodies = story.bodies.filter((b) => b.kind !== "signature");
    bodies.forEach((b) => {
      const pose = this.body(b.id, cfg.cues.midnight);
      const lift = cfg.cues.send + len(sub(pose.p, SEND)) / 13;
      this.parents.push({ flower: b.flower, ch: b.ch, body: b, msg: b.msg, index: b.index, lift, from: pose.p, q0: pose.q, size0: cfg.glyph.pileSize * (b.kind === "sediment" ? 0.86 : 1), color0: this.pileColor(b), uid: 1000 + b.id, echo: false });
    });
    // the sent sentence stays; an echo of each of its letters leaves it and joins Hope
    const fmi = cfg.messages.length;
    story.finalChars.forEach((f, i) => {
      if (f.ch === " ") return;
      const at = cfg.cues.send + 0.65 + i * 0.014;
      const g = this.finalGlyph(i, at);
      this.parents.push({ flower: cfg.final.flower, ch: f.ch, body: null, msg: fmi, index: i, lift: at, from: g.p, q0: I, size0: g.s, color0: this.col.warm, uid: 2000 + i, echo: true });
    });

    this.flowers.forEach((fl, fi) => {
      const ps = this.parents.filter((p) => p.flower === fi);
      const tb = cfg.cues.bursts[fi % cfg.cues.bursts.length];
      const angle = (p: V3) => Math.atan2(p[1] - fl.cfg.center[1], p[0] - fl.cfg.center[0]);
      const targets = [...fl.targets];
      const taken = new Map<Target, Parent>();
      const used = new Set<Parent>();
      // 1. original letters return to their own sentence
      for (const tg of targets) if (tg.type === "memory") {
        const p = ps.find((p) => !used.has(p) && p.msg === tg.msg && p.index === tg.index && p.ch === tg.char && p.body?.kind !== "sediment");
        if (p) { taken.set(tg, p); used.add(p); }
      }
      // 2. everything else: angular sectors keep paths coherent; each remaining original takes one place
      const rest = targets.filter((t) => !taken.has(t));
      const where = new Map(rest.map((t) => [t, targetPose(fl, t, 1, 0, [0, 0, 0]).p]));
      rest.sort((a, b) => angle(where.get(a)!) - angle(where.get(b)!));
      const sorted = [...ps].sort((a, b) => angle(a.from) - angle(b.from));
      const free = sorted.filter((p) => !used.has(p));
      const originalAt = new Map<number, Parent>();
      free.forEach((p, i) => originalAt.set(Math.floor(((i + 0.5) / free.length) * rest.length), p));
      rest.forEach((t, i) => {
        const own = originalAt.get(i);
        taken.set(t, own ?? sorted[Math.floor((i / rest.length) * sorted.length)]);
        if (own) used.add(own);
      });
      for (const tg of targets) {
        const parent = taken.get(tg)!;
        // a sentence letter displayed on a memory petal keeps its own character
        const ch = tg.type === "memory" ? tg.char! : parent.ch;
        const original = used.has(parent) && !this.children.some((c) => c.parent === parent && c.original) && (tg.type === "memory" || rest.length > 0);
        const end = targetPose(fl, tg, 1, 0, [0, 0, 0]).p;
        const dx = end[0] - fl.cfg.center[0], dy = end[1] - fl.cfg.center[1];
        const a = (tg.type === "stem" ? r() * 6.28 : Math.atan2(dy, dx) + (r() - 0.5) * 0.9);
        const shell = [0.7, 1.7, 2.8, 4.1][Math.floor(r() * 4)];
        const dir = norm([Math.cos(a), Math.sin(a), (r() - 0.5) * 0.9]);
        const ts = tb + 0.95 + tg.order * 1.7 + r() * 0.12;
        const isGreen = tg.type === "stem" || tg.type === "leaf";
        const base = hex(fl.cfg.color);
        let color: V3;
        if (isGreen) color = mul(mix3(this.col.forest, this.col.emerald, clamp(0.5 + tg.jitter + (tg.v === 0 ? 0.5 : 0))), tg.type === "leaf" && Math.abs(tg.v) === 1 ? 2.1 : 1.35);
        else if (tg.type === "memory") color = mix3(this.col.warm, this.col.rose, 0.12);
        else if (tg.type === "center") color = mix3(hex("#e8a070"), this.col.rose, clamp(tg.u + tg.jitter * 0.5));
        else if (tg.type === "rim") color = mul(mix3(mul(base, 1.2), this.col.rose, 0.1 + 0.4 * fl.petals[tg.petal].lambda * tg.u), 0.4 + 0.6 * fl.petals[tg.petal].lambda + 0.15);
        else color = mul(mix3(this.col.burgundy, base, clamp(tg.u * 1.5 - 0.35 + tg.jitter * 0.35)), (0.42 + 0.5 * tg.u + tg.jitter * 0.3) * (0.55 + 0.5 * fl.petals[tg.petal].lambda));
        this.children.push({
          uid: uid++, parent, tg, mesh: this.lib.get(ch, "bold", tg.type === "memory" ? 0 : 1).mesh, tb, ts: Math.min(ts, 23.4), te: Math.min(ts + 2.0, 25.2),
          dir, radius: shell * (0.68 + r() * 0.62), swirl: (fi % 2 ? -1 : 1) * (0.5 + r() * 0.5), axis: norm([r() - 0.5, r() - 0.5, r() - 0.5]), spin: 3 + r() * 7,
          curl: [(r() - 0.5) * 0.8, (r() - 0.5) * 0.8, (r() - 0.3) * 1.2], color, original,
        });
      }
      const burst = this.burstPoint(fi);
      for (let i = 0; i < 150; i++) {
        const a = i * 2.39996, z = 1 - (2 * (i + 0.5)) / 150, q = Math.sqrt(1 - z * z);
        this.sparks.push({ tb: tb + r() * 0.06, c: burst, d: [Math.cos(a) * q, Math.sin(a) * q, z * 0.6], s: 2.2 + r() * 3.2 });
      }
    });
  }

  burstPoint(fi: number): V3 { const c = this.flowers[fi].cfg.center; return [c[0] * 1.45, c[1] + (fi % 2 ? 2.0 : 0.7), c[2]]; }

  private parentPath(p: Parent, tb: number, t: number): V3 {
    const dest = this.burstPoint(p.flower);
    const u = clamp((t - p.lift) / (tb - p.lift));
    const e = u * u * (3 - 2 * u);
    const c: V3 = [lerp(p.from[0], dest[0], 0.15), Math.max(p.from[1], 1) + 4.5, p.from[2] + 1.2];
    return [0, 1, 2].map((i) => (1 - e) * (1 - e) * p.from[i] + 2 * e * (1 - e) * c[i] + e * e * dest[i]) as V3;
  }

  private flight(c: Child, t: number): V3 {
    const tau = Math.max(0, t - c.tb);
    const o = this.burstPoint(c.parent.flower);
    const grow = 1 - Math.exp(-2.6 * tau);
    const ang = c.swirl * (1 - Math.exp(-1.1 * tau));
    const cs = Math.cos(ang), sn = Math.sin(ang);
    const R = c.radius * grow;
    return [o[0] + (c.dir[0] * cs - c.dir[1] * sn) * R, o[1] + (c.dir[0] * sn + c.dir[1] * cs) * R - 0.16 * tau * tau * Math.exp(-0.2 * tau), o[2] + c.dir[2] * R];
  }

  private sway(fi: number, t: number): V3 {
    const k = smooth(22.5, 25, t);
    return [Math.sin(t * 1.15 + fi * 1.9) * 0.065 * k, Math.sin(t * 1.7 + fi) * 0.035 * k, Math.sin(t * 0.9 + fi * 3) * 0.04 * k];
  }

  private text(out: Inst[], id: number, str: string, o: { x: number; y: number; z?: number; size: number; font?: FontKey; color: V3; em?: number; a?: number; align?: "l" | "c" | "r"; flags?: number; each?: (i: number, n: number, inst: Inst) => void }) {
    const lay = this.lib.layout(str, o.font ?? "semi");
    const w = lay.width * o.size;
    const x0 = o.x - (o.align === "c" ? w / 2 : o.align === "r" ? w : 0);
    lay.items.forEach((it, i) => {
      if (it.ch === " ") return;
      const g = this.lib.get(it.ch, o.font ?? "semi", 2);
      const inst: Inst = { id: id + i, mesh: g.mesh, flags: o.flags ?? SHARP | UNLIT | NOSHADOW, p: [x0 + (it.x + g.cx) * o.size, o.y + g.cy * o.size, o.z ?? 0.1], q: I, s: [o.size, o.size, o.size], c: o.color, a: o.a ?? 1, em: o.em ?? 1, ro: 0.5 };
      o.each?.(i, lay.items.length, inst);
      if (inst.a > 0.004) out.push(inst);
    });
  }

  private shape(out: Inst[], id: number, mesh: string, p: V3, c: V3, a: number, em: number, flags = NOSHADOW | NOREFLECT, s: V3 = [1, 1, 1], q: Q = I, ro = 0.3) {
    if (a > 0.004) out.push({ id, mesh: this.m[mesh], flags, p, q, s, c, a, em, ro });
  }

  private clockAt(t: number) {
    let cur = String(this.cfg.clock[0][1]), since = -10;
    for (const [at, label] of this.cfg.clock) if (t >= (at as number)) { cur = String(label); since = at as number; }
    return { cur, since };
  }

  cursorX(t: number) { let x = FIELD.x0; for (const c of this.story.cursor) { if (c.t > t) break; x = c.x; } return x; }

  private cursorLevel(t: number) {
    const c = this.cfg.cues;
    if (t < c.cursor) return 0;
    const lastKey = this.story.keys.reduce((m, k) => (k.t <= t && k.t > m ? k.t : m), -10);
    if (t >= c.stillness && t < c.midnight) return 1; // the heartbeat holds its breath
    if (t - lastKey < 0.28 && t < 17.0) return 1;
    const period = t > 16.8 ? 0.62 + 0.22 * Math.sin(t * 7.3) : 1.15;
    const ph = ((t - c.cursor) % period) / period;
    const beat = (a: number) => Math.exp(-Math.pow((ph - a) / 0.09, 2));
    return clamp(0.06 + beat(0.14) + 0.72 * beat(0.42));
  }

  private interface(out: Inst[], t: number) {
    const cfg = this.cfg, cue = cfg.cues, col = this.col;
    const reveal = smoother(cue.reveal, 3.5, t);
    const body = reveal * (1 - smoother(18.7, 20.1, t)); // the glass dissolves at midnight
    const lift = smoother(19.2, 21.6, t);
    const glass: V3 = [0.05, 0.028, 0.042];
    this.shape(out, 1, "panel", [0, 11.9, -0.28], glass, 0.42 * body, 0.05, GLASS | NOSHADOW | NOREFLECT, [1, 1, 1], I, 0.08);
    this.shape(out, 2, "panelEdge", [0, 11.9, -0.22], col.warm, 0.22 * body, 0.6, UNLIT | NOSHADOW);
    this.shape(out, 3, "field", [-0.52, FIELD.y, -0.14], [0.05, 0.028, 0.038], 0.86 * reveal * (1 - smoother(18.7, 19.8, t)), 0.2, GLASS | NOSHADOW | NOREFLECT);
    const tension = smooth(15.5, 17.8, t);
    const inputA = reveal * (1 - smoother(18.7, 19.8, t));
    this.shape(out, 4, "fieldEdge", [-0.52, FIELD.y, -0.08], mix3(col.warm, col.rose, tension), (0.34 + 0.2 * tension) * inputA, 0.8, UNLIT | NOSHADOW);
    // original send mark: a seed-shaped button with a rising chevron
    const press = Math.exp(-Math.pow((t - cue.send) / 0.09, 2));
    const ready = smooth(15.6, 16.2, t);
    const sp: V3 = [SEND[0], SEND[1], 0.05 - press * 0.2];
    this.shape(out, 5, "send", sp, mix3(col.burgundy, col.crimson, ready), inputA, 0.22 + 0.25 * ready + press * 1.5, NOSHADOW, [1 - press * 0.12, 1 - press * 0.12, 1]);
    const pulse = t > 16.8 && t < cue.send ? (t * 1.3) % 1 : 0;
    this.shape(out, 6, "sendEdge", sp, col.rose, inputA * (pulse ? 0.55 * (1 - pulse) : 0.2), 1, UNLIT | NOSHADOW, [1 + pulse * 0.35, 1 + pulse * 0.35, 1]);
    for (const k of [-1, 1]) this.shape(out, 7 + (k + 1) / 2, "bar", [sp[0] + k * 0.13, sp[1] + 0.07, sp[2] + 0.17], col.warm, inputA, 0.9, SHARP | UNLIT | NOSHADOW, [1, 0.85, 1], qAxis([0, 0, 1], k * 0.72));
    this.shape(out, 10, "bar", [sp[0], sp[1] - 0.1, sp[2] + 0.17], col.warm, inputA, 0.9, SHARP | UNLIT | NOSHADOW, [0.75, 0.85, 1]);

    // header
    const hy = (y0: number, y1: number) => lerp(y0, y1, lift);
    const name = cfg.recipient.name;
    const av = 1 - lift;
    this.shape(out, 11, "avatar", [-3.35, 16.15, -0.1], col.burgundy, 0.95 * reveal * av, 0.5, NOSHADOW);
    this.text(out, 20, name.slice(0, 1), { x: -3.35, y: 15.93, size: 0.7, color: col.warm, a: reveal * av, align: "c" });
    const nameW = this.lib.layout(name, "semi").width * 0.82;
    this.text(out, 40, name, { x: lerp(-2.55, -nameW / 2, lift), y: hy(16.25, 17.5), size: 0.82, color: col.warm, a: reveal });
    const online = t >= cue.online, typing = t >= cue.typing;
    const status = typing ? cfg.recipient.typing : online ? cfg.recipient.online : cfg.recipient.offline;
    const since = typing ? cue.typing : online ? cue.online : 0;
    const sw = this.lib.layout(status, "ui").width * 0.38;
    const sx = lerp(-2.25, -sw / 2 + 0.13, lift), sy = hy(15.74, 16.92);
    const sfade = reveal * smooth(since, since + 0.3, t);
    this.text(out, 60, status, { x: sx, y: sy, size: 0.38, font: "ui", color: online ? mix3(col.warm, col.emerald, 0.35) : [0.23, 0.2, 0.22], a: sfade });
    this.shape(out, 12, "sphere", [sx - 0.24, sy + 0.13, 0.1], online ? [0.07, 0.75, 0.33] : [0.14, 0.12, 0.13], reveal, online ? 1.4 : 1, SHARP | UNLIT | NOSHADOW, [0.075, 0.075, 0.03]);
    const { cur, since: cs } = this.clockAt(t);
    const midnight = cur === "00:00";
    const pop = midnight ? Math.exp(-Math.max(0, t - cs) * 3) : 0;
    this.text(out, 80, cur, { x: lerp(3.7, 0, smoother(20.4, 22.0, t)), y: lerp(16.02, 18.27, smoother(20.4, 22.0, t)), size: lerp(0.62, 0.36, lift) * (1 + pop * 0.25), font: "ui", align: lift > 0.5 ? "c" : "r", color: midnight ? mix3(col.warm, col.rose, 0.3) : col.warm, a: reveal * lerp(0.9, 0.6, lift) * smooth(cs, cs + 0.12, Math.max(t, 0.12)) * (1 - smooth(19.6, 20.4, t) + smooth(22.0, 22.8, t)), em: 0.9 + pop * 1.5 });
    this.shape(out, 13, "rule", [0, 15.3, -0.1], col.warm, 0.16 * body, 1, UNLIT | NOSHADOW);

    // what is being written right now
    const size = cfg.glyph.uiSize;
    this.story.typed.forEach((c, i) => {
      if (c.ch === " " || t < c.t0 || t >= c.t1 || c.msg === cfg.messages.length) return;
      const g = this.lib.get(c.ch, "semi", 0);
      const pop = 1 + 0.14 * Math.exp(-(t - c.t0) * 22);
      out.push({ id: 300 + (c.body >= 0 ? 0 : 500) + i, mesh: g.mesh, flags: SHARP | NOSHADOW, p: [c.x + g.cx * size, FIELD.baseline + g.cy * size, FIELD.z], q: I, s: [size * pop, size * pop, size], c: col.warm, a: 1, em: 0.72, ro: 0.3 });
    });
    // the final message (present from typing through the sent bubble)
    this.story.finalChars.forEach((f, i) => {
      if (f.ch === " ") return;
      const fmi = cfg.messages.length;
      const versions = this.story.typed.filter((c) => c.msg === fmi && c.x === f.x);
      if (!versions.some((c) => t >= c.t0 && t < c.t1)) return;
      const g = this.lib.get(f.ch, "semi", 0), pos = this.finalGlyph(i, t);
      out.push({ id: 900 + i, mesh: g.mesh, flags: SHARP | NOSHADOW, p: pos.p, q: I, s: [pos.s, pos.s, pos.s], c: col.warm, a: 1, em: 0.78 + 0.5 * press, ro: 0.3 });
    });
    const sent = smoother(cue.send + 0.25, cue.send + 0.85, t);
    const bp = this.bubblePos(t);
    this.shape(out, 14, "bubble", [bp[0], bp[1], bp[2] - 0.15], col.crimson, 0.58 * sent, 0.2, GLASS | NOSHADOW | NOREFLECT, [lerp(0.4, 1, sent), lerp(0.4, 1, sent), 1]);

    // cursor heartbeat
    if (t < cue.send) {
      const lv = this.cursorLevel(t);
      this.shape(out, 15, "cursor", [this.cursorX(t) + 0.08, FIELD.y, FIELD.z + 0.05], mix3(col.rose, col.warm, 0.35), lv, 2.2, SHARP | UNLIT | NOSHADOW);
    }

    // the answer that never arrives
    const dots = smoother(cue.typing, cue.typing + 0.45, t);
    const dy = 14.35, dx = -2.35;
    this.shape(out, 16, "dotsBubble", [dx, dy, 0.05], [0.12, 0.07, 0.09], 0.85 * dots, 0.4, GLASS | NOSHADOW | NOREFLECT, [lerp(0.6, 1, dots), lerp(0.6, 1, dots), 1]);
    const bridge = smoother(29.15, 29.55, t);
    for (let i = 0; i < 3; i++) {
      const ph = (t - cue.typing) * 1.15 - i * 0.16;
      const w = Math.pow(Math.max(0, Math.sin((ph % 1) * Math.PI * 1.6)), 2) * (ph % 1 < 0.62 ? 1 : 0);
      const third = i === 2 ? bridge : 0;
      // loop bridge: the last dot stands up and becomes the opening cursor
      const blink = third ? lerp(1, clamp(0.15 + Math.exp(-Math.pow((t - 29.75) / 0.14, 2))), third) : 1;
      this.shape(out, 17 + i, "sphere", [dx + (i - 1) * 0.42, dy + w * 0.13 * (1 - third), 0.25], mix3(col.warm, col.rose, 0.25), dots * blink * (third ? 1 : 0.55 + 0.45 * w), third ? 2 : 0.8 + w * 0.6, SHARP | UNLIT | NOSHADOW,
        [lerp(0.105 + w * 0.02, 0.028, third), lerp(0.105 + w * 0.02, 0.34, third), 0.06]);
    }
  }

  private glyphs(out: Inst[], lines: Line[], t: number) {
    const cfg = this.cfg, cue = cfg.cues, col = this.col;
    // 1. physical memories
    const parentOf = new Map(this.parents.filter((p) => p.body).map((p) => [p.body!.id, p]));
    for (const b of this.story.bodies) {
      if (b.kind === "deleted" && t < b.spawn) continue;
      if (b.kind === "signature") { this.signatureGlyph(out, b, t); continue; }
      const p = parentOf.get(b.id)!;
      if (t >= p.lift) continue;
      const pose = this.body(b.id, Math.min(t, cue.midnight));
      const em = emotionOf(cfg, b.emotion);
      const g = this.lib.get(b.ch, b.kind === "deleted" ? "semi" : "bold", 0);
      let size = cfg.glyph.pileSize * (b.kind === "sediment" ? 0.86 : 1);
      let color = this.pileColor(b), emis = b.kind === "sediment" ? 0.05 : em.emissive, pos = pose.p;
      if (b.kind === "deleted") {
        const age = t - b.spawn;
        const k = smooth(0, 0.28, age);
        size = lerp(cfg.glyph.uiSize, size, k);
        pos = add(pose.p, [0, 0, -0.25 * (1 - smooth(0, 0.2, age))]);
        color = mix3(col.warm, color, smooth(0.05, 1.4, age));
        emis = lerp(0.6, emis, smooth(0, 0.8, age));
      }
      out.push({ id: p.uid, mesh: g.mesh, flags: 0, p: pos, q: pose.q, s: [size, size, size], c: color, a: 1, em: emis, ro: em.roughness });
    }
    // 2. originals climbing toward their burst
    for (const p of this.parents) {
      if (t < p.lift) continue;
      const tb = cue.bursts[p.flower % cue.bursts.length];
      if (t >= tb) continue;
      const pos = this.parentPath(p, tb, t);
      const u = clamp((t - p.lift) / (tb - p.lift));
      const q = qMul(qAxis([0.3, 1, 0.2], u * u * 7), p.q0);
      const size = lerp(p.size0, 0.5, u);
      const mesh = this.lib.get(p.ch, p.body?.kind === "sediment" ? "bold" : "semi", 0).mesh;
      out.push({ id: p.uid, mesh, flags: 0, p: pos, q, s: [size, size, size], c: mix3(p.color0, col.rose, u * 0.7), a: p.echo ? smooth(p.lift, p.lift + 0.15, t) : 1, em: 0.15 + u * 0.9, ro: 0.25 });
      const prev = this.parentPath(p, tb, Math.max(p.lift, t - 0.11));
      lines.push({ a: prev, b: pos, c: mul(col.rose, 0.55 * u), w: 0.022 });
    }
    // 3. fragmentation, fireworks, botany
    const blooms = this.flowers.map((f, i) => smoother(f.cfg.bloom[0], f.cfg.bloom[1], t) * (1 + Math.sin(t * 2.1 + i) * 0.012 * smooth(25, 26, t)));
    const sways = this.flowers.map((_, i) => this.sway(i, t));
    let k = 0;
    for (const c of this.children) {
      k++;
      if (t < c.tb) continue;
      const lod = this.stride > 1 && !c.original && tg0(c) ? this.stride : 1;
      if (k % lod) continue;
      const tau = t - c.tb, fi = c.parent.flower, tg = c.tg;
      const w = smoother(c.ts, c.te, t);
      let pos = w < 1 ? this.flight(c, t) : ([0, 0, 0] as V3);
      let q: Q = I;
      const born = smooth(0, 0.16, tau);
      const burstSize = lerp(0.5, 0.34, smooth(0, 0.7, tau));
      let size = (c.original ? lerp(0.5, burstSize + 0.06, born) : burstSize * born);
      if (w > 0) {
        const pose = targetPose(this.flowers[fi], tg, blooms[fi], t, sways[fi]);
        const x = norm(cross(pose.up, pose.n)), z = pose.n, y = cross(z, x);
        let qt = qBasis(x, y, z);
        if (tg.type !== "memory") qt = qMul(qt, qAxis([0, 0, 1], tg.jitter * (tg.type === "petal" ? 1.5 : 0.35)));
        const arc = Math.sin(Math.PI * w);
        pos = w < 1 ? add(mix3(pos, pose.p, w), mul(c.curl, arc)) : pose.p;
        const spinQ = qMul(qAxis(c.axis, c.spin * (1 - Math.exp(-tau))), c.parent.q0);
        q = w < 1 ? slerp(spinQ, qt, w) : qt;
        size = lerp(size, tg.size, w);
      } else q = qMul(qAxis(c.axis, c.spin * (1 - Math.exp(-tau))), c.parent.q0);
      const ignite = Math.exp(-tau * 1.6) * born;
      const hot: V3 = k % 4 === 0 ? [1.0, 0.38, 0.14] : k % 4 === 1 ? [0.95, 0.55, 0.42] : [0.9, 0.04, 0.1];
      const flying = mix3(c.color, hot, ignite);
      const color = mix3(flying, c.color, w);
      const green = tg.type === "stem" || tg.type === "leaf";
      const calm = tg.type === "memory" ? 0.62 : tg.type === "rim" ? 0.07 : tg.type === "center" ? 0.18 : green ? 0.08 : 0.02;
      const emis = lerp(0.15 + ignite * 1.15, calm, w);
      const flags = (green ? 0 : PETAL) | (tg.type === "memory" && w > 0.97 ? SHARP : 0);
      out.push({ id: c.uid, mesh: c.mesh, flags, p: pos, q, s: [size * (tg.type === "petal" ? lerp(1, 1.18, w) : 1) * Math.sqrt(lod), size * Math.sqrt(lod), size * 0.6], c: color, a: 1, em: emis, ro: tg.type === "memory" ? 0.3 : 0.45 });
      if (tau < 1.7 && w < 0.35 && k % 3 === 0) {
        const prev = this.flight(c, Math.max(c.tb, t - 0.1));
        lines.push({ a: prev, b: pos, c: mul(hot, 0.5 * Math.exp(-tau * 1.5) * (1 - w * 2.8)), w: 0.014 });
      }
    }
    for (const s of this.sparks) {
      const tau = t - s.tb;
      if (tau < 0 || tau > 1.3) continue;
      const at = (x: number): V3 => add(add(s.c, mul(s.d, s.s * (1 - Math.exp(-3 * x)) * 1.25)), [0, -0.6 * x * x, 0]);
      lines.push({ a: at(Math.max(0, tau - 0.07)), b: at(tau), c: mul([1.0, 0.36, 0.2], 1.5 * Math.pow(1 - tau / 1.3, 2)), w: 0.01 });
    }
  }

  private signatureGlyph(out: Inst[], b: Body, t: number) {
    const cfg = this.cfg, cue = cfg.cues;
    const chars = Array.from(cfg.signature);
    const size = 0.86;
    const lay = this.lib.layout(cfg.signature, "semi", 0.025);
    const i = b.index - cfg.physics.sediment;
    const g = this.lib.get(chars[i], "bold", 0);
    const pose = this.body(b.id, Math.min(t, cue.midnight));
    const u = smoother(cue.signature - 1.0 + i * 0.06, cue.signature + 0.3 + i * 0.06, t);
    const dest: V3 = [-(lay.width * size) / 2 + (lay.items[i].x + g.cx) * size, 0.95 + g.cy * size, 3.2];
    const p = mix3(pose.p, dest, u);
    p[1] += Math.sin(Math.PI * u) * 0.7;
    const sweep = Math.exp(-Math.pow((t - cue.signature - 0.55 - i * 0.07) / 0.14, 2));
    const color = mix3(mix3(this.pileColor(b), this.col.warm, u), this.col.rose, sweep * 0.8);
    const s = lerp(cfg.glyph.pileSize, size, u);
    out.push({ id: 1000 + b.id, mesh: g.mesh, flags: u > 0.98 ? SHARP | NOSHADOW : 0, p, q: slerp(pose.q, I, u), s: [s, s, s], c: color, a: 1, em: lerp(0.05, 0.46, u) + sweep * 0.5, ro: 0.22 });
  }

  private closing(out: Inst[], t: number) {
    const cue = this.cfg.cues;
    [[cue.closing1, 3.85], [cue.closing2, 2.7]].forEach(([at, y], li) => {
      const str = this.cfg.closing[li];
      const natural = this.lib.layout(str, "semi").width;
      const size = Math.min(0.8, 8.5 / natural);
      this.text(out, 2500 + li * 100, str, {
        x: 0, y, z: 3.0, size, color: li ? mix3(this.col.warm, this.col.rose, 0.22) : this.col.warm, align: "c", em: 0.92,
        each: (i, n, inst) => { const u = smooth(at + (i / n) * 0.45, at + (i / n) * 0.45 + 0.4, t); inst.a = u; inst.p[1] -= (1 - u) * 0.14; },
      });
    });
  }

  private droplets(out: Inst[], t: number) {
    const cue = this.cfg.cues;
    const warp = Math.min(t, cue.stillness + 0.22);
    this.drops.forEach((d, i) => {
      if (t < d.t) return;
      const tau = Math.max(0, warp - d.t);
      let y = d.p[1] - 3.6 * tau * tau;
      const landed = y <= d.r * 0.35;
      if (landed) y = d.r * 0.35;
      const rise = Math.max(0, t - cue.send - d.p[0] * 0.02 - 0.3);
      const a = 0.85 * (1 - smooth(0.4, 1.3, rise));
      const stretch = landed ? 0.35 : 1 + Math.min(1.2, tau * 2.2) * (1 - smooth(cue.stillness, cue.stillness + 0.4, t));
      this.shape(out, 4000 + i, "sphere", [d.p[0], y + rise * rise * 4, d.p[2]], mix3(this.col.crimson, this.col.warm, 0.12), a, 0.12, 0, [d.r * (landed ? 2.1 : 1), d.r * stretch, d.r * (landed ? 2.1 : 1)], I, 0.04);
    });
  }

  evaluate(t: number): Frame {
    const out: Inst[] = [], lines: Line[] = [];
    this.interface(out, t);
    this.glyphs(out, lines, t);
    this.droplets(out, t);
    this.closing(out, t);
    // shockwave from the send button
    const tau = t - this.cfg.cues.send;
    if (tau > 0 && tau < 1.1) for (let ring = 0; ring < 2; ring++) {
      const R = Math.max(0, tau - ring * 0.1) * 13, I0 = Math.pow(1 - tau / 1.1, 2) * (ring ? 0.35 : 1);
      for (let i = 0; i < 90; i++) {
        const a = (i / 90) * 6.2832, b = ((i + 1) / 90) * 6.2832;
        lines.push({ a: [SEND[0] + Math.cos(a) * R, SEND[1] + Math.sin(a) * R, 0.4], b: [SEND[0] + Math.cos(b) * R, SEND[1] + Math.sin(b) * R, 0.4], c: mul(this.col.rose, I0 * 1.3), w: 0.035 });
      }
    }
    // one purposeful practical light: cursor -> send button -> midnight core
    const toSend = smoother(15.6, 17.6, t), toSky = smoother(18.4, 20, t);
    let glow: V3 = mix3([this.cursorX(t), FIELD.y, 1.0], [SEND[0], SEND[1], 1.2], toSend);
    glow = mix3(glow, [0, 10.5, 3.0], toSky);
    const press = Math.exp(-Math.pow((t - this.cfg.cues.send - 0.08) / 0.22, 2));
    const glowI = lerp(t < 16 ? 0.35 + 0.7 * this.cursorLevel(t) : 1.1, 2.2, toSky) + press * 7 - 1.25 * smooth(21, 23.5, t);
    const cam = cameraAt(t);
    cam.fov *= this.cfg.camera.fov / 38;
    return { t, cam, light: lightAt(t), glow, glowI, inst: out, lines };
  }
}
export { qRot, toWorldDir, dot };
