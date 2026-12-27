/** Names for new styles of the user's own: what the style is for, and the next free number; or the template it was made from. */
import { asterisk } from "../../src/util/asterisk.js";
import { h } from "./state.js";

/** One of a type, by the type's id; other types drop the plural of their name. */
const ONE: Record<string, string> = {
  body: "Body text", headfont: "Heading typeface", headers: "Header & footer", parts: "Part or volume", matter: "Front or back matter",
  // Their own numbers would run into the style's.
  sub1: "Level 1 subheading", sub2: "Level 2 subheading", sub3: "Level 3 subheading",
};
/** A text style's base is named by its tag. */
export const BASE_TYPE: Record<string, string> = { h2: "sub1", h3: "sub2", h4: "sub3" };
export const oneOf = (id: string, name: string): string => ONE[id] ?? name.replace(/s$/, "");

export function nextName(base: string, taken: string[]): string {
  let n = 1;
  while (taken.includes(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}

/** A template changed by hand is kept as "Harbour (* Custom)", the next one as "Harbour (* Custom 2)". */
const CUSTOM = / \(\* Custom(?: \d+)?\)$/;
export function customOf(template: string, taken: string[]): string {
  const base = template.replace(CUSTOM, "");
  for (let n = 1; ; n++) { const name = `${base} (* Custom${n > 1 ? ` ${n}` : ""})`; if (!taken.includes(name)) return name; }
}

/** The red asterisk after the name of anything of the user's own. */
export const customMark = (): HTMLElement => h("span", { class: "own-mark", title: "Custom", role: "img", "aria-label": "custom", html: asterisk(10) });
/** A style's name as shown: the user's own with the red asterisk, in its place in "Harbour (* Custom)" or at the end. */
export function styleName(name: string, own: boolean): (Node | string)[] {
  if (!own) return [name];
  const at = name.search(CUSTOM);
  return at < 0 ? [name, customMark()] : [name.slice(0, at + 2), customMark(), name.slice(at + 3)];
}
