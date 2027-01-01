import fs from "node:fs";
import { loadFonts } from "../typography/glyphs";
import type { Config } from "../core/config";

const ab = (p: string) => { const b = fs.readFileSync(p); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer; };
const merge = (a: any, b: any): any => {
  if (!b || typeof b !== "object" || Array.isArray(b)) return b;
  const out = { ...a };
  for (const k of Object.keys(b)) out[k] = merge(a?.[k], b[k]);
  return out;
};
export function loadNode(configPath?: string) {
  let cfg = JSON.parse(fs.readFileSync("config/default.json", "utf8")) as Config;
  if (configPath && !configPath.endsWith("default.json")) cfg = merge(cfg, JSON.parse(fs.readFileSync(configPath, "utf8")));
  const fonts = loadFonts({
    bold: ab("assets/fonts/display-bold.ttf"),
    semi: ab("assets/fonts/display-semi.ttf"),
    ui: ab("assets/fonts/ui-light.ttf"),
  });
  return { cfg, fonts };
}
