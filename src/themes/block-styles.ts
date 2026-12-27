/**
 * How lists, tables and set-apart blocks (callouts, notes, letters, conversations) look: the
 * choices in a template, and the CSS they become. The print book, the ebook, the editor's page
 * and the style designer's samples all take it from here, each with its own class names.
 */
import type { Block, TextBlock, TextBlockLook } from "../model/types.js";
import { isObjectKind, OBJECT_DEFAULTS, OBJECT_KINDS, objectCss, objectEl, type ObjectStyles, type Typed } from "./object-styles.js";
import { typeCss, typeKey, type TypePart, type TypeSpecs } from "./type-spec.js";

export interface BlockStyles extends ObjectStyles {
  list: Typed & { bullet: "disc" | "circle" | "square" | "dash"; number: "decimal" | "alpha" | "roman"; spacing: "tight" | "open" };
  table: Typed & { look: "lines" | "rules" | "grid" | "stripes"; width: "auto" | "full" };
  /**
   * "bar" has a rule at the side, "rules" one above and one below. A title is the callout's first
   * paragraph, with the role "callout-title": "above" the text, or in a "band" of its own, which
   * the background then colours. An empty title is not printed. Only a box can have a shadow.
   */
  callout: Typed & { kind: "box" | "bar" | "rules"; corners: "square" | "round"; border: "none" | "thin" | "medium" | "thick"; pad: "small" | "medium" | "large"; fill: "none" | "pale" | "light" | "medium"; shadow: "none" | "soft" | "strong" | "solid"; title: "none" | "above" | "band" };
  note: Typed & { look: "note" | "letter" | "card"; font: "hand" | "flowing" | "neat" | "type" | "italic" | "book" };
  chat: Typed & { look: "bubbles" | "outline" | "plain" };
}

export const BLOCK_STYLE_DEFAULTS: BlockStyles = {
  ...OBJECT_DEFAULTS,
  list: { bullet: "disc", number: "decimal", spacing: "tight" },
  table: { look: "lines", width: "auto" },
  callout: { kind: "box", corners: "square", border: "none", pad: "medium", fill: "light", shadow: "none", title: "none" }, note: { look: "note", font: "hand" }, chat: { look: "bubbles" },
};

/** A template's choices, with the defaults where it has none. */
export function blockStyles(b: Partial<BlockStyles> | undefined): BlockStyles {
  const d = BLOCK_STYLE_DEFAULTS;
  const objects = Object.fromEntries(OBJECT_KINDS.map((k) => [k, { ...d[k], ...b?.[k] }])) as unknown as ObjectStyles;
  return { ...d, ...b, ...objects, list: { ...d.list, ...b?.list }, table: { ...d.table, ...b?.table }, note: { ...d.note, ...noteStyle(b?.note) }, callout: { ...d.callout, ...calloutStyle(b?.callout) }, chat: { ...d.chat, ...chatStyle(b?.chat) } };
}

/** The kinds of callout to start from; each can then be changed. */
export const CALLOUT_KINDS = {
  shade: { kind: "box", corners: "square", border: "none", pad: "medium", fill: "light", shadow: "none", title: "none" },
  box: { kind: "box", corners: "square", border: "thin", pad: "medium", fill: "none", shadow: "none", title: "none" },
  title: { kind: "box", corners: "square", border: "thin", pad: "medium", fill: "light", shadow: "none", title: "band" },
  bar: { kind: "bar", corners: "square", border: "medium", pad: "medium", fill: "none", shadow: "none", title: "none" },
  rules: { kind: "rules", corners: "square", border: "thin", pad: "medium", fill: "none", shadow: "none", title: "none" },
} as const satisfies Record<string, BlockStyles["callout"]>;
/** Which of them a callout is now: a box with a background is a solid one. */
export const calloutKind = (c: BlockStyles["callout"]): keyof typeof CALLOUT_KINDS => (c.kind !== "box" ? c.kind : c.title === "band" ? "title" : c.fill === "none" ? "box" : "shade");
// In older books a callout's look was one word, and so were a note's and a conversation's; later a
// title made it a kind of its own.
function calloutStyle(c: unknown): Partial<BlockStyles["callout"]> | undefined {
  if (typeof c === "string") return CALLOUT_KINDS[c as keyof typeof CALLOUT_KINDS];
  const v = c as { kind?: string } | undefined;
  return (v?.kind === "title" ? { ...v, kind: "box", title: "band" } : v) as Partial<BlockStyles["callout"]> | undefined;
}
const chatStyle = (c: unknown): BlockStyles["chat"] | undefined => (typeof c === "string" ? { look: c } : c) as BlockStyles["chat"] | undefined;
const noteStyle = (n: unknown): Partial<BlockStyles["note"]> | undefined => typeof n === "string"
  ? (n === "card" ? { look: "card", font: "book" } : { look: "note", font: n === "italic" ? "italic" : "hand" })
  : n as BlockStyles["note"] | undefined;

/**
 * Letters used to be a kind of block of their own; now they are one of a written note's looks.
 * A letter from an older book keeps the look it had. `all` is the book's own choice for letters.
 */
export function upgradeLetters(blocks: Block[], all?: string) {
  for (const b of blocks) {
    if (b.type === "list") b.items.forEach((it) => upgradeLetters(it, all));
    else if (b.type === "table") b.rows.forEach((r) => r.forEach((c) => upgradeLetters(c.blocks, all)));
    else if (b.type === "blockquote" || b.type === "text-block") upgradeLetters(b.blocks, all);
    if (b.type === "text-block" && (b.look as string) === "letter") {
      const was = (b.own as { letter?: string } | undefined)?.letter ?? all;
      b.look = "note";
      b.own = { note: { look: "letter", font: was === "italic" || was === "hand" ? was : "book" } };
    }
  }
}

/** Slices used to be kept in the text; now there is one between any two blocks anyway. They never printed, so older books lose nothing. */
export function dropSlices(blocks: Block[]): Block[] {
  return blocks.filter((b) => !(b.type === "divider" && b.look === "slice")).map((b) => (b.type === "blockquote" ? { ...b, blocks: dropSlices(b.blocks) } : b));
}

/** What an unlinked block can have a look of its own for. */
export type OwnKind = keyof BlockStyles;
export const OWN_NAME: Record<OwnKind, { one: string; all: string }> = {
  list: { one: "list", all: "lists" }, table: { one: "table", all: "tables" }, callout: { one: "callout", all: "callouts" },
  note: { one: "note", all: "written notes" }, chat: { one: "conversation", all: "conversations" },
  text: { one: "text block", all: "text blocks" }, inset: { one: "inset", all: "insets" }, aligned: { one: "alignment block", all: "alignment blocks" },
  sub1: { one: "subheading", all: "level 1 subheadings" }, sub2: { one: "subheading", all: "level 2 subheadings" }, sub3: { one: "subheading", all: "level 3 subheadings" },
  quote: { one: "quotation", all: "block quotations" }, verse: { one: "verse", all: "verse" }, ornament: { one: "ornament", all: "ornaments" }, line: { one: "line", all: "horizontal lines" },
  number: { one: "number", all: "internal numbers" }, scene: { one: "scene header", all: "scene headers" }, picture: { one: "picture", all: "pictures" },
};
/** What a text block is, from its settings. */
export const ownKind = (b: Pick<TextBlock, "callout" | "look" | "indent" | "indentRight" | "align">): "callout" | "note" | "chat" | "scene" | "text" | "inset" | "aligned" =>
  b.look ?? (b.callout ? "callout" : b.indent && b.indentRight ? "inset" : b.align ? "aligned" : "text");
/** The kind of any block that has a look; null for the others, such as paragraphs and page breaks. */
export function kindOf(b: Block): OwnKind | null {
  switch (b.type) {
    case "list": case "table": case "verse": return b.type;
    case "text-block": return ownKind(b);
    case "heading": return `sub${b.level - 1}` as OwnKind;
    case "blockquote": return "quote";
    case "scene-break": return b.plain ? null : "ornament";
    case "divider": return b.look === "slice" ? null : "line";
    case "internal-number": return "number";
    case "figure": return "picture";
    default: return null;
  }
}
/** Kinds that share their settings: a look moves with the block when it becomes the other one. */
const FAMILIES: OwnKind[][] = [["text", "inset", "aligned"], ["sub1", "sub2", "sub3"]];
export const family = (kind: OwnKind): OwnKind[] => FAMILIES.find((f) => f.includes(kind)) ?? [kind];
/** A block's own look as the kind it is now; null when it has none for it. */
export function ownFor(kind: OwnKind, own: Partial<BlockStyles> | null | undefined): Partial<BlockStyles> | null {
  const from = own && (own[kind] ? kind : family(kind).find((k) => own[k]));
  return from ? { [kind]: own![from] } as Partial<BlockStyles> : null;
}
/** A short name for a look, used as a class in the book and an attribute in the editor: "callout-box", "list-dash-roman-open". */
export function ownKey(kind: OwnKind, own: Partial<BlockStyles>): string {
  const { type, ...v } = blockStyles(own)[kind] as Typed;
  return [kind, ...Object.values(v), ...(type ? [typeKey(type)] : [])].join("-");
}
/** The name of a block's own look, when it is unlinked from the book's style. */
export function ownLook(b: Block): { kind: OwnKind; key: string; own: Partial<BlockStyles> } | null {
  const kind = kindOf(b);
  const own = kind && ownFor(kind, (b as { own?: Partial<BlockStyles> }).own);
  return own ? { kind: kind!, key: ownKey(kind!, own), own } : null;
}

export const HAND_FONT = `Caveat, "Segoe Print", "Bradley Hand", cursive`;
/** The typefaces a written note can have, besides the book's own. */
export const NOTE_FONTS = {
  hand: { pkg: "caveat", family: "Caveat", css: `font-family: ${HAND_FONT}; font-size: 1.3em; line-height: 1.15; hyphens: none;` },
  flowing: { pkg: "dancing-script", family: "Dancing Script", css: `font-family: "Dancing Script", "Segoe Script", cursive; font-size: 1.15em; line-height: 1.3; hyphens: none;` },
  neat: { pkg: "patrick-hand", family: "Patrick Hand", css: `font-family: "Patrick Hand", "Segoe Print", cursive; font-size: 1.1em; line-height: 1.25; hyphens: none;` },
  type: { pkg: "courier-prime", family: "Courier Prime", css: `font-family: "Courier Prime", "Courier New", monospace; font-size: 0.95em; line-height: 1.3; hyphens: none;` },
} as const;
/** Which of those a book prints: `looks` are the kinds of block in it that follow its style, `own` the unlinked ones. */
export function noteFonts(b: Partial<BlockStyles> | undefined, looks: Set<string>, own: Iterable<Partial<BlockStyles>>): (keyof typeof NOTE_FONTS)[] {
  const used = new Set<string>();
  if (looks.has("note")) used.add(blockStyles(b).note.font);
  for (const o of own) if (o.note) used.add(blockStyles(o).note.font);
  return (Object.keys(NOTE_FONTS) as (keyof typeof NOTE_FONTS)[]).filter((k) => used.has(k));
}

interface Names { ul: string; ol: string; table: string; callout: string; look: (l: TextBlockLook) => string; body: string; out: string; name: string; title: string }
const BOOK: Names = { ul: "ul.lb-list", ol: "ol.lb-list", table: "table.lb-table", callout: ".lb-callout", look: (l) => `.lb-look-${l}`, body: " > ", out: "p.lb-msg-out", name: "p.lb-msg-name", title: "p.lb-callout-title" };
const LINKED = ":not([data-own])";
const EDITOR: Names = { ul: `.manuscript ul${LINKED}`, ol: `.manuscript ol${LINKED}`, table: `.manuscript table${LINKED}`, callout: `.manuscript .tb-callout${LINKED}`, look: (l) => `.manuscript .tb-look-${l}${LINKED}`, body: " > .tb-body > ", out: `p[data-align="right"]`, name: `p[data-role="attribution"]`, title: `p[data-role="callout-title"]` };
/** The class names of one unlinked look, in place of the linked ones, so that neither can leak into the other. */
function ownNames(base: Names, kind: OwnKind, key: string): Names {
  const book = base === BOOK, sel = book ? `.lb-own-${key}` : `[data-own="${key}"]`, pre = book ? "" : ".manuscript ";
  return { ...base, ul: `${pre}ul${sel}`, ol: `${pre}ol${sel}`, table: `${pre}table${sel}`, callout: `${pre}${book ? "" : ".tb-callout"}${sel}`, look: () => `${pre}${book ? "" : `.tb-look-${kind}`}${sel}` };
}

/** The parts of a kind whose type can be designed. */
function typeParts(kind: OwnKind, n: Names, editor: boolean, key?: string): Record<string, TypePart> {
  const text = editor ? "p:not([data-role])" : "p:not(.lb-signature):not(.lb-attribution):not(.lb-callout-title)";
  const sign = editor ? `p[data-role="signature"]` : "p.lb-signature", by = editor ? `p[data-role="attribution"]` : "p.lb-attribution";
  const block = (sel: string, more = {}) => ({ sel, para: `${sel}${n.body}${text}`, ...more });
  const el = isObjectKind(kind) ? objectEl(kind, editor, key) : "";
  const inner = editor ? `${el} > .tb-body > ${text}` : `${el} > ${text}`;
  switch (kind) {
    case "list": return { bullets: { sel: n.ul, para: `${n.ul} > li, ${n.ul} > li > p` }, numbers: { sel: n.ol, para: `${n.ol} > li, ${n.ol} > li > p` } };
    case "table": return { head: { sel: `${n.table} th`, para: `${n.table} th, ${n.table} th > p` }, main: { sel: `${n.table} td`, para: `${n.table} td, ${n.table} td > p` } };
    case "callout": return { main: block(n.callout), title: { sel: `${n.callout}${n.body}${n.title}` } };
    case "note": return { main: block(n.look("note")), signature: { sel: `${n.look("note")}${n.body}${sign}` } };
    case "chat": return { main: { sel: `${n.look("chat")}${n.body}p:not(${editor ? `[data-role="attribution"]` : ".lb-msg-name"})` }, name: { sel: `${n.look("chat")}${n.body}${n.name}` } };
    case "text": case "aligned": return { main: { sel: el, para: inner } };
    case "inset": return { main: { sel: el, para: inner, sure: true } };
    case "quote": return { main: { sel: el, para: `${el} > ${text}` }, by: { sel: `${el} > ${by}` } };
    case "verse": return { main: { sel: el, para: editor ? `${el} .verse-line` : `${el} > p.lb-line` } };
    case "picture": return { caption: { sel: `${el} ${editor ? ".fig-caption" : "figcaption"}` } };
    case "scene": {
      const box = `${el} > ${editor ? ".tb-body" : ".lb-scene-in"}`;
      return { main: { sel: `${box} > p` }, second: { sel: `${box} > p + p` }, count: { sel: editor ? `${box}::before` : `${box} .lb-scene-no` } };
    }
    case "sub1": case "sub2": case "sub3": case "number": return { main: { sel: el } };
    default: return {};
  }
}
/** The book's selectors of a kind's parts, to find them in a sample. */
export const bookParts = (kind: OwnKind): Record<string, TypePart> => typeParts(kind, BOOK, false);

/** `where`: the book itself (print or ebook), a sample in the designer, or the editor's page. */
export function blockStyleCss(styles: Partial<BlockStyles> | undefined, where: { target: "print" | "epub"; scope?: string } | "editor", only?: { kind: OwnKind; key: string }): string {
  const s = blockStyles(styles);
  const base = where === "editor" ? EDITOR : BOOK;
  const n = only ? ownNames(base, only.kind, only.key) : base;
  const scope = where === "editor" ? "" : where.scope ? `${where.scope} ` : "";
  const print = where !== "editor" && where.target === "print";
  const epub = where !== "editor" && where.target === "epub";
  const out: string[] = [];
  let part: OwnKind = "list";
  const rule = (sel: string, css: string) => { if (!only || part === only.kind) out.push(`${sel.split(",").map((x) => scope + x.trim()).join(", ")} { ${css} }`); };
  /** Something inside a set-apart block: its paragraphs, a message, a name. */
  const inside = (l: TextBlockLook, what: string) => what.split(",").map((w) => `${n.look(l)}${n.body}${w.trim()}`).join(", ");

  // ---- lists
  const bullet = { disc: "disc", circle: "circle", square: "square", dash: `"\\2013\\00a0\\00a0"` }[s.list.bullet];
  const number = { decimal: "decimal", alpha: "lower-alpha", roman: "lower-roman" }[s.list.number];
  rule(`${n.ul}, ${n.ol}`, "margin: 0.6em 0 0.6em 1.6em; padding: 0;");
  rule(n.ul, `list-style-type: ${bullet};`);
  rule(n.ol, `list-style-type: ${number};`);
  if (s.list.spacing === "open") rule(`${n.ul} > li + li, ${n.ol} > li + li`, "margin-top: 0.5em;");

  // ---- tables
  part = "table";
  const line = "0.5pt solid currentColor", cell = `${n.table} th, ${n.table} td`;
  rule(n.table, `border-collapse: collapse; margin: 1em auto; font-size: 0.88em; ${s.table.width === "full" ? "width: 100%;" : ""} ${print ? "page-break-inside: avoid; break-inside: avoid;" : ""}`);
  rule(`${n.table} th`, "font-weight: 600;");
  rule(cell, `${{ lines: `border: 0; border-top: ${line}; border-bottom: ${line};`, rules: "border: 0;", grid: `border: ${line};`, stripes: "border: 0;" }[s.table.look]} background: none; padding: 0.25em 0.6em; text-align: left; vertical-align: top;`);
  const last = where === "editor" ? `${n.table} tr:last-child > *` : `${n.table} tbody tr:last-child > *`;
  const firstRow = where === "editor" ? `${n.table} tr:first-child > *` : `${n.table} thead tr:first-child > *, ${n.table} tbody:first-child tr:first-child > *`;
  if (s.table.look === "rules") {
    rule(firstRow, "border-top: 1pt solid currentColor;");
    rule(`${n.table} th`, `border-bottom: ${line};`);
    rule(last, "border-bottom: 1pt solid currentColor;");
  }
  if (s.table.look === "stripes") {
    rule(`${n.table} th`, "border-bottom: 1pt solid currentColor;");
    rule(`${n.table} ${where === "editor" ? "" : "tbody "}tr:nth-child(even) > td`, "background: #ececec; -webkit-print-color-adjust: exact; print-color-adjust: exact;");
  }

  // ---- callouts
  part = "callout";
  const clone = "box-decoration-break: clone; -webkit-box-decoration-break: clone;";
  {
    const c = s.callout, boxed = c.kind === "box", band = c.title === "band";
    // KDP asks for lines of at least 0.75 pt. A rule at the side stands alone, so it is heavier.
    const plain = { none: 0, thin: 0.75, medium: 1.5, thick: 3 }[c.border], width = plain * (c.kind === "bar" ? 1.7 : 1);
    const edge = width ? `${width}pt solid currentColor` : "0";
    const ink = (grey: string) => (grey ? `background: ${grey}; -webkit-print-color-adjust: exact; print-color-adjust: exact;` : "");
    const grey = { none: "", pale: "#f3f3f3", light: "#ececec", medium: "#dedede" }[c.fill];
    const round = boxed && c.corners === "round" ? 7 : 0;
    const flush = !boxed && !grey; // a rule with no background: the text keeps the page's margin
    const [pad, side] = { small: [0.4, 0.55], medium: [0.7, 0.9], large: [1.1, 1.4] }[c.pad];
    const v = c.kind === "bar" && flush ? 0.15 : pad, left = flush && c.kind === "rules" ? 0 : side, right = flush ? 0 : side;
    const shadow = boxed ? { none: "", soft: "box-shadow: 0 1.5pt 5pt rgba(0,0,0,0.3);", strong: "box-shadow: 0 3pt 9pt rgba(0,0,0,0.5);", solid: "box-shadow: 3.5pt 3.5pt 0 #a8a8a8;" }[c.shadow] : "";
    // A band is coloured instead of the box, unless there is no border: then the box keeps its grey and the band is darker.
    const strip = band && !plain;
    rule(n.callout, `${boxed ? `border: ${edge}; border-radius: ${round}pt;` : c.kind === "bar" ? `border-left: ${edge};` : `border-top: ${edge}; border-bottom: ${edge};`} ${!band || strip ? ink(grey) : ""} padding: ${band ? "0" : `${v}em ${right}em ${v}em ${left}em`}; ${shadow} ${clone}`);
    const title = `${n.callout}${n.body}${n.title}`, text = `${n.callout}${n.body}p`;
    if (c.title === "none") rule(title, "font-weight: inherit; text-align: inherit;"); // a title kept from another style
    else rule(`${title} + p`, "text-indent: 0;");
    if (c.title === "above") rule(title, "margin-bottom: 0.25em;");
    if (band) {
      const inner = Math.max(0, round - width);
      rule(text, `padding-left: ${left}em; padding-right: ${right}em;`);
      rule(`${text}:first-child, ${title} + p`, `padding-top: ${v}em;`);
      rule(`${text}:last-child`, `padding-bottom: ${v}em;`);
      const row = +Math.max(0.15, v * 0.6).toFixed(2);
      rule(title, `margin: 0; padding: ${row}em ${right}em ${row}em ${left}em; border-bottom: ${plain ? `${plain}pt solid currentColor` : "0"}; border-radius: ${inner}pt ${inner}pt 0 0; ${ink(strip ? { none: "", pale: "#e0e0e0", light: "#d6d6d6", medium: "#c6c6c6" }[c.fill] : grey)}`);
    }
  }

  // ---- written notes
  part = "note";
  const para = (l: TextBlockLook, css: string) => { rule(inside(l, "p"), css); };
  const { look, font } = s.note, written = font in NOTE_FONTS;
  const lettering = font === "italic" ? "font-style: italic;" : written ? NOTE_FONTS[font as keyof typeof NOTE_FONTS].css : "";
  rule(n.look("note"), `margin-left: 1.6em; margin-right: 1.6em; ${lettering} ${look === "card" ? `border: 0.75pt solid currentColor; padding: 0.8em 1em; ${clone}` : ""}`);
  para("note", `text-indent: 0; ${look === "note" ? "text-align: center;" : look === "card" ? "text-align: left;" : ""}`);
  if (look === "letter") {
    if (written) rule(inside("note", `p:not(.lb-signature):not([data-role="signature"])`), "text-align: left;");
    rule(inside("note", "p + p"), "margin-top: 0.5em;");
  }

  // ---- conversations
  part = "chat";
  const both = (what: string) => inside("chat", what);
  rule(both("p"), `text-indent: 0; text-align: left; hyphens: none; margin: 0 ${epub ? "25%" : "auto"} 0.35em 0; ${epub ? "" : "width: fit-content; max-width: 75%;"} ${s.chat.look === "plain" ? "padding: 0;" : "padding: 0.3em 0.75em; border-radius: 0.9em;"} ${{ bubbles: "background: #e6e6e6; -webkit-print-color-adjust: exact; print-color-adjust: exact;", outline: "border: 0.6pt solid #777;", plain: "" }[s.chat.look]} ${print ? "break-inside: avoid;" : ""}`);
  rule(both(n.out), `margin-left: ${epub ? "25%" : "auto"}; margin-right: 0; ${{ bubbles: "background: #4a4a4a; color: #fff;", outline: "background: #ececec; -webkit-print-color-adjust: exact; print-color-adjust: exact;", plain: "text-align: right; font-style: italic;" }[s.chat.look]}`);
  rule(both(n.name), "background: none; color: inherit; border: 0; font-style: normal; font-size: 0.78em; letter-spacing: 0.02em; padding: 0 0.6em; margin-top: 0.7em; margin-bottom: 0.15em; opacity: 0.75;");
  for (const [k, sel] of [["callout", n.callout], ["note", n.look("note")], ["chat", n.look("chat")]] as const) {
    part = k;
    if (epub) rule(sel, "margin-top: 1em; margin-bottom: 1em;");
    if (k === "callout" || (k === "note" && s.note.look !== "letter")) rule(`${sel}${n.body}p:first-child`, "margin-top: 0;");
  }
  for (const k of OBJECT_KINDS) {
    if (only && k !== only.kind) continue;
    const css = objectCss(k, s, where === "editor" ? "editor" : where.target, scope, only?.key);
    if (css) out.push(css);
  }
  // The type details last, over whatever the looks say.
  for (const k of Object.keys(s) as OwnKind[]) {
    const type = (s[k] as { type?: TypeSpecs }).type;
    if (type && (!only || k === only.kind)) out.push(typeCss(type, typeParts(k, n, where === "editor", only?.key), scope));
  }
  return out.join("\n");
}
