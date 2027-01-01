/** Browser-side assembly of the production film (lazy: only when the live view is opened). */
import bold from "../../assets/fonts/display-bold.ttf?inline";
import semi from "../../assets/fonts/display-semi.ttf?inline";
import ui from "../../assets/fonts/ui-light.ttf?inline";
import bake from "../physics/cache/bake.json";
import cfg from "../../config/default.json";
import { loadFonts } from "../typography/glyphs";
import { Film } from "../choreography/film";
import type { Config } from "../core/config";

const decode = (dataUrl: string) => Uint8Array.from(atob(dataUrl.slice(dataUrl.indexOf(",") + 1)), (c) => c.charCodeAt(0)).buffer;

export function createFilm() {
  const fonts = loadFonts({ bold: decode(bold), semi: decode(semi), ui: decode(ui) });
  return new Film(structuredClone(cfg) as unknown as Config, fonts, bake);
}
