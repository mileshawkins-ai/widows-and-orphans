/**
 * Templates and components: the data behind the "Styles & templates" tab.
 *
 * A template is a book style described as data: fonts, a chapter heading
 * component, a scene break component, drop cap, running heads and so on.
 * Library templates sit on one of the hand-built base styles (Harbour or
 * Meridian); a template only changes what differs from its base, so the
 * library versions of Harbour and Meridian print exactly as before.
 *
 * Pure data and helpers, shared by the app's window (editing) and the
 * main process (turning a template into a Theme, see template-theme.ts).
 */

import type { BlockStyles } from "./block-styles.js";
import type { SectionStyles } from "./section-styles.js";
import type { TypeSpecs } from "./type-spec.js";

export type FontId = "eb-garamond" | "crimson-pro" | "cormorant-garamond" | "lora" | "libre-baskerville" | "source-sans-3";

export const FONTS: { id: FontId; family: string; fallback: string; note: string }[] = [
  { id: "eb-garamond", family: "EB Garamond", fallback: "Garamond, Georgia, serif", note: "Classic old-style serif" },
  { id: "crimson-pro", family: "Crimson Pro", fallback: "Georgia, serif", note: "Contemporary book serif" },
  { id: "cormorant-garamond", family: "Cormorant Garamond", fallback: "Garamond, Georgia, serif", note: "Elegant display serif" },
  { id: "lora", family: "Lora", fallback: "Georgia, serif", note: "Warm, sturdy serif" },
  { id: "libre-baskerville", family: "Libre Baskerville", fallback: "Baskerville, Georgia, serif", note: "Transitional serif, wide" },
  { id: "source-sans-3", family: "Source Sans 3", fallback: "\"Segoe UI\", Arial, sans-serif", note: "Clean sans serif (headings)" },
];

export type RunningHeadContent = "author" | "title" | "chapter" | "none";

export interface HeadingComponent {
  kind: "heading";
  id: string;
  name: string;
  builtIn?: boolean;
  /** How the chapter number is written. */
  labelFormat: "words" | "numerals" | "roman" | "none";
  /** Word before the number, e.g. "Chapter" (may be empty). */
  labelPrefix: string;
  labelStyle: "small-caps" | "numeral-large" | "caps-tracked" | "italic";
  titleStyle: "italic" | "caps-tracked" | "regular" | "bold" | "large";
  align: "center" | "left" | "right";
  /** A rule between number and title. */
  rule: "none" | "short" | "long";
  /** Space above the heading on the opening page, as % of the text block width. */
  sink: number;
  /** Type details of the number ("label") and the title. */
  type?: TypeSpecs;
}

export interface SceneBreakComponent {
  kind: "scene-break";
  id: string;
  name: string;
  builtIn?: boolean;
  /** Text ornament, e.g. "* * *" or "~". Ignored when svg is set (built-ins only). */
  glyph: string;
  /** Size relative to the text. */
  size: number;
  svg?: string;
  /** Type details of a text ornament ("main"). */
  type?: TypeSpecs;
}

export type Component = HeadingComponent | SceneBreakComponent;

export interface TemplateSpec {
  id: string;
  name: string;
  description: string;
  builtIn?: boolean;
  base: "harbour" | "meridian";
  bodyFont: FontId;
  headingFont: FontId;
  heading: string;
  sceneBreak: string;
  dropCap: 0 | 2 | 3;
  /** First line of a chapter in small capitals. */
  leadIn: boolean;
  /** Indented paragraphs (fiction) or spaced block paragraphs (non-fiction). */
  paragraphs: "indented" | "spaced";
  runningHeads: { verso: RunningHeadContent; recto: RunningHeadContent; folio: "bottom-center" | "top-outside" };
  /**
   * Page economy: bigger or smaller type, looser or tighter lines and margins. Applied when
   * the template is chosen (margins and chapter openings go into the book's settings, where
   * they can still be changed).
   */
  layout?: {
    /** Body type size relative to the base style's size for the trim. */
    typeScale: number;
    lineHeight: number;
    /** Margins relative to the trim size's recommended margins. */
    marginScale: number;
    chapterStart?: "right" | "either" | "first-right" | "left" | "alternate";
  };
  /** Pictures in the text; missing = the base style's look (no border, italic centred caption, full width). */
  images?: {
    border: "none" | "hairline" | "frame";
    caption: "italic" | "small-caps" | "plain-left";
    /** Largest width, as a percentage of the text block. */
    width: 100 | 75 | 50;
  };
  /** Lists, tables, callouts, notes, letters and conversations; missing = the defaults. */
  blocks?: Partial<BlockStyles>;
  /** Part openings, chapter subtitles, paragraphs after a break, front and back matter; missing = the base style's. */
  sections?: SectionStyles;
}

// ---------------------------------------------------------------- built-in components

const DIAMOND = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 12" width="5.5em" height="0.55em" aria-hidden="true"><path d="M2 6H50M70 6H118" stroke="currentColor" stroke-width="0.7" fill="none"/><path d="M60 1.2L64.8 6L60 10.8L55.2 6Z" fill="currentColor"/><circle cx="51.5" cy="6" r="1.1" fill="currentColor"/><circle cx="68.5" cy="6" r="1.1" fill="currentColor"/></svg>`;
const DOTS = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 10" width="3em" height="0.5em" aria-hidden="true"><circle cx="10" cy="5" r="1.6" fill="currentColor"/><circle cx="30" cy="5" r="1.6" fill="currentColor"/><circle cx="50" cy="5" r="1.6" fill="currentColor"/></svg>`;
const RULE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 4" width="3em" height="0.2em" aria-hidden="true"><path d="M0 2H60" stroke="currentColor" stroke-width="0.8"/></svg>`;
const SPRIG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 16" width="4em" height="0.8em" aria-hidden="true"><path d="M4 8C20 8 28 8 40 8C52 8 60 8 76 8" stroke="currentColor" stroke-width="0.6" fill="none"/><path d="M40 8C36 3 31 2 27 3C31 6 35 8 40 8ZM40 8C44 13 49 14 53 13C49 10 45 8 40 8Z" fill="currentColor"/></svg>`;

export const BUILT_IN_COMPONENTS: Component[] = [
  { kind: "heading", id: "classic", name: "Classic centred", builtIn: true, labelFormat: "words", labelPrefix: "Chapter", labelStyle: "small-caps", titleStyle: "italic", align: "center", rule: "none", sink: 20 },
  { kind: "heading", id: "big-numeral", name: "Large numeral", builtIn: true, labelFormat: "numerals", labelPrefix: "", labelStyle: "numeral-large", titleStyle: "caps-tracked", align: "center", rule: "short", sink: 14 },
  { kind: "heading", id: "left-modern", name: "Flush left, modern", builtIn: true, labelFormat: "numerals", labelPrefix: "Chapter", labelStyle: "caps-tracked", titleStyle: "bold", align: "left", rule: "long", sink: 12 },
  { kind: "heading", id: "spaced-caps", name: "Spaced capitals", builtIn: true, labelFormat: "words", labelPrefix: "", labelStyle: "caps-tracked", titleStyle: "large", align: "center", rule: "short", sink: 22 },
  { kind: "heading", id: "title-only", name: "Title only", builtIn: true, labelFormat: "none", labelPrefix: "", labelStyle: "small-caps", titleStyle: "large", align: "center", rule: "none", sink: 24 },
  { kind: "scene-break", id: "diamond-rule", name: "Diamond on a rule", builtIn: true, glyph: "", size: 1, svg: DIAMOND },
  { kind: "scene-break", id: "three-dots", name: "Three dots", builtIn: true, glyph: "", size: 1, svg: DOTS },
  { kind: "scene-break", id: "sprig", name: "Sprig", builtIn: true, glyph: "", size: 1, svg: SPRIG },
  { kind: "scene-break", id: "short-rule", name: "Short rule", builtIn: true, glyph: "", size: 1, svg: RULE },
  { kind: "scene-break", id: "asterisks", name: "Asterisks", builtIn: true, glyph: "* * *", size: 1 },
  { kind: "scene-break", id: "blank-line", name: "Blank line", builtIn: true, glyph: "", size: 1 },
];

// ---------------------------------------------------------------- template library

export const LIBRARY: TemplateSpec[] = [
  {
    id: "harbour", name: "Harbour", builtIn: true, base: "harbour",
    description: "Classic literary: Garamond, spelled-out chapter numbers, drop caps.",
    bodyFont: "eb-garamond", headingFont: "eb-garamond", heading: "classic", sceneBreak: "diamond-rule",
    dropCap: 3, leadIn: true, paragraphs: "indented",
    runningHeads: { verso: "author", recto: "title", folio: "bottom-center" },
  },
  {
    id: "meridian", name: "Meridian", builtIn: true, base: "meridian",
    description: "Contemporary: large chapter numerals, tracked capitals, airy layout.",
    bodyFont: "crimson-pro", headingFont: "cormorant-garamond", heading: "big-numeral", sceneBreak: "three-dots",
    dropCap: 0, leadIn: true, paragraphs: "indented",
    runningHeads: { verso: "title", recto: "chapter", folio: "top-outside" },
  },
  {
    id: "linden", name: "Linden", builtIn: true, base: "harbour",
    description: "Warm and readable: Lora text, spaced capitals, a sprig between scenes.",
    bodyFont: "lora", headingFont: "lora", heading: "spaced-caps", sceneBreak: "sprig",
    dropCap: 2, leadIn: false, paragraphs: "indented",
    runningHeads: { verso: "author", recto: "chapter", folio: "bottom-center" },
  },
  {
    id: "ashby", name: "Ashby", builtIn: true, base: "harbour",
    description: "Traditional Baskerville with titles only and asterisks between scenes.",
    bodyFont: "libre-baskerville", headingFont: "libre-baskerville", heading: "title-only", sceneBreak: "asterisks",
    dropCap: 0, leadIn: true, paragraphs: "indented",
    runningHeads: { verso: "author", recto: "title", folio: "bottom-center" },
  },
  {
    id: "light-loose", name: "Light & Loose", builtIn: true, base: "harbour",
    description: "For short books that need more pages: larger type, open lines, wide margins, every chapter on a right-hand page.",
    bodyFont: "eb-garamond", headingFont: "eb-garamond", heading: "spaced-caps", sceneBreak: "diamond-rule",
    dropCap: 3, leadIn: true, paragraphs: "indented",
    runningHeads: { verso: "author", recto: "title", folio: "bottom-center" },
    layout: { typeScale: 1.1, lineHeight: 1.55, marginScale: 1.25, chapterStart: "right" },
  },
  {
    id: "compact", name: "Compact", builtIn: true, base: "harbour",
    description: "For long books that need fewer pages: slightly smaller type, tighter lines and margins, chapters start on the next page.",
    bodyFont: "crimson-pro", headingFont: "crimson-pro", heading: "title-only", sceneBreak: "asterisks",
    dropCap: 0, leadIn: true, paragraphs: "indented",
    runningHeads: { verso: "author", recto: "title", folio: "bottom-center" },
    layout: { typeScale: 0.93, lineHeight: 1.28, marginScale: 0.85, chapterStart: "either" },
  },
  {
    id: "fieldbook", name: "Fieldbook", builtIn: true, base: "meridian",
    description: "Non-fiction: flush-left headings in a clean sans, spaced paragraphs.",
    bodyFont: "crimson-pro", headingFont: "source-sans-3", heading: "left-modern", sceneBreak: "short-rule",
    dropCap: 0, leadIn: false, paragraphs: "spaced",
    runningHeads: { verso: "title", recto: "chapter", folio: "top-outside" },
  },
];

/** The library version of each base style: what its hand-written CSS already does. */
export function baseDefaults(base: TemplateSpec["base"]): TemplateSpec {
  return LIBRARY.find((t) => t.id === base)!;
}

export function newId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

// ---------------------------------------------------------------- numbers

const ONES = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
function words(n: number): string {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? "-" + ONES[n % 10] : "");
  if (n < 1000) return ONES[Math.floor(n / 100)] + " Hundred" + (n % 100 ? " and " + words(n % 100) : "");
  return String(n);
}
export function roman(n: number): string {
  const map: [number, string][] = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
  let out = "";
  for (const [v, s] of map) while (n >= v) { out += s; n -= v; }
  return out;
}

/** Chapter label for a heading component, e.g. "Chapter Seven", "7", "VII". */
export function formatChapterLabel(h: HeadingComponent, n: number | undefined, raw?: string): string {
  if (h.labelFormat === "none") return "";
  const num = n === undefined ? raw ?? "" : h.labelFormat === "words" ? words(n) : h.labelFormat === "roman" ? roman(n) : String(n);
  if (!num) return "";
  return h.labelPrefix ? `${h.labelPrefix} ${num}` : num;
}
