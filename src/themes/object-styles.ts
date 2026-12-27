/**
 * How the plainer blocks and the objects between them look: text blocks, subheadings, quotations,
 * verse, ornaments, lines, internal numbers and pictures. Like the looks in block-styles.ts, each
 * is the book's own choice, or a single block's once it is unlinked. The defaults add no CSS at
 * all: the block then looks as the template draws it.
 */
import type { TypeSpecs } from "./type-spec.js";

export type Face = "book" | "italic" | "sans";
export type Size = "small" | "normal" | "large";
/** Type details can go with any look (see type-spec.ts). */
export interface Typed { type?: TypeSpecs }
export interface TextLook extends Typed { face: Face; size: Size }
export interface SubLook extends Typed { look: "book" | "upright" | "italic" | "bold" | "small-caps" | "caps"; size: "book" | "small" | "medium" | "large"; rule: "none" | "below" }

export interface ObjectStyles {
  text: TextLook;
  inset: TextLook;
  aligned: TextLook;
  sub1: SubLook;
  sub2: SubLook;
  sub3: SubLook;
  quote: Typed & { face: Face; size: Size; margins: "narrow" | "medium" | "wide"; mark: "none" | "bar" | "rules" };
  verse: Typed & { face: Face; size: Size; place: "left" | "deep" | "center" };
  ornament: { size: Size; space: Size; shade: "black" | "grey" };
  line: { weight: "fine" | "thin" | "medium" | "thick"; shade: "grey" | "black"; align: "left" | "center" | "right"; space: Size };
  number: Typed & { look: "rules" | "plain" | "dashes" | "box"; figures: "arabic" | "roman" | "words"; size: Size; align: "left" | "center" | "right" };
  /** A scene header: a place, a time or a few words between two scenes of a chapter. */
  scene: Typed & { look: "none" | "rules" | "below" | "short" | "box" | "shade" | "dashes"; letter: "book" | "italic" | "bold" | "small-caps" | "caps"; size: Size; align: "left" | "center" | "right"; space: Size; figures: "none" | "arabic" | "roman" | "words"; numberAt: "above" | "beside" };
  picture: Typed & { border: "none" | "hairline" | "frame"; corners: "square" | "round"; caption: "italic" | "small-caps" | "plain-left" };
}
export type ObjectKind = keyof ObjectStyles;

const TEXT: TextLook = { face: "book", size: "normal" };
const SUB: SubLook = { look: "book", size: "book", rule: "none" };
export const OBJECT_DEFAULTS: ObjectStyles = {
  text: TEXT, inset: TEXT, aligned: TEXT, sub1: SUB, sub2: SUB, sub3: SUB,
  quote: { face: "book", size: "normal", margins: "medium", mark: "none" },
  verse: { face: "book", size: "normal", place: "left" },
  ornament: { size: "normal", space: "normal", shade: "black" },
  line: { weight: "fine", shade: "grey", align: "center", space: "normal" },
  number: { look: "rules", figures: "arabic", size: "normal", align: "center" },
  scene: { look: "rules", letter: "small-caps", size: "normal", align: "center", space: "normal", figures: "none", numberAt: "above" },
  picture: { border: "none", corners: "square", caption: "italic" },
};
export const OBJECT_KINDS = Object.keys(OBJECT_DEFAULTS) as ObjectKind[];
export const isObjectKind = (k: string): k is ObjectKind => k in OBJECT_DEFAULTS;
/** Typefaces that need the sans-serif's font files in the book. */
export const usesSans = (s: Partial<ObjectStyles> | undefined): boolean => OBJECT_KINDS.some((k) => (s?.[k] as { face?: Face } | undefined)?.face === "sans");

/** The element of each kind: in the book, and on the editor's page. */
const BOOK: Record<ObjectKind, string> = {
  text: ".lb-tblock.lb-tb-text", inset: ".lb-tblock.lb-tb-inset", aligned: ".lb-tblock.lb-tb-aligned", sub1: "h2.lb-h2", sub2: "h3.lb-h3", sub3: "h4.lb-h4",
  quote: "blockquote.lb-quote", verse: "div.lb-verse", ornament: "div.lb-scene-break", line: "hr.lb-divider.lb-divider", number: "div.lb-inum", scene: ".lb-tblock.lb-tb-scene", picture: "figure.lb-figure",
};
const EDITOR: Record<ObjectKind, string> = {
  text: `.tblock[data-kind="text"]`, inset: `.tblock[data-kind="inset"]`, aligned: `.tblock[data-kind="aligned"]`, sub1: "h2", sub2: "h3", sub3: "h4",
  quote: "blockquote", verse: ".verse", ornament: ".scene-break", line: ".ed-divider", number: ".ed-inum", scene: `.tblock[data-kind="scene"]`, picture: "figure.fig",
};
const SANS = `"Source Sans 3", "Segoe UI", Arial, sans-serif`;
const GREY = "#777";

/** The element of a kind: every linked one, or those with the own look `key`. */
export const objectEl = (kind: ObjectKind, editor: boolean, key?: string): string =>
  editor ? `.manuscript ${EDITOR[kind]}${key ? `[data-own="${key}"]` : ":not([data-own])"}` : `${BOOK[kind]}${key ? `.lb-own-${key}` : ""}`;

/** The CSS of one kind's look; `key` is an unlinked block's, missing = the linked ones of the whole book. */
export function objectCss(kind: ObjectKind, all: ObjectStyles, where: "print" | "epub" | "editor", scope = "", key?: string): string {
  // A scene header has no other style sheet of its own, so its defaults are written out too.
  if (!key && kind !== "scene" && JSON.stringify({ ...OBJECT_DEFAULTS[kind], ...all[kind], type: undefined }) === JSON.stringify(OBJECT_DEFAULTS[kind])) return "";
  const editor = where === "editor";
  const el = `${editor ? "" : scope}${objectEl(kind, editor, key)}`;
  const out: string[] = [];
  const rule = (css: string, inside = "") => { if (css) out.push(`${inside.split(",").map((i) => el + i).join(", ")} { ${css} }`); };
  const size = (s: Size, small: number, normal: number, large: number) => ({ small, normal, large })[s];
  const em = (n: number) => `${+n.toFixed(3)}em`;
  const lettering = (face: Face) => {
    rule(`font-family: ${face === "sans" ? SANS : "inherit"}; font-style: ${face === "italic" ? "italic" : "normal"};`);
    if (face === "italic") rule("font-style: normal;", " em");
  };
  /** The sans-serif looks bigger than the book's typeface at the same size. */
  const typeSize = (face: Face, n: number) => `font-size: ${em(face === "sans" ? n * 0.93 : n)};`;

  switch (kind) {
    case "text": case "inset": case "aligned": {
      const v = all[kind];
      lettering(v.face);
      rule(typeSize(v.face, size(v.size, 0.9, 1, 1.12)));
      break;
    }
    case "sub1": case "sub2": case "sub3": {
      const v = all[kind];
      const plain = "font-weight: 400; font-style: normal; font-variant: normal; text-transform: none; letter-spacing: 0;";
      rule({ book: "", upright: plain, italic: `${plain} font-style: italic;`, bold: `${plain} font-weight: 600;`, "small-caps": `${plain} font-variant: small-caps; letter-spacing: 0.05em;`, caps: `${plain} text-transform: uppercase; letter-spacing: 0.14em;` }[v.look]);
      if (v.size !== "book") rule(`font-size: ${{ small: 0.95, medium: 1.15, large: 1.45 }[v.size]}em;`);
      rule(v.rule === "below" ? "border-bottom: 0.75pt solid currentColor; padding-bottom: 0.25em;" : "border-bottom: 0; padding-bottom: 0;");
      break;
    }
    case "quote": {
      const v = all.quote, m = { narrow: 0.8, medium: 1.6, wide: 3.2 }[v.margins];
      lettering(v.face);
      rule(`${typeSize(v.face, size(v.size, 0.86, 0.94, 1))} margin: 0.9em ${m}em;`);
      rule({ none: "border: 0; padding: 0;", bar: "border: 0; border-left: 1.5pt solid currentColor; padding: 0 0 0 0.9em;", rules: "border: 0; border-top: 0.75pt solid currentColor; border-bottom: 0.75pt solid currentColor; padding: 0.55em 0;" }[v.mark]);
      break;
    }
    case "verse": {
      const v = all.verse;
      lettering(v.face);
      // Centred, the poem is as wide as its longest line, and its lines still begin together.
      rule(`${typeSize(v.face, size(v.size, 0.9, 1, 1.1))} ${v.place === "center" ? `margin: 0.9em auto; ${where === "epub" ? "display: table;" : "width: fit-content;"}` : `margin: 0.9em 0 0.9em ${v.place === "deep" ? 5 : 2}em; ${where === "epub" ? "display: block;" : "width: auto;"}`}`);
      break;
    }
    case "ornament": {
      const v = all.ornament, s = size(v.size, 0.72, 1, 1.45), own = editor ? 1.2 : 1;
      rule(`font-size: ${em(s * own)}; margin: ${em(size(v.space, 0.4, 0.9, 1.9) / s / own)} 0; color: ${v.shade === "grey" ? GREY : editor ? "#333" : "currentColor"};`, editor ? ":not(.plain)" : ":not(.lb-scene-plain)");
      if (!editor && v.shade === "grey") rule(`color: ${GREY};`, ":not(.lb-scene-plain) svg");
      break;
    }
    case "line": {
      const v = all.line, x = { fine: 1, thin: 1.5, medium: 3, thick: 6 }[v.weight];
      const at = editor ? " hr" : "", look = (l: string) => (editor ? `[data-look="${l}"] hr` : `.lb-${l}`);
      const pad = size(v.space, 0.35, 0.9, 1.9);
      // In the editor an unset line is faint; one with a look of its own shows its weight.
      const color = editor ? `border-top-color: ${v.shade === "black" ? "#000" : "#9a9488"};` : "";
      rule(`border-top-width: ${0.5 * x}pt; opacity: ${v.shade === "black" || editor ? 1 : 0.55}; ${color}`, at);
      rule(`border-top-width: ${{ fine: 1, thin: 1.5, medium: 2.25, thick: 3.5 }[v.weight]}pt;`, look("dotted"));
      rule(`border-top-width: ${+(0.6 * x).toFixed(2)}pt;`, look("dashed"));
      rule(`border-top-width: 0; height: ${+(0.6 * x).toFixed(2)}pt;`, look("dashdot"));
      if (editor) rule(`padding: ${pad * 0.7}em 0;`); else rule(`margin-top: ${pad}em; margin-bottom: ${pad}em;`);
      rule(`margin-left: ${v.align === "left" ? "0" : "auto"}; margin-right: ${v.align === "right" ? "0" : "auto"};`, at);
      break;
    }
    case "number": {
      const v = all.number, s = size(v.size, 1, 1.4, 2.1);
      rule(`font-size: ${em(s)}; margin: ${em((editor ? 3.4 : 4.48) / s)} 0 ${em((editor ? 1.7 : 2.24) / s)}; text-align: ${v.align};`);
      const edge = "0.75pt solid currentColor";
      rule({ rules: `min-width: 2.2em; padding: 0.2em 0.6em; border: 0; border-top: ${edge}; border-bottom: ${edge};`, plain: "min-width: 0; padding: 0; border: 0;", dashes: "min-width: 0; padding: 0; border: 0;", box: `min-width: 1.2em; padding: 0.2em 0.5em; border: ${edge};` }[v.look], " span");
      if (editor) rule(`content: ${v.look === "dashes" ? `"\\2013\\00a0" ` : ""}counter(inum${{ arabic: "", roman: ", upper-roman", words: ", wo-words" }[v.figures]})${v.look === "dashes" ? ` "\\00a0\\2013"` : ""};`, " span::before");
      else {
        rule(`content: ${v.look === "dashes" ? `"\\2013\\00a0"` : "none"};`, " span::before");
        rule(`content: ${v.look === "dashes" ? `"\\00a0\\2013"` : "none"};`, " span::after");
      }
      break;
    }
    case "scene": {
      const v = all.scene, box = editor ? " > .tb-body" : " > .lb-scene-in", line = `${box} > p`, no = editor ? `${box}::before` : `${box} > .lb-scene-no`;
      const gap = size(v.space, 0.9, 1.7, 3), edge = "0.75pt solid currentColor", narrow = v.look === "short" || v.look === "box";
      rule(`margin-top: ${em(gap)}; margin-bottom: ${em(gap * 0.55)}; line-height: 1.35; text-align: ${v.align}; ${where === "print" ? "break-after: avoid; page-break-after: avoid; break-inside: avoid; page-break-inside: avoid;" : ""}`);
      const pad = { none: "border: 0; padding: 0; background: none;", rules: `border: 0; border-top: ${edge}; border-bottom: ${edge}; padding: 0.45em 0; background: none;`, below: `border: 0; border-bottom: ${edge}; padding: 0 0 0.3em; background: none;`, short: `border: 0; border-top: ${edge}; border-bottom: ${edge}; padding: 0.35em 0.9em; background: none;`, box: `border: ${edge}; padding: 0.4em 1.1em; background: none;`, shade: "border: 0; background: #ececec; -webkit-print-color-adjust: exact; print-color-adjust: exact; padding: 0.4em 0.9em;", dashes: "border: 0; padding: 0; background: none;" }[v.look];
      // As wide as its words, or as the text.
      const side = (a: string) => `margin-left: ${a === "left" ? "0" : "auto"}; margin-right: ${a === "right" ? "0" : "auto"};`;
      rule(`${pad} ${narrow ? `${where === "epub" ? "display: table;" : "width: fit-content;"} ${side(v.align)}` : `${where === "epub" ? "display: block;" : "width: auto;"} margin-left: 0; margin-right: 0;`}`, box);
      if (narrow) for (const a of ["left", "center", "right"]) rule(side(a), (editor ? `[data-align="${a}"]` : `.lb-align-${a}`) + box);
      const plain = "font-style: normal; font-weight: 400; font-variant: normal; text-transform: none; letter-spacing: 0;", n = size(v.size, 0.85, 1, 1.25);
      const letters = `${plain} ${{ book: "", italic: "font-style: italic;", bold: "font-weight: 700;", "small-caps": "font-variant: small-caps; letter-spacing: 0.06em;", caps: "text-transform: uppercase; letter-spacing: 0.14em;" }[v.letter]} font-size: ${em(v.letter === "caps" ? n * 0.84 : n)};`;
      rule(`margin: 0; text-indent: 0; text-align: inherit; hyphens: none; -webkit-hyphens: none; ${letters}`, line);
      rule(`margin-top: 0.1em; ${plain} font-size: ${em(n * 0.9)}; ${v.letter === "italic" ? "" : "font-style: italic;"}`, `${line} + p`);
      if (v.figures !== "none" && v.numberAt === "above") rule(`${editor ? "content: var(--scene-no); display: block;" : ""} text-indent: 0; margin: 0 0 0.15em; font-variant-numeric: lining-nums; ${letters}`, no);
      // In the book the first line has a class: Paged.js loses characters drawn on a :first-of-type.
      const first = editor ? `${line}:first-of-type` : `${line}.lb-scene-1`;
      const dash = v.look === "dashes", beside = editor && v.figures !== "none" && v.numberAt === "beside";
      // On the editor's page the number is drawn, not text; in the book it stands in the line.
      if (dash || beside || !editor) rule(`content: ${dash ? `"\\2014\\00a0" ` : beside ? "" : "none"}${beside ? `var(--scene-no) ".\\00a0"` : ""};`, `${first}::before`);
      if (dash || !editor) rule(`content: ${dash ? `"\\00a0\\2014"` : "none"};`, `${first}::after`);
      break;
    }
    case "picture": {
      const v = all.picture, img = editor ? " .fig-box img" : " img", cap = editor ? " .fig-caption" : " figcaption";
      rule(`border-radius: ${v.corners === "round" ? "7pt" : "0"};`, img);
      // The book's border and caption are in the template's picture settings.
      if (!key) break;
      rule({ none: "border: 0; padding: 0;", hairline: "border: 0.5pt solid #444; padding: 0; box-sizing: border-box;", frame: "border: 0.5pt solid #444; padding: 0.35em; background: #fff; box-sizing: border-box;" }[v.border], img);
      rule({ italic: `font-style: italic; font-variant: normal; letter-spacing: 0; ${editor ? "text-align: center;" : ""}`, "small-caps": "font-style: normal; font-variant: small-caps; letter-spacing: 0.05em;", "plain-left": "font-style: normal; font-variant: normal; letter-spacing: 0; text-align: left;" }[v.caption], cap);
      break;
    }
  }
  return out.join("\n");
}
