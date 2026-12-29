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

import type { BlockStyles } from "../themes/block-styles.js";
import type { HeadingComponent } from "../themes/templates.js";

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
  /** Asset id of the ebook cover picture. */
  cover?: string;
  /** ISBN of the ebook edition, when it differs from the print identifier. */
  ebookIsbn?: string;
  /** Choices for the print cover template (binding and paper), from the Print cover page. */
  printCover?: { binding?: "paperback" | "hardcover"; paper?: PrintPaper };
}

export type PrintPaper = "white" | "cream" | "colour-standard" | "colour-premium";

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
  | "endnotes" // the Notes page: every endnote, by chapter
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
  { kind: "endnotes", name: "Notes (endnotes)" },
  { kind: "acknowledgements", name: "Acknowledgements" },
  { kind: "about-author", name: "About the author" },
  { kind: "also-by", name: "Also by" },
];

/** Default start page: everything begins on a right-hand page, except the copyright page,
 *  which conventionally sits on the back of the title page. */
export function defaultStart(kind: SectionKind): StartPage {
  return kind === "copyright" ? "left" : "right";
}

export type LookAlign = "left" | "center" | "right" | "justify";

/** Choices for how a special section is set; which ones apply depends on its kind. */
export interface SectionLook {
  place?: "top" | "upper" | "middle" | "bottom";
  head?: "left" | "center" | "right";
  align?: LookAlign;
  width?: "full" | "narrow";
  size?: "small" | "normal" | "large";
  letter?: "style" | "roman" | "italic" | "caps";
  lead?: "none" | "caps";
  leaders?: "none" | "dots";
  rules?: "none" | "lines" | "frame";
  ornament?: "none" | "show";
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
  /** Who wrote this chapter, in a book by several people; printed under the title. */
  author?: string;
  /** A small picture above the heading: one of the drawings in chapter-icons.ts, or the author's own. */
  icon?: { name: string } | { assetId: string };
  /** Show in table of contents / EPUB nav. */
  inToc: boolean;
  /** Widow and orphan warnings the author chose to ignore ("kind:text"). */
  ignoreFlags?: string[];
  /** Pages of this section printed without their page number, counted from 0 at its first page. They still count. */
  hiddenFolios?: number[];
  /** No page numbers on any page of this section. */
  noFolios?: boolean;
  /** Pages of this section printed without their header, counted from 0. */
  hiddenHeads?: number[];
  /** No headers on any page of this section. */
  noHeads?: boolean;
  /** The heading is left out of the pages; the section keeps its place and name in the contents. Missing = as its kind does: a copyright page, dedication or epigraph prints no heading. */
  hideHeading?: boolean;
  /** The heading keeps its place on the page, but nothing in it can be seen: neither its number nor its words. */
  emptyHeading?: boolean;
  /** Parts of the heading that are not shown while the rest is; they keep their words and their space on the page. */
  hide?: HeadPart[];
  /** The chapter (or part) number is left out of the heading; it is still counted. */
  hideLabel?: boolean;
  /** Which page the section starts on in print. Missing = the book's rule (BookSettings.chapterStart) for chapters, else defaultStart(kind). */
  start?: StartPage;
  /** A part's two-page opening: a left-hand page facing its title page. Missing = on for parts. */
  twoPage?: boolean;
  /** Copyright page: where its text sits, in books saved before `layout` and `look`. */
  vAlign?: "top" | "middle" | "bottom";
  /** A chapter heading unlinked from the book's style: a look of its own. */
  ownHeading?: HeadingComponent;
  /** How a special section is set: a layout's id, or "custom" (see src/model/looks.ts). Missing = as the book style sets it. */
  layout?: string;
  /** The author's own choices, used when layout is "custom" and kept while another is tried. */
  look?: SectionLook;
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
  /** Which editions the section is in; missing = print and ebook. "draft": kept in the manuscript, in neither. */
  edition?: Edition;
  /** Set while the section is a draft: what it and the sections in it were before (null = print and ebook), for when it is shown again. */
  shownIn?: Record<string, Edition | null>;
  /** The saved custom style (its id in the library) that `look` was last kept under. */
  lookId?: string;
  /** Words that had a place of their own (a title, a picture) and went into the text when the section changed type, so that changing back can lift them out again. */
  moved?: { title?: string; subtitle?: string; author?: string };
  /** The author's own notes beside the text (see note-tags.ts). Never printed or exported. */
  tags?: NoteTag[];
  blocks: Block[];
}

/** A note tag on the right edge of the page, beside one line. Replaced, never changed in place, so that an earlier state can be put back. */
export interface NoteTag {
  id: string;
  /** The block it stands beside, and how far into it (in the editor's own count). Block -1: the heading. */
  block: number;
  at: number;
  /** One of TAG_COLOURS; missing = the first. */
  colour?: string;
  note?: string;
}

export type HeadPart = "title" | "subtitle" | "author" | "icon";
export type Edition = "print" | "ebook" | "draft";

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
  /** How parts and volumes open, for ones added later; each keeps its own in `start` and `twoPage`. */
  partStart?: "two-page" | StartPage;
  volumeStart?: StartPage;
  /** Fewest lines of a paragraph left alone at the foot or head of a page; missing = 2. */
  widows?: 1 | 2 | 3;
  /** Margins in inches; undefined = the trim size's defaults. */
  margins?: { top: number; bottom: number; inside: number; outside: number };
  /** Facing pages end on the same line; undefined = on. */
  balance?: boolean;
  /** Words may break at the end of a line in print; undefined = yes. */
  hyphenate?: boolean;
  /** Words (in lower case) that never break in print, whatever `hyphenate` says. */
  noHyphen?: string[];
  /** Which spelling the editor checks; missing = as the book's language, "off" = none. */
  spelling?: "en-GB" | "en-GB-ize" | "en-US" | "off";
  /** Names and invented words that are right in this book. */
  words?: string[];
  /** Show grammar hints in the editor; missing = no. */
  grammar?: boolean;
  /** Hints the writer has dismissed: "rule:words". */
  grammarIgnored?: string[];
  /** Renumber chapters, parts and volumes in reading order. */
  autoNumber: boolean;
  /** A custom template (and its components) carried with the book, so it opens the same elsewhere. */
  template?: unknown;
  /** Templates, headings and ornaments made in this project and not saved to the style library. */
  ownStyles?: unknown;
  /** Custom text styles used in this book (made in the editor's style menu). */
  textStyles?: TextStyle[];
  /** What the contents page lists, and how. */
  toc?: TocSettings;
}

export type TocColumn = "number" | "title" | "page";

/** Missing values are the defaults in src/model/toc.ts. */
export interface TocSettings {
  volumes?: boolean;
  parts?: boolean;
  chapters?: boolean;
  /** Subheadings (level 2) and sub-subheadings (level 3) inside chapters. */
  subheadings?: boolean;
  subsubheadings?: boolean;
  /** Show the chapter-number and page-number columns. */
  numbers?: boolean;
  pages?: boolean;
  /** Column order. */
  columns?: TocColumn[];
  /** Column widths, in em. */
  numberWidth?: number;
  pageWidth?: number;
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
  | PageBreak
  | Divider
  | Spacer
  | InternalNumber
  | TextBlock;

/**
 * Formatting that adds to a block's style rather than replacing it: a paragraph can
 * be body text, justified, indented both sides and in a custom style all at once.
 */
export interface BlockFormat {
  /** "justify" is justified with a ragged-left last line; "justify-center" and "justify-right" set the last line centred or to the right. */
  align?: "left" | "center" | "right" | "justify" | "justify-center" | "justify-right";
  /** Left indent in steps (about 2em each). */
  indent?: 1 | 2 | 3 | 4;
  /** Right indent in steps. */
  indentRight?: 1 | 2 | 3 | 4;
  /** A custom text style (see TextStyle), by id. */
  textStyle?: string;
}

export interface Paragraph extends BlockFormat {
  type: "paragraph";
  content: Inline[];
  /** Semantic role; styles decide the look. ("centered"/"right" are older files' alignment.) */
  role?: "body" | "first" | "centered" | "right" | "signature" | "attribution" | "callout-title";
}

export interface Heading extends BlockFormat {
  /** Unlinked from the book's style: a look of its own. */
  own?: Partial<BlockStyles>;
  type: "heading";
  /** 2..4: level 1 is reserved for section (chapter) titles. Shown as Subheading 1..3. */
  level: 2 | 3 | 4;
  content: Inline[];
  /** Left out of the contents page even when it lists subheadings. */
  noToc?: boolean;
}

/** What a custom text style builds on. */
export type TextStyleBase = "body" | "h2" | "h3" | "h4" | "quote" | "verse";

/** A custom text style ("component") made in the editor's style menu; travels with the book. */
export interface TextStyle {
  id: string;
  name: string;
  base: TextStyleBase;
  font: "body" | "heading";
  /** Size relative to body text. */
  size: number;
  bold: boolean;
  italic: boolean;
  smallCaps: boolean;
  /** Spaced capitals. */
  caps: boolean;
  align?: BlockFormat["align"];
  /** Space above and below in lines (em). */
  spaceAbove: number;
  spaceBelow: number;
  /** Indents from the left and right margins (em); missing = none. */
  indentLeft?: number;
  indentRight?: number;
  /** First-line indent (em); missing = as the book style. */
  firstLine?: number;
}

/** The book details that a title page shows as blocks. */
export type BookField = "title" | "subtitle" | "author" | "publisher";

export type TextBlockLook = "note" | "chat" | "scene";

/**
 * A text block (Ctrl+T in the editor): one or more paragraphs held together as an object
 * with formatting of its own, apart from the text around it. With no settings it looks
 * exactly like its paragraphs would on their own.
 */
export interface TextBlock extends BlockFormat {
  type: "text-block";
  /** Paragraphs and subheadings. */
  blocks: Block[];
  /** Extra space above and below, in lines. */
  spaceAbove?: number;
  spaceBelow?: number;
  /** How its first paragraph begins; missing = as the text around it would. */
  firstIndent?: boolean;
  dropCap?: boolean;
  /** Small-caps lead-in: the first line, the first clause (to the first comma, stop or dash) or the first few words. */
  smallCaps?: boolean | "line" | "clause" | "words";
  /** A callout: a full-width box with a light grey background, set apart from the text. */
  callout?: boolean;
  /**
   * What the block stands for in the story, when it is set apart as a thing of its own: a
   * written note (or letter), or a conversation by text message. In a conversation each
   * paragraph is a message; `align: "right"` marks the ones sent, and the role "attribution"
   * a line with a name or a time. A scene header divides a chapter into scenes: a place, a time or
   * a few words, and in a second paragraph a second line. Its number, if it has one, is a matter of style.
   */
  look?: TextBlockLook;
  /** A draft: kept in the manuscript but left out of the preview, the PDF and the ebook. */
  hidden?: boolean;
  /** On a title page: the book detail this block shows. Its words and the detail follow each other; its line breaks are its own. */
  field?: BookField;
  /** Unlinked from the book's style: a look of its own. */
  own?: Partial<BlockStyles>;
}

export interface SceneBreak {
  type: "scene-break";
  /** Unlinked from the book's style: a look of its own. */
  own?: Partial<BlockStyles>;
  /** Blank space only, no ornament. */
  plain?: boolean;
  /** A particular ornament (a scene-break component id); missing = the template's. */
  ornament?: string;
}

/** Empty vertical space, in lines (em). */
export interface Spacer {
  type: "spacer";
  size: number;
  /** Also a gap in the ebook; missing = print only. */
  ebook?: boolean;
}

/**
 * A number inside a chapter or part (1, 2, 3... counted within the section), set like a
 * small chapter number: centred between short rules, more space above than below. Lets
 * short chapters run on inside one section instead of each starting a new page.
 */
export interface InternalNumber {
  type: "internal-number";
  /** Unlinked from the book's style: a look of its own. */
  own?: Partial<BlockStyles>;
}

/**
 * A slice between blocks. "slice": an invisible placeholder (nothing prints); "line": a thin
 * rule across the text measure; "dotted": a dotted rule. Missing = "line" (older files).
 */
export interface Divider {
  type: "divider";
  /** Unlinked from the book's style: a look of its own. */
  own?: Partial<BlockStyles>;
  look?: "slice" | "line" | "dotted" | "dashed" | "dashdot";
  /** How much of the text measure a line spans, centred. Missing = full. */
  width?: "full" | "two-thirds" | "half";
}

export interface BlockQuote {
  type: "blockquote";
  /** Unlinked from the book's style: a look of its own. */
  own?: Partial<BlockStyles>;
  textStyle?: string;
  blocks: Block[];
}

export interface Verse {
  type: "verse";
  /** Unlinked from the book's style: a look of its own. */
  own?: Partial<BlockStyles>;
  textStyle?: string;
  lines: Inline[][];
}

export interface List {
  type: "list";
  ordered: boolean;
  items: Block[][];
  own?: Partial<BlockStyles>;
}

export interface Table {
  type: "table";
  rows: TableCell[][];
  headerRows: number;
  own?: Partial<BlockStyles>;
}

export interface TableCell {
  blocks: Block[];
  colSpan?: number;
  rowSpan?: number;
}

/**
 * Where a full-page image prints: the next page, the next left or right page, or the page after the
 * section's last text, with the text running on to fill the pages before it; or "here", exactly
 * where it stands in the text, which ends the page before it early.
 */
export type ImagePage = "next" | "left" | "right" | "end" | "here";

export interface Figure {
  type: "figure";
  /** Unlinked from the book's style: a look of its own. */
  own?: Partial<BlockStyles>;
  assetId: string;
  alt: string;
  caption?: Inline[];
  /** The caption is kept but not shown. */
  noCaption?: boolean;
  /** Who made the picture, on a line of its own; missing = no such line. */
  credit?: string;
  /** Percent of the text width; missing = the picture's own size, at most the text width. */
  width?: number;
  /** Missing = centred. */
  align?: "left" | "right";
  /**
   * With `align`: the text runs beside the picture, which sits against the margin ("in") or
   * hangs half outside it ("out"; in print only as far as is safe, in ebooks not at all).
   */
  wrap?: "in" | "out";
  /** In print, a page of its own, out to the trimmed edges (adds bleed to the PDF). In ebooks it stays where it is. */
  page?: ImagePage;
}

export interface PageBreak {
  type: "page-break";
}

// ---------------------------------------------------------------- inlines

export type Inline = Text | FootnoteRef | LineBreak | IndexTerm | Field;

export type Mark = "italic" | "bold" | "small-caps" | "underline" | "superscript" | "subscript" | "strike" | "sans" | "mono" | "redact";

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

/** A book detail that always shows its current value, e.g. the ISBN on the copyright page. */
export type FieldName = "isbn" | "ebook-isbn" | "year" | "author" | "title" | "publisher";

export interface Field {
  type: "field";
  name: FieldName;
}

/** Invisible marker for a future index generator. */
export interface IndexTerm {
  type: "index-term";
  term: string;
  subterm?: string;
}

export interface Footnote {
  id: string;
  /** An endnote: printed on the Notes page (or after its chapter) instead of the foot of the page. */
  end?: boolean;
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

/** Redacted text as it leaves the app: as long as the words, but never the words themselves. */
export const blackOut = (text: string) => text.replace(/\S/gu, "x");

export function plainText(inlines: Inline[]): string {
  return inlines
    .map((i) => (i.type === "text" ? (i.marks?.includes("redact") ? blackOut(i.text) : i.text) : i.type === "line-break" ? " " : ""))
    .join("")
    .replace(/\s+/g, " ")
    .trim();
}
