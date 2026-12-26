/**
 * How parts and volumes open, how chapter subtitles, the first paragraph after a break, and the
 * headings of front and back matter are set: the choices in a template and the CSS they become.
 * Missing choices leave the base style as it is.
 */
import type { Target } from "../render/html.js";
import { typeCss, type TypePart, type TypeSpecs } from "./type-spec.js";

export interface PartStyle {
  look: "style" | "numeral" | "left" | "capitals" | "title-only";
  number: "words" | "numerals" | "roman";
  place: "top" | "upper" | "middle";
}

export interface SectionStyles {
  /** Part and volume openings. */
  parts?: PartStyle;
  subtitle?: { style: "italic" | "regular" | "small-caps" | "caps"; size: "small" | "normal" | "large" };
  /** The first paragraph after a scene break or an internal number. */
  afterBreak?: "flush" | "indent" | "small-caps" | "drop-cap";
  /** Headings of the pages before and after the story. */
  matter?: "style" | "italic" | "capitals" | "left";
  /** Type details of these and of the running text, by element (see TYPE_PARTS). */
  types?: Partial<Record<SectionType, TypeSpecs>>;
}
export type SectionType = "body" | "subtitle" | "opening" | "parts" | "matter" | "headers" | "folios";
const HEADS = ["section.lb-front .lb-chapter-head .lb-title", "section.lb-back .lb-chapter-head .lb-title", "h1.lb-section-title"].join(", ");
export const SECTION_PARTS: Record<SectionType, Record<string, TypePart>> = {
  body: { main: { sel: "body", para: "p" } },
  subtitle: { main: { sel: ".lb-chapter-head .lb-subtitle" } },
  opening: { cap: { sel: "section.lb-chapter p.lb-opening::first-letter" }, line: { sel: "section.lb-chapter p.lb-opening::first-line" } },
  parts: { label: { sel: ".lb-part-head .lb-label, .lb-volume .lb-part-head .lb-label" }, title: { sel: ".lb-part-head .lb-title, .lb-volume .lb-part-head .lb-title" } },
  matter: { main: { sel: HEADS } },
  // In print these two stand in the page's margin, where print-html.ts puts them.
  headers: { main: { sel: ".lb-runhead" } },
  folios: { main: { sel: ".lb-folio" } },
};
/** The running text's details: before everything else, so that each element can differ. */
export const bodyTypeCss = (s: SectionStyles | undefined): string => typeCss(s?.types?.body, SECTION_PARTS.body);

export const PART_DEFAULT: PartStyle = { look: "style", number: "words", place: "upper" };

const PLACE = { top: "4%", upper: "32%", middle: "62%" };

export function sectionStyleCss(s: SectionStyles | undefined, headingFont: string, target: Target, scope = ""): string {
  if (!s) return "";
  const print = target === "print";
  const out: string[] = [];
  const rule = (sel: string, css: string) => out.push(`${sel.split(",").map((x) => scope + x.trim()).join(", ")} { ${css} }`);

  const p = s.parts;
  if (p) {
    if (print) rule(".lb-part-head, .lb-volume .lb-part-head", `padding-top: ${PLACE[p.place]};`);
    // A volume's own rules in the base style are more exact, so it is named as well.
    const label = ".lb-part-head .lb-label, .lb-volume .lb-part-head .lb-label", title = ".lb-part-head .lb-title, .lb-volume .lb-part-head .lb-title";
    const plain = "font-variant: normal; text-transform: none; letter-spacing: 0;";
    if (p.look === "numeral") {
      rule(label, `font-family: ${headingFont}; ${plain} font-size: 3.6em; font-weight: 300; line-height: 1; font-variant-numeric: lining-nums;`);
      rule(title, "font-size: 1.5em; font-style: normal; margin-top: 0.8em;");
    }
    if (p.look === "left") {
      rule(".lb-part-head, .lb-volume .lb-part-head", "text-align: left;");
      rule(".lb-part-head .lb-head-icon, .lb-part-head .lb-head-author", "text-align: left;");
      rule(label, "text-align: left; font-variant: normal; text-transform: uppercase; letter-spacing: 0.24em; font-size: 0.8em; font-weight: 600;");
      rule(title, "text-align: left; font-size: 2.2em; font-style: normal; font-weight: 400; border-top: 0.6pt solid currentColor; padding-top: 0.35em; margin-top: 0.4em;");
    }
    if (p.look === "capitals") {
      rule(label, "font-variant: normal; text-transform: uppercase; letter-spacing: 0.3em; font-size: 0.8em; font-weight: 600;");
      rule(title, "font-size: 1.25em; font-style: normal; font-weight: 400; text-transform: uppercase; letter-spacing: 0.2em; line-height: 1.5; margin-top: 1em;");
    }
    if (p.look === "title-only") rule(title, "margin-top: 0; font-size: 2.2em; font-style: normal;");
  }

  if (s.subtitle) {
    const plain = "font-variant: normal; text-transform: none; letter-spacing: 0;";
    rule(".lb-chapter-head .lb-subtitle", `${{
      italic: `font-style: italic; ${plain}`, regular: `font-style: normal; ${plain}`,
      "small-caps": "font-style: normal; font-variant: small-caps; text-transform: none; letter-spacing: 0.06em;",
      caps: "font-style: normal; font-variant: normal; text-transform: uppercase; letter-spacing: 0.18em;",
    }[s.subtitle.style]} font-size: ${{ small: 0.86, normal: 1, large: 1.25 }[s.subtitle.size] * (s.subtitle.style === "caps" ? 0.8 : 1)}em;`);
  }

  const after = ".lb-after-break";
  if (s.afterBreak === "indent") rule(`p.lb-first${after}`, "text-indent: 1.2em;");
  if (s.afterBreak === "small-caps") rule(`p${after}::first-line`, "font-variant: small-caps; letter-spacing: 0.05em;");
  if (s.afterBreak === "drop-cap") rule(`p${after}::first-letter`, print
    ? "initial-letter: 2; -webkit-initial-letter: 2; padding-right: 0.08em;"
    : "float: left; font-size: 2.4em; line-height: 0.85; margin: 0.04em 0.06em 0 0;");

  if (s.matter && s.matter !== "style") {
    rule(HEADS, {
      italic: "font-style: italic; font-size: 1.4em; font-weight: 400; text-transform: none; letter-spacing: 0;",
      capitals: "font-style: normal; font-size: 0.95em; font-weight: 600; text-transform: uppercase; letter-spacing: 0.24em; line-height: 1.5;",
      left: "font-style: normal; font-size: 1.4em; font-weight: 600; text-transform: none; letter-spacing: 0; text-align: left;",
    }[s.matter]);
  }
  for (const [k, specs] of Object.entries(s.types ?? {})) if (k !== "body") out.push(typeCss(specs, SECTION_PARTS[k as SectionType], scope));
  return out.join("\n");
}
