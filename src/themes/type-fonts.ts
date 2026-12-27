/** The font files of the typefaces that type details ask for. */
import { fontsource, type FontFile } from "./theme.js";
import { TYPE_FACES, typeFonts, type TypeSpecs } from "./type-spec.js";

const NO_LIGHT_ITALIC = [400, 600, 700];
export function typeFontFiles(all: Iterable<TypeSpecs | undefined>): FontFile[] {
  return typeFonts(all).flatMap((id) => {
    const f = TYPE_FACES[id];
    return f.weights.flatMap((w) => [fontsource(f.pkg, f.family, w, "normal"), ...(f.italic && NO_LIGHT_ITALIC.includes(w) ? [fontsource(f.pkg, f.family, w, "italic")] : [])]);
  });
}
/** Those of `add` that are not in `have` yet. */
export const missing = (have: FontFile[], add: FontFile[]): FontFile[] => add.filter((f, i) => ![...have, ...add.slice(0, i)].some((x) => x.family === f.family && x.weight === f.weight && x.style === f.style));
