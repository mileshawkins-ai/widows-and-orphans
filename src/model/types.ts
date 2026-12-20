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
  /** Set once generated front matter (title page, copyright, contents) has been added. */
  prepared?: boolean;
  /** Layout choices made in the app (style, trim, type size, chapter openings...). */
  settings?: BookSettings;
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
  /** Asset id of the publisher's logo, shown on the title page. */
  publisherLogo?: string;
  /** ISBN of the ebook edition, when it differs from the print identifier. */
  ebookIsbn?: string;
}

/** Where a section lives in the book; drives page numbering, running heads and EPUB landmarks. */
export type Matter = "front" | "body" | "back";

export type SectionKind =
  // display pages
  | "half-title"
  | "title-page"
  | "copyright" // copyright / imprint page
  | "dedication"
  | "epigraph"
  | "testimonials" // praise / reviews
  | "toc"
  // body structure
  | "volume"
  | "part"
  | "chapter"
  | "uncategorized" // any other section: introduction, notes, a letter...
  | "full-page-image"
  // back matter
  | "acknowledgements"
  | "about-author"
  | "also-by"
  | "index";

/** Which page a section begins on in print. */
export type StartPage = "right" | "left" | "either";

/** Section kinds that users can pick from in the app, in display order. */
export const SECTION_KINDS: { kind: SectionKind; name: string }[] = [
  { kind: "chapter", name: "Chapter" },
  { kind: "uncategorized", name: "Uncategorized" },
  { kind: "part", name: "Part" },
  { kind: "volume", name: "Volume" },
  { kind: "epigraph", name: "Epigraph" },
  { kind: "dedication", name: "Dedication" },
  { kind: "testimonials", name: "Testimonials" },
  { kind: "copyright", name: "Copyright / imprint" },
  { kind: "title-page", name: "Title page" },
  { kind: "half-title", name: "Half title page" },
  { kind: "full-page-image", name: "Full-page image" },
  { kind: "toc", name: "Contents" },
  { kind: "acknowledgements", name: "Acknowledgements" },
  { kind: "about-author", name: "About the author" },
  { kind: "also-by", name: "Also by" },
];

/** Default start page: everything begins on a right-hand page, except the copyright page,
 *  which conventionally sits on the back of the title page. */
export function defaultStart(kind: SectionKind): StartPage {
  return kind === "copyright" ? "left" : "right";
}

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
  /** Which page the section starts on in print. Missing = the book's rule (BookSettings.chapterStart) for chapters, else defaultStart(kind). */
  start?: StartPage;
  /**
   * Nesting level in the outline (0 = top). A section at depth n belongs to the
   * nearest earlier section at depth n-1, e.g. a chapter inside a part.
   * When absent it is inferred (see src/model/outline.ts).
   */
  depth?: number;
  /** Counted in chapter (or part) numbering. Default: true when the section has a label. */
  numbered?: boolean;
  /** For full-page-image sections. */
  image?: SectionImage;
  blocks: Block[];
}

/** Book-wide rule for which page chapters open on. */
export type ChapterStartRule = "right" | "left" | "either" | "first-right" | "alternate";

export interface BookSettings {
  /** Book style (template) id. */
  style: string;
  /** Trim size id, e.g. "6x9" (see src/export/trims.ts). */
  trim: string;
  /** Body type size in pt; undefined = the style's size for this trim. */
  fontSize?: number;
  /** Line spacing as a multiple of the type size; undefined = the style's. */
  lineHeight?: number;
  chapterStart: ChapterStartRule;
  /** Margins in inches; undefined = the trim size's defaults. */
  margins?: { top: number; bottom: number; inside: number; outside: number };
  /** Renumber chapters, parts and volumes in reading order. */
  autoNumber: boolean;
  /** A custom template (and its components) carried with the book, so it opens the same elsewhere. */
  template?: unknown;
}

export interface SectionImage {
  assetId: string;
  alt: string;
  /** Image runs to the trimmed edge of the page (adds 0.125 in bleed to the whole PDF). */
  bleed: boolean;
  /** Image spans a left and a right page (the section then starts on a left page). */
  spread: boolean;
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
  /** Left indent in steps (about 2em each), set with the editor's indent buttons. */
  indent?: 1 | 2 | 3 | 4;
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
