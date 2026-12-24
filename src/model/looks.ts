/**
 * How the special pages and sections (everything but chapters) are set.
 *
 * A section's look is a handful of choices: alignment, place on the page, size and so on.
 * Each kind of section has ready-made layouts, which are named sets of those choices, and
 * "custom", which keeps the author's own. A section with no layout chosen looks exactly as
 * its book style sets it, and adds nothing to the exported files.
 */
import type { LookAlign, Section, SectionKind, SectionLook } from "./types.js";

export interface SectionLayout { id: string; name: string; description: string; look: SectionLook }

type Field = keyof SectionLook;

// ------------------------------------------------------------------ what each kind can change

/** The choices of each kind, in the order they are shown, with the values its book style gives. */
const BASE: Partial<Record<SectionKind, SectionLook>> = (() => {
  const title: SectionLook = { place: "upper", align: "center", size: "normal", letter: "style", rules: "none", ornament: "none" };
  const quote: SectionLook = { place: "upper", align: "center", width: "full", size: "normal", letter: "italic", rules: "none", ornament: "none" };
  const prose: SectionLook = { head: "center", align: "justify", width: "full", size: "normal", rules: "none" };
  return {
    copyright: { place: "bottom", align: "left", width: "full", size: "normal", rules: "none", lead: "none" },
    "title-page": title, "half-title": title, part: title, volume: title,
    dedication: quote, epigraph: quote,
    testimonials: { ...prose, letter: "style" },
    toc: { head: "center", size: "normal", leaders: "none", rules: "none" },
    acknowledgements: prose, "about-author": prose, "also-by": prose, uncategorized: prose, endnotes: prose,
  };
})();

/** Kinds set as one block on a page of their own, which can sit at its top, middle or foot. */
const PLACED: SectionKind[] = ["copyright", "title-page", "half-title", "dedication", "epigraph", "part", "volume"];

// ------------------------------------------------------------------ the layouts

const L = (id: string, name: string, description: string, look: SectionLook = {}): SectionLayout => ({ id, name, description, look });

const CLASSIC = L("classic", "Classic", "As the book's style sets it.");

const TITLES = [
  CLASSIC,
  L("middle", "Centre of page", "In the middle of the page.", { place: "middle" }),
  L("left", "Left aligned", "Everything aligned left.", { align: "left" }),
  L("ruled", "Ruled", "The title between two thin rules.", { rules: "lines" }),
  L("caps", "Small capitals", "The title in small capitals.", { letter: "caps" }),
  L("ornament", "Ornament", "With the book's scene-break ornament.", { ornament: "show" }),
  L("framed", "Framed", "A thin frame round the page.", { rules: "frame", place: "middle" }),
];

const QUOTES = [
  CLASSIC,
  L("middle", "Centre of page", "In the middle of the page.", { place: "middle" }),
  L("roman", "Upright", "Upright letters instead of italics.", { letter: "roman" }),
  L("right", "Right aligned", "A narrow column on the right.", { align: "right", width: "narrow" }),
  L("ruled", "Ruled", "Between two thin rules.", { rules: "lines", width: "narrow" }),
  L("ornament", "Ornament", "Under the book's scene-break ornament.", { ornament: "show" }),
  L("caps", "Small capitals", "In small capitals.", { letter: "caps" }),
];

const PROSE = [
  CLASSIC,
  L("left", "Heading left", "The heading aligned left.", { head: "left" }),
  L("ruled", "Ruled heading", "A thin rule under the heading.", { rules: "lines" }),
  L("centred", "Centred", "Every line centred.", { align: "center" }),
  L("narrow", "Narrow column", "A narrower column in the middle of the page.", { width: "narrow" }),
  L("fine", "Compact", "Smaller type.", { size: "small" }),
];

const LAYOUTS: Partial<Record<SectionKind, SectionLayout[]>> = {
  copyright: [
    L("classic", "Classic", "Small type, aligned left."),
    L("centred", "Centred", "Every line centred on the page.", { align: "center" }),
    L("ruled", "Ruled", "Centred between two thin rules.", { align: "center", rules: "lines" }),
    L("caps", "Small capitals", "The copyright line in small capitals.", { lead: "caps" }),
    L("narrow", "Narrow column", "A narrow column on the left.", { width: "narrow" }),
    L("fine", "Fine print", "Smaller, tighter type for long texts.", { size: "small", align: "justify" }),
  ],
  "title-page": TITLES, "half-title": TITLES, part: TITLES, volume: TITLES,
  dedication: QUOTES, epigraph: QUOTES,
  testimonials: [
    CLASSIC,
    L("centred", "Centred", "Every quotation centred.", { align: "center" }),
    L("ruled", "Ruled", "A thin rule between quotations.", { rules: "lines" }),
    L("italic", "Italic", "Quotations in italics.", { letter: "italic" }),
    L("narrow", "Narrow column", "A narrower column in the middle of the page.", { width: "narrow" }),
    L("left", "Heading left", "The heading and quotations aligned left.", { head: "left", align: "left" }),
    L("fine", "Compact", "Smaller type, to fit more on a page.", { size: "small" }),
  ],
  toc: [
    CLASSIC,
    L("dots", "Dotted leaders", "Dots lead from each title to its page number.", { leaders: "dots" }),
    L("ruled", "Ruled", "A thin rule under every entry.", { rules: "lines" }),
    L("left", "Heading left", "The heading aligned left.", { head: "left" }),
    L("fine", "Compact", "Smaller type, for a long list.", { size: "small" }),
    L("large", "Spacious", "Larger type, for a short list.", { size: "large" }),
  ],
  acknowledgements: PROSE, "about-author": PROSE, "also-by": PROSE, uncategorized: PROSE, endnotes: PROSE,
};

/** The layouts of a kind of section, without "custom"; empty for chapters and picture pages. */
export const layoutsOf = (kind: SectionKind): SectionLayout[] => LAYOUTS[kind] ?? [];

// ------------------------------------------------------------------ a section's look

type Looked = Pick<Section, "kind" | "layout" | "look" | "vAlign">;

/** The values a section starts from. Copyright pages kept their place as `vAlign` before looks existed. */
function baseOf(s: Looked): SectionLook {
  const b = BASE[s.kind] ?? {};
  return s.kind === "copyright" && s.vAlign ? { ...b, place: s.vAlign } : b;
}

/** Every choice of a section, filled in. */
export function lookOf(s: Looked): SectionLook {
  const chosen = s.layout === "custom" ? s.look : layoutsOf(s.kind).find((l) => l.id === s.layout)?.look;
  return { ...baseOf(s), ...chosen };
}

/** The layout shown as chosen. */
export const layoutId = (s: Looked): string => (s.layout === "custom" || layoutsOf(s.kind).some((l) => l.id === s.layout) ? s.layout! : "classic");

/** The choices that differ from the book's style. */
function changes(s: Looked): [Field, string][] {
  const base = BASE[s.kind];
  if (!base) return [];
  const look = lookOf(s);
  return (Object.keys(base) as Field[]).filter((f) => look[f] !== base[f]).map((f) => [f, look[f]!]);
}

/** True when the section's content sits in the wrapper that places it on the page. */
export const isPlaced = (s: Looked) => PLACED.includes(s.kind) && (s.kind === "copyright" || changes(s).length > 0);

/** Classes for the section's element; none when it follows the book's style. */
export function lookClasses(s: Looked): string[] {
  const ch = changes(s);
  const placed = isPlaced(s);
  if (!ch.length && !placed) return [];
  const look = lookOf(s);
  const out = ["lb-look", ...ch.filter(([f]) => f !== "place" && f !== "width").map(([f, v]) => `lk-${f}-${v}`)];
  if (placed) out.push(`lk-place-${look.place}`);
  if (look.width === "narrow") out.push(`lk-narrow-${narrowSide(look.align)}`);
  return out;
}

/** A narrow column stands on the side its text is aligned to; justified text in the middle. */
const narrowSide = (a: LookAlign | undefined) => (a === "left" || a === "right" ? a : "center");

// ------------------------------------------------------------------ CSS

/** Shared by print, ebook and the gallery's small pages. Plain selectors only, for old e-readers. */
export function lookCss(print: boolean): string {
  /** `cls` on the section, applied to each of `inside`. */
  const at = (cls: string, inside: string[], css: string) => `${inside.map((i) => `section.lb-look.${cls} ${i}`).join(", ")} { ${css} }`;
  const TEXT = [".lb-lk-in p", ".lb-lk-in h1", ".lb-lk-in blockquote", ".lb-body p", ".lb-testimonials-text p"];
  const TITLE = [".lb-book-title", ".lb-half-title", ".lb-part-head .lb-title"];
  const WORDS = [".lb-dedication-text", ".lb-epigraph-text", ".lb-testimonials-text"];
  const FLOW = [".lb-body", ".lb-testimonials-text", "ol.lb-toc"];
  const HEAD = ["h1.lb-section-title", ".lb-chapter-head", ".lb-chapter-head .lb-title"];
  const RULE = "0.5pt solid currentColor";
  const align = (a: LookAlign) => at(`lk-align-${a}`, TEXT, `text-align: ${a};${a === "justify" ? "" : " text-indent: 0;"}`);
  return `
/* --- looks of special sections (see src/model/looks.ts) --- */
${print
    ? `.lb-lk { display: flex; flex-direction: column; box-sizing: border-box; min-height: calc(var(--pagedjs-pagebox-height) - var(--pagedjs-margin-top) - var(--pagedjs-margin-bottom) - 6pt); }
${at("lk-place-top", [".lb-lk"], "justify-content: flex-start;")}
${at("lk-place-upper", [".lb-lk"], "justify-content: flex-start; padding-top: 30%;")}
${at("lk-place-middle", [".lb-lk"], "justify-content: center;")}
${at("lk-place-bottom", [".lb-lk"], "justify-content: flex-end;")}`
    : `.lb-lk { margin-top: 3em; }`}
/* The wrapper places the text, so the text's own space above goes. */
section .lb-lk .lb-book-title, section .lb-lk h1.lb-half-title, section .lb-lk .lb-dedication-text, section .lb-lk .lb-epigraph-text, section .lb-lk .lb-part-head { margin-top: 0; padding-top: 0; }
${(["left", "center", "right", "justify"] as const).map(align).join("\n")}
${(["left", "right"] as const).map((a) => at(`lk-head-${a}`, HEAD, `text-align: ${a};`)).join("\n")}
${at("lk-letter-roman", [...TITLE, ...WORDS], "font-style: normal; font-variant: normal;")}
${at("lk-letter-italic", [...TITLE, ...WORDS], "font-style: italic; font-variant: normal;")}
${at("lk-letter-caps", [...TITLE, ...WORDS], "font-style: normal; font-variant: small-caps; letter-spacing: 0.06em;")}
${at("lk-lead-caps", [".lb-copyright-text p:first-child"], "font-variant: small-caps; letter-spacing: 0.06em; font-size: 1.12em;")}
${at("lk-size-small", [".lb-lk-in"], "font-size: 0.86em;")}
${at("lk-size-large", [".lb-lk-in"], "font-size: 1.2em;")}
${at("lk-size-small", FLOW, "font-size: 0.88em;")}
${at("lk-size-large", FLOW, "font-size: 1.14em;")}
${at("lk-size-large", ["ol.lb-toc li"], "margin-top: 0.6em; margin-bottom: 0.6em;")}
${at("lk-size-small", ["ol.lb-toc li", ".lb-copyright-text p"], "margin-bottom: 0.45em; line-height: 1.35;")}
${(["left", "center", "right"] as const).map((a) => at(`lk-narrow-${a}`, [".lb-lk-in", ".lb-body", ".lb-testimonials-text"], `width: 64%; margin-left: ${a === "left" ? "0" : "auto"}; margin-right: ${a === "right" ? "0" : "auto"};`)).join("\n")}
${at("lk-rules-lines", [".lb-copyright-text", ".lb-dedication-text", ".lb-epigraph-text", ".lb-part-head"], `border-top: ${RULE}; border-bottom: ${RULE}; padding: 1em 0;`)}
section.lb-look.lk-rules-lines .lb-lk .lb-dedication-text, section.lb-look.lk-rules-lines .lb-lk .lb-epigraph-text, section.lb-look.lk-rules-lines .lb-lk .lb-part-head { padding-top: 1em; }
${at("lk-rules-lines", [".lb-book-title", ".lb-half-title"], `border-top: ${RULE}; border-bottom: ${RULE}; padding: 0.45em 0;`)}
${at("lk-rules-lines", [".lb-copyright-text p:last-child", ".lb-dedication-text p:last-child", ".lb-epigraph-text p:last-child"], "margin-bottom: 0;")}
${at("lk-rules-lines", [".lb-testimonials-text blockquote + blockquote"], `border-top: ${RULE}; padding-top: 1.1em;`)}
${at("lk-rules-lines", ["ol.lb-toc a"], `border-bottom: ${RULE}; padding-bottom: 0.3em;`)}
${at("lk-rules-lines", [".lb-chapter-head .lb-title"], `border-bottom: ${RULE}; padding-bottom: 0.5em;`)}
${at("lk-rules-frame", [".lb-lk"], `border: ${RULE}; padding: 1.6em;`)}
.lb-lk-orn { margin: 1.5em 0; line-height: 1; text-align: center; text-indent: 0; }
${(["left", "right"] as const).map((a) => at(`lk-align-${a}`, [".lb-lk-orn"], `text-align: ${a};`)).join("\n")}
${print ? `/* Leaders fill the space between a title and its page number. */
${at("lk-leaders-dots", ["ol.lb-toc-page-last .lb-toc-title"], "display: flex; align-items: baseline;")}
${at("lk-leaders-dots", ["ol.lb-toc-page-last .lb-toc-title::after"], `content: ""; flex: 1; min-width: 1.5em; margin-left: 0.5em; border-bottom: 1pt dotted currentColor; opacity: 0.6;`)}` : ""}
`;
}

// ------------------------------------------------------------------ the choices, as shown in the app

export const LOOK_FIELDS: Record<Field, { label: string; values: [string, string][] }> = {
  place: { label: "Position", values: [["top", "Top"], ["upper", "Upper third"], ["middle", "Middle"], ["bottom", "Bottom"]] },
  head: { label: "Heading", values: [["left", "Left"], ["center", "Centred"], ["right", "Right"]] },
  align: { label: "Alignment", values: [["left", "Left"], ["center", "Centred"], ["right", "Right"], ["justify", "Justified"]] },
  width: { label: "Width", values: [["full", "Full"], ["narrow", "Narrow"]] },
  size: { label: "Size", values: [["small", "Small"], ["normal", "Normal"], ["large", "Large"]] },
  letter: { label: "Lettering", values: [["style", "Book style"], ["roman", "Upright"], ["italic", "Italic"], ["caps", "Small capitals"]] },
  lead: { label: "First line", values: [["none", "Plain"], ["caps", "Small capitals"]] },
  leaders: { label: "Leaders", values: [["none", "None"], ["dots", "Dots"]] },
  rules: { label: "Rules", values: [["none", "None"], ["lines", "Lines"], ["frame", "Frame"]] },
  ornament: { label: "Ornament", values: [["none", "None"], ["show", "Show"]] },
};

/** The choices offered for a section, each with its values. */
export function fieldsOf(kind: SectionKind): { field: Field; label: string; values: [string, string][] }[] {
  const base = BASE[kind];
  if (!base) return [];
  return (Object.keys(LOOK_FIELDS) as Field[]).filter((f) => base[f] !== undefined).map((field) => ({
    field, label: LOOK_FIELDS[field].label,
    values: LOOK_FIELDS[field].values.filter(([v]) => (v !== "frame" || PLACED.includes(kind)) && (v !== "style" || base[field] === "style") && (field !== "align" || v !== "justify" || !TITLE_KINDS.includes(kind))),
  }));
}
const TITLE_KINDS: SectionKind[] = ["title-page", "half-title", "part", "volume"];
