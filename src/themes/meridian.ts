/**
 * Meridian: a contemporary style. Crimson Pro text, a large light numeral over a
 * hairline rule, tracked capital chapter titles and a small-caps lead-in.
 * Page numbers sit in the outer top corner beside the running head. Chapters
 * start on the next page, left or right, which saves paper.
 */
import type { Section } from "../model/types.js";
import { labelToNumber, numberToWords, type Target } from "../render/html.js";
import { fontsource, type Theme } from "./theme.js";

const ORNAMENT = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 10" width="3em" height="0.5em" aria-hidden="true"><circle cx="10" cy="5" r="1.6" fill="currentColor"/><circle cx="30" cy="5" r="1.6" fill="currentColor"/><circle cx="50" cy="5" r="1.6" fill="currentColor"/></svg>`;

export const meridian: Theme = {
  id: "meridian",
  name: "Meridian",
  description: "Contemporary: large chapter numerals, tracked capitals, airy layout.",
  fonts: [
    fontsource("crimson-pro", "Crimson Pro", 400, "normal"),
    fontsource("crimson-pro", "Crimson Pro", 400, "italic"),
    fontsource("crimson-pro", "Crimson Pro", 600, "normal"),
    fontsource("crimson-pro", "Crimson Pro", 600, "italic"),
    fontsource("crimson-pro", "Crimson Pro", 300, "normal"),
    fontsource("cormorant-garamond", "Cormorant Garamond", 300, "normal"),
    fontsource("cormorant-garamond", "Cormorant Garamond", 500, "normal"),
  ],
  runningHeads: { verso: "title", recto: "chapter", folio: "top-outside" },
  chaptersOnRecto: false,
  bodySize: (w) => (w <= 5.25 ? 11 : w <= 5.5 ? 11.5 : 12),
  formatLabel(s: Section) {
    const n = labelToNumber(s.label);
    if (s.kind === "part") return `Part ${n ? numberToWords(n) : s.label ?? ""}`.trim();
    if (s.kind !== "chapter" || !s.label) return "";
    return n ? String(n) : s.label;
  },
  sceneBreak: () => ORNAMENT,
  css(target: Target) {
    const print = target === "print";
    return `
body { font-family: "Crimson Pro", Georgia, serif; line-height: 1.4; }
h1, h2, .lb-book-title, .lb-chapter-head .lb-label, .lb-part-head .lb-title { font-family: "Cormorant Garamond", "Crimson Pro", Georgia, serif; }
.lb-chapter-head { text-align: center; ${print ? "padding-top: 14%; margin-bottom: 2.4em;" : "margin: 2.5em 0 2em;"} }
.lb-chapter-head .lb-label { font-family: "Crimson Pro", Georgia, serif; font-variant-numeric: lining-nums; text-indent: 0; text-align: center; font-size: 4em; font-weight: 300; line-height: 1; }
.lb-chapter-head .lb-label::after { content: ""; display: block; width: 1.1em; margin: 0.28em auto 0; border-top: 0.012em solid currentColor; }
.lb-chapter-head .lb-title { margin-top: 1em; font-family: "Crimson Pro", Georgia, serif; font-size: 0.86em; font-weight: 600; text-transform: uppercase; letter-spacing: 0.24em; line-height: 1.5; }
.lb-chapter-head .lb-title-empty { display: none; }
.lb-chapter-head .lb-subtitle { margin-top: 0.4em; text-indent: 0; text-align: center; font-style: italic; }
section.lb-chapter p.lb-opening::first-line { font-variant: small-caps; text-transform: lowercase; letter-spacing: 0.08em; }
.lb-part-head .lb-label { font-variant: normal; text-transform: uppercase; letter-spacing: 0.3em; font-size: 0.8em; font-weight: 600; }
.lb-part-head .lb-title { font-size: 2.6em; font-weight: 300; }
.lb-title-page .lb-book-title { font-weight: 300; font-size: 3em; }
.lb-title-page .lb-book-author { font-weight: 600; font-size: 0.9em; letter-spacing: 0.3em; }
h1.lb-section-title { font-weight: 300; font-size: 2em; }
.lb-runhead { text-transform: uppercase; letter-spacing: 0.2em; font-size: 0.72em; }
`;
  },
};
