/**
 * Fonts a book needs beyond its style's own: the sans-serif and monospaced text
 * set with the editor's font buttons. Added only when the book uses them, so other
 * books don't carry the extra files.
 */
import type { Block, Book, Inline, Section } from "../model/types.js";
import { filesFor, specialChars } from "./book-fonts.js";
import type { Target } from "../render/html.js";
import { blockStyleCss, NOTE_FONTS, noteFonts, ownLook } from "./block-styles.js";
import { usesSans } from "./object-styles.js";
import { fontsource, type FontFile, type Theme } from "./theme.js";
import { missing, typeFontFiles } from "./type-fonts.js";
import type { TypeSpecs } from "./type-spec.js";

export const SANS_STACK = `"Source Sans 3", "Segoe UI", Arial, sans-serif`;
export const MONO_STACK = `"IBM Plex Mono", Consolas, "Courier New", monospace`;

type Owns = Map<string, NonNullable<ReturnType<typeof ownLook>>>;

function marksIn(blocks: Block[], found: Set<string>, owns: Owns) {
  const inl = (xs: Inline[]) => { for (const i of xs) if (i.type === "text") for (const m of i.marks ?? []) found.add(m); };
  for (const b of blocks) {
    const mine = ownLook(b);
    if (mine) owns.set(mine.key, mine);
    if (b.type === "paragraph" || b.type === "heading") inl(b.content);
    else if (b.type === "blockquote") marksIn(b.blocks, found, owns);
    else if (b.type === "text-block") { if (b.look) found.add(b.look); marksIn(b.blocks, found, owns); }
    else if (b.type === "verse") b.lines.forEach(inl);
    else if (b.type === "list") b.items.forEach((it) => marksIn(it, found, owns));
    else if (b.type === "table") b.rows.forEach((r) => r.forEach((c) => marksIn(c.blocks, found, owns)));
    else if (b.type === "figure" && b.caption) inl(b.caption);
  }
}

const withOwn = (theme: Theme, owns: NonNullable<ReturnType<typeof ownLook>>[], heads: Section[]) => (target: Target) => [
  theme.css(target),
  ...owns.map((o) => blockStyleCss(o.own, { target }, o)),
  ...heads.map((s) => theme.headingCss?.(s.ownHeading!, target, `.lb-oh-${s.id} `) ?? ""),
].join("\n");

/** The theme with the extra font files this book uses. */
export function withBookFonts(theme: Theme, book: Book): Theme {
  const found = new Set<string>();
  const owns: Owns = new Map();
  for (const s of book.sections) marksIn(s.blocks, found, owns);
  for (const n of Object.values(book.footnotes ?? {})) marksIn(n.blocks, found, owns);
  const extra: FontFile[] = [];
  if (found.has("sans") || usesSans(theme.blocks) || [...owns.values()].some((o) => usesSans(o.own))) extra.push(fontsource("source-sans-3", "Source Sans 3", 400, "normal"), fontsource("source-sans-3", "Source Sans 3", 400, "italic"), fontsource("source-sans-3", "Source Sans 3", 600, "normal"));
  if (found.has("mono")) extra.push(fontsource("ibm-plex-mono", "IBM Plex Mono", 400, "normal"), fontsource("ibm-plex-mono", "IBM Plex Mono", 400, "italic"), fontsource("ibm-plex-mono", "IBM Plex Mono", 600, "normal"));
  for (const k of noteFonts(theme.blocks, found, [...owns.values()].map((o) => o.own))) {
    const { pkg, family } = NOTE_FONTS[k];
    extra.push(fontsource(pkg, family, 400, "normal"));
    if (k !== "neat") extra.push(fontsource(pkg, family, 700, "normal")); // Patrick Hand has one weight
  }
  extra.push(...typeFontFiles([...[...owns.values()].map((o) => (o.own[o.kind] as { type?: TypeSpecs } | undefined)?.type), ...book.sections.map((s) => (s.kind === "chapter" ? s.ownHeading?.type : undefined))]));
  const add = missing(theme.fonts, extra);
  const fonts = [...theme.fonts, ...add];
  // Characters beyond western European text, wherever they stand in the book.
  const chars = specialChars(JSON.stringify([book.meta, book.sections, book.footnotes]) + theme.sceneBreak("print"));
  const more = filesFor(chars, fonts);
  // The looks of whatever is unlinked from the book's style.
  const heads = book.sections.filter((s) => s.kind === "chapter" && s.ownHeading);
  if (owns.size || heads.length) theme = { ...theme, css: withOwn(theme, [...owns.values()], heads) };
  return add.length || more.fonts.length ? { ...theme, fonts: [...fonts, ...more.fonts], after: more.after } : theme;
}
