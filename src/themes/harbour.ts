/**
 * Harbour: a classic literary style. Garamond text, "Chapter One" spelled out in
 * spaced small capitals, italic chapter titles, a three-line drop cap and a
 * small-caps opening line.
 */
import type { Section } from "../model/types.js";
import { labelToNumber, numberToWords, type Target } from "../render/html.js";
import { fontsource, type Theme } from "./theme.js";

const ORNAMENT = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 12" width="5.5em" height="0.55em" aria-hidden="true"><path d="M2 6H50M70 6H118" stroke="currentColor" stroke-width="0.7" fill="none"/><path d="M60 1.2L64.8 6L60 10.8L55.2 6Z" fill="currentColor"/><circle cx="51.5" cy="6" r="1.1" fill="currentColor"/><circle cx="68.5" cy="6" r="1.1" fill="currentColor"/></svg>`;

export const harbour: Theme = {
  id: "harbour",
  name: "Harbour",
  description: "Classic literary: Garamond, spelled-out chapter numbers, drop caps.",
  fonts: [
    fontsource("eb-garamond", "EB Garamond", 400, "normal"),
    fontsource("eb-garamond", "EB Garamond", 400, "italic"),
    fontsource("eb-garamond", "EB Garamond", 600, "normal"),
    fontsource("eb-garamond", "EB Garamond", 600, "italic"),
  ],
  runningHeads: { verso: "author", recto: "title", folio: "bottom-center" },
  bodySize: (w) => (w <= 5.25 ? 10.75 : w <= 5.5 ? 11 : 11.5),
  formatLabel(s: Section) {
    const n = labelToNumber(s.label);
    if (s.kind === "part") return `Part ${n ? numberToWords(n) : s.label ?? ""}`.trim();
    if (s.kind === "volume") return `Volume ${n ? numberToWords(n) : s.label ?? ""}`.trim();
    if (s.kind !== "chapter" || !s.label) return "";
    return `Chapter ${n ? numberToWords(n) : s.label}`;
  },
  sceneBreak: () => ORNAMENT,
  css(target: Target) {
    const print = target === "print";
    return `
body { font-family: "EB Garamond", Garamond, Georgia, serif; line-height: 1.36; }
.lb-chapter-head { text-align: center; ${print ? "padding-top: 20%; margin-bottom: 2.6em;" : "margin: 3em 0 2.2em;"} }
.lb-chapter-head .lb-label { text-indent: 0; text-align: center; font-variant: small-caps; text-transform: lowercase; letter-spacing: 0.22em; font-size: 1em; }
.lb-chapter-head .lb-title { margin-top: 0.5em; font-size: 1.55em; font-style: italic; line-height: 1.2; }
.lb-chapter-head .lb-title-empty { display: none; }
.lb-chapter-head .lb-subtitle { margin-top: 0.5em; text-indent: 0; text-align: center; font-style: italic; }
section.lb-chapter p.lb-opening::first-line { font-variant: small-caps; letter-spacing: 0.04em; }
${print
  ? `section.lb-chapter p.lb-opening::first-letter { initial-letter: 3; -webkit-initial-letter: 3; padding-right: 0.08em; font-weight: 400; }`
  : `section.lb-chapter p.lb-opening::first-letter { float: left; font-size: 3.4em; line-height: 0.85; margin: 0.04em 0.06em 0 0; }`}
.lb-part-head .lb-title { font-style: italic; }
.lb-title-page .lb-book-title { font-weight: 400; letter-spacing: 0.02em; }
.lb-runhead { font-variant: small-caps; text-transform: lowercase; letter-spacing: 0.14em; }
`;
  },
};
