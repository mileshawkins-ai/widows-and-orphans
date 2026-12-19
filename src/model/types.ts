/**
 * Widows and Orphans book model.
 *
 * One source of truth for every output (print PDF, EPUB, and later the editor).
 * Importers produce a Book; exporters consume it. Nothing in here knows about
 * DOCX, HTML or CSS, so new importers/exporters can be added independently.
 *
 * Designed to grow: footnotes, tables, images, index terms and front/back
 * matter already have a place, even where the first exporters render them simply.
 */

export interface Book {
  meta: BookMeta;
  sections: Section[];
  /** Footnote bodies, referenced by id from FootnoteRef inlines. */
  footnotes: Record<string, Footnote>;
  /** Binary assets (images, later cover art), referenced by id. */
  assets: Record<string, Asset>;
}

export interface BookMeta {
  title: string;
  subtitle?: string;
  author: string;
  language: string; // BCP 47, e.g. "en-GB"
  identifier: string; // ISBN or a urn:uuid
  publisher?: string;
  rights?: string;
  description?: string;
  date?: string; // ISO date
}

/** Where a section lives in the book; drives page numbering, running heads and EPUB landmarks. */
export type Matter = "front" | "body" | "back";

export type SectionKind =
  // generated or semi-generated front matter
  | "title-page"
  | "copyright"
  | "dedication"
  | "epigraph"
  | "toc"
  // body
  | "part"
  | "chapter"
  // back matter
  | "acknowledgements"
  | "about-author"
  | "also-by"
  | "index"
  | "generic";

export interface Section {
  id: string;
  kind: SectionKind;
  matter: Matter;
  /** Displayed title, e.g. "The Lighthouse Keeper". */
  title?: string;
  /** Chapter number or label, e.g. "1" or "One"; styles decide how to show it. */
  label?: string;
  subtitle?: string;
  /** Show in table of contents / EPUB nav. */
  inToc: boolean;
  blocks: Block[];
}

// ---------------------------------------------------------------- blocks

export type Block =
  | Paragraph
  | Heading
  | SceneBreak
  | BlockQuote
  | Verse
  | List
  | Table
  | Figure
  | PageBreak;

export interface Paragraph {
  type: "paragraph";
  content: Inline[];
  /** Semantic role; styles decide the look. */
  role?: "body" | "first" | "centered" | "right" | "signature" | "attribution";
}

export interface Heading {
  type: "heading";
  /** 2..4: level 1 is reserved for section (chapter) titles. */
  level: 2 | 3 | 4;
  content: Inline[];
}

export interface SceneBreak {
  type: "scene-break";
}

export interface BlockQuote {
  type: "blockquote";
  blocks: Block[];
}

export interface Verse {
  type: "verse";
  lines: Inline[][];
}

export interface List {
  type: "list";
  ordered: boolean;
  items: Block[][];
}

export interface Table {
  type: "table";
  rows: TableCell[][];
  headerRows: number;
}

export interface TableCell {
  blocks: Block[];
  colSpan?: number;
  rowSpan?: number;
}

export interface Figure {
  type: "figure";
  assetId: string;
  alt: string;
  caption?: Inline[];
}

export interface PageBreak {
  type: "page-break";
}

// ---------------------------------------------------------------- inlines

export type Inline = Text | FootnoteRef | LineBreak | IndexTerm;

export type Mark = "italic" | "bold" | "small-caps" | "underline" | "superscript" | "subscript" | "strike";

export interface Text {
  type: "text";
  text: string;
  marks?: Mark[];
  href?: string;
}

export interface FootnoteRef {
  type: "footnote-ref";
  id: string;
}

export interface LineBreak {
  type: "line-break";
}

/** Invisible marker for a future index generator. */
export interface IndexTerm {
  type: "index-term";
  term: string;
  subterm?: string;
}

export interface Footnote {
  id: string;
  blocks: Block[];
}

export interface Asset {
  id: string;
  mediaType: string;
  /** File name inside exported packages, e.g. "image1.png". */
  fileName: string;
  data: Uint8Array;
}

// ---------------------------------------------------------------- helpers

export function plainText(inlines: Inline[]): string {
  return inlines
    .map((i) => (i.type === "text" ? i.text : i.type === "line-break" ? " " : ""))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}
