/**
 * The editor's style and component menu (centre of the formatting bar).
 *
 * One menu for everything that shapes a block of text:
 *  - what the block is (Body, Subheading 1-3, Block quotation, Verse, or a custom
 *    style built on one of those): choosing one replaces the previous choice;
 *  - alignment and indents: these add to whatever the block is, so a paragraph can
 *    be body text, justified and indented on both sides at once.
 * Hovering an entry with an arrow opens its submenu with previews; clicking the
 * entry itself applies its default. Every menu ends with "New custom style…", which
 * makes a text style (a component) that travels with the book and is offered in
 * the user's other books.
 */
import { paragraphGap } from "../../src/themes/template-theme.js";
import { ICONS } from "./icons.js";
import type { Editor } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import type { BlockFormat, TextStyle, TextStyleBase } from "../../src/model/types.js";
import { TEXT_STYLE_BASES, textStyleDeclarations } from "../../src/themes/text-styles.js";
import { newId, type TemplateSpec } from "../../src/themes/templates.js";
import { blockStyleCss, ownKey, type BlockStyles, type OwnKind } from "../../src/themes/block-styles.js";
import { $, S, changed, h, info, wao } from "./state.js";
import { BASE_TYPE, nextName, oneOf } from "./style-names.js";
import { showPopover } from "./editor.js";

let editor: Editor;

export function setStyleEditor(ed: Editor) {
  editor = ed;
}

// ------------------------------------------------------------------ reading the selection

type Kind = "body" | "signature" | "attribution" | "h2" | "h3" | "h4" | "quote" | "verse";
export type Align = NonNullable<BlockFormat["align"]>;

const KIND_NAMES: Record<Kind, string> = {
  body: "Body", signature: "Signature", attribution: "Attribution",
  h2: "Subheading 1", h3: "Subheading 2", h4: "Subheading 3", quote: "Block quotation", verse: "Verse",
};
const ALIGN_NAMES: Record<Align, string> = { left: "Left", center: "Centre", right: "Right", justify: "Justify", "justify-center": "Justify, centred last line", "justify-right": "Justify, right last line" };

/** The nearest enclosing node of a type around the selection start, with its position. */
function ancestor(name: string): { node: PmNode; pos: number } | null {
  const $from = editor.state.selection.$from;
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === name) return { node: $from.node(d), pos: $from.before(d) };
  return null;
}

/** Paragraphs and subheadings touched by the selection. */
function textblocks(): { node: PmNode; pos: number }[] {
  const out: { node: PmNode; pos: number }[] = [];
  const { from, to } = editor.state.selection;
  editor.state.doc.nodesBetween(from, to, (node, pos) => {
    if (node.type.name === "paragraph" || node.type.name === "heading") { out.push({ node, pos }); return false; }
    return true;
  });
  return out;
}

function current(): { kind: Kind; textStyle: string | null; align: Align | null; indentL: number; indentR: number } {
  const verse = ancestor("verse");
  const quote = ancestor("blockquote");
  const tb = textblocks()[0]?.node;
  const a = tb?.attrs ?? {};
  let kind: Kind = "body";
  let textStyle: string | null = a.textStyle ?? null;
  if (verse) { kind = "verse"; textStyle = verse.node.attrs.textStyle ?? null; }
  else if (quote) { kind = "quote"; textStyle = quote.node.attrs.textStyle ?? null; }
  else if (tb?.type.name === "heading") kind = `h${a.level}` as Kind;
  else if (a.role === "signature" || a.role === "attribution") kind = a.role;
  const legacy = a.role === "centered" ? "center" : a.role === "right" ? "right" : null;
  return { kind, textStyle, align: a.align ?? legacy, indentL: a.indent ?? 0, indentR: a.indentRight ?? 0 };
}

// ------------------------------------------------------------------ applying

function setAttrs(pos: number, attrs: Record<string, unknown>, type?: PmNode["type"]) {
  const tr = editor.state.tr;
  const node = tr.doc.nodeAt(pos)!;
  tr.setNodeMarkup(pos, type ?? node.type, { ...node.attrs, ...attrs });
  editor.view.dispatch(tr);
}

/** Change paragraphs/subheadings in place, keeping their alignment and indents. */
function eachTextblock(fn: (node: PmNode) => { type?: PmNode["type"]; attrs: Record<string, unknown> } | null) {
  const tr = editor.state.tr;
  for (const { node, pos } of textblocks()) {
    const r = fn(node);
    if (r) tr.setNodeMarkup(pos, r.type ?? node.type, { ...node.attrs, ...r.attrs });
  }
  if (tr.docChanged) editor.view.dispatch(tr);
}

function toggleVerse() {
  const { state } = editor;
  const { $from, $to } = state.selection;
  const verse = ancestor("verse");
  if (verse) {
    // Back to paragraphs: one per line.
    const paras: object[] = [];
    verse.node.forEach((line) => paras.push({ type: "paragraph", content: line.content.toJSON() ?? undefined }));
    editor.chain().focus().insertContentAt({ from: verse.pos, to: verse.pos + verse.node.nodeSize }, paras).run();
    return;
  }
  const start = $from.before(1), end = $to.after(1);
  const lines: object[] = [];
  state.doc.nodesBetween(start, end, (n) => {
    if (n.isTextblock) { lines.push({ type: "verseLine", content: n.content.toJSON() ?? undefined }); return false; }
    return true;
  });
  editor.chain().focus().insertContentAt({ from: start, to: end }, { type: "verse", content: lines.length ? lines : [{ type: "verseLine" }] }).run();
}

/** Make the selected blocks `kind`, optionally in a custom text style. Replaces the previous kind. */
export function applyKind(kind: Kind, textStyle: string | null = null) {
  leaveScene();
  if (kind !== "verse" && ancestor("verse")) toggleVerse();
  if (kind !== "quote" && ancestor("blockquote")) editor.chain().focus().unsetBlockquote().run();
  const schema = editor.state.schema;
  if (kind === "verse") {
    if (!ancestor("verse")) toggleVerse();
    const v = ancestor("verse");
    if (v) setAttrs(v.pos, { textStyle });
  } else if (kind === "quote") {
    eachTextblock(() => ({ type: schema.nodes.paragraph, attrs: { role: null, textStyle: null } }));
    if (!ancestor("blockquote")) editor.chain().focus().setBlockquote().run();
    const q = ancestor("blockquote");
    if (q) setAttrs(q.pos, { textStyle });
  } else if (kind === "h2" || kind === "h3" || kind === "h4") {
    const level = Number(kind[1]);
    eachTextblock((n) => ({ type: schema.nodes.heading, attrs: { ...keepFormat(n), level, textStyle } }));
  } else {
    const role = kind === "body" ? null : kind;
    eachTextblock((n) => ({ type: schema.nodes.paragraph, attrs: { ...keepFormat(n), role, textStyle } }));
  }
  editor.commands.focus();
}

function keepFormat(n: PmNode) {
  const a = n.attrs;
  const legacy = a.role === "centered" ? "center" : a.role === "right" ? "right" : null;
  return { align: a.align ?? legacy, indent: a.indent ?? 0, indentRight: a.indentRight ?? 0 };
}

/** Alignment: one of four (or the style's own when cleared); adds to the block's style. */
export function applyAlign(align: Align | null, force = false) {
  const blocks = textblocks();
  const same = !force && align && blocks.every(({ node }) => (node.attrs.align ?? keepFormat(node).align) === align);
  eachTextblock((n) => ({ attrs: { align: same ? null : align, role: n.attrs.role === "centered" || n.attrs.role === "right" ? null : n.attrs.role } }));
  editor.commands.focus();
}

/**
 * Indents: left and right are independent and add up (both = left + right).
 * `steps` 1 is the standard indent (2 em), 2 the deep inset (4 em); choosing the
 * one already set takes it off.
 */
export function applyIndent(side: "left" | "right" | "none", steps: 1 | 2 = 1) {
  const key = side === "right" ? "indentRight" : "indent";
  const blocks = textblocks().map((b) => b.node);
  const isSet = blocks.every((n) => (side === "none" ? true : (n.attrs[key] ?? 0) === steps));
  eachTextblock(() => (side === "none" ? { attrs: { indent: 0, indentRight: 0 } } : { attrs: { [key]: isSet ? 0 : steps } }));
  editor.commands.focus();
}

function indentNote(cur: { indentL: number; indentR: number }): string {
  const one = (n: number, s: string) => (n >= 2 ? `Deep ${s}` : n ? s : "");
  return [one(cur.indentL, "left"), one(cur.indentR, "right")].filter(Boolean).join(" + ").replace(/^./, (c) => c.toUpperCase()) || "None";
}

// ------------------------------------------------------------------ custom text styles

const UI_SERIF = `"WAO Garamond", Georgia, serif`;

/** Styles this book has, then the user's others (offered to every book). */
function stylesFor(base: TextStyleBase): { style: TextStyle; inBook: boolean }[] {
  const own = S.book?.settings?.textStyles ?? [];
  const lib = (S.library.textStyles ?? []).filter((t) => !own.some((o) => o.id === t.id));
  return [...own.map((style) => ({ style, inBook: true })), ...lib.map((style) => ({ style, inBook: false }))].filter((x) => x.style.base === base);
}

function ensureInBook(t: TextStyle) {
  const settings = S.book!.settings!;
  settings.textStyles ??= [];
  if (!settings.textStyles.some((x) => x.id === t.id)) settings.textStyles.push(structuredClone(t));
}

function kindOfBase(base: TextStyleBase): Kind {
  return base;
}

function applyTextStyle(t: TextStyle) {
  ensureInBook(t);
  refreshStyleCss();
  applyKind(kindOfBase(t.base), t.id);
  changed();
}

let sceneItem: (() => Item) | null = null, leaveScene = () => {};
/** The scene header is a text block (text-block.ts), offered with the subheadings too. */
export function setSceneMenu(item: () => Item, leave: () => void) { sceneItem = item; leaveScene = leave; }

/** The template the book uses: its own copy, one from the user's library, or a built-in one. */
export function currentTemplate(): TemplateSpec | undefined {
  const st = S.book?.settings;
  const own = (st?.template as { spec?: TemplateSpec } | undefined)?.spec;
  return own?.id === st?.style ? own : [...S.library.templates, ...S.options.library].find((t) => t.id === st?.style);
}

const shownOwn = new Set<string>();
/** Most kinds have too many possible looks to write them all out: each is added when a block first has it. */
export function showOwnCss(kind: OwnKind, own: Partial<BlockStyles>) {
  const key = ownKey(kind, own);
  // A look with type details is never among those written out beforehand.
  if ((["list", "table", "note", "chat"].includes(kind) && !(own[kind] as { type?: unknown }).type) || shownOwn.has(key)) return;
  shownOwn.add(key);
  let el = document.getElementById("own-editor-css");
  if (!el) document.head.append((el = Object.assign(document.createElement("style"), { id: "own-editor-css" })));
  el.append(blockStyleCss(own, "editor", { kind, key }) + "\n");
}

let OWN_CSS: string | undefined;
/** Every look an unlinked list, table or block can have, for the editor. */
function allOwnCss(): string {
  const all: [OwnKind, Partial<BlockStyles>][] = [
    ...(["note", "letter", "card"] as const).flatMap((look) => (["hand", "flowing", "neat", "type", "italic", "book"] as const).map((font): [OwnKind, Partial<BlockStyles>] => ["note", { note: { look, font } }])),
    ...(["bubbles", "outline", "plain"] as const).map((v): [OwnKind, Partial<BlockStyles>] => ["chat", { chat: { look: v } }]),
    ...(["lines", "rules", "grid", "stripes"] as const).flatMap((look) => (["auto", "full"] as const).map((width): [OwnKind, Partial<BlockStyles>] => ["table", { table: { look, width } }])),
    ...(["disc", "circle", "square", "dash"] as const).flatMap((bullet) => (["decimal", "alpha", "roman"] as const).flatMap((number) => (["tight", "open"] as const).map((spacing): [OwnKind, Partial<BlockStyles>] => ["list", { list: { bullet, number, spacing } }]))),
  ];
  return all.map(([kind, own]) => blockStyleCss(own, "editor", { kind, key: ownKey(kind, own) })).join("\n");
}

/** Show lists, tables, set-apart blocks and custom text styles in the editor as they will print (fonts aside). */
/** Paragraphs set apart by space instead of an indent look so on the editor's page too. */
function spacedCss(): string {
  const t = currentTemplate(), gap = t ? paragraphGap(t) : 0;
  return gap ? `.manuscript > p + p { text-indent: 0; margin-top: ${gap}em; }` : "";
}
export function refreshStyleCss() {
  let el = document.getElementById("ts-editor-css") as HTMLStyleElement | null;
  if (!el) { el = document.createElement("style"); el.id = "ts-editor-css"; document.head.append(el); }
  const fonts = { body: "inherit", heading: "inherit" };
  el.textContent = (S.book?.settings?.textStyles ?? []).map((t) =>
    `.manuscript [data-ts="${t.id}"] { ${textStyleDeclarations(t, fonts)}; }\n.manuscript [data-ts="${t.id}"] p { font: inherit; letter-spacing: inherit; text-transform: inherit; text-align: inherit; }`).join("\n")
    + "\n" + blockStyleCss(currentTemplate()?.blocks, "editor") + "\n" + (OWN_CSS ??= allOwnCss()) + "\n" + spacedCss();
  document.dispatchEvent(new Event("wo-styles"));
}

/** Inline CSS for a menu preview of a text style (no margins; very large sizes capped). */
function previewCss(t: Omit<TextStyle, "id" | "name" | "base">): string {
  return [
    `font-family: ${UI_SERIF}`,
    `font-size: ${Math.min(1.5, t.size)}em`,
    `font-weight: ${t.bold ? 600 : 400}`,
    `font-style: ${t.italic ? "italic" : "normal"}`,
    `font-variant: ${t.smallCaps ? "small-caps" : "normal"}`,
    `text-transform: ${t.caps ? "uppercase" : "none"}`,
    `letter-spacing: ${t.caps ? "0.14em" : t.smallCaps ? "0.05em" : "normal"}`,
  ].join("; ");
}

const BUILT_IN_PREVIEW: Record<Kind, string> = {
  body: previewCss(TEXT_STYLE_BASES.body.defaults),
  signature: previewCss({ ...TEXT_STYLE_BASES.body.defaults, italic: true }),
  attribution: previewCss({ ...TEXT_STYLE_BASES.body.defaults, italic: true }),
  h2: previewCss(TEXT_STYLE_BASES.h2.defaults),
  h3: previewCss(TEXT_STYLE_BASES.h3.defaults),
  h4: previewCss(TEXT_STYLE_BASES.h4.defaults),
  quote: previewCss(TEXT_STYLE_BASES.quote.defaults) + "; border-left: 2px solid #d8d0c0; padding-left: 7px",
  verse: previewCss(TEXT_STYLE_BASES.verse.defaults),
};

/** Make (or edit) a custom text style, then apply it to the selection. */
export function styleDialog(base: TextStyleBase, existing?: TextStyle, preset: Partial<TextStyle> = {}) {
  const editing = !!existing;
  /** The kind of text it is for, and the next free number; follows the kind until a name is typed. */
  const usual = () => nextName(oneOf(BASE_TYPE[t.base] ?? t.base, TEXT_STYLE_BASES[t.base].name), [...(S.book?.settings?.textStyles ?? []), ...(S.library.textStyles ?? [])].filter((x) => x.id !== t.id).map((x) => x.name));
  const t: TextStyle = existing
    ? structuredClone(existing)
    : { id: newId("ts"), name: "", base, ...TEXT_STYLE_BASES[base].defaults, ...preset };
  if (!editing) t.name = usual();
  const pop = $("popover");
  pop.innerHTML = "";
  pop.removeAttribute("role");
  const sample = h("div", { class: "ts-sample" }, h("p", {}, "The tide came in over the salt road, and the lamps along the causeway went out one by one."));
  const draw = () => {
    const p = sample.firstElementChild as HTMLElement;
    p.style.cssText = previewCss(t) + (t.align ? `; text-align: ${t.align}` : "") +
      `; margin: 0 ${t.indentRight ?? 0}em 0 ${t.indentLeft ?? 0}em; text-indent: ${t.firstLine ?? 1.2}em`;
  };
  const row = (label: string, ...kids: (Node | string)[]) => h("label", { class: "ts-row" }, h("span", {}, label), ...kids);
  const name = h("input", { class: "pop-input", placeholder: `e.g. ${base === "body" ? "Letter" : base === "quote" ? "Inscription" : base === "verse" ? "Song" : "Section break title"}`, value: t.name }) as HTMLInputElement;
  name.addEventListener("input", () => { t.name = name.value; });
  const baseSel = h("select", {}, ...(Object.keys(TEXT_STYLE_BASES) as TextStyleBase[]).map((b) => h("option", { value: b, selected: b === t.base }, TEXT_STYLE_BASES[b].name))) as HTMLSelectElement;
  // A style always stays what it was made for.
  baseSel.disabled = editing;
  baseSel.addEventListener("change", () => { const own = t.name.trim() && t.name !== usual(); t.base = baseSel.value as TextStyleBase; if (!own) t.name = name.value = usual(); });
  const fontSel = h("select", {}, h("option", { value: "body", selected: t.font === "body" }, "Body font"), h("option", { value: "heading", selected: t.font === "heading" }, "Heading font")) as HTMLSelectElement;
  fontSel.addEventListener("change", () => { t.font = fontSel.value as TextStyle["font"]; draw(); });
  const size = h("input", { type: "range", min: "0.7", max: "2.4", step: "0.05", value: String(t.size) }) as HTMLInputElement;
  const sizeNum = h("input", { type: "number", class: "ts-num", min: "0.5", max: "3", step: "0.05", value: String(t.size) }) as HTMLInputElement;
  const setSize = (v: number) => { if (!(v >= 0.5 && v <= 3)) return; t.size = Math.round(v * 100) / 100; size.value = sizeNum.value = String(t.size); draw(); };
  size.addEventListener("input", () => setSize(Number(size.value)));
  sizeNum.addEventListener("change", () => setSize(Number(sizeNum.value)));
  const toggle = (key: "bold" | "italic" | "smallCaps" | "caps", label: string, css: string) => {
    const b = h("button", { class: `ts-toggle${t[key] ? " on" : ""}`, type: "button", title: label, html: `<span style="${css}">${label}</span>` });
    b.addEventListener("click", () => { t[key] = !t[key]; b.classList.toggle("on", t[key]); draw(); });
    return b;
  };
  const alignSel = h("select", {}, h("option", { value: "" }, "As the book style"), ...(Object.keys(ALIGN_NAMES) as Align[]).map((a) => h("option", { value: a, selected: t.align === a }, ALIGN_NAMES[a]))) as HTMLSelectElement;
  alignSel.addEventListener("change", () => { t.align = (alignSel.value || undefined) as Align | undefined; draw(); });
  const space = (key: "spaceAbove" | "spaceBelow") => {
    const i = h("input", { type: "number", class: "ts-num", min: "0", max: "6", step: "0.1", value: String(t[key]) }) as HTMLInputElement;
    i.addEventListener("change", () => { const v = Number(i.value); if (v >= 0 && v <= 6) t[key] = v; });
    return i;
  };
  // Indents, in ems (about one "m" of the text): left, right and the first line.
  const indent = (key: "indentLeft" | "indentRight") => {
    const i = h("input", { type: "number", class: "ts-num", min: "0", max: "12", step: "0.5", value: String(t[key] ?? 0) }) as HTMLInputElement;
    i.addEventListener("input", () => { const v = Number(i.value); if (v >= 0 && v <= 12) { t[key] = v || undefined; draw(); } });
    return i;
  };
  const firstSel = h("select", {},
    h("option", { value: "style", selected: t.firstLine === undefined }, "As the book style"),
    h("option", { value: "0", selected: t.firstLine === 0 }, "None"),
    h("option", { value: "custom", selected: !!t.firstLine }, "Indent by\u2026")) as HTMLSelectElement;
  const firstNum = h("input", { type: "number", class: "ts-num", min: "-4", max: "8", step: "0.1", value: String(t.firstLine || 1.2), hidden: !t.firstLine }) as HTMLInputElement;
  const setFirst = () => {
    firstNum.hidden = firstSel.value !== "custom";
    t.firstLine = firstSel.value === "style" ? undefined : firstSel.value === "0" ? 0 : Number(firstNum.value) || 0;
    draw();
  };
  firstSel.addEventListener("change", setFirst);
  firstNum.addEventListener("input", setFirst);
  const close = () => { pop.hidden = true; };
  const save = () => {
    t.name = t.name.trim() || usual();
    const settings = S.book!.settings!;
    settings.textStyles = [...(settings.textStyles ?? []).filter((x) => x.id !== t.id), t];
    S.library.textStyles = [...(S.library.textStyles ?? []).filter((x) => x.id !== t.id), structuredClone(t)];
    void wao.saveLibrary(S.library);
    refreshStyleCss();
    close();
    if (!editing) applyKind(kindOfBase(t.base), t.id);
    changed();
  };
  const remove = () => {
    const settings = S.book!.settings!;
    settings.textStyles = (settings.textStyles ?? []).filter((x) => x.id !== t.id);
    S.library.textStyles = (S.library.textStyles ?? []).filter((x) => x.id !== t.id);
    void wao.saveLibrary(S.library);
    // Blocks that used it fall back to their plain kind.
    const tr = editor.state.tr;
    editor.state.doc.descendants((n, pos) => { if (n.attrs.textStyle === t.id) tr.setNodeMarkup(pos, undefined, { ...n.attrs, textStyle: null }); });
    if (tr.docChanged) editor.view.dispatch(tr);
    refreshStyleCss();
    close();
    changed();
  };
  pop.append(
    h("div", { class: "pop-title" }, editing ? `Edit \u201C${t.name}\u201D` : "New custom style", info(editing ? "Changes apply wherever this style is used." : "Saved with this book and offered in your other books.")),
    row("Name", name),
    row("Based on", baseSel),
    row("Font", fontSel),
    row("Size", size, sizeNum),
    h("div", { class: "ts-row" }, h("span", {}, "Look"), h("div", { class: "ts-toggles" },
      toggle("bold", "Bold", "font-weight:600"), toggle("italic", "Italic", "font-style:italic"),
      toggle("smallCaps", "Small caps", "font-variant:small-caps"), toggle("caps", "CAPS", "letter-spacing:0.1em"))),
    row("Alignment", alignSel),
    row("Space above", space("spaceAbove"), h("small", { class: "muted" }, "lines")),
    row("Space below", space("spaceBelow"), h("small", { class: "muted" }, "lines")),
    h("div", { class: "ts-row" }, h("span", {}, "Indent", info("In ems: one em is about the width of a capital M in the text. 2 em matches one step of the indent button.")),
      h("div", { class: "ts-indents" }, h("label", {}, "Left ", indent("indentLeft")), h("label", {}, "Right ", indent("indentRight")))),
    row("First line", firstSel, firstNum),
    sample,
    h("div", { class: "pop-actions" },
      editing ? h("button", { class: "small danger", onclick: remove }, "Delete") : null,
      h("span", { class: "spacer" }),
      h("button", { class: "small", onclick: close }, "Cancel"),
      h("button", { class: "small primary", id: "ts-save", onclick: save }, editing ? "Save" : "Create and apply")),
  );
  draw();
  const picker = $("tb-style");
  showPopover(picker.offsetParent ? picker : $("tb-text"), 360);
  name.focus();
  if (!editing) name.select();
}

// ------------------------------------------------------------------ the menu

/** Small line drawings: how text sits on the page (alignment, indents). */
const svg = (body: string) => `<svg viewBox="0 0 16 14" width="16" height="14" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round">${body}</svg>`;
export function alignIcon(a: Align): string {
  const rows: [number, number][] = a === "left" ? [[1, 14], [1, 10], [1, 12], [1, 7]]
    : a === "right" ? [[2, 15], [6, 15], [4, 15], [9, 15]]
    : a === "center" ? [[1.5, 14.5], [4, 12], [2.5, 13.5], [5, 11]]
    : a === "justify-center" ? [[1, 15], [1, 15], [1, 15], [4.5, 11.5]]
    : a === "justify-right" ? [[1, 15], [1, 15], [1, 15], [8, 15]]
    : [[1, 15], [1, 15], [1, 15], [1, 9]];
  return svg(rows.map(([x1, x2], i) => `<path d="M${x1} ${2 + i * 3.3}H${x2}"/>`).join(""));
}
/** Light blue for the part of an icon that shows what the tool does. */
export const ACTION = "#4c9bff";
/**
 * Indent icon: the text lines stepped in, and one blue square bracket whose upright is the
 * new margin and whose arms run back to the old one (the nudge). Outdent turns it round.
 */
export function indentIcon(side: "left" | "right" | "none", deep = false, out = false): string {
  const step = side === "none" ? 0 : deep ? 6 : 4;
  const x1 = side === "left" ? 2 + step : 2, x2 = side === "right" ? 14 - step : 14;
  const lines = [0, 1, 2, 3].map((i) => `<path d="M${x1 + 1.2 * (side === "left" ? 1 : 0)} ${2.5 + i * 3}H${x2 - 1.2 * (side === "right" ? 1 : 0)}"/>`).join("");
  const old = side === "left" ? (out ? x1 : 1) : (out ? x2 : 15), now = side === "left" ? (out ? 1 : x1) : (out ? 15 : x2);
  const bracket = side === "none" ? "" : `<path d="M${old} 1H${now}V13H${old}" stroke="${ACTION}" stroke-width="1.1" stroke-linejoin="round"/>`;
  return svg(lines + bracket);
}
/** How each built-in subheading is aligned in print (see base.ts). */
const BUILT_IN_ALIGN: Record<"h2" | "h3" | "h4", Align> = { h2: "center", h3: "center", h4: "left" };

/** What a choice to make something a draft is called, always in italics. */
export const DRAFT = "Draft content (hidden)", DRAFT_CSS = "font-style: italic";

export interface Item {
  label: string;
  /** CSS for the label, so the entry previews the style. */
  css?: string;
  /** On or off, or the current choice: a tick at the right. Never say "On" or "Off" in words. */
  checked?: boolean;
  /** A short value or hotkey, before the tick. */
  note?: string;
  run?: () => void;
  /** Toggles keep the menu open so several can be combined. */
  keepOpen?: boolean;
  sub?: () => Item[];
  edit?: () => void;
  add?: boolean;
  /** A warning sign after the name; the text says why, when the pointer rests on it. */
  warn?: string;
  /** A subtle icon before the label. */
  lead?: string;
  /** A two-way switch drawn in the row, e.g. [icon] Ragged | Justified [icon]. */
  segs?: { label: string; icon: string; on: boolean; run: () => void }[];
  /** A row of small icons to choose from, at the right of the label; the label names the choice. */
  icons?: { label: string; icon: string; on: boolean; run: () => void }[];
  /** A class for the row. */
  cls?: string;
  /** Called when the pointer reaches the item, e.g. to show in the page where something will go. */
  hover?: () => void;
  /** An explanation, shown when the pointer rests on the row. */
  tip?: string;
  /** Shown greyed out; does nothing. */
  disabled?: boolean;
  sep?: boolean;
  /** A box of information at the top of a menu (a diagnosis, say): read, not clicked. */
  info?: { title: string; text: string; tone?: "warn" | "note"; tag?: string };
}

export const SEP: Item = { label: "", sep: true };

function customItems(base: TextStyleBase, cur: ReturnType<typeof current>): Item[] {
  return stylesFor(base).map(({ style, inBook }) => ({
    lead: base === "h2" || base === "h3" || base === "h4" ? alignIcon(style.align ?? BUILT_IN_ALIGN[base]) : undefined,
    label: style.name,
    css: previewCss(style),
    checked: cur.textStyle === style.id,
    note: inBook ? undefined : "from your library",
    run: () => applyTextStyle(style),
    edit: inBook ? () => { closeMenu(); styleDialog(style.base, style); } : undefined,
  }));
}

/** The user's own body styles, and a way to make one: for the text blocks' types. */
export function bodyStyleItems(): Item[] {
  const mine = customItems("body", current());
  return [...mine, ...(mine.length ? [SEP] : []), addItem("body", "New body style\u2026")];
}

function addItem(base: TextStyleBase, label: string, preset: Partial<TextStyle> = {}): Item {
  return { label, add: true, run: () => { closeMenu(); styleDialog(base, undefined, preset); } };
}

function menuItems(): Item[] {
  const cur = current();
  const is = (k: Kind) => cur.kind === k && !cur.textStyle;
  const baseOfCur: TextStyleBase = cur.kind === "signature" || cur.kind === "attribution" ? "body" : cur.kind;
  const fmtPreset: Partial<TextStyle> = { ...(cur.align ? { align: cur.align } : {}), ...(cur.indentL ? { indentLeft: 2 * cur.indentL } : {}), ...(cur.indentR ? { indentRight: 2 * cur.indentR } : {}) };
  return [
    {
      label: "Body", css: BUILT_IN_PREVIEW.body, checked: ["body", "signature", "attribution"].includes(cur.kind), run: () => applyKind("body"),
      sub: () => [
        { label: "Body text", css: BUILT_IN_PREVIEW.body, checked: is("body"), run: () => applyKind("body") },
        { label: "Signature", css: BUILT_IN_PREVIEW.signature, checked: is("signature"), run: () => applyKind("signature") },
        { label: "Attribution", css: BUILT_IN_PREVIEW.attribution, checked: is("attribution"), run: () => applyKind("attribution") },
        ...customItems("body", cur), SEP, addItem("body", "New body style\u2026"),
      ],
    },
    {
      label: "Subheading", css: BUILT_IN_PREVIEW.h3, checked: cur.kind.startsWith("h"), run: () => applyKind("h2"),
      sub: () => [
        { label: "Subheading 1", css: BUILT_IN_PREVIEW.h2, lead: alignIcon("center"), checked: is("h2") && !cur.align, run: () => applyKind("h2") }, ...customItems("h2", cur),
        { label: "Subheading 2", css: BUILT_IN_PREVIEW.h3, lead: alignIcon("center"), checked: is("h3") && !cur.align, run: () => applyKind("h3") }, ...customItems("h3", cur),
        { label: "Subheading 3", css: BUILT_IN_PREVIEW.h4, lead: alignIcon("left"), checked: is("h4") && !cur.align, run: () => applyKind("h4") },
        { label: "Subheading 3, centred", css: BUILT_IN_PREVIEW.h4, lead: alignIcon("center"), checked: is("h4") && cur.align === "center", run: () => { applyKind("h4"); applyAlign("center", true); } },
        ...customItems("h4", cur),
        ...(sceneItem ? [SEP, sceneItem()] : []),
        SEP, addItem(cur.kind.startsWith("h") ? baseOfCur : "h2", "New subheading style\u2026"),
      ],
    },
    {
      label: "Block quotation", css: BUILT_IN_PREVIEW.quote, checked: cur.kind === "quote", run: () => applyKind("quote"),
      sub: () => [
        { label: "Block quotation", css: BUILT_IN_PREVIEW.quote, checked: is("quote"), run: () => applyKind("quote") },
        ...customItems("quote", cur), SEP, addItem("quote", "New quotation style\u2026"),
      ],
    },
    {
      label: "Verse", css: BUILT_IN_PREVIEW.verse, checked: cur.kind === "verse", run: () => applyKind("verse"),
      sub: () => [
        { label: "Verse", css: BUILT_IN_PREVIEW.verse, checked: is("verse"), run: () => applyKind("verse") },
        ...customItems("verse", cur), SEP, addItem("verse", "New verse style\u2026"),
      ],
    },
    SEP,
    {
      label: "Alignment", note: cur.align ? ALIGN_NAMES[cur.align] : "As style", run: () => applyAlign(null), keepOpen: true,
      sub: () => [
        { label: "As the book style", checked: !cur.align, run: () => applyAlign(null), keepOpen: true },
        ...(Object.keys(ALIGN_NAMES) as Align[]).map((a) => ({ label: ALIGN_NAMES[a], lead: alignIcon(a), checked: cur.align === a, run: () => applyAlign(a), keepOpen: true })),
        SEP, addItem(baseOfCur, "New style with this alignment\u2026", fmtPreset),
      ],
    },
    {
      label: "Indent", note: indentNote(cur), run: () => applyIndent("left", 1), keepOpen: true,
      sub: () => [
        { label: "Left", lead: indentIcon("left"), checked: cur.indentL === 1, run: () => applyIndent("left", 1), keepOpen: true },
        { label: "Right", lead: indentIcon("right"), checked: cur.indentR === 1, run: () => applyIndent("right", 1), keepOpen: true },
        { label: "Deep inset left", lead: indentIcon("left", true), checked: cur.indentL >= 2, run: () => applyIndent("left", 2), keepOpen: true },
        { label: "Deep inset right", lead: indentIcon("right", true), checked: cur.indentR >= 2, run: () => applyIndent("right", 2), keepOpen: true },
        { label: "No indent", lead: indentIcon("none"), checked: !cur.indentL && !cur.indentR, run: () => applyIndent("none"), keepOpen: true },
        SEP, addItem(baseOfCur, "New indentation style\u2026", { ...fmtPreset, indentLeft: fmtPreset.indentLeft ?? 2 }),
      ],
    },
    SEP,
    addItem(baseOfCur, "New custom style\u2026", fmtPreset),
  ];
}

let openTimer = 0;
/** The open menu: how to build its items (rebuilt after a toggle) and where it sits. */
let active: { build: () => Item[]; at: { x: number; y: number }; onClose?: () => void; onLeaveItem?: () => void; cls?: string } | null = null;

export function closeMenu() {
  document.querySelectorAll(".smenu").forEach((m) => m.remove());
  const a = active;
  active = null;
  document.removeEventListener("mousedown", outside, true);
  document.removeEventListener("keydown", keys, true);
  a?.onClose?.();
}

function outside(e: MouseEvent) {
  if (!(e.target as HTMLElement).closest(".smenu, #tb-style")) closeMenu();
}

function keys(e: KeyboardEvent) {
  const used = () => { e.preventDefault(); e.stopPropagation(); };
  if (e.key === "Escape") { used(); closeMenu(); return; }
  // Arrows walk the open menu, Right and Left go in and out of a submenu, Enter chooses.
  const menus = [...document.querySelectorAll<HTMLElement>(".smenu")];
  const at = document.querySelector<HTMLElement>(".smenu-item.at");
  const menu = at?.closest<HTMLElement>(".smenu") ?? menus[0];
  if (!menu) return;
  const rows = (m: HTMLElement) => [...m.querySelectorAll<HTMLElement>(".smenu-item:not(.disabled)")];
  const go = (r?: HTMLElement) => { if (!r) return; at?.classList.remove("at"); r.classList.add("at"); r.scrollIntoView({ block: "nearest" }); };
  if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    used();
    const l = rows(menu), i = at ? l.indexOf(at) : -1, start = l.findIndex((r) => r.classList.contains("checked"));
    go(at ? l[(i + (e.key === "ArrowDown" ? 1 : -1) + l.length) % l.length] : l[Math.max(0, start)]);
  } else if (e.key === "ArrowRight" && at?.getAttribute("aria-haspopup")) {
    used();
    at.dispatchEvent(new MouseEvent("mouseenter"));
    window.setTimeout(() => { const s = [...document.querySelectorAll<HTMLElement>(".smenu")].pop(); if (s && s !== menu) go(rows(s)[0]); }, 170);
  } else if (e.key === "ArrowLeft" && at && Number(menu.dataset.level) > 0) {
    used();
    const up = menus.find((m) => Number(m.dataset.level) === Number(menu.dataset.level) - 1);
    go(up?.querySelector<HTMLElement>(".smenu-item.open") ?? undefined);
    menu.remove();
  } else if (e.key === "Enter" && at) { used(); at.click(); }
}

/** Open a menu (with hover submenus) at a point: the style menu, or a right-click menu. */
export function popupMenu(build: () => Item[], at: { x: number; y: number }, onClose?: () => void, onLeaveItem?: () => void, cls = "") {
  (window as unknown as { __lastMenuAt?: { x: number; y: number } }).__lastMenuAt = at;
  closeMenu();
  active = { build, at, onClose, onLeaveItem, cls };
  renderMenu(build(), 0, at);
  document.addEventListener("mousedown", outside, true);
  document.addEventListener("keydown", keys, true);
}

function renderMenu(items: Item[], level: number, at: { x: number; y: number; alignRight?: number }): HTMLElement {
  document.querySelectorAll<HTMLElement>(".smenu").forEach((m) => { if (Number(m.dataset.level) >= level) m.remove(); });
  const menu = h("div", { class: `smenu${active?.cls ? ` ${active.cls}` : ""}`, role: "menu", "data-level": String(level) });
  // Every row has the same columns, so icons, ticks and arrows each stand in one line:
  // icon, name, value or hotkey, tick, arrow. A menu leaves out a column that none of its rows needs.
  const has = { lead: items.some((i) => i.lead !== undefined || i.add), check: items.some((i) => i.checked !== undefined), arrow: items.some((i) => i.sub) };
  let aside: HTMLElement | null = null;
  for (const it of items) {
    if (it.sep) { menu.append(h("div", { class: "smenu-sep", role: "separator" })); continue; }
    if (it.info) {
      // Read, not clicked: it goes in a column beside the options (see below).
      aside = (h("div", { class: `smenu-info ${it.info.tone ?? "note"}`, role: "note" },
        h("div", { class: "smenu-info-title" }, it.info.tag ? h("span", { class: "smenu-info-tag" }, it.info.tag) : "", it.info.title ? h("span", { class: "smenu-info-sub" }, it.info.title) : ""),
        h("div", { class: "smenu-info-text" }, it.info.text)));
      continue;
    }
    if (it.segs) {
      const sw = h("div", { class: "smenu-switch" + (it.disabled ? " disabled" : ""), role: "radiogroup", "aria-label": it.label });
      it.segs.forEach((sg, i) => {
        const b = h("button", { type: "button", class: "smenu-seg" + (sg.on ? " on" : ""), role: "radio", "aria-checked": String(sg.on), disabled: it.disabled ? true : null,
          html: i === 0 ? `<span class="seg-ico">${sg.icon}</span><span>${sg.label}</span>` : `<span>${sg.label}</span><span class="seg-ico">${sg.icon}</span>` });
        b.addEventListener("mousedown", (e) => e.preventDefault());
        b.addEventListener("click", (e) => { e.stopPropagation(); if (!sg.on) sg.run(); reopen(); });
        sw.append(b);
        if (i === 0) sw.append(h("span", { class: "smenu-seg-div", "aria-hidden": "true" }));
      });
      sw.addEventListener("mouseenter", () => document.querySelectorAll<HTMLElement>(".smenu").forEach((m) => { if (Number(m.dataset.level) > level) m.remove(); }));
      menu.append(sw);
      continue;
    }
    if (it.icons) {
      const line = h("div", { class: "smenu-icons", role: "radiogroup", "aria-label": it.label }, h("span", { class: "smenu-label" }, h("span", { style: it.css ?? "" }, it.label)));
      for (const c of it.icons) {
        const b = h("button", { type: "button", class: "smenu-ico" + (c.on ? " on" : ""), role: "radio", "aria-checked": String(c.on), title: c.label, "aria-label": c.label, html: c.icon });
        b.addEventListener("mousedown", (e) => e.preventDefault());
        b.addEventListener("click", (e) => { e.stopPropagation(); if (!c.on) c.run(); reopen(); });
        line.append(b);
      }
      line.addEventListener("mouseenter", () => document.querySelectorAll<HTMLElement>(".smenu").forEach((m) => { if (Number(m.dataset.level) > level) m.remove(); }));
      menu.append(line);
      continue;
    }
    const row = h("div", { class: `smenu-item${it.cls ? ` ${it.cls}` : ""}${it.add ? " add" : ""}${it.checked ? " checked" : ""}`, role: "menuitem", tabindex: "-1", title: it.tip ?? null, "aria-haspopup": it.sub ? "menu" : null });
    row.append(
      has.lead ? h("span", { class: "smenu-lead", "aria-hidden": "true", html: it.add ? "+" : it.lead ?? "" }) : "",
      h("span", { class: "smenu-label" }, h("span", { style: it.css ?? "" }, it.label)),
      it.warn ? h("span", { class: "smenu-warn", title: it.warn, "aria-label": it.warn, html: ICONS.warning }) : "",
      it.note ? h("span", { class: "smenu-note" }, it.note) : "",
    );
    if (it.checked !== undefined) { row.setAttribute("role", "menuitemcheckbox"); row.setAttribute("aria-checked", String(it.checked)); }
    if (it.edit) {
      const e = h("button", { class: "smenu-edit", title: "Edit this style", "aria-label": `Edit ${it.label}` }, "\u270E");
      e.addEventListener("click", (ev) => { ev.stopPropagation(); it.edit!(); });
      row.append(e);
    }
    if (has.check) row.append(h("span", { class: "smenu-check", "aria-hidden": "true" }, it.checked ? "\u2713" : ""));
    if (has.arrow) row.append(h("span", { class: "smenu-arrow", "aria-hidden": "true" }, it.sub ? "\u203A" : ""));
    row.addEventListener("mousedown", (e) => e.preventDefault()); // keep the editor's selection
    if (it.disabled) row.classList.add("disabled");
    row.addEventListener("mouseenter", () => {
      if (it.hover) it.hover(); else active?.onLeaveItem?.();
      clearTimeout(openTimer);
      menu.querySelectorAll(".smenu-item.open").forEach((x) => x.classList.remove("open"));
      if (it.sub) {
        openTimer = window.setTimeout(() => openSub(row, it, level), 140);
      } else {
        document.querySelectorAll<HTMLElement>(".smenu").forEach((m) => { if (Number(m.dataset.level) > level) m.remove(); });
      }
    });
    row.addEventListener("click", () => {
      if (it.disabled) return;
      // A row with a submenu and nothing of its own to do opens the submenu.
      if (it.sub && !it.run) { clearTimeout(openTimer); openSub(row, it, level); return; }
      it.run?.();
      if (it.keepOpen) { reopen(); return; }
      closeMenu();
    });
    menu.append(row);
  }
  // With an info box, the options stay at the pointer and the box sits beside them,
  // on the right, or on the left where the window has no room.
  let shift = 0;
  if (aside) {
    const col = h("div", { class: "smenu-col" });
    col.append(...menu.childNodes);
    menu.classList.add("has-aside");
    menu.append(col, aside);
    document.body.append(menu);
    if (at.x + menu.offsetWidth > window.innerWidth - 8) { menu.classList.add("aside-left"); shift = aside.offsetWidth + 6; }
  }
  document.body.append(menu);
  const w = menu.offsetWidth, hgt = menu.offsetHeight;
  let x = at.x - shift;
  if (x + w > window.innerWidth - 8) x = at.alignRight !== undefined ? at.alignRight - w : window.innerWidth - w - 8;
  const y = Math.max(8, Math.min(at.y, window.innerHeight - hgt - 8));
  menu.style.left = `${Math.max(8, x)}px`;
  menu.style.top = `${y}px`;
  return menu;
}

function openSub(row: HTMLElement, it: Item, level: number) {
  if (!row.isConnected) return;
  row.classList.add("open");
  const r = row.getBoundingClientRect();
  renderMenu(it.sub!(), level + 1, { x: r.right + 2, y: r.top - 5, alignRight: r.left - 2 });
}

/** Redraw the open menus after a toggle so the ticks follow; the submenus stay open, however deep. */
function reopen() {
  if (!active) return;
  const rows = (level: number) => [...document.querySelectorAll<HTMLElement>(`.smenu[data-level='${level}'] .smenu-item`)];
  const open: number[] = [];
  for (let level = 0, i; (i = rows(level).findIndex((r) => r.classList.contains("open"))) >= 0; level++) open.push(i);
  let items = active.build();
  renderMenu(items, 0, active.at);
  open.forEach((i, level) => {
    const it = items.filter((x) => !x.sep && !x.info && !x.segs && !x.icons)[i], row = rows(level)[i];
    items = it?.sub?.() ?? [];
    if (row && it?.sub) openSub(row, it, level);
  });
}

export function showMenu() {
  const btn = $("tb-style");
  const r = btn.getBoundingClientRect();
  popupMenu(menuItems, { x: r.left, y: r.bottom + 4 }, () => btn.setAttribute("aria-expanded", "false"));
  btn.setAttribute("aria-expanded", "true");
}

/** The centred picker button: what the selection is, and what is added to it. */
export function stylePicker(): HTMLElement {
  const b = h("button", { id: "tb-style", class: "style-picker", title: "Text style: what the selected text is, its alignment and indents", "aria-haspopup": "menu", "aria-expanded": "false" },
    h("span", { class: "sp-name", id: "sp-name" }, "Body"), h("span", { class: "sp-extra", id: "sp-extra" }), h("span", { class: "sp-caret", "aria-hidden": "true" }, "\u25BE"));
  b.addEventListener("mousedown", (e) => e.preventDefault());
  b.addEventListener("click", () => (document.querySelector(".smenu") ? closeMenu() : showMenu()));
  return b;
}

export function updatePicker() {
  if (!editor || !document.getElementById("sp-name")) return;
  const cur = current();
  const custom = cur.textStyle ? (S.book?.settings?.textStyles ?? []).find((t) => t.id === cur.textStyle) : undefined;
  $("sp-name").textContent = custom?.name ?? KIND_NAMES[cur.kind];
  const extra = [cur.align ? ALIGN_NAMES[cur.align] : "", cur.indentL || cur.indentR ? `Indent: ${indentNote(cur).toLowerCase()}` : ""].filter(Boolean);
  $("sp-extra").textContent = extra.join(" \u00B7 ");
}

/**
 * Drop-down lists open the same menu as everything else: the tick at the right shows the
 * current choice. The list itself stays a normal form field, so its value and events do too.
 */
export function initSelectMenus() {
  let openFor: HTMLSelectElement | null = null;
  const show = (sel: HTMLSelectElement) => {
    if (openFor === sel && document.querySelector(".smenu")) { closeMenu(); return; }
    const r = sel.getBoundingClientRect();
    sel.focus();
    popupMenu(() => {
      const items: Item[] = [];
      let group: Element | null = null;
      for (const o of sel.options) {
        const g = o.parentElement instanceof HTMLOptGroupElement ? o.parentElement : null;
        if (items.length && g !== group) items.push(SEP);
        group = g;
        items.push({ label: o.text, checked: o.selected, disabled: o.disabled, run: () => {
          if (sel.value === o.value) return;
          sel.value = o.value;
          sel.dispatchEvent(new Event("input", { bubbles: true }));
          sel.dispatchEvent(new Event("change", { bubbles: true }));
        } });
      }
      return items;
    }, { x: r.left, y: r.bottom + 2 }, () => { openFor = null; });
    openFor = sel;
    const menu = document.querySelector<HTMLElement>(".smenu");
    if (!menu) return;
    menu.style.minWidth = `${Math.max(120, r.width)}px`;
    // Above the field when there is no room below it.
    if (menu.getBoundingClientRect().top < r.bottom && r.top > menu.offsetHeight + 8) menu.style.top = `${r.top - menu.offsetHeight - 2}px`;
    const cur = menu.querySelector<HTMLElement>(".smenu-item.checked");
    if (cur) menu.scrollTop = cur.offsetTop - menu.clientHeight / 2;
  };
  const field = (e: Event) => { const t = e.target; return t instanceof HTMLSelectElement && !t.disabled && !t.multiple ? t : null; };
  document.addEventListener("mousedown", (e) => { const s = field(e); if (s && e.button === 0) { e.preventDefault(); show(s); } }, true);
  document.addEventListener("keydown", (e) => {
    const s = field(e);
    if (s && !document.querySelector(".smenu") && (e.key === "Enter" || e.key === " " || e.key === "F4" || (e.altKey && e.key === "ArrowDown"))) { e.preventDefault(); show(s); }
  }, true);
}
