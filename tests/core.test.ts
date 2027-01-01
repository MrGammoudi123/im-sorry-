import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { loadNode } from "../src/rendering/node-load";
import { GlyphLibrary } from "../src/typography/glyphs";
import { Film } from "../src/choreography/film";

const { cfg, fonts } = loadNode();
const bake = JSON.parse(fs.readFileSync("src/physics/cache/bake.json", "utf8"));
const film = new Film(cfg, fonts, bake);

test("glyph triangulation covers exactly the outline area (no filled counters, no folds)", () => {
  const lib = new GlyphLibrary(fonts, cfg.glyph.extrude, cfg.glyph.bevel);
  const chars = new Set(Array.from([...cfg.messages.map((m) => m.text), ...cfg.closing, cfg.signature, cfg.final.text, "Nour offline typing 23:57 00:00"].join("")));
  for (const font of ["bold", "semi"] as const) for (const ch of chars) {
    if (ch === " ") continue;
    const path = fonts[font].charToGlyph(ch).getPath(0, 0, 100);
    // reference area via fine scanline-free shoelace (overlap-free fonts: counters wind opposite)
    let ref = 0, x = 0, y = 0, sx = 0, sy = 0;
    const seg = (nx: number, ny: number) => { ref += (x * ny - nx * y) / 2; x = nx; y = ny; };
    for (const c of path.commands) {
      if (c.type === "M") { x = sx = c.x; y = sy = c.y; }
      else if (c.type === "L") seg(c.x, c.y);
      else if (c.type === "Q") { const ax = x, ay = y; for (let i = 1; i <= 24; i++) { const t = i / 24, u = 1 - t; seg(u * u * ax + 2 * u * t * c.x1 + t * t * c.x, u * u * ay + 2 * u * t * c.y1 + t * t * c.y); } }
      else if (c.type === "Z") seg(sx, sy);
    }
    const m = lib.meshes[lib.get(ch, font, 2).mesh];
    let a = 0;
    for (let i = 0; i < m.idx.length; i += 3) {
      const [p, q, r] = [m.idx[i], m.idx[i + 1], m.idx[i + 2]].map((v) => [m.pos[v * 3], m.pos[v * 3 + 1], m.pos[v * 3 + 2]]);
      if (p[2] > 0 && q[2] > 0 && r[2] > 0) a += ((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])) / 2;
    }
    const ratio = a / (Math.abs(ref) / 1e4);
    assert.ok(ratio > 0.96 && ratio < 1.04, `${font} '${ch}' area ratio ${ratio.toFixed(3)}`);
  }
});

test("every deleted visible character becomes exactly one physical body at its interface position", () => {
  const deleted = film.story.bodies.filter((b) => b.kind === "deleted");
  const typed = film.story.typed.filter((t) => t.t1 < 1e9 && t.ch !== " ");
  assert.equal(deleted.length, typed.length);
  for (const t of typed) assert.equal(film.story.bodies[t.body].ch, t.ch);
  for (const b of deleted) assert.ok(bake.keys[b.id].length >= 8, "baked");
});

test("five flowers, all fireworks glyphs derive from message letters, stems are green", () => {
  assert.equal(film.flowers.length, 5);
  const letters = new Set(Array.from([...cfg.messages.map((m) => m.text), cfg.final.text, ...(cfg.messages.map((m) => m.typo?.wrong ?? ""))].join("")));
  for (const c of film.children) assert.ok(letters.has(c.parent.ch), c.parent.ch);
  for (const c of film.children.filter((c) => c.tg.type === "stem")) assert.ok(c.color[1] > c.color[0] * 2);
});

test("no teleporting: every flying glyph moves continuously from burst to bloom", () => {
  let prev = new Map<number, number[]>(), worst = 0;
  for (let f = Math.round(20.3 * 60); f <= 26 * 60; f++) {
    const cur = new Map<number, number[]>();
    for (const i of film.evaluate(f / 60).inst) if (i.id >= 100000) {
      const p = prev.get(i.id);
      if (p) worst = Math.max(worst, Math.hypot(i.p[0] - p[0], i.p[1] - p[1], i.p[2] - p[2]));
      cur.set(i.id, i.p);
    }
    prev = cur;
  }
  assert.ok(worst < 0.4, `largest step per 1/60 s: ${worst}`);
});

test("midnight, status sequence, exact closing text", () => {
  const clock = (t: number) => cfg.clock.filter(([at]) => t >= (at as number)).pop()![1];
  assert.equal(clock(17.999), "23:59");
  assert.equal(clock(18), "00:00");
  assert.deepEqual(cfg.closing, ["Some words never disappear.", "Who would you send yours to?"]);
  assert.equal(cfg.signature, "MrGammoudi");
  assert.ok(cfg.cues.online < cfg.cues.typing);
});

test("choreography is deterministic", () => {
  const other = new Film(cfg, fonts, bake);
  for (const t of [9, 19.6, 24.3]) assert.deepEqual(other.evaluate(t).inst.map((i) => i.p), film.evaluate(t).inst.map((i) => i.p));
});
