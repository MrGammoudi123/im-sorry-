/** Deterministic typing performance: keystrokes, hesitations, corrections, and the fate of every deleted glyph. */
import { rng } from "../core/math";
import type { GlyphLibrary } from "../typography/glyphs";
import type { Config } from "../core/config";

export const FIELD = { x0: -3.55, y: 7.95, baseline: 7.74, z: 0.12 };

export interface Typed { ch: string; x: number; t0: number; t1: number; /** deleted glyph record, if this keystroke ends by deletion */ body: number; msg: number; }
export interface Body {
  id: number; ch: string; msg: number; index: number; emotion: string; flower: number; spawn: number;
  /** interface pose at detach (glyph centre) */ x: number; y: number; z: number;
  kind: "deleted" | "sediment" | "signature";
}
export interface Story { typed: Typed[]; bodies: Body[]; finalChars: Typed[]; cursor: { t: number; x: number }[]; keys: { t: number; kind: string; ch: string }[]; }

export function buildStory(cfg: Config, lib: GlyphLibrary): Story {
  const r = rng(cfg.seed + 11);
  const typed: Typed[] = [], bodies: Body[] = [], finalChars: Typed[] = [], keys: Story["keys"] = [];
  const cursor: { t: number; x: number }[] = [{ t: 0, x: FIELD.x0 }];
  const size = cfg.glyph.uiSize;
  const penX = (text: string) => FIELD.x0 + lib.layout(text, "semi").width * size;
  const mark = (t: number, text: string) => cursor.push({ t, x: penX(text) });

  /** distribute keystrokes in [a,b] with human irregularity */
  const schedule = (chars: string[], a: number, b: number, pauseAt: number) => {
    const w = chars.map((c, i) => 0.55 + r() * 0.9 + (chars[i - 1] === " " ? 0.5 : 0) + (i === pauseAt ? 3.2 : 0) + (".?".includes(c) ? 0.9 : 0));
    const sum = w.reduce((s, x) => s + x, 0);
    let acc = 0;
    return w.map((x) => { acc += x; return a + ((b - a) * acc) / sum; });
  };

  const detach = (t: Typed, msg: number, index: number, emotion: string, flower: number) => {
    if (t.ch === " ") return;
    const g = lib.get(t.ch, "semi", 0);
    t.body = bodies.length;
    bodies.push({ id: bodies.length, ch: t.ch, msg, index, emotion, flower, spawn: t.t1, kind: "deleted",
      x: t.x + g.cx * size, y: FIELD.baseline + g.cy * size, z: FIELD.z });
  };

  cfg.messages.forEach((m, mi) => {
    const text = cfg.cleanLanguage && m.cleanText ? m.cleanText : m.text;
    const chars = Array.from(text);
    const lay = lib.layout(text, "semi").items;
    const pauseAt = m.pauseBefore ? text.indexOf(m.pauseBefore) : -1;
    // keystroke plan, optionally with a typo that is corrected
    const plan: { ch: string; i: number; erase?: boolean; typo?: boolean }[] = [];
    chars.forEach((ch, i) => {
      if (m.typo && i === m.typo.at) {
        Array.from(m.typo.wrong).reverse().forEach((w, k) => plan.push({ ch: w, i: i + k, typo: true }));
        for (let k = m.typo.wrong.length - 1; k >= 0; k--) plan.push({ ch: "", i: i + k, erase: true });
      }
      plan.push({ ch, i });
    });
    const times = schedule(plan.map((p) => p.ch || "x"), m.start, m.typed, pauseAt >= 0 ? plan.findIndex((p) => p.i === pauseAt) : -1);
    const live: Typed[] = [];
    plan.forEach((p, k) => {
      const t = times[k];
      if (p.erase) {
        const gone = live.pop()!;
        gone.t1 = t; detach(gone, mi, p.i, m.emotion, m.flower);
        keys.push({ t, kind: "correct", ch: gone.ch });
      } else {
        const prefix = live.map((l) => l.ch).join("");
        const x = p.typo ? penX(prefix) : FIELD.x0 + lay[p.i].x * size;
        const item: Typed = { ch: p.ch, x, t0: t, t1: 1e9, body: -1, msg: mi };
        live.push(item); typed.push(item);
        keys.push({ t, kind: "type", ch: p.ch });
      }
      mark(t, live.map((l) => l.ch).join(""));
    });
    // backspace: starts slowly, then accelerates
    const n = live.length;
    for (let k = 0; k < n; k++) {
      const u = n > 1 ? k / (n - 1) : 0;
      const t = m.del + (m.end - m.del) * Math.pow(u, 0.75) + (r() - 0.5) * 0.015;
      const gone = live.pop()!;
      gone.t1 = t; detach(gone, mi, n - 1 - k, m.emotion, m.flower);
      keys.push({ t, kind: "delete", ch: gone.ch });
      mark(t, live.map((l) => l.ch).join(""));
    }
  });

  // final message, with one last moment of doubt
  const f = cfg.final, fc = Array.from(f.text), lay = lib.layout(f.text, "semi").items;
  const times = schedule(fc, f.start, f.typed, f.text.indexOf(f.pauseBefore ?? "\u0000"));
  const live: Typed[] = fc.map((ch, i) => ({ ch, x: FIELD.x0 + lay[i].x * size, t0: times[i], t1: 1e9, body: -1, msg: cfg.messages.length }));
  live.forEach((l, i) => { typed.push(l); mark(l.t0, f.text.slice(0, i + 1)); keys.push({ t: l.t0, kind: "type", ch: l.ch }); });
  for (let k = 0; k < f.almostDelete; k++) {
    const i = fc.length - 1 - k, t = f.deleteAt + k * 0.13;
    live[i].t1 = t; detach(live[i], cfg.messages.length, i, f.emotion, f.flower);
    mark(t, f.text.slice(0, i)); keys.push({ t, kind: "delete", ch: fc[i] });
  }
  for (let k = f.almostDelete - 1; k >= 0; k--) {
    const i = fc.length - 1 - k, t = f.retypeAt + (f.almostDelete - 1 - k) * 0.17;
    const item = { ...live[i], t0: t, t1: 1e9, body: -1 };
    typed.push(item); live[i] = item; mark(t, f.text.slice(0, i + 1)); keys.push({ t, kind: "type", ch: fc[i] });
  }
  finalChars.push(...live);

  // Sediment: letters left over from other nights (drawn from the same messages), plus the hidden signature.
  const pool = cfg.messages.flatMap((m, mi) => Array.from(cfg.cleanLanguage && m.cleanText ? m.cleanText : m.text).filter((c) => c !== " ").map((ch) => ({ ch, mi, emotion: m.emotion, flower: m.flower })));
  const add = (ch: string, msg: number, emotion: string, flower: number, kind: Body["kind"], k: number) =>
    bodies.push({ id: bodies.length, ch, msg, index: k, emotion, flower, spawn: -6 + (k % 60) * 0.04, kind,
      x: (r() - 0.5) * 7.4, y: 1 + (k % 7) * 0.55 + r() * 0.3, z: -0.6 + r() * 2.4 });
  for (let k = 0; k < cfg.physics.sediment; k++) {
    const p = pool[Math.floor(r() * pool.length)];
    add(p.ch, p.mi, p.emotion, k % cfg.flowers.length, "sediment", k);
  }
  Array.from(cfg.signature).forEach((ch, k) => { if (ch !== " ") add(ch, -1, "hope", 4, "signature", cfg.physics.sediment + k); });

  cursor.sort((a, b) => a.t - b.t);
  return { typed, bodies, finalChars, cursor, keys };
}
