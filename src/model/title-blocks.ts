/**
 * Title and half title pages as blocks: one text block for each book detail (title, subtitle,
 * author, publisher), so each can be set by itself. Their words are the book's details and
 * follow them both ways; line breaks, alignment and margins belong to the page.
 */
import type { Block, BookField, BookMeta, Inline, Section, SectionKind, TextBlock } from "./types.js";

export const BOOK_FIELDS: BookField[] = ["title", "subtitle", "author", "publisher"];
export const BOOK_FIELD_NAMES: Record<BookField, string> = { title: "Title", subtitle: "Subtitle", author: "Author", publisher: "Publisher" };

/** The details a kind of page shows; none for every other kind. */
export const fieldsFor = (kind: SectionKind): BookField[] => (kind === "title-page" ? BOOK_FIELDS : kind === "half-title" ? ["title"] : []);

export const fieldBlock = (field: BookField, text: string): TextBlock => ({ type: "text-block", field, blocks: [{ type: "paragraph", content: text ? [{ type: "text", text }] : [] }] });
export const fieldOf = (b: Block): BookField | undefined => (b.type === "text-block" ? b.field : undefined);

const inlines = (b: TextBlock): Inline[] => b.blocks.flatMap((x, i): Inline[] => (x.type === "paragraph" || x.type === "heading" ? [...(i ? [{ type: "line-break" } as Inline] : []), ...x.content] : []));
/** A field block's content as one run of text and line breaks. */
export const fieldInlines = inlines;
/** Its words on one line, as the detail is kept. */
export const fieldText = (b: TextBlock): string => inlines(b).map((i) => (i.type === "text" ? i.text : i.type === "line-break" ? " " : "")).join("").replace(/\s+/g, " ").trim();

const same = (a: string, b: string) => a.replace(/\s+/g, " ").trim() === b.replace(/\s+/g, " ").trim();

/** The page's blocks when it is first opened: the details the book has. */
export const titleBlocks = (kind: SectionKind, meta: BookMeta): Block[] => fieldsFor(kind).filter((f) => meta[f]).map((f) => fieldBlock(f, meta[f]!));

/** Put a detail on the page, after those that come before it. */
export function addField(blocks: Block[], field: BookField, text: string): Block[] {
  if (blocks.some((b) => fieldOf(b) === field)) return blocks;
  const earlier = BOOK_FIELDS.slice(0, BOOK_FIELDS.indexOf(field));
  let at = 0;
  blocks.forEach((b, i) => { const f = fieldOf(b); if (f && earlier.includes(f)) at = i + 1; });
  return [...blocks.slice(0, at), fieldBlock(field, text), ...blocks.slice(at)];
}

/** After the details changed elsewhere: the page's blocks with the new words. Null when they had them already. */
export function followDetails(s: Section, was: Partial<BookMeta>, now: BookMeta): Block[] | null {
  const fields = fieldsFor(s.kind);
  if (!fields.length || !s.blocks.length) return null;
  let blocks = s.blocks, changed = false;
  for (const f of fields) {
    const text = now[f] ?? "";
    const at = blocks.findIndex((b) => fieldOf(b) === f);
    if (at < 0) { if (text && !was[f]) { blocks = addField(blocks, f, text); changed = true; } continue; }
    const b = blocks[at] as TextBlock;
    if (same(fieldText(b), text)) continue;
    changed = true;
    blocks = text ? blocks.map((x, i) => (i === at ? { ...b, blocks: fieldBlock(f, text).blocks } : x)) : blocks.filter((_, i) => i !== at);
  }
  return changed ? blocks : null;
}

/** The details as typed on the page. A book always keeps a title and an author. */
export function detailsFrom(s: Section, meta: BookMeta): Partial<Record<BookField, string>> {
  const out: Partial<Record<BookField, string>> = {};
  for (const b of s.blocks) {
    const f = fieldOf(b);
    if (!f) continue;
    const text = fieldText(b as TextBlock);
    if (text && !same(text, meta[f] ?? "")) out[f] = text;
  }
  return out;
}
