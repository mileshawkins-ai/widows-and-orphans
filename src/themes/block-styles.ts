/**
 * How lists, tables and set-apart blocks (call-outs, notes, letters, conversations) look: the
 * choices in a template, and the CSS they become. The print book, the ebook, the editor's page
 * and the style designer's samples all take it from here, each with its own class names.
 */
import type { Block, TextBlock, TextBlockLook } from "../model/types.js";

export interface BlockStyles {
  list: { bullet: "disc" | "circle" | "square" | "dash"; number: "decimal" | "alpha" | "roman"; spacing: "tight" | "open" };
  table: { look: "lines" | "rules" | "grid" | "stripes"; width: "auto" | "full" };
  callout: "shade" | "box" | "bar" | "rules";
  note: "hand" | "italic" | "card";
  letter: "plain" | "italic" | "hand";
  chat: "bubbles" | "outline" | "plain";
}

export const BLOCK_STYLE_DEFAULTS: BlockStyles = {
  list: { bullet: "disc", number: "decimal", spacing: "tight" },
  table: { look: "lines", width: "auto" },
  callout: "shade", note: "hand", letter: "plain", chat: "bubbles",
};

/** A template's choices, with the defaults where it has none. */
export function blockStyles(b: Partial<BlockStyles> | undefined): BlockStyles {
  const d = BLOCK_STYLE_DEFAULTS;
  return { ...d, ...b, list: { ...d.list, ...b?.list }, table: { ...d.table, ...b?.table } };
}

/** What an unlinked block can have a look of its own for. */
export type OwnKind = keyof BlockStyles;
export const OWN_NAME: Record<OwnKind, { one: string; all: string }> = {
  list: { one: "list", all: "lists" }, table: { one: "table", all: "tables" }, callout: { one: "call-out", all: "call-outs" },
  note: { one: "note", all: "written notes" }, letter: { one: "letter", all: "letters" }, chat: { one: "conversation", all: "conversations" },
};
export const ownKind = (b: Pick<TextBlock, "callout" | "look">): OwnKind | null => b.look ?? (b.callout ? "callout" : null);
/** A short name for a look, used as a class in the book and an attribute in the editor: "callout-box", "list-dash-roman-open". */
export function ownKey(kind: OwnKind, own: Partial<BlockStyles>): string {
  const v = blockStyles(own)[kind];
  return [kind, ...(typeof v === "string" ? [v] : Object.values(v))].join("-");
}
/** The name of a block's own look, when it is unlinked from the book's style. */
export function ownLook(b: Block): { kind: OwnKind; key: string; own: Partial<BlockStyles> } | null {
  const kind = b.type === "list" ? "list" : b.type === "table" ? "table" : b.type === "text-block" ? ownKind(b) : null;
  const own = (b as { own?: Partial<BlockStyles> }).own;
  return kind && own?.[kind] ? { kind, key: ownKey(kind, own), own } : null;
}

export const HAND_FONT = `Caveat, "Segoe Print", "Bradley Hand", cursive`;
/** Do any of these blocks print in the handwritten typeface? */
export const usesHand = (b: Partial<BlockStyles> | undefined, looks: Set<string>) => {
  const s = blockStyles(b);
  return (s.note === "hand" && looks.has("note")) || (s.letter === "hand" && looks.has("letter"));
};

interface Names { ul: string; ol: string; table: string; callout: string; look: (l: TextBlockLook) => string; body: string; out: string; name: string }
const BOOK: Names = { ul: "ul.lb-list", ol: "ol.lb-list", table: "table.lb-table", callout: ".lb-callout", look: (l) => `.lb-look-${l}`, body: " > ", out: "p.lb-msg-out", name: "p.lb-msg-name" };
const LINKED = ":not([data-own])";
const EDITOR: Names = { ul: `.manuscript ul${LINKED}`, ol: `.manuscript ol${LINKED}`, table: `.manuscript table${LINKED}`, callout: `.manuscript .tb-callout${LINKED}`, look: (l) => `.manuscript .tb-look-${l}${LINKED}`, body: " > .tb-body > ", out: `p[data-align="right"]`, name: `p[data-role="attribution"]` };
/** The class names of one unlinked look, in place of the linked ones, so that neither can leak into the other. */
function ownNames(base: Names, kind: OwnKind, key: string): Names {
  const book = base === BOOK, sel = book ? `.lb-own-${key}` : `[data-own="${key}"]`, pre = book ? "" : ".manuscript ";
  return { ...base, ul: `${pre}ul${sel}`, ol: `${pre}ol${sel}`, table: `${pre}table${sel}`, callout: `${pre}${book ? "" : ".tb-callout"}${sel}`, look: () => `${pre}${book ? "" : `.tb-look-${kind}`}${sel}` };
}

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

  // ---- call-outs
  part = "callout";
  const clone = "box-decoration-break: clone; -webkit-box-decoration-break: clone;";
  rule(n.callout, `${{
    shade: "background: #ececec; border-radius: 2pt; padding: 0.7em 0.9em;",
    box: "border: 0.75pt solid currentColor; padding: 0.7em 0.9em;",
    bar: "border-left: 2.5pt solid currentColor; padding: 0.15em 0 0.15em 0.9em;",
    rules: "border-top: 0.75pt solid currentColor; border-bottom: 0.75pt solid currentColor; padding: 0.7em 0;",
  }[s.callout]} ${clone}`);

  // ---- notes and letters
  part = "note";
  const para = (l: TextBlockLook, css: string) => { rule(inside(l, "p"), css); };
  const hand = `font-family: ${HAND_FONT}; font-size: 1.3em; line-height: 1.15; hyphens: none;`;
  rule(n.look("note"), `margin-left: 1.6em; margin-right: 1.6em; ${{ hand, italic: "font-style: italic;", card: `border: 0.75pt solid currentColor; padding: 0.8em 1em; ${clone}` }[s.note]}`);
  para("note", `text-indent: 0; text-align: ${s.note === "card" ? "left" : "center"};`);
  part = "letter";
  rule(n.look("letter"), `margin-left: 1.6em; margin-right: 1.6em; ${{ plain: "", italic: "font-style: italic;", hand }[s.letter]}`);
  para("letter", "text-indent: 0;");
  if (s.letter === "hand") rule(inside("letter", `p:not(.lb-signature):not([data-role="signature"])`), "text-align: left;");
  rule(inside("letter", "p + p"), "margin-top: 0.5em;");

  // ---- conversations
  part = "chat";
  const both = (what: string) => inside("chat", what);
  rule(both("p"), `text-indent: 0; text-align: left; hyphens: none; margin: 0 ${epub ? "25%" : "auto"} 0.35em 0; ${epub ? "" : "width: fit-content; max-width: 75%;"} ${s.chat === "plain" ? "padding: 0;" : "padding: 0.3em 0.75em; border-radius: 0.9em;"} ${{ bubbles: "background: #e6e6e6; -webkit-print-color-adjust: exact; print-color-adjust: exact;", outline: "border: 0.6pt solid #777;", plain: "" }[s.chat]} ${print ? "break-inside: avoid;" : ""}`);
  rule(both(n.out), `margin-left: ${epub ? "25%" : "auto"}; margin-right: 0; ${{ bubbles: "background: #4a4a4a; color: #fff;", outline: "background: #ececec; -webkit-print-color-adjust: exact; print-color-adjust: exact;", plain: "text-align: right; font-style: italic;" }[s.chat]}`);
  rule(both(n.name), "background: none; color: inherit; border: 0; font-style: normal; font-size: 0.78em; letter-spacing: 0.02em; padding: 0 0.6em; margin-top: 0.7em; margin-bottom: 0.15em; opacity: 0.75;");
  for (const [k, sel] of [["callout", n.callout], ["note", n.look("note")], ["letter", n.look("letter")], ["chat", n.look("chat")]] as const) {
    part = k;
    if (epub) rule(sel, "margin-top: 1em; margin-bottom: 1em;");
    if (k === "callout" || k === "note") rule(`${sel}${n.body}p:first-child`, "margin-top: 0;");
  }
  return out.join("\n");
}
