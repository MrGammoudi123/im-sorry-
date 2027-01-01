/** Frame-accurate synchronisation markers (JSON + CSV) derived from the same story the film is rendered from. */
import fs from "node:fs";
import { loadNode } from "../rendering/node-load";
import { buildStory } from "../choreography/story";
import { GlyphLibrary } from "../typography/glyphs";

const { cfg, fonts } = loadNode(process.argv[2]);
const story = buildStory(cfg, new GlyphLibrary(fonts, cfg.glyph.extrude, cfg.glyph.bevel));
const c = cfg.cues;
const ev: { t: number; id: string; note: string }[] = [
  { t: c.cursor, id: "first_cursor", note: "first cursor appearance" },
  { t: Math.min(...story.keys.filter((k) => k.kind !== "type").map((k) => k.t)), id: "first_deletion", note: "first character detaches" },
  ...cfg.messages.map((m, i) => ({ t: m.start, id: `message_${i + 1}`, note: m.emotion })),
  { t: cfg.final.start, id: "final_message", note: cfg.final.emotion },
  { t: cfg.final.typed, id: "final_hesitation", note: "send button approach" },
  { t: c.stillness, id: "stillness", note: "gravity approaches zero" },
  { t: c.midnight, id: "midnight", note: "clock 00:00" },
  { t: c.send, id: "send_shockwave", note: "send and shockwave" },
  ...c.bursts.map((t, i) => ({ t, id: `burst_${i + 1}`, note: cfg.flowers[i].emotion })),
  { t: c.formation, id: "flower_formation", note: "letters leave firework paths" },
  { t: c.bloom, id: "final_bloom", note: "five flowers complete" },
  { t: c.online, id: "online", note: "recipient online" },
  { t: c.typing, id: "typing_dots", note: "recipient typing" },
  { t: c.closing1, id: "closing_line_1", note: cfg.closing[0] },
  { t: c.closing2, id: "closing_line_2", note: cfg.closing[1] },
  { t: c.signature, id: "signature", note: cfg.signature },
].sort((a, b) => a.t - b.t);
const fps = cfg.render.fps;
const row = (e: (typeof ev)[number]) => ({ id: e.id, seconds: +e.t.toFixed(4), frame30: Math.ceil(e.t * fps - 1e-6), frame60: Math.ceil(e.t * 60 - 1e-6), note: e.note });
const events = ev.map(row);
const keystrokes = story.keys.map((k) => ({ seconds: +k.t.toFixed(4), frame30: Math.ceil(k.t * fps - 1e-6), kind: k.kind, char: k.ch }));
fs.mkdirSync("exports", { recursive: true });
fs.writeFileSync("exports/sync_markers.json", JSON.stringify({ fps, duration: cfg.duration, audioOffset: cfg.audio.offset, events, keystrokes }, null, 2));
const q = (s: unknown) => `"${String(s).replace(/"/g, '""')}"`;
fs.writeFileSync("exports/sync_markers.csv", ["id,seconds,frame30,frame60,note", ...events.map((e) => [e.id, e.seconds, e.frame30, e.frame60, q(e.note)].join(",")), ...keystrokes.map((k, i) => [`key_${i}_${k.kind}`, k.seconds, k.frame30, Math.ceil(k.seconds * 60), q(k.char)].join(","))].join("\n") + "\n");
console.log(`${events.length} cues, ${keystrokes.length} keystrokes`);
