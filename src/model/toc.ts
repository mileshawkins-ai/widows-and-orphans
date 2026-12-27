/**
 * What the contents page lists. One list for the printed contents, the ebook's
 * navigation and the app's contents editor, so all three always agree.
 */
import { plainText, type Block, type Book, type Heading, type Section, type SectionKind, type TocColumn, type TocSettings } from "./types.js";
import { sectionDepths } from "./outline.js";

export const TOC_DEFAULTS: Required<TocSettings> = {
  volumes: true, parts: true, chapters: true, subheadings: false, subsubheadings: false,
  numbers: true, pages: true, columns: ["number", "title", "page"], numberWidth: 2, pageWidth: 2.5,
};

export function tocSettings(book: Pick<Book, "settings">): Required<TocSettings> {
  return { ...TOC_DEFAULTS, ...(book.settings?.toc ?? {}) };
}

export interface TocEntry {
  section: Section;
  depth: number;
  /** Set for a subheading: its block index in the section, and the block. */
  block?: number;
  heading?: Heading;
  /** Printed in the contents. Entries left out are only listed for the editor (all = true). */
  included: boolean;
}

/** Pages that never belong in a contents list. */
const NEVER: SectionKind[] = ["title-page", "toc"];
/** Pages that are only listed (in the editor) once someone includes them. */
const QUIET: SectionKind[] = ["half-title", "copyright", "full-page-image", "testimonials", "dedication", "epigraph"];

/** The element id a contents entry points to. */
export function headingAnchor(sectionId: string, block: number) {
  return `${sectionId}-h${block}`;
}

export function tocEntries(book: Pick<Book, "sections" | "settings">, all = false): TocEntry[] {
  const t = tocSettings(book);
  const depths = sectionDepths(book.sections);
  const out: TocEntry[] = [];
  book.sections.forEach((s, i) => {
    if (NEVER.includes(s.kind) || s.edition === "draft") return;
    const level = s.kind === "volume" ? t.volumes : s.kind === "part" ? t.parts : s.kind === "chapter" ? t.chapters : true;
    const included = s.inToc && level;
    const blankPage = s.kind === "uncategorized" && !s.title && !s.inToc;
    if (included || (all && level && !blankPage && (s.inToc || !QUIET.includes(s.kind)))) out.push({ section: s, depth: depths[i], included });
    if (s.kind !== "chapter" && s.kind !== "uncategorized") return;
    if (!s.inToc) return; // left out with everything in it
    s.blocks.forEach((b: Block, bi) => {
      if (b.type !== "heading" || !plainText(b.content)) return;
      if (!(b.level === 2 ? t.subheadings : b.level === 3 ? t.subsubheadings : false)) return;
      if (b.noToc && !all) return;
      out.push({ section: s, depth: depths[i] + b.level - 1, block: bi, heading: b, included: !b.noToc });
    });
  });
  return out;
}

/** The columns shown, in order. */
export function tocColumns(t: Required<TocSettings>): TocColumn[] {
  return t.columns.filter((c) => (c === "number" ? t.numbers : c === "page" ? t.pages : true));
}
