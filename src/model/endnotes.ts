/**
 * Endnotes: notes printed together instead of at the foot of the page. They are gathered
 * on the Notes page (a section of kind "endnotes") when the book has one, grouped by
 * chapter; otherwise each chapter's notes follow its text. Numbers restart per chapter.
 */
import type { Book, Section } from "./types.js";

export interface EndnoteGroup {
  section: Section;
  notes: { id: string; n: number }[];
}

/** Ids of the notes a section refers to, in reading order (hidden text blocks left out). */
function noteRefs(x: unknown, out: string[]) {
  if (Array.isArray(x)) { for (const y of x) noteRefs(y, out); return; }
  if (!x || typeof x !== "object") return;
  const o = x as Record<string, unknown>;
  if (o.type === "footnote-ref") { out.push(String(o.id)); return; }
  if (o.type === "text-block" && o.hidden) return;
  for (const v of Object.values(o)) if (v && typeof v === "object") noteRefs(v, out);
}

export function endnoteGroups(book: Pick<Book, "sections" | "footnotes">): EndnoteGroup[] {
  const groups: EndnoteGroup[] = [];
  const seen = new Set<string>();
  for (const section of book.sections) {
    const ids: string[] = [];
    noteRefs(section.blocks, ids);
    const notes = ids.filter((id) => book.footnotes[id]?.end && !seen.has(id) && !!seen.add(id)).map((id, i) => ({ id, n: i + 1 }));
    if (notes.length) groups.push({ section, notes });
  }
  return groups;
}

/** The book's Notes page, if it has one. */
export function notesPage(book: Pick<Book, "sections">): Section | undefined {
  return book.sections.find((s) => s.kind === "endnotes");
}

/** Add a Notes page at the start of the back matter, unless there is one. Returns true if it was added. */
export function addNotesPage(book: Pick<Book, "sections">): boolean {
  if (notesPage(book)) return false;
  let at = book.sections.findIndex((s) => s.matter === "back");
  if (at < 0) at = book.sections.length;
  let id = "notes";
  for (let i = 2; book.sections.some((s) => s.id === id); i++) id = `notes-${i}`;
  book.sections.splice(at, 0, { id, kind: "endnotes", matter: "back", title: "Notes", inToc: true, depth: 0, blocks: [] });
  return true;
}
