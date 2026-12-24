/**
 * Fonts a book needs beyond its style's own: the sans-serif and monospaced text
 * set with the editor's font buttons. Added only when the book uses them, so other
 * books don't carry the extra files.
 */
import type { Block, Book, Inline } from "../model/types.js";
import { filesFor, specialChars } from "./book-fonts.js";
import { usesHand } from "./block-styles.js";
import { fontsource, type FontFile, type Theme } from "./theme.js";

export const SANS_STACK = `"Source Sans 3", "Segoe UI", Arial, sans-serif`;
export const MONO_STACK = `"IBM Plex Mono", Consolas, "Courier New", monospace`;

function marksIn(blocks: Block[], found: Set<string>) {
  const inl = (xs: Inline[]) => { for (const i of xs) if (i.type === "text") for (const m of i.marks ?? []) found.add(m); };
  for (const b of blocks) {
    if (b.type === "paragraph" || b.type === "heading") inl(b.content);
    else if (b.type === "blockquote") marksIn(b.blocks, found);
    else if (b.type === "text-block") { if (b.look) found.add(b.look); marksIn(b.blocks, found); }
    else if (b.type === "verse") b.lines.forEach(inl);
    else if (b.type === "list") b.items.forEach((it) => marksIn(it, found));
    else if (b.type === "table") b.rows.forEach((r) => r.forEach((c) => marksIn(c.blocks, found)));
    else if (b.type === "figure" && b.caption) inl(b.caption);
  }
}

/** The theme with the extra font files this book uses. */
export function withBookFonts(theme: Theme, book: Book): Theme {
  const found = new Set<string>();
  for (const s of book.sections) marksIn(s.blocks, found);
  for (const n of Object.values(book.footnotes ?? {})) marksIn(n.blocks, found);
  const extra: FontFile[] = [];
  if (found.has("sans")) extra.push(fontsource("source-sans-3", "Source Sans 3", 400, "normal"), fontsource("source-sans-3", "Source Sans 3", 400, "italic"), fontsource("source-sans-3", "Source Sans 3", 600, "normal"));
  if (found.has("mono")) extra.push(fontsource("ibm-plex-mono", "IBM Plex Mono", 400, "normal"), fontsource("ibm-plex-mono", "IBM Plex Mono", 400, "italic"), fontsource("ibm-plex-mono", "IBM Plex Mono", 600, "normal"));
  if (usesHand(theme.blocks, found)) extra.push(fontsource("caveat", "Caveat", 400, "normal"), fontsource("caveat", "Caveat", 700, "normal"));
  const have = (f: FontFile) => theme.fonts.some((x) => x.family === f.family && x.weight === f.weight && x.style === f.style);
  const add = extra.filter((f) => !have(f));
  const fonts = [...theme.fonts, ...add];
  // Characters beyond western European text, wherever they stand in the book.
  const chars = specialChars(JSON.stringify([book.meta, book.sections, book.footnotes]) + theme.sceneBreak("print"));
  const more = filesFor(chars, fonts);
  return add.length || more.fonts.length ? { ...theme, fonts: [...fonts, ...more.fonts], after: more.after } : theme;
}
