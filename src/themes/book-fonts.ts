/**
 * Which bundled font files hold the characters a book uses. The main files hold the Latin
 * alphabet of western Europe; the rest (more accents, Greek, Cyrillic, symbols, emoji) are added
 * only when the text has such characters, so other books stay small.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { packageDir } from "../util/pkg.js";
import { COVERAGE } from "./font-coverage.js";
import { fontsource, type FontFile } from "./theme.js";

type Ranges = [number, number][];
const parse = (s: string): Ranges => s.split(",").filter(Boolean).map((r) => {
  const [a, b] = r.replace(/^U\+/i, "").split("-");
  return [parseInt(a, 16), parseInt(b ?? a, 16)];
});
const inside = (rs: Ranges, c: number) => rs.some(([a, b]) => c >= a && c <= b);

const parsed = new Map<string, Record<string, Ranges>>();
function subsets(pkg: string): Record<string, Ranges> {
  let r = parsed.get(pkg);
  if (!r) parsed.set(pkg, (r = Object.fromEntries(Object.entries(COVERAGE[pkg] ?? {}).map(([k, v]) => [k, parse(v)]))));
  return r;
}
const holder = (pkg: string, c: number) => Object.entries(subsets(pkg)).find(([, rs]) => inside(rs, c))?.[0];

/** Spaces, joiners and hyphens that need no glyph of their own. */
const NO_GLYPH = /[\s\u00AD\u2000-\u200F\u2011\u2028-\u202F\u205F-\u206F\uFE00-\uFE0F\uFEFF]/u;

/** The characters beyond plain ASCII in a piece of text. */
export function specialChars(text: string): number[] {
  return [...new Set(text.match(/[^\x00-\x7f]/gu) ?? [])].filter((c) => !NO_GLYPH.test(c)).map((c) => c.codePointAt(0)!);
}

/** Asked in turn for what a book's own typeface lacks. Emoji come first, but only for the true emoji. */
const FALLBACKS = [
  { pkg: "noto-emoji", family: "Book Emoji", from: 0x1f000 },
  { pkg: "eb-garamond", family: "EB Garamond ext", from: 0 },
  { pkg: "noto-sans-symbols", family: "Book Symbols", from: 0 },
  { pkg: "noto-sans-symbols-2", family: "Book Signs", from: 0 },
  { pkg: "noto-sans-math", family: "Book Maths", from: 0 },
];

/** True when some bundled typeface has the character. */
export const hasGlyph = (c: number) => FALLBACKS.some((f) => c >= f.from && holder(f.pkg, c));

let rangesOf: Record<string, Record<string, string>> = {};
/** The characters a subset file is meant for, so that files of one family don't compete. */
function cssRange(pkg: string, subset: string, from = 0): string {
  // The package's own range for the maths font leaves out most of its signs.
  if (subset === "more" || pkg === "noto-sans-math") return COVERAGE[pkg][subset].split(",").map((r) => `U+${r}`).join(", ");
  const all = (rangesOf[pkg] ??= Object.fromEntries(Object.entries(JSON.parse(fs.readFileSync(path.join(packageDir(`@fontsource/${pkg}`), "unicode.json"), "utf8")) as Record<string, string>).map(([k, v]) => [k.replace(/[[\]]/g, ""), v])));
  // A few packages give no range for their only file.
  return (all[subset] ?? COVERAGE[pkg][subset].split(",").map((r) => `U+${r}`).join(",")).split(",").filter((r) => parse(r)[0][1] >= from).join(", ");
}

const own = path.dirname(fileURLToPath(import.meta.url));
/** This app's own font files: beside the built app, or in the source folder. */
const extraFile = (name: string) => [path.join(own, "fonts", name), path.join(own, "..", "..", "assets", "fonts", name)].find((f) => fs.existsSync(f))!;

function file(pkg: string, family: string, subset: string, weight: number, style: "normal" | "italic", from = 0): FontFile {
  const f = subset === "more"
    ? { family, weight, style, file: extraFile(`${pkg}-more-${weight}-${style}.woff2`) }
    : fontsource(pkg, family, weight, style, subset);
  return { ...f, range: cssRange(pkg, subset, from) };
}

/** The extra files for these characters, and for each family the families to try after it. */
export function filesFor(chars: number[], fonts: FontFile[]): { fonts: FontFile[]; after: Record<string, string[]> } {
  const out: FontFile[] = [], after: Record<string, string[]> = {};
  const add = (f: FontFile) => { if (f.file && !out.some((x) => x.family === f.family && x.file === f.file)) out.push(f); };
  const lacking = new Set<number>();
  for (const f of fonts) {
    const pkg = path.basename(f.file).replace(/-latin-\d+-\w+\.woff2$/, "");
    const ext = `${f.family} ext`;
    after[f.family] ??= [];
    for (const c of chars) {
      const sub = holder(pkg, c);
      if (sub === "latin") continue;
      if (!sub) { lacking.add(c); continue; }
      // The app's own extra characters come in three cuts; the browser slants or thickens the rest.
      if (sub === "more" && !((f.weight === 400) || (f.weight === 600 && f.style === "normal"))) continue;
      add(file(pkg, ext, sub, f.weight, f.style));
      if (!after[f.family].includes(ext)) after[f.family].push(ext);
    }
  }
  const more = new Set<string>();
  for (const c of lacking) for (const fb of FALLBACKS) {
    const sub = c >= fb.from ? holder(fb.pkg, c) : undefined;
    if (!sub) continue;
    more.add(fb.family);
    if (fb.pkg === "eb-garamond") for (const [w, st] of [[400, "normal"], [400, "italic"], [600, "normal"]] as const) {
      const f = file(fb.pkg, fb.family, sub, w, st);
      // From the Latin file, only the letters the book's type lacks: it must not take over the rest.
      if (sub === "latin") f.range = [...lacking].filter((x) => holder(fb.pkg, x) === "latin").map((x) => `U+${x.toString(16)}`).join(", ");
      add(f);
    }
    else add(file(fb.pkg, fb.family, sub, 400, "normal", fb.from));
    break;
  }
  const order = FALLBACKS.map((f) => f.family).filter((f) => more.has(f));
  for (const k of Object.keys(after)) after[k] = [...new Set([...after[k], ...order])];
  return { fonts: out, after };
}

/**
 * The CSS with the extra families written in beside each of the book's own. Families of letters
 * go before it: asked first, the main file would build \u0100 from an A and a loose accent. They hold
 * nothing the main file has, so they take over no other letter. Signs and emoji go after it.
 */
export function withExtraFamilies(css: string, after: Record<string, string[]> | undefined): string {
  for (const [family, more] of Object.entries(after ?? {})) if (more.length && !family.endsWith(" ext"))
    css = css.replaceAll(`"${family}",`, [...more.filter((m) => m.endsWith(" ext")), family, ...more.filter((m) => !m.endsWith(" ext"))].map((m) => `"${m}",`).join(" "));
  return css;
}
