/**
 * The manuscript editor (middle panel): one section at a time, like turning to a
 * chapter. TipTap (ProseMirror) with book-specific blocks: scene breaks, page
 * breaks, verse, figures, footnotes and index markers. Changes are written back to
 * the book model a moment after typing stops.
 */
import { noteLetter } from "../../src/render/html.js";
import { addNotesPage } from "../../src/model/endnotes.js";
import { showTocEditor } from "./toc-editor.js";
import { Editor, Extension, Mark, Node, mergeAttributes } from "@tiptap/core";
import { NodeSelection, Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { DOMSerializer, Node as PmNode } from "@tiptap/pm/model";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import StarterKit from "@tiptap/starter-kit";
import Paragraph from "@tiptap/extension-paragraph";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import Typography from "@tiptap/extension-typography";
import { Table, TableRow, TableHeader, TableCell } from "@tiptap/extension-table";
import { plainText, type Block, type FieldName, type HeadPart, type Section } from "../../src/model/types.js";
import { tocEntries } from "../../src/model/toc.js";
import { COPYRIGHT_PRESETS, FIELD_NAMES, fieldValue } from "../../src/model/copyright.js";
import { initSectionLook, syncLook } from "./section-look.js";
import { initSectionBar, kindButton, openPanel, pictureView, showSectionBar, stopAdding, extraShown, iconOf } from "./section-bar.js";
import { gapButton } from "./insert-chapter.js";
import { initCopyrightPage, syncCopyrightBuilder } from "./copyright-page.js";
import { readTitlePage } from "./details.js";
import { headingShown, partHidden, showsSubtitle, NAMELESS } from "../../src/model/change-kind.js";
import { fieldsFor, titleBlocks } from "../../src/model/title-blocks.js";
import { canSplit } from "@tiptap/pm/transform";
import { blocksToDoc, docToBlocks } from "./convert.js";
import { $, KIND_NAMES, S, changed, emit, esc, h, info, newSectionId, on, section, sectionName, wao, toast, unwrap } from "./state.js";
import { Grammar, initGrammar } from "./grammar.js";
import { Spelling, initSpelling } from "./spelling.js";
import { ICONS } from "./icons.js";
import { fitTitles, headingCustomItems, kindAt, openHeadingStyles, STAR } from "./linked.js";
import { ownFor, ownKey, type BlockStyles, type OwnKind } from "../../src/themes/block-styles.js";
import { FormattingMarks, hiddenItems, marksShown, openCharacters, Redact, showFormatting } from "./characters.js";
import { initHeadMenu } from "./page-menu.js";
import { FindHighlight } from "./find.js";
import { Figure, patchFigure } from "./figure.js";
import { isSlicing, makeDraggable, toggleSliceTool, type DragSpec } from "./tool-drag.js";
const ICON_SCALPEL = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 1.8 3.6 12.9C6.6 12.6 11.9 8.6 14.3 4.2Z"/><path d="M1.5 14.2h13" stroke="#4c9bff"/></svg>`;
import { TRIM_SIZES } from "../../src/export/trims.js";
import { customItems, setTableLimits, LEAD, SPACES, SPACER_SIZES, ICON_TEXT_BLOCK, ICON_BRACKETS, blockHere, insertBlockItems, ChatKeys, FieldKeys, SpacerNode, TextBlockNode, inTextBlock, initEditorMenus, textItems, toggleTextBlock } from "./text-block.js";
import { alignIcon, applyAlign, popupMenu, refreshStyleCss, setStyleEditor, showOwnCss, stylePicker, updatePicker, type Item } from "./style-menu.js";

// ------------------------------------------------------------------ book-specific nodes and marks

const BookParagraph = Paragraph.extend({
  addAttributes() {
    return {
      role: {
        default: null,
        parseHTML: (el) => el.getAttribute("data-role"),
        renderHTML: (a) => (a.role ? { "data-role": a.role } : {}),
      },
    };
  },
});

/**
 * Combinable block formatting (see BlockFormat): alignment, left/right indent and a
 * custom text style on paragraphs and subheadings; a text style on quotations and verse.
 */
const FormatAttrs = Extension.create({
  name: "formatAttrs",
  addGlobalAttributes() {
    const num = (name: string, attr: string) => ({
      default: 0,
      parseHTML: (el: HTMLElement) => Number(el.getAttribute(attr)) || 0,
      renderHTML: (a: Record<string, unknown>) => (a[name] ? { [attr]: a[name] } : {}),
    });
    const str = (name: string, attr: string) => ({
      default: null,
      parseHTML: (el: HTMLElement) => el.getAttribute(attr),
      renderHTML: (a: Record<string, unknown>) => (a[name] ? { [attr]: a[name] } : {}),
    });
    return [
      { types: ["paragraph", "heading"], attributes: { align: str("align", "data-align"), indent: num("indent", "data-indent"), indentRight: num("indentRight", "data-indent-r"), textStyle: str("textStyle", "data-ts") } },
      ...([["bulletList", "list"], ["orderedList", "list"], ["table", "table"]] as const).map(([type, kind]) => ({ types: [type as string], attributes: { own: { default: null, parseHTML: () => null, renderHTML: (a: Record<string, unknown>) => {
        if (!a.own) return {};
        showOwnCss(kind, a.own as Partial<BlockStyles>);
        return { "data-own": ownKey(kind, a.own as Partial<BlockStyles>) };
      } } } })),
      ...([["blockquote", () => "quote"], ["verse", () => "verse"], ["sceneBreak", () => "ornament"], ["divider", () => "line"], ["internalNumber", () => "number"], ["heading", (a) => `sub${Number(a.level) - 1}`]] as [string, (a: Record<string, unknown>) => string][]).map(([type, kind]) => ({ types: [type], attributes: { own: { default: null, parseHTML: () => null, renderHTML: (a: Record<string, unknown>) => {
        const k = kind(a) as OwnKind, own = ownFor(k, a.own as Partial<BlockStyles> | null);
        if (!own) return {};
        showOwnCss(k, own);
        return { "data-own": ownKey(k, own) };
      } } } })),
      { types: ["blockquote", "verse"], attributes: { textStyle: str("textStyle", "data-ts") } },
    ];
  },
});

const IndentKeys = Extension.create({
  name: "indentKeys",
  addKeyboardShortcuts() {
    return {
      Tab: () => { if (this.editor.isActive("table")) return false; indentBy(1); return true; },
      "Shift-Tab": () => { if (this.editor.isActive("table")) return false; indentBy(-1); return true; },
    };
  },
});

/**
 * Enter at the end of a subheading, or of a paragraph with its own alignment, indent or
 * style, starts a plain body paragraph: the formatting stays with the block it was set on.
 */
const PlainAfterEnter = Extension.create({
  name: "plainAfterEnter",
  priority: 200,
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const { state } = this.editor;
        const { $from, empty } = state.selection;
        if (!empty || this.editor.isActive("table") || this.editor.isActive("listItem")) return false;
        const node = $from.parent;
        if (node.type.name !== "heading" && node.type.name !== "paragraph") return false;
        // From a callout's title, Enter goes down to its text.
        if (node.attrs.role === "callout-title" && $from.parentOffset === node.content.size) {
          const at = $from.after();
          if ($from.index(-1) + 1 < $from.node(-1).childCount) return this.editor.commands.setTextSelection(at + 1);
          return this.editor.chain().insertContentAt(at, { type: "paragraph" }).setTextSelection(at + 1).run();
        }
        if ($from.parentOffset !== node.content.size || node.content.size === 0) return false;
        const a = node.attrs;
        const formatted = node.type.name === "heading" || a.align || a.indent || a.indentRight || a.textStyle || (a.role && a.role !== "body");
        if (!formatted) return false;
        // Inside a quotation or verse, Enter keeps to the usual behaviour (new line of the same block).
        for (let d = $from.depth - 1; d > 0; d--) if (["blockquote", "verse"].includes($from.node(d).type.name)) return false;
        return this.editor.chain().splitBlock({ keepMarks: false })
          .setNode("paragraph", { role: null, align: null, indent: 0, indentRight: 0, textStyle: null }).run();
      },
    };
  },
});

// ------------------------------------------------------------------ page-break markers

const pageKey = new PluginKey<DecorationSet>("pageBreaks");

/**
 * Faint lines where the printed book turns a page, from the last print layout.
 * Between paragraphs: a hairline across the text with the page number; inside a
 * paragraph that runs over: a small tick at the word where the new page begins.
 * They move with the text while typing and are redrawn after each layout.
 */
const PageMarkers = Extension.create({
  name: "pageMarkers",
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key: pageKey,
      state: {
        init: () => DecorationSet.empty,
        apply: (tr, set) => (tr.getMeta(pageKey) as DecorationSet | undefined) ?? set.map(tr.mapping, tr.doc),
      },
      props: { decorations: (state) => pageKey.getState(state) },
    })];
  },
});

// ------------------------------------------------------------------ widow and orphan warnings

const flagKey = new PluginKey<DecorationSet>("layoutFlags");
/** A thin grey underline on words the print layout leaves alone on a line (a widow, orphan or runt: a very short last line). */
const LayoutFlags = Extension.create({
  name: "layoutFlags",
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key: flagKey,
      state: {
        init: () => DecorationSet.empty,
        apply: (tr, set) => (tr.getMeta(flagKey) as DecorationSet | undefined) ?? set.map(tr.mapping, tr.doc),
      },
      props: { decorations: (state) => flagKey.getState(state) },
    })];
  },
});

const hyphenKey = new PluginKey<DecorationSet>("hyphens");
/** A faint underline on words that break at the end of a line in print, and a fainter mark where they do. */
const HyphenMarks = Extension.create({
  name: "hyphenMarks",
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key: hyphenKey,
      state: {
        init: () => DecorationSet.empty,
        apply: (tr, set) => (tr.getMeta(hyphenKey) as DecorationSet | undefined) ?? set.map(tr.mapping, tr.doc),
      },
      props: { decorations: (state) => hyphenKey.getState(state) },
    })];
  },
});

export const hyphensShown = () => localStorage.getItem("wao-hyphens") !== "0";
export function showHyphens(on: boolean) { localStorage.setItem("wao-hyphens", on ? "1" : "0"); drawHyphens(); }

function drawHyphens() {
  if (!editor) return;
  const doc = editor.state.doc;
  const decos: Decoration[] = [];
  if (hyphensShown() && S.hyphens.id === S.current) S.hyphens.words.forEach((w, i) => {
    if (w.block >= doc.childCount) return;
    // The occurrence nearest to where the layout counted it.
    const plain = doc.child(w.block).textContent;
    let idx = -1;
    for (let k = plain.indexOf(w.word); k >= 0; k = plain.indexOf(w.word, k + 1)) if (idx < 0 || Math.abs(k - w.offset) < Math.abs(idx - w.offset)) idx = k;
    if (idx < 0 || Math.abs(idx - w.offset) > 60) return;
    const from = posInBlock(w.block, idx), mid = posInBlock(w.block, idx + w.at), to = posInBlock(w.block, idx + w.word.length);
    const attrs = { "data-hyphen": String(i), title: `Breaks at the end of a line on page ${w.page}: ${w.word.slice(0, w.at)}-${w.word.slice(w.at)}. Click to see it; right-click to stop it.` };
    decos.push(Decoration.inline(from, mid, { class: "wo-hyphen wo-hyphen-a", ...attrs }), Decoration.inline(mid, to, { class: "wo-hyphen", ...attrs }));
  });
  editor.view.dispatch(editor.state.tr.setMeta(hyphenKey, DecorationSet.create(doc, decos)).setMeta("addToHistory", false));
}

const FLAG_TEXT: Record<string, { name: string; what: string; why: string; fix: string }> = {
  widow: { name: "Widow", what: "A paragraph's last line, left alone at the top of a page.", why: "The paragraph's last line sits alone at the top of page", fix: "Add or cut a few words nearby to fix it." },
  orphan: { name: "Orphan", what: "A paragraph's first line, left alone at the foot of a page.", why: "The paragraph's first line sits alone at the foot of page", fix: "Add or cut a few words nearby to fix it." },
  short: { name: "Runt", what: "A very short last line: the paragraph ends on one short word.", why: "The paragraph ends on one short word, on page", fix: "Tighten or reword the paragraph to fix it." },
};
/** The page as printed on it (its folio), or its place in the book on an unnumbered page. */
const pageName = (f: { page: number; folio?: string }) => f.folio || `${f.page} of the book`;
const flagKeyOf = (f: { kind: string; text: string }) => `${f.kind}:${f.text}`;

/** The document position `offset` characters into top-level block `block`. */
function posInBlock(block: number, offset: number) {
  const doc = editor.state.doc;
  let start = 0;
  for (let i = 0; i < block; i++) start += doc.child(i).nodeSize;
  let left = offset, at = -1;
  doc.child(block).descendants((n, p) => {
    if (at >= 0) return false;
    if (n.isText) { const t = n.text ?? ""; if (left <= t.length) { at = start + 1 + p + left; return false; } left -= t.length; }
    return true;
  });
  return at < 0 ? start + 1 : at;
}

export function drawLayoutFlags() {
  if (!editor) return;
  const doc = editor.state.doc;
  const ignored = new Set(section()?.ignoreFlags ?? []);
  const decos: Decoration[] = [];
  for (const f of S.layoutFlags) {
    if (f.id !== S.current || f.block >= doc.childCount || ignored.has(flagKeyOf(f))) continue;
    // Find the flagged words in the block's text (the layout's character count can drift
    // where a paragraph runs over a page), falling back on the offset.
    const plain = doc.child(f.block).textContent;
    let idx = f.kind === "orphan" ? plain.indexOf(f.text) : plain.lastIndexOf(f.text);
    if (idx < 0) idx = f.offset;
    let from = posInBlock(f.block, idx);
    const to = posInBlock(f.block, idx + f.text.length);
    // Start at the beginning of the word (the layout may count from inside it).
    const bStart = posInBlock(f.block, 0);
    while (from > bStart && /[\p{L}\p{N}'\u2019]/u.test(doc.textBetween(from - 1, from, " ", " "))) from--;
    if (to <= from) continue;
    // Underline only the words, not trailing spaces.
    const txt = doc.textBetween(from, to, " ", " ");
    const lead = txt.length - txt.trimStart().length, trail = txt.length - txt.trimEnd().length;
    if (to - trail <= from + lead) continue;
    decos.push(Decoration.inline(from + lead, to - trail, {
      class: `wo-flag wo-${f.kind}`, "data-flag": flagKeyOf(f),
      title: `${FLAG_TEXT[f.kind].name}: ${FLAG_TEXT[f.kind].why} ${pageName(f)} in print. Click to see it; right-click for more.`,
    }));
  }
  editor.view.dispatch(editor.state.tr.setMeta(flagKey, DecorationSet.create(doc, decos)).setMeta("addToHistory", false));
}

const IGNORE_ICON = `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><path d="M2.5 11.5h7" stroke="#c4c8ce"/><path d="M10 4l4 4M14 4l-4 4" stroke="#4c9bff"/></svg>`;
const IGNORE_ALL_ICON = `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><path d="M2.5 7.5h6M2.5 10.5h6M2.5 13.5h6" stroke="#c4c8ce"/><path d="M10 2.5l4 4M14 2.5l-4 4" stroke="#4c9bff"/></svg>`;
/** Right-click on an underlined widow or orphan: what it is, and Ignore (like a spell check). */
function flagMenu(e: MouseEvent) {
  const el = (e.target as HTMLElement).closest<HTMLElement>(".wo-flag");
  if (!el || (e.target as HTMLElement).closest(".sp-bad, .gr-hint")) return; // a spelling mistake comes first
  e.preventDefault(); e.stopImmediatePropagation();
  const key = el.dataset.flag!;
  const kind = key.split(":")[0];
  const f = S.layoutFlags.find((x) => x.id === S.current && flagKeyOf(x) === key);
  const ignore = (keys: string[]) => {
    const s = section(); if (!s) return;
    s.ignoreFlags = [...new Set([...(s.ignoreFlags ?? []), ...keys])];
    drawLayoutFlags(); changed();
  };
  const same = S.layoutFlags.filter((x) => x.id === S.current && x.kind === kind).map(flagKeyOf);
  popupMenu(() => [
    { label: "", info: {
      tag: FLAG_TEXT[kind].name,
      title: f ? `page ${pageName(f)}` : "",
      text: `${FLAG_TEXT[kind].what} ${FLAG_TEXT[kind].fix}`,
      tone: kind === "short" ? "note" : "warn" } },
    ...(f ? [{ label: "Show in Previewer", lead: ICONS.page, run: () => emit("show-flag", f) }, { label: "", sep: true }] : []),
    { label: "Ignore", lead: IGNORE_ICON, run: () => ignore([key]) },
    { label: `Ignore all ${FLAG_TEXT[kind].name.toLowerCase()}s in this chapter`, lead: IGNORE_ALL_ICON, note: String(same.length), run: () => ignore(same) },
  ], { x: e.clientX, y: e.clientY });
}

function markerDom(page: number, side: string, inline: boolean) {
  const el = document.createElement("span");
  el.className = inline ? "pb-tick" : "pb-line";
  el.contentEditable = "false";
  el.title = `Page ${page - 1} ends and page ${page} (${side}-hand) begins here in print`;
  // Small page numbers: the page above the line at its left end, the page below at its right end.
  el.dataset.prev = page > 1 ? `p. ${page - 1}` : "";
  el.dataset.next = `p. ${page}`;
  el.dataset.side = side;
  // Inside a paragraph the marker is a Z: along the foot of the old page's last line
  // from the left edge, up at the break, then along the top of the new page to the right edge.
  if (inline) el.append(h("span", { class: "pb-z-bottom", "data-label": el.dataset.prev }), h("span", { class: "pb-z-top", "data-label": el.dataset.next }));
  return el;
}

/** Stretch the markers to the edges of the editor (the visible scroll area). */
export function placeTicks() {
  const ms = document.querySelector<HTMLElement>("#editor .manuscript");
  const sc = document.getElementById("editor-scroll");
  if (!ms || !sc) return;
  const sr = sc.getBoundingClientRect();
  const left = sr.left, right = sr.left + sc.clientWidth - 1;
  const m = ms.getBoundingClientRect();
  ms.querySelectorAll<HTMLElement>(".pb-tick").forEach((t) => {
    const r = t.getBoundingClientRect();
    t.style.setProperty("--zl", `${Math.max(0, r.left - left)}px`);
    t.style.setProperty("--zr", `${Math.max(0, right - r.left)}px`);
  });
  ms.querySelectorAll<HTMLElement>(".pb-line").forEach((l) => {
    l.style.marginLeft = `${-(m.left - left)}px`;
    l.style.marginRight = `${-(right - m.right)}px`;
  });
  drawPageSides();
}

/**
 * A thin band down the sheet's left edge beside text that prints on a left-hand
 * page, and down its right edge beside text on a right-hand page, changing at
 * each page break.
 */
function drawPageSides() {
  const sheet = document.querySelector<HTMLElement>("#editor-scroll .sheet:not(.ed-peek)");
  if (!sheet) return;
  let layer = sheet.querySelector<HTMLElement>(".page-sides");
  if (!layer) { layer = h("div", { class: "page-sides", "aria-hidden": "true" }); sheet.prepend(layer); }
  layer.innerHTML = "";
  const first = S.sectionPages[S.current ?? ""];
  if (!first) return;
  // Measured inside the sheet's border, where the bands are placed.
  const top = sheet.getBoundingClientRect().top + sheet.clientTop, end = sheet.clientHeight;
  const cuts: { y: number; side: string }[] = [];
  sheet.querySelectorAll<HTMLElement>(".manuscript .pb-line, .manuscript .pb-tick").forEach((el) => {
    const r = el.getBoundingClientRect();
    cuts.push({ y: (el.classList.contains("pb-line") ? r.top : r.top + r.height / 2) - top, side: el.dataset.side ?? "right" });
  });
  cuts.sort((a, b) => a.y - b.y);
  let y = 0, side = first.side;
  const band = (from: number, to: number, s: string) => {
    if (to - from < 2) return;
    // As in the preview: the spine shadow on the inside edge, and the edges of the other pages on the outside.
    // The first and the last band follow the rounded corners of the sheet.
    const ends = `${from === 0 ? " at-top" : ""}${to === end ? " at-foot" : ""}`, title = `${s === "right" ? "Right" : "Left"}-hand page`;
    layer!.append(h("div", { class: `page-side ${s}${ends}`, style: `top:${from}px;height:${to - from}px`, title }),
      h("div", { class: `page-edge ${s}${ends}`, style: `top:${from}px;height:${to - from}px`, title }));
  };
  for (const c of cuts) { band(y, c.y, side); y = c.y; side = c.side as typeof side; }
  band(y, end, side);
}

/**
 * A small split-square page icon at a fixed spot beside the sheet's top-right corner:
 * the half for the page the section opens on is white and lettered, the page number sits
 * under it, aligned to that side. Clicking it switches the section between a left and a
 * right start, and the icon itself stays put.
 */
function drawPageTag(first: { page: number; side: string } | undefined) {
  const sheet = document.querySelector<HTMLElement>("#editor-scroll .sheet:not(.ed-peek)");
  if (!sheet) return;
  let tag = sheet.querySelector<HTMLButtonElement>(".page-tag");
  if (!tag) {
    tag = h("button", { class: "page-tag", type: "button" }) as HTMLButtonElement;
    tag.onmousedown = (e) => e.preventDefault();
    tag.onclick = () => {
      const s = section();
      const now = S.sectionPages[S.current];
      if (!s || !now || tag!.disabled) return;
      s.start = now.side === "right" ? "left" : "right";
      emit("outline");
      changed();
    };
    sheet.append(tag);
  }
  tag.hidden = !first;
  if (!first) return;
  const right = first.side === "right";
  const s = section();
  const locked = (s?.kind === "full-page-image" && !!s.image?.spread) || (s?.kind === "part" && s.twoPage !== false);
  tag.disabled = locked;
  tag.className = `page-tag ${right ? "on-right" : "on-left"}`;
  tag.title = locked
    ? `Starts on a left-hand page (page ${first.page}): ${s?.kind === "part" ? "a two-page part opening" : "a double-page image"} always does`
    : `Starts on ${right ? "a right" : "a left"}-hand page (page ${first.page}). Click to start on ${right ? "a left" : "a right"}-hand page.`;
  tag.setAttribute("aria-label", tag.title);
  // Drawn as in the Navigator: the start page white with a darker border, the facing page shaded.
  const L = 1.5, R = 11, W = 9.5, T = 1.5, H = 13;
  const st = right ? R : L, fc = right ? L : R;
  const lines = [5.5, 7.5, 9.5, 11.5].map((y, i) => `<path d="M${st + 2.65} ${y}h${i === 3 ? 2.5 : 4.2}" stroke="currentColor" stroke-width="0.7" opacity="0.65"/>`).join("");
  // On hover, a blue arrow in the facing page points to where the start would move: click to switch.
  const ax = fc + W / 2, d = right ? -1 : 1;
  const swap = locked ? "" : `<path class="swap" d="M${ax - 2.4 * d} 8h${4.8 * d}M${ax + 0.6 * d} 6.1 ${ax + 2.4 * d} 8l${-1.8 * d} 1.9" stroke="#4c9bff" stroke-width="1.1" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
  tag.innerHTML = `<svg viewBox="0 0 22 16" width="26" height="19" aria-hidden="true">` +
    (locked ? `<rect x="${fc}" y="${T}" width="${W}" height="${H}" rx="0.8" fill="#e2dbcd" stroke="currentColor" stroke-width="0.8" stroke-opacity="0.3"/>`
      // Dotted, like a place to move to.
      : `<rect class="target" x="${fc}" y="${T}" width="${W}" height="${H}" rx="0.8" fill="none" stroke="currentColor" stroke-width="0.7" stroke-dasharray="1.2 1" opacity="0.6"/>`) +
    `<rect x="${st}" y="${T}" width="${W}" height="${H}" rx="0.8" fill="#fff" stroke="currentColor" stroke-width="0.8"/>${lines}${swap}</svg><span class="pg">${first.page}</span>`;
}

/** Redraw the markers for the open section from S.pageBreaks. */
export function drawPageMarkers() {
  if (!editor) return;
  const doc = editor.state.doc;
  const decos: Decoration[] = [];
  const starts: number[] = [];
  let pos = 0;
  for (let i = 0; i < doc.childCount; i++) { starts.push(pos); pos += doc.child(i).nodeSize; }
  for (const b of S.pageBreaks) {
    if (b.id !== S.current || b.block >= doc.childCount) continue;
    const start = starts[b.block];
    if (b.offset <= 0) {
      if (b.block === 0 && b.offset < 0) continue; // the section's own first page: shown in the heading
      decos.push(Decoration.widget(start, () => markerDom(b.page, b.side, false), { side: -1, key: `pb${b.page}` }));
      continue;
    }
    // Find the character `offset` characters into the block.
    let left = b.offset;
    let at = -1;
    doc.child(b.block).descendants((n, p) => {
      if (at >= 0) return false;
      if (n.isText) {
        const t = n.text ?? "";
        if (left <= t.length) { at = start + 1 + p + left; return false; }
        left -= t.length;
      }
      return true;
    });
    if (at < 0) at = start + 1;
    // Snap back to the start of the word so the tick doesn't split it.
    const text = doc.textBetween(Math.max(start + 1, at - 30), at, "\n", " ");
    const m = text.match(/[^\s\u2014\u2013-]*$/);
    if (m) at -= m[0].length;
    decos.push(Decoration.widget(at, () => markerDom(b.page, b.side, true), { side: -1, key: `pt${b.page}` }));
  }
  const first = S.sectionPages[S.current];
  drawPageTag(first);
  editor.view.dispatch(editor.state.tr.setMeta(pageKey, DecorationSet.create(doc, decos)).setMeta("addToHistory", false));
  requestAnimationFrame(placeTicks);
}

const SmallCaps = Mark.create({
  name: "smallCaps",
  parseHTML: () => [{ tag: "span.sc" }],
  renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { class: "sc" }), 0],
  addKeyboardShortcuts() {
    return { "Mod-Shift-k": () => this.editor.commands.toggleMark(this.name) };
  },
});

/** Sans-serif or monospaced text (serif is the book's own type: no mark). One at a time. */
const FontSans = Mark.create({
  name: "fontSans",
  excludes: "fontMono",
  parseHTML: () => [{ tag: "span.ff-sans" }],
  renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { class: "ff-sans" }), 0],
});
const FontMono = Mark.create({
  name: "fontMono",
  excludes: "fontSans",
  parseHTML: () => [{ tag: "span.ff-mono" }],
  renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { class: "ff-mono" }), 0],
});

function setFont(f: "serif" | "sans" | "mono") {
  const c = editor.chain().focus().unsetMark("fontSans").unsetMark("fontMono");
  if (f === "sans") c.setMark("fontSans");
  if (f === "mono") c.setMark("fontMono");
  c.run();
}

const SceneBreak = Node.create({
  name: "sceneBreak",
  group: "block",
  atom: true,
  selectable: true,
  addAttributes: () => ({ plain: { default: false, rendered: false }, ornament: { default: null, rendered: false } }),
  parseHTML: () => [{ tag: "div.scene-break" }],
  renderHTML: ({ node, HTMLAttributes }) => node.attrs.plain
    ? ["div", { class: "scene-break plain", contenteditable: "false", title: "Scene break (blank space)" }, ["span", {}, "Scene break"]]
    : ["div", mergeAttributes(HTMLAttributes, { class: "scene-break", contenteditable: "false", title: "Ornamental scene break" }), ["span", {}, ORNAMENT_GLYPH[node.attrs.ornament as string] ?? "* * *"]],
});
const ORNAMENT_GLYPH: Record<string, string> = { "diamond-rule": "\u2014\u25C6\u2014", "three-dots": "\u00B7 \u00B7 \u00B7", sprig: "\u2767", "short-rule": "\u2014", asterisks: "* * *", "blank-line": "\u00A0" };

/** An internal number: counted by CSS in the editor, by the renderer in the book. */
const InternalNumber = Node.create({
  name: "internalNumber",
  group: "block",
  atom: true,
  selectable: true,
  parseHTML: () => [{ tag: "div.ed-inum" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { class: "ed-inum", contenteditable: "false", title: "Internal number: numbered automatically within this chapter or part" }), ["span", {}]],
});

/**
 * A slice between blocks: at first an invisible placeholder (a faint dashed line in the editor,
 * nothing in print). Right-click turns it into a spacer, a break, a divider (line, dotted line,
 * ornament) or another element.
 */
/**
 * Up and down arrows stop on a slice (or other break) between paragraphs: it is selected,
 * blue and ready for its shortcuts, and the next arrow goes on into the paragraph beyond,
 * keeping the caret's place across the line as if the slice were a waypoint.
 */
const STOPS = ["divider", "spacer", "sceneBreak", "pageBreak"];
let goalX: number | null = null;
const ArrowWaypoints = Extension.create({
  name: "arrowWaypoints",
  addKeyboardShortcuts() {
    const go = (dir: 1 | -1) => () => {
      const ed = this.editor, view = ed.view, state = ed.state, sel = state.selection;
      if (sel instanceof NodeSelection && STOPS.includes(sel.node.type.name)) {
        // On a stop: into the next block with text, at the same place across.
        const $at = state.doc.resolve(dir > 0 ? sel.to : sel.from);
        const next = dir > 0 ? $at.nodeAfter : $at.nodeBefore;
        if (!next || STOPS.includes(next.type.name)) { goalX = goalX ?? view.coordsAtPos(sel.from).left; return false; }
        const el = (dir > 0 ? view.nodeDOM(sel.to) : view.nodeDOM(sel.from - next.nodeSize)) as HTMLElement | null;
        const r = el?.getBoundingClientRect?.();
        if (!r) return false;
        const x = goalX ?? r.left + 2;
        const hit = view.posAtCoords({ left: Math.min(Math.max(x, r.left + 1), r.right - 1), top: dir > 0 ? r.top + 6 : r.bottom - 6 });
        if (!hit) return false;
        view.dispatch(state.tr.setSelection(TextSelection.near(state.doc.resolve(hit.pos), dir)).scrollIntoView());
        goalX = null;
        return true;
      }
      if (!(sel instanceof TextSelection) || !sel.empty) return false;
      const $h = sel.$head;
      if ($h.depth < 1 || !view.endOfTextblock(dir > 0 ? "down" : "up")) return false;
      // Only at the very top or bottom of the top-level block (not between paragraphs inside a text block).
      if (dir > 0 ? $h.after($h.depth) + ($h.depth - 1) !== $h.after(1) : $h.before($h.depth) - ($h.depth - 1) !== $h.before(1)) return false;
      const edge = dir > 0 ? $h.after(1) : $h.before(1);
      const $e = state.doc.resolve(edge);
      const stop = dir > 0 ? $e.nodeAfter : $e.nodeBefore;
      if (!stop || !STOPS.includes(stop.type.name)) return false;
      goalX = view.coordsAtPos($h.pos).left;
      view.dispatch(state.tr.setSelection(NodeSelection.create(state.doc, dir > 0 ? edge : edge - stop.nodeSize)).scrollIntoView());
      return true;
    };
    return { ArrowDown: go(1), ArrowUp: go(-1) };
  },
});

const Divider = Node.create({
  name: "divider",
  group: "block",
  atom: true,
  selectable: true,
  addAttributes: () => ({ look: { default: "line", parseHTML: (el) => (el as HTMLElement).dataset.look ?? "line", renderHTML: (a) => ({ "data-look": a.look }) },
    width: { default: "full", parseHTML: (el) => (el as HTMLElement).dataset.width ?? "full", renderHTML: (a) => ({ "data-width": a.width }) } }),
  parseHTML: () => [{ tag: "div.ed-divider" }],
  renderHTML: ({ node, HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { class: "ed-divider", contenteditable: "false", title: node.attrs.look === "slice" ? "Slice: an invisible placeholder; right-click to turn it into a spacer, break, divider or element" : "Divider: right-click to change it" }), ["hr"]],
  addProseMirrorPlugins() {
    return [new Plugin({
      key: new PluginKey("dividerPaste"),
      props: {
        // A copied divider or break pasted at the end of a paragraph goes below it; at the start, above it.
        handlePaste: (view, _e, slice) => {
          const n = slice.content.childCount === 1 ? slice.content.firstChild : null;
          if (!n || !["divider", "sceneBreak", "pageBreak", "spacer"].includes(n.type.name)) return false;
          // With a divider or spacer selected, the copy goes right after it, so pasting stacks them.
          const sel = view.state.selection as NodeSelection;
          if (sel.node && ["divider", "sceneBreak", "pageBreak", "spacer"].includes(sel.node.type.name)) {
            const tr = view.state.tr.insert(sel.to, n.type.create(n.attrs));
            view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, sel.to)).scrollIntoView());
            return true;
          }
          const { $from, empty } = view.state.selection;
          if (!empty || !$from.parent.isTextblock) return false;
          const d = $from.depth;
          let at: number;
          if ($from.parentOffset === $from.parent.content.size) at = $from.after(1);
          else if ($from.parentOffset === 0) at = $from.before(1);
          else return false;
          view.dispatch(view.state.tr.insert(at, n.type.create(n.attrs)).scrollIntoView());
          void d;
          return true;
        },
      },
    })];
  },
});

const PageBreak = Node.create({
  name: "pageBreak",
  group: "block",
  atom: true,
  selectable: true,
  parseHTML: () => [{ tag: "div.page-break" }],
  renderHTML: () => ["div", { class: "page-break", contenteditable: "false" }, ["span", {}, "Page break"]],
});

const Verse = Node.create({
  name: "verse",
  group: "block",
  content: "verseLine+",
  defining: true,
  parseHTML: () => [{ tag: "div.verse" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { class: "verse" }), 0],
});

const VerseLine = Node.create({
  name: "verseLine",
  content: "inline*",
  parseHTML: () => [{ tag: "p.verse-line" }],
  renderHTML: () => ["p", { class: "verse-line" }, 0],
});

/** Subheadings left out of the contents page keep that choice while they are edited. */
const HeadingToc = Extension.create({
  name: "headingToc",
  addGlobalAttributes: () => [{ types: ["heading"], attributes: { noToc: { default: false, parseHTML: (el: HTMLElement) => el.hasAttribute("data-no-toc"), renderHTML: (a: Record<string, unknown>) => (a.noToc ? { "data-no-toc": "" } : {}) } } }],
});

const FootnoteRef = Node.create({
  name: "footnoteRef",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ({ id: { default: "" } }),
  parseHTML: () => [{ tag: "sup[data-fn]" }],
  renderHTML: ({ node }) => ["sup", { "data-fn": node.attrs.id, class: "fn-ref", title: "Footnote: click to edit" }],
});

/** A book detail (ISBN, year, author...) shown with its current value; see src/model/copyright.ts. */
const FieldNode = Node.create({
  name: "field",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ({ name: { default: "isbn" } }),
  parseHTML: () => [{ tag: "span[data-field]", getAttrs: (el) => ({ name: (el as HTMLElement).dataset.field }) }],
  renderHTML: ({ node }) => ["span", { "data-field": node.attrs.name, class: "ed-field" }],
  addNodeView() {
    return ({ node }) => {
      const dom = h("span", { class: "ed-field", "data-field": node.attrs.name, contenteditable: "false" });
      paintField(dom);
      return { dom };
    };
  },
});

function paintField(el: HTMLElement) {
  const name = el.dataset.field as FieldName;
  const v = S.book ? fieldValue(S.book, name) : "";
  el.textContent = v || `[${FIELD_NAMES[name] ?? name}]`;
  el.classList.toggle("empty", !v);
  el.title = v
    ? `${FIELD_NAMES[name]}, from the Book tab. Click to change it there.`
    : `${FIELD_NAMES[name]} is empty, so this line is left out of the book. Click to fill it in on the Book tab.`;
}

/** Fields follow the Book tab. */
function repaintFields() {
  document.querySelectorAll<HTMLElement>("#editor .ed-field").forEach(paintField);
}

const IndexTerm = Node.create({
  name: "indexTerm",
  group: "inline",
  inline: true,
  atom: true,
  addAttributes: () => ({ term: { default: "" }, subterm: { default: null } }),
  parseHTML: () => [{ tag: "span[data-ix]" }],
  renderHTML: ({ node }) => ["span", { "data-ix": node.attrs.term, class: "ix", title: `Index: ${node.attrs.term}${node.attrs.subterm ? " \u203A " + node.attrs.subterm : ""}` }, "\u25C6"],
});

// ------------------------------------------------------------------ the editor

let editor: Editor;
let loading = false;
let writeTimer = 0;

function writeBack() {
  const s = section();
  if (!s || loading) return;
  s.blocks = docToBlocks(editor.getJSON());
  readTitlePage(s);
  numberFootnotes();
  emit("content");
  changed();
}

/** Show footnote numbers in the editor (they restart in every section, as in print). */
function numberFootnotes() {
  let foot = 0, end = 0;
  const refs = [...document.querySelectorAll<HTMLElement>("#editor .fn-ref")];
  // With endnotes in the same section, footnotes are lettered, as in the book.
  const letters = refs.some((el) => S.book?.footnotes[el.dataset.fn!]?.end);
  refs.forEach((el) => {
    const isEnd = !!S.book?.footnotes[el.dataset.fn!]?.end;
    el.textContent = isEnd ? String(++end) : letters ? noteLetter(++foot) : String(++foot);
    el.classList.toggle("en-ref", isEnd);
    el.title = `${isEnd ? "Endnote" : "Footnote"}: click to edit`;
  });
}

/** Text that can be divided into two sections: not the book's details on a title page, nor a page the app makes. */
const splittable = () => { const s = section(); return !!s && !$("editor").hidden && editor.isEditable && !fieldsFor(s.kind).length; };

/** Ctrl+Enter: a new chapter (or section) starts at the caret. Before the line break that Ctrl+Enter would otherwise make. */
const SplitKeys = Extension.create({
  name: "splitKeys",
  priority: 1100,
  addKeyboardShortcuts() {
    return { "Mod-Enter": () => { if (splittable()) splitSectionAtCaret(); else toast("This page can\u2019t be divided into two."); return true; } };
  },
});

/**
 * Split the open section at the caret: everything from the caret on moves into a new
 * section of the same kind straight after it, which then opens. At the end of the text the
 * new section starts empty.
 */
function splitSectionAtCaret(atBlock?: number) {
  const s = section();
  const book = S.book;
  if (!s || !book) return;
  let at = atBlock ?? 0;
  if (atBlock === undefined) {
    // Divide the paragraph at the caret, with any block or quotation around it; what can't be divided stays whole.
    const { state } = editor, sel = state.selection, $p = sel.$from;
    at = $p.index(0);
    if (sel instanceof NodeSelection && $p.depth === 0) at++;
    else if ($p.depth >= 1 && $p.pos > $p.start(1) + $p.depth - 1) {
      if ($p.pos < $p.end(1) - $p.depth + 1 && canSplit(state.doc, $p.pos, $p.depth)) editor.view.dispatch(state.tr.split($p.pos, $p.depth));
      at++;
    }
  }
  writeBack();
  if (at <= 0) { toast("Put the caret after the first words: a new chapter starts from there."); return; }
  const tail = s.blocks.splice(at);
  const kind = s.kind === "chapter" || s.kind === "uncategorized" ? s.kind : "uncategorized";
  const next = { id: newSectionId(), kind, matter: s.matter, depth: s.depth, title: kind === "chapter" ? undefined : "New section", inToc: kind === s.kind ? s.inToc : true, numbered: kind === s.kind ? s.numbered : undefined, edition: s.edition, blocks: tail } as typeof s;
  book.sections.splice(book.sections.indexOf(s) + 1, 0, next);
  loading = true;
  editor.commands.setContent(blocksToDoc(s.blocks));
  loading = false;
  emit("outline");
  emit("select", next.id);
  changed();
  const name = kind === "chapter" ? "chapter" : "section";
  toast(!tail.length ? `New ${name}.` : `Split: the text ${atBlock === undefined ? "after the caret" : "from there on"} is now a new ${name}.`);
}

/** Top-level block index of the caret, used by the preview to follow along. */
export function caretBlock(): number {
  return editor.state.selection.$from.index(0);
}

export function initEditor() {
  editor = new Editor({
    element: $("editor"),
    extensions: [
      StarterKit.configure({
        paragraph: false,
        code: false,
        codeBlock: false,
        horizontalRule: false,
        trailingNode: false,
        heading: { levels: [2, 3, 4] },
        link: { openOnClick: false, autolink: true },
      }),
      BookParagraph, FormatAttrs, HeadingToc, IndentKeys, ArrowWaypoints, PlainAfterEnter, PageMarkers, LayoutFlags, HyphenMarks, Spelling, Grammar, SmallCaps, FontSans, FontMono, Redact, FormattingMarks, Subscript, Superscript, Typography,
      FindHighlight, TextBlockNode, FieldNode, SceneBreak, Divider, SpacerNode, InternalNumber, PageBreak, Verse, VerseLine, Figure, FootnoteRef, IndexTerm,
      FieldKeys, SplitKeys, ChatKeys, Table.configure({ resizable: false }), TableRow, TableHeader, TableCell,
    ],
    editorProps: { attributes: { class: "manuscript", spellcheck: "false" } },
    onUpdate: () => {
      if (loading) return;
      clearTimeout(writeTimer);
      writeTimer = window.setTimeout(writeBack, 250);
      numberFootnotes();
      syncCopyrightBuilder();
    },
    onSelectionUpdate: () => { updateToolbar(); followCaret(); },
    onTransaction: () => { updateToolbar(); requestAnimationFrame(placeTicks); },
  });
  editor.view.dom.addEventListener("click", (e) => {
    const ref = (e.target as HTMLElement).closest<HTMLElement>(".fn-ref");
    if (ref) editFootnote(ref.dataset.fn!, ref);
    const field = (e.target as HTMLElement).closest<HTMLElement>(".ed-field");
    if (field) goToField(field.dataset.field as FieldName);
  });
  setStyleEditor(editor);
  setTableLimits(() => {
    const t = TRIM_SIZES[S.book?.settings?.trim ?? ""] ?? Object.values(TRIM_SIZES)[0];
    const m = S.book?.settings?.margins ?? t.margins;
    const text = t.widthIn - m.inside - m.outside;
    // About 0.6 in a column at the least; rows up to about a page of short rows.
    return { cols: Math.max(2, Math.min(10, Math.floor(text / 0.6))), rows: Math.max(4, Math.min(30, Math.floor((t.heightIn - m.top - m.bottom) / 0.3))) };
  });
  initEditorMenus(editor, { splitSection: splitSectionAtCaret, canSplit: splittable, insertPicture: () => void insertPicture(), replacePicture: (pos) => void replacePicture(pos) });
  new ResizeObserver(() => placeTicks()).observe($("editor"));
  buildToolbar();
  for (const id of ["ed-title", "ed-subtitle", "ed-author"]) {
    $(id).addEventListener("input", () => {
      const s = section();
      if (!s) return;
      const v = ($(id) as HTMLInputElement).value;
      if (id === "ed-title") s.title = v || undefined;
      else if (id === "ed-author") s.author = v || undefined;
      else s.subtitle = v || undefined;
      emit("outline");
      changed();
    });
  }
  for (const id of ["ed-subtitle", "ed-author"]) $(id).addEventListener("blur", () => { if (!($(id) as HTMLInputElement).value) stopAdding(); });
  on("select", (id, block) => openSection(id, block));
  on("section-text", reloadText);
  initSectionBar();
  // The chapter heading block: its asterisk opens the heading styles.
  $("ed-head-star").innerHTML = STAR;
  $("ed-head-star").addEventListener("click", () => {
    const r = $("ed-head-star").getBoundingClientRect(), s = section();
    const items = () => (s ? headingCustomItems(s) : []);
    if (items().length) popupMenu(items, { x: r.right + 4, y: r.top });
    else openHeadingStyles();
  });
  on("style", () => fitTitles(editor));
  on("outline", () => renderHead());
  on("chapter-inserted", () => redrawAround());
  on("layout", () => { drawPageMarkers(); renderPeeks(); });
  on("flags", () => { drawLayoutFlags(); drawHyphens(); });
  editor.view.dom.addEventListener("contextmenu", flagMenu, true);
  $("editor-scroll").addEventListener("contextmenu", pageMenu, true);
  initCloseX();
  initStar();
  initHeadMenu();
  // A click on a flagged word shows it in the preview (the caret still goes where clicked).
  editor.view.dom.addEventListener("click", (e) => {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey) return;
    const hy = (e.target as HTMLElement).closest<HTMLElement>(".wo-hyphen");
    const w = hy && S.hyphens.words[Number(hy.dataset.hyphen)];
    if (w) { emit("show-flag", { id: w.id, block: w.block, kind: "hyphen", page: w.page, text: w.word, at: w.at }); return; }
    const el = (e.target as HTMLElement).closest<HTMLElement>(".wo-flag");
    if (!el) return;
    const f = S.layoutFlags.find((x) => x.id === S.current && flagKeyOf(x) === el.dataset.flag);
    if (f) emit("show-flag", f);
  });
  on("settings", repaintFields);
  document.addEventListener("wao-meta", repaintFields);
  initSpelling();
  initGrammar();
  initSectionLook();
  initCopyrightPage({ editor: () => editor, writeBack, setBlocks: (b) => editor.chain().focus().setContent(blocksToDoc(b)).run() });
}

let caretListener: (block: number) => void = () => {};
let followTimer = 0;
/** The preview follows the caret: called (after a short pause) when the caret moves to another block. */
export function onCaretMove(fn: (block: number) => void) {
  caretListener = fn;
}
let lastBlock = -1;
function followCaret() {
  clearTimeout(followTimer);
  followTimer = window.setTimeout(() => {
    const b = caretBlock();
    if (b !== lastBlock) { lastBlock = b; caretListener(b); }
  }, 250);
}

export function flushEditor() {
  if (writeTimer) { clearTimeout(writeTimer); writeTimer = 0; writeBack(); }
}

/** The open section's words were changed elsewhere (under Book details, say): show them here. */
function reloadText() {
  const s = section();
  if (!s) return;
  clearTimeout(writeTimer); writeTimer = 0;
  loading = true;
  editor.commands.setContent(blocksToDoc(s.blocks), { emitUpdate: false });
  loading = false;
  numberFootnotes();
  showPicture(s);
}

/** A full-page image's page shows its picture. */
function showPicture(s: Section) {
  const pane = $("pic-pane");
  pane.hidden = s.kind !== "full-page-image";
  pane.replaceChildren(...(pane.hidden ? [] : [pictureView(s)]));
}

const GENERATED_NOTE: Record<string, string> = {
  endnotes: "The book's endnotes are gathered here, chapter by chapter. Edit a note by clicking its number in the text. Delete this page to print each chapter's notes after the chapter instead.",
};

function renderHead() {
  const s = section();
  if (!s) return;
  const kindName = KIND_NAMES[s.kind] ?? s.kind;
  const t = $("ed-title") as HTMLInputElement;
  if (document.activeElement !== t) t.value = s.title ?? "";
  t.placeholder = s.kind === "chapter" ? "Chapter name" : "Title";
  const st = $("ed-subtitle") as HTMLInputElement;
  if (document.activeElement !== st) st.value = s.subtitle ?? "";
  // The page shows the heading as the book prints it: a dedication or a copyright page has none.
  const shown = headingShown(s);
  $("ed-head").hidden = NAMELESS.includes(s.kind) || (!shown && s.hideHeading === undefined);
  $("ed-head").classList.toggle("off", !shown);
  const unlinked = !!s.ownHeading && s.kind === "chapter";
  $("ed-head").classList.toggle("unlinked", unlinked);
  $("ed-head").querySelector(".blk-label")!.textContent = `${kindName} heading${unlinked ? " \u00B7 own look" : ""}`;
  $("ed-title").title = shown ? "" : "Left out of the book's pages, but kept in the contents. The eye under the asterisk above the page shows it.";
  $("ed-subtitle").hidden = !extraShown(s, "subtitle") && document.activeElement !== st;
  const by = $("ed-author") as HTMLInputElement;
  if (document.activeElement !== by) by.value = s.author ?? "";
  by.hidden = !extraShown(s, "author") && document.activeElement !== by;
  const icon = iconOf(s);
  $("ed-icon").innerHTML = icon;
  $("ed-icon").hidden = !icon;
  for (const x of ["title", "subtitle", "author", "icon"] as const) $(`ed-${x}`).classList.toggle("unseen", partHidden(s, x));
  $("editor-scroll").classList.toggle("draft", s.edition === "draft");
}

/** Pages that start from a ready-made text: the copyright page, and the book's details on a title page. */
function startText(s: Section) {
  if (s.blocks.length || !(s.kind === "copyright" || fieldsFor(s.kind).length)) return;
  s.blocks = s.kind === "copyright" ? COPYRIGHT_PRESETS[0].blocks() : titleBlocks(s.kind, S.book!.meta);
  changed();
}

/** Load a section into the editor, optionally putting the caret in one of its blocks. */
export function openSection(id: string, block?: number) {
  const s = section(id);
  if (!s) return;
  if (S.current !== id) flushEditor();
  S.current = id;
  refreshStyleCss();
  $("editor-scroll").dataset.kind = s.kind;
  renderHead();
  const generated = GENERATED_NOTE[s.kind];
  $("ed-note").hidden = !generated;
  $("ed-note").innerHTML = generated ? esc(generated) : "";
  startText(s);
  const editable = !(["toc", "endnotes", "full-page-image"].includes(s.kind) && !s.blocks.length);
  $("editor").hidden = !editable;
  lastBlock = -1;
  $("toolbar").classList.toggle("disabled", !editable);
  $("toolbar-text").classList.toggle("disabled", !editable);
  loading = true;
  editor.commands.setContent(blocksToDoc(s.blocks), { emitUpdate: false });
  fitTitles(editor);
  loading = false;
  numberFootnotes();
  editor.setEditable(editable);
  showPicture(s);
  showSectionBar(s);
  showTocEditor(); // the contents page is a table, not text
  syncLook();
  if (block !== undefined && block >= 0) placeCaret(block);
  else { editor.commands.setTextSelection(1); $("editor-scroll").scrollTop = 0; }
  lastBlock = caretBlock(); // the preview has already been sent to this spot
  drawPageMarkers();
  drawLayoutFlags();
  drawHyphens();
  $("ed-gap").replaceWith(gapButton(s, "ed-gap"));
  renderContinuous();
  // In the one long scroll, the section chosen comes to the top, its bar in view.
  if (continuous && block === undefined) $("editor-scroll").scrollTop += $("ed-above").getBoundingClientRect().top - $("editor-scroll").getBoundingClientRect().top - 38;
}

/** Continuous mode: the whole book in one scroll. The section being edited is live; the others are drawn read-only around it. */
let continuous = localStorage.getItem("wao-continuous") === "1";
export function isContinuous() { return continuous; }
export function setContinuous(on: boolean) {
  continuous = on;
  localStorage.setItem("wao-continuous", on ? "1" : "0");
  const sc = $("editor-scroll");
  const keep = $("editor").getBoundingClientRect().top;
  renderContinuous();
  // Keep the chapter being edited where it was on screen.
  sc.scrollTop += $("editor").getBoundingClientRect().top - keep;
}
/** Draw the pages around the open section again, with what is on screen staying where it is. */
function redrawAround() {
  const sc = $("editor-scroll"), view = sc.getBoundingClientRect(), focus = (document.activeElement as HTMLElement | null)?.closest<HTMLElement>(".cont-item .ed-gap")?.dataset.above;
  // The section being written stays put; when it is out of sight, the first one in sight does.
  const spot = () => [document.querySelector<HTMLElement>("#editor-scroll > .sheet:not(.ed-peek)")!, ...document.querySelectorAll<HTMLElement>(".cont-item")];
  const seen = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return r.bottom > view.top && r.top < view.bottom; };
  const kept = spot().find(seen) ?? spot()[0], id = kept.dataset.id, top = kept.getBoundingClientRect().top;
  renderContinuous();
  const now = id ? document.querySelector<HTMLElement>(`.cont-item[data-id="${CSS.escape(id)}"]`) : kept;
  if (now) sc.scrollTop += now.getBoundingClientRect().top - top;
  if (focus) document.querySelector<HTMLElement>(`.cont-item .ed-gap[data-above="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
}
/** Chapter mode: a sliver of the previous and next sections' pages, as buttons that go there. */
function renderPeeks() {
  const secs = S.book?.sections ?? [];
  const i = secs.findIndex((x) => x.id === S.current);
  for (const [id, other, dir] of [["ed-peek-prev", secs[i - 1], "Previous"], ["ed-peek-next", secs[i + 1], "Next"]] as const) {
    const b = $(id) as HTMLButtonElement;
    b.hidden = continuous || i < 0 || !other;
    if (b.hidden || !other) continue;
    // A blank hint of the page, nothing more; its name shows on hover only.
    const name = other.kind === "chapter" && other.label && other.title ? `Chapter ${other.label}: ${other.title}` : sectionName(other);
    b.title = name;
    b.setAttribute("aria-label", `${dir} section: ${name}`);
    // The gutter and outer edge of the page it shows: the last page before, or the first page after.
    const at = S.sectionPages[other.id];
    const flip = dir === "Previous" && at && at.pages % 2 === 0;
    const side = !at ? "right" : flip ? (at.side === "right" ? "left" : "right") : at.side;
    const ends = dir === "Previous" ? "at-foot" : "at-top"; // the other end is out of sight
    b.replaceChildren(h("div", { class: `page-side ${side} ${ends}`, style: "top:0;height:100%" }), h("div", { class: `page-edge ${side} ${ends}`, style: "top:0;height:100%" }));
    b.onclick = () => emit("select", other.id);
  }
}
function renderContinuous() {
  renderPeeks();
  const before = $("ed-before"), after = $("ed-after");
  before.replaceChildren(); after.replaceChildren();
  $("editor-scroll").classList.toggle("continuous", continuous);
  before.hidden = after.hidden = !continuous || !S.book;
  if (!continuous || !S.book) return;
  const ser = DOMSerializer.fromSchema(editor.schema);
  let past = false;
  for (const sec of S.book.sections) {
    if (sec.id === S.current) { past = true; continue; }
    // Only its label above the page: templates and settings show once it is selected.
    const body = h("div", { class: "manuscript" });
    startText(sec);
    try {
      const doc = PmNode.fromJSON(editor.schema, blocksToDoc(sec.blocks));
      body.append(ser.serializeFragment(doc.content));
    } catch { /* a section the editor cannot draw stays as its title only */ }
    if (sec.kind === "full-page-image") { const a = S.book.assets[sec.image?.assetId ?? ""]; body.replaceChildren(a ? h("img", { class: "cont-pic", src: a.url, alt: "" }) : ""); }
    if (sec.kind === "toc") body.replaceChildren(...tocEntries(S.book).map((e) => h("p", { class: "cont-toc", style: `padding-left:${e.depth * 1.4}em` }, e.heading ? plainText(e.heading.content) : !e.section.title && e.section.label && e.section.kind === "chapter" ? `Chapter ${e.section.label}` : sectionName(e.section))));
    if (GENERATED_NOTE[sec.kind]) body.replaceChildren(h("p", { class: "ed-note" }, GENERATED_NOTE[sec.kind]));
    const unseen = (x: HeadPart) => (partHidden(sec, x) ? " unseen" : "");
    const part = h("div", { class: "cont-sec", title: "Click to edit this part" },
      headingShown(sec) && iconOf(sec) ? h("div", { class: `ed-icon${unseen("icon")}`, html: iconOf(sec) }) : "",
      sec.title && headingShown(sec) ? h("h2", { class: `cont-title${unseen("title")}` }, sec.title) : "", sec.subtitle && headingShown(sec) ? h("p", { class: `cont-subtitle${unseen("subtitle")}` }, sec.subtitle) : "", sec.author && showsSubtitle(sec.kind) && headingShown(sec) ? h("p", { class: `cont-subtitle cont-author${unseen("author")}` }, sec.author) : "", body);
    const whole = h("div", { class: `cont-item${sec.edition === "draft" ? " draft" : ""}`, "data-id": sec.id, "data-kind": sec.kind }, gapButton(sec), h("div", { class: "sb-label" }, kindButton(sec)), part);
    part.addEventListener("mousedown", (e) => {
      e.preventDefault();
      let el = e.target as HTMLElement | null;
      while (el && el.parentElement !== body) el = el.parentElement;
      const idx = el ? [...body.children].indexOf(el) : 0;
      const y = part.getBoundingClientRect().top;
      quietCaret = true;
      emit("select", sec.id, Math.max(0, idx));
      quietCaret = false;
      const sc = $("editor-scroll");
      sc.scrollTop += document.querySelector("#editor-scroll > .sheet:not(.ed-peek)")!.getBoundingClientRect().top - y;
    });
    (past ? after : before).append(whole);
  }
}

let quietCaret = false;
function placeCaret(block: number) {
  const doc = editor.state.doc;
  if (block >= doc.childCount) return;
  let pos = 0;
  for (let i = 0; i < block; i++) pos += doc.child(i).nodeSize;
  editor.chain().focus(null, { scrollIntoView: !quietCaret }).setTextSelection(pos + 1).run();
  const dom = editor.view.nodeDOM(pos) as HTMLElement | null;
  if (!quietCaret) dom?.scrollIntoView?.({ block: "center", behavior: "smooth" });
}

/** Open the Book tab at the detail a field shows. */
export function goToField(name: FieldName) {
  document.querySelector<HTMLElement>('#tabs [data-tab="book-tab"]')?.click();
  const key = { isbn: "identifier", "ebook-isbn": "ebookIsbn", year: "date", author: "author", title: "title", publisher: "publisher" }[name] ?? name;
  setTimeout(() => {
    const el = document.querySelector<HTMLInputElement>(`#book-tab [data-key="${key}"]`);
    el?.focus(); el?.scrollIntoView({ block: "center" });
  }, 60);
}

// ------------------------------------------------------------------ footnotes

function editFootnote(id: string, anchor: HTMLElement) {
  const book = S.book!;
  const note = book.footnotes[id];
  const text = note ? note.blocks.map((b) => (b.type === "paragraph" ? b.content.map((i) => (i.type === "text" ? i.text : "")).join("") : "")).join("\n") : "";
  const pop = $("popover");
  pop.innerHTML = "";
  const ta = h("textarea", { rows: 4, class: "fn-text" }) as HTMLTextAreaElement;
  ta.value = text;
  let end = !!note?.end;
  const save = () => {
    const paras = ta.value.split(/\n+/).map((t) => t.trim()).filter(Boolean);
    const same = ta.value === text && note; // untouched text keeps its italics
    book.footnotes[id] = { id, blocks: same ? note.blocks : paras.map((t) => ({ type: "paragraph", content: [{ type: "text", text: t }] })), ...(end ? { end: true } : {}) };
    pop.hidden = true;
    numberFootnotes();
    if (end && addNotesPage(book)) emit("outline");
    changed();
  };
  const remove = () => {
    const { state } = editor;
    state.doc.descendants((n, pos) => {
      if (n.type.name === "footnoteRef" && n.attrs.id === id) { editor.view.dispatch(state.tr.delete(pos, pos + n.nodeSize)); return false; }
      return true;
    });
    delete book.footnotes[id];
    pop.hidden = true;
  };
  pop.append(
    h("div", { class: "seg view-seg fn-kind", role: "radiogroup", "aria-label": "Where the note goes" }, ...([[false, "Footnote", "At the foot of its page"], [true, "Endnote", "On the Notes page, at the back of the book"]] as const).map(([v, label, tip]) => {
      const b = h("button", { type: "button", role: "radio", "aria-checked": String(end === v), title: tip }, label);
      b.onclick = () => { end = v; b.parentElement!.querySelectorAll("button").forEach((x) => x.setAttribute("aria-checked", String(x === b))); ta.focus(); };
      return b;
    })),
    ta,
    h("div", { class: "pop-actions" },
      h("button", { class: "small danger", onclick: remove }, "Remove"),
      h("span", { class: "spacer" }),
      h("button", { class: "small", onclick: () => { pop.hidden = true; } }, "Cancel"),
      h("button", { class: "small primary", onclick: save }, "Done")),
  );
  showPopover(anchor);
  ta.focus();
}

export function showPopover(anchor: HTMLElement, width = 320) {
  const pop = $("popover");
  pop.hidden = false;
  pop.style.width = `${width}px`;
  const r = anchor.getBoundingClientRect();
  const left = Math.min(window.innerWidth - width - 12, Math.max(12, r.left - 20));
  const top = r.bottom + 8 + pop.offsetHeight > window.innerHeight ? Math.max(12, r.top - pop.offsetHeight - 8) : r.bottom + 8;
  pop.style.left = `${left}px`;
  pop.style.top = `${top}px`;
}

/**
 * Right-click beside or below the text, where there is nothing to act on: write or insert at the
 * end of the section, its settings, and what the editor shows.
 */
function pageMenu(e: MouseEvent) {
  const t = e.target as HTMLElement;
  const sheet = t.closest<HTMLElement>(".sheet:not(.ed-peek)");
  const s = section();
  if (!sheet || !s || t.closest("input, button, .toc-pane")) return;
  const ms = editor.view.dom, last = ms.lastElementChild?.getBoundingClientRect();
  if (ms.contains(t) && !(t === ms && last && e.clientY > last.bottom)) return; // on the text: its own menu
  e.preventDefault(); e.stopPropagation();
  const open = !$("editor").hidden && editor.isEditable;
  /** The caret at the end, in an empty paragraph. */
  const atEnd = () => {
    const doc = editor.state.doc, n = doc.lastChild;
    if (n?.type.name === "paragraph" && !n.content.size) editor.chain().focus("end").run();
    else editor.chain().focus().insertContentAt(doc.content.size, { type: "paragraph" }).setTextSelection(doc.content.size + 1).run();
  };
  const click = (id: string) => () => document.getElementById(id)?.click();
  const continuous = isContinuous();
  popupMenu(() => [
    ...(open ? [
      { label: "Write at the end", lead: LEAD.para, run: atEnd },
      { label: "Insert at the end", lead: ICONS.plus, sub: () => insertItems().map((it) => atTheEnd(it, atEnd)) },
      { label: "", sep: true },
    ] : []),
    { label: `Settings for \u201C${sectionName(s)}\u201D`, lead: STAR, run: () => openPanel("custom") },
    { label: "", sep: true },
    { label: "Continuous mode", lead: ICONS.list, checked: continuous, tip: "The whole book in one scroll", run: click(continuous ? "view-chapter" : "view-continuous") },
    { label: "Show all brackets", lead: ICON_TEXT_BLOCK, checked: document.body.classList.contains("show-marks"), run: click("view-marks") },
    { label: "Show formatting marks", lead: `<span class="lead-txt" style="font:12px Georgia,serif;color:#4c9bff">\u00B6</span>`, note: "Ctrl+Shift+8", checked: marksShown(), tip: "Spaces, paragraph ends, and the hyphens and spaces that can't otherwise be seen", run: toggleFormatting },
    { label: "Mark hyphenated words", lead: ICONS.divider, checked: hyphensShown(), tip: "A faint underline on words that break at the end of a line in print", run: () => showHyphens(!hyphensShown()) },
    { label: "Zen mode", lead: ICONS.page, note: "F9", checked: document.body.classList.contains("zen"), run: click("zen") },
  ] as Item[], { x: e.clientX, y: e.clientY });
}
/** An Insert choice (and those in its submenu) that first goes to the end of the text. */
function atTheEnd(it: Item, go: () => void): Item {
  return { ...it, hover: undefined, ...(it.run ? { run: () => { go(); it.run!(); } } : {}), ...(it.sub ? { sub: () => it.sub!().map((x) => atTheEnd(x, go)) } : {}) };
}

/** The Insert button: special objects and features, each with its icon. */
function insertMenu() {
  const r = document.getElementById("tb-insert")!.getBoundingClientRect();
  popupMenu(insertItems, { x: r.left, y: r.bottom + 4 }, () => { spacerLine(null); updateToolbar(); }, () => spacerLine(null));
}

export function characterPicker() {
  if ($("editor").hidden || !editor.isEditable) return;
  const r = document.getElementById("tb-insert")!.getBoundingClientRect();
  openCharacters(editor, { x: r.right - 330, y: r.bottom + 6 });
}
export function toggleFormatting() { showFormatting(editor, !marksShown()); }

function insertItems(): Item[] {
  const ORN = ([[null, "The template's ornament"], ["diamond-rule", "Diamond on a rule"], ["three-dots", "Three dots"], ["sprig", "Sprig"], ["short-rule", "Short rule"], ["asterisks", "Asterisks"]] as const);
  const put = (json: Record<string, unknown>) => insertAfterBlock(json);
  return [
    { label: "Block", lead: ICON_TEXT_BLOCK, run: () => insertBlockItems(editor)[0].run?.(), sub: () => insertBlockItems(editor) },
    { label: "Break", lead: ICONS.scene, run: () => put({ type: "sceneBreak", attrs: { plain: false, ornament: null } }), sub: () => [
      { label: "Ornamental break", lead: ICONS.scene, run: () => put({ type: "sceneBreak", attrs: { plain: false, ornament: null } }), sub: () =>
        ORN.map(([id, label]) => ({ label, lead: `<span style="font-size:12px;color:#4c9bff">${id ? ORNAMENT_GLYPH[id] : "***"}</span>`, run: () => put({ type: "sceneBreak", attrs: { plain: false, ornament: id } }) })) },
      { label: "Scene break", note: "blank space", lead: ICONS.scene, run: () => put({ type: "sceneBreak", attrs: { plain: true, ornament: null } }) },
      { label: "Page break", lead: ICONS.pageBreak, run: () => put({ type: "pageBreak" }) },
      { label: "Horizontal line", lead: ICONS.divider, run: () => put({ type: "divider", attrs: { look: "line", width: "full" } }) },
    ] },
    { label: "Spacer", lead: ICONS.spacer, sub: spacerItems },
    { label: "", sep: true },
    { label: "Picture\u2026", lead: ICONS.picture, run: insertPicture },
    { label: "Table", lead: ICONS.table, run: tableMenu },
    { label: "Link\u2026", lead: ICONS.link, run: setLink },
    { label: "", sep: true },
    { label: "Special character\u2026", lead: `<span class="lead-txt" style="font:14px Georgia,serif;color:#4c9bff">\u03A9</span>`, run: () => characterPicker() },
    { label: "Space or hyphen", lead: `<span class="lead-txt" style="font:12px Georgia,serif;color:#4c9bff">\u00B0</span>`, sub: () => hiddenItems(editor) },
    { label: "", sep: true },
    { label: "Footnote", lead: ICONS.footnote, run: () => insertFootnote() },
    { label: "Endnote", lead: ICONS.endnote, run: () => insertFootnote(true) },
  ];
}

/**
 * An X at the top right of anything the editor draws in brackets: a text block (the X turns
 * the block back into body text) or a spacer, divider, break, picture or table (the X deletes it).
 */
const CLOSABLE = ".tblock, .ed-spacer, .ed-divider, .scene-break, .page-break, .manuscript > figure, .manuscript > .tableWrapper, .manuscript > table";
function initCloseX() {
  const scroll = document.getElementById("editor-scroll")!;
  const x = h("button", { class: "ed-close-x", type: "button", hidden: true, title: "Remove", "aria-label": "Remove",
    html: `<svg viewBox="0 0 10 10" width="9" height="9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M2.5 2.5l5 5M7.5 2.5l-5 5"/></svg>` }) as HTMLButtonElement;
  document.body.append(x);
  let target: HTMLElement | null = null;
  const place = () => {
    if (!target || !target.isConnected) { x.hidden = true; target = null; return; }
    // On a picture it sits inside the corner, clear of the resize handle.
    const pic = target.querySelector(":scope > .fig-box");
    const r = (pic ?? target).getBoundingClientRect();
    const inset = pic ? -8 : target.classList.contains("tblock") || target.classList.contains("ed-spacer") ? 11 : 4;
    x.style.left = `${r.right + inset - 15}px`;
    x.style.top = `${r.top + (pic ? 8 : -7)}px`;
    x.hidden = false;
  };
  scroll.addEventListener("mousemove", (e) => {
    if ((e.target as HTMLElement).closest(".ed-close-x")) return;
    const t = (e.target as HTMLElement).closest<HTMLElement>(CLOSABLE);
    const el = t && t.closest("#editor") ? (t.closest<HTMLElement>(".tblock") ?? t) : null;
    if (el !== target) {
      target = el;
      x.title = target?.classList.contains("tblock") ? "Turn the text block off (back to body text)" : "Delete";
      x.setAttribute("aria-label", x.title);
    }
    place();
  });
  scroll.addEventListener("scroll", place);
  scroll.addEventListener("mouseleave", (e) => { if (!x.contains(e.relatedTarget as globalThis.Node | null)) { x.hidden = true; target = null; } });
  x.addEventListener("mouseleave", (e) => { if (!scroll.contains(e.relatedTarget as globalThis.Node | null)) { x.hidden = true; target = null; } });
  x.addEventListener("mousedown", (e) => e.preventDefault());
  x.addEventListener("click", () => {
    if (!target) return;
    // The top-level node drawn by this element.
    let top = -1, off = 0;
    editor.state.doc.forEach((child, o) => { if (top < 0) { const d = editor.view.nodeDOM(o); if (d === target || (d instanceof HTMLElement && d.contains(target))) top = o; } off = o; });
    void off;
    const n = top >= 0 ? editor.state.doc.nodeAt(top) : null;
    if (!n) return;
    if (n.type.name === "textBlock") { editor.commands.setTextSelection(top + 2); toggleTextBlock(editor); }
    else editor.chain().focus().deleteRange({ from: top, to: top + n.nodeSize }).run();
    x.hidden = true; target = null;
  });
}

/**
 * The customisations of what the pointer is on: a list, table, quotation, verse, subheading, line,
 * ornament, internal number or picture gets an asterisk at its right. Text blocks, spacers and
 * the chapter heading have one of their own.
 */
const STARRED = [".ed-divider", ".scene-break", ".ed-inum", ".verse", "figure", ".tableWrapper", "table", "blockquote", "ul", "ol", "h2", "h3", "h4"].map((x) => `.manuscript > ${x}`).join(", ");
function initStar() {
  const scroll = document.getElementById("editor-scroll")!;
  const star = h("button", { class: "ed-star", type: "button", hidden: true, title: "Block customisations", "aria-label": "Block customisations", html: STAR }) as HTMLButtonElement;
  document.body.append(star);
  let target: HTMLElement | null = null;
  const at = (): number | null => {
    let pos: number | null = null;
    editor.state.doc.forEach((_, o) => { const d = editor.view.nodeDOM(o); if (pos === null && target && d instanceof HTMLElement && (d === target || d.contains(target) || target.contains(d))) pos = o; });
    return pos;
  };
  const hide = () => { star.hidden = true; target = null; };
  const place = () => {
    if (!target?.isConnected) return hide();
    const r = target.getBoundingClientRect(), sheet = target.closest(".manuscript")!.getBoundingClientRect(), low = r.height < 40;
    star.style.left = `${Math.max(r.right, sheet.right) + 12}px`;
    star.style.top = `${low ? r.top + r.height / 2 - 9 : r.top - 6}px`;
    star.hidden = false;
  };
  scroll.addEventListener("mousemove", (e) => {
    const t = e.target as HTMLElement;
    const el = t.closest("#editor") ? t.closest<HTMLElement>(STARRED) : null;
    if (!el && target?.isConnected) {
      // On the way across to the asterisk.
      const r = target.getBoundingClientRect();
      if (e.clientX > r.left && e.clientX < r.right + 80 && e.clientY > r.top - 10 && e.clientY < r.bottom + 10) return;
    }
    if (el === target) return;
    target = el;
    if (target) { const p = at(); if (p === null || !kindAt(editor, p)) target = null; }
    if (target) place(); else hide();
  });
  scroll.addEventListener("scroll", hide);
  scroll.addEventListener("mouseleave", (e) => { const to = e.relatedTarget as HTMLElement | null; if (!star.contains(to) && !to?.closest?.(".ed-close-x")) hide(); });
  star.addEventListener("mousedown", (e) => e.preventDefault());
  star.addEventListener("click", () => {
    const p = at();
    if (p === null) return;
    const r = star.getBoundingClientRect();
    popupMenu(() => customItems(editor, p), { x: r.right + 4, y: r.top });
  });
}

function insertFootnote(end = false) {
  const book = S.book!;
  let n = Object.keys(book.footnotes).length + 1;
  while (book.footnotes[`fn${n}`]) n++;
  const id = `fn${n}`;
  book.footnotes[id] = { id, blocks: [], ...(end ? { end: true } : {}) };
  if (end && addNotesPage(book)) { emit("outline"); toast("Added a Notes page at the back of the book for the endnotes."); }
  editor.chain().focus().insertContent({ type: "footnoteRef", attrs: { id } }).run();
  setTimeout(() => {
    const el = document.querySelector<HTMLElement>(`#editor .fn-ref[data-fn="${id}"]`);
    if (el) editFootnote(id, el);
  }, 30);
}

// ------------------------------------------------------------------ toolbar

type Tool = { id: string; title: string; icon: string; run: () => void; active?: () => boolean; drag?: DragSpec };

// Settings chosen with a long press on a toolbar tool; the next click or drag uses them.
let spacerSize = 0.35;
let sceneAttrs: { plain: boolean; ornament: string | null } = { plain: false, ornament: null };
let dragAlign: string | null = null;

/** Insert a node between blocks, after the block that holds the caret. */
function insertAfterBlock(json: Record<string, unknown>) {
  const { $from } = editor.state.selection;
  const at = $from.depth >= 1 ? $from.after(1) : $from.pos;
  editor.chain().focus().insertContentAt(at, json).run();
}

/** The whole text of a block, selected, so a mark tool covers all of it. */
function selectBlock(from: number, to: number) {
  editor.chain().focus().setTextSelection({ from: from + 1, to: to - 1 }).run();
}

/** The block holding the caret (a whole text block, when inside one), and its edges in the document. */
function caretEdges() {
  const { $from, from } = editor.state.selection;
  const at = $from.depth >= 1 ? $from.before(1) : from;
  const node = editor.state.doc.nodeAt(at);
  return node ? { node, above: at, below: at + node.nodeSize } : null;
}

/** A line across the page where a new spacer will go: above or below the caret's block. */
function spacerLine(side: "above" | "below" | null) {
  document.querySelector(".spacer-line")?.remove();
  const e = side && caretEdges();
  const dom = e && editor.view.nodeDOM(e.above);
  if (!e || !(dom instanceof HTMLElement)) return;
  const pane = $("editor-scroll"), view = pane.getBoundingClientRect();
  const y = () => {
    // Midway between the block and its neighbour.
    const r = dom.getBoundingClientRect();
    const near = side === "above" ? dom.previousElementSibling : dom.nextElementSibling;
    const n = near?.getBoundingClientRect();
    return side === "above" ? (n ? (n.bottom + r.top) / 2 : r.top - 4) : n ? (r.bottom + n.top) / 2 : r.bottom + 4;
  };
  // Scroll only if that spot is out of sight.
  if (y() < view.top + 20) pane.scrollTop += y() - view.top - 80;
  else if (y() > view.bottom - 20) pane.scrollTop += y() - view.bottom + 80;
  const s = $("editor").getBoundingClientRect();
  document.body.append(h("div", { class: "drop-line spacer-line", "data-side": side, style: `left:${s.left}px;width:${s.width}px;top:${y() - 1}px` }));
}

const SIDE_ICON = (side: "above" | "below") => {
  const flip = side === "below" ? ' transform="matrix(1 0 0 -1 0 16)"' : "";
  return `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g${flip}><path d="M3 9h10M3 11.5h10M3 14h6" opacity="0.55"/><path d="M2 5.5h12M8 1v2.6M6.7 2.4 8 3.7l1.3-1.3" stroke="#4c9bff"/></g></svg>`;
};

/** Adding a spacer: first above or below the caret's block, then its size. The line follows the choice. */
function spacerItems(): Item[] {
  const name = caretEdges()?.node.type.name;
  const what = name === "paragraph" ? "paragraph" : name === "heading" ? "subheading" : "block";
  const add = (side: "above" | "below", size: number) => {
    const e = caretEdges();
    if (!e) return;
    // The caret stays where it is in the text.
    editor.view.dispatch(editor.state.tr.insert(e[side], editor.schema.nodes.spacer.create({ size })));
    editor.view.focus();
  };
  return (["above", "below"] as const).map((side): Item => {
    const hover = () => spacerLine(side);
    return {
      label: `${side === "above" ? "Above" : "Below"} this ${what}`, lead: SIDE_ICON(side), hover,
      sub: () => [
        ...SPACER_SIZES.map((sp) => ({ label: sp.label, note: `${sp.v} line${sp.v === 1 ? "" : "s"}`, lead: sp.icon, hover, run: () => add(side, sp.v) })),
        { label: "", sep: true },
        { label: "Custom\u2026", lead: ICONS.spacer, hover, run: () => { setTimeout(() => { spacerLine(side); customSpacer((v) => add(side, v)); }, 0); } },
      ],
    };
  });
}

function spacerMenu() {
  const b = document.getElementById("tb-spacer")!.getBoundingClientRect();
  const r = b.width ? b : document.getElementById("tb-insert")!.getBoundingClientRect();
  popupMenu(spacerItems, { x: r.left, y: r.bottom + 4 }, () => { spacerLine(null); updateToolbar(); }, () => spacerLine(null));
}

/** Custom spacer height: a small box under the spacer tool, in lines. With `use`, the height goes there (Enter) instead of being kept for the tool. */
function customSpacer(use?: (size: number) => void) {
  document.querySelector(".tb-custom-size")?.remove();
  const tool = $("tb-spacer").getBoundingClientRect();
  const r = tool.width ? tool : $("tb-insert").getBoundingClientRect();
  const input = h("input", { type: "number", min: "0.05", max: "40", step: "0.05", value: String(spacerSize), "aria-label": "Spacer height in lines" }) as HTMLInputElement;
  const box = h("div", { class: "tb-custom-size", style: `left:${r.left - 40}px;top:${r.bottom + 4}px` }, h("span", {}, "Height"), input, h("span", {}, "lines"));
  let closed = false; // removing the box also blurs it
  const done = (ok: boolean) => {
    if (closed) return;
    closed = true;
    const v = Math.round(Number(input.value) * 100) / 100;
    box.remove();
    if (use) spacerLine(null);
    if (!ok || !(v > 0 && v <= 40)) { if (use) editor.view.focus(); return; }
    if (use) use(v);
    else { spacerSize = v; setSpacerTip(); }
  };
  input.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== "Escape") return;
    e.preventDefault(); // the editor has the focus next, and must not get this key
    done(e.key === "Enter");
  });
  input.addEventListener("blur", () => done(!use)); // clicking away adds nothing
  document.body.append(box);
  input.focus(); input.select();
}

function setSpacerTip() {
  const b = document.getElementById("tb-spacer");
  if (!b) return;
  b.title = `Spacer, ${SPACES.find((s) => s.v === spacerSize)?.label.toLowerCase() ?? spacerSize + " lines"}: click to add above or below this paragraph, drag to drop between blocks, hold to change the size it drops`;
}

/** Indent: in a list, nest the item; otherwise move the paragraph in one step (up to four). */
function indentBy(delta: 1 | -1) {
  if (editor.isActive("listItem")) {
    if (delta > 0) editor.chain().focus().sinkListItem("listItem").run();
    else editor.chain().focus().liftListItem("listItem").run();
    return;
  }
  const { state } = editor;
  const tr = state.tr;
  state.doc.nodesBetween(state.selection.from, state.selection.to, (node, pos) => {
    if (node.type.name !== "paragraph" && node.type.name !== "heading") return true;
    const next = Math.max(0, Math.min(4, (node.attrs.indent ?? 0) + delta));
    if (next !== node.attrs.indent) tr.setNodeMarkup(pos, undefined, { ...node.attrs, indent: next });
    return false;
  });
  if (tr.docChanged) editor.view.dispatch(tr);
  editor.commands.focus();
}

async function insertPicture() {
  try {
    const a = unwrap(await wao.addImage());
    if (!a) return;
    S.book!.assets[a.id] = a;
    editor.chain().focus().insertContent({ type: "figure", attrs: { assetId: a.id, alt: "", caption: null } }).run();
  } catch (e) {
    toast(`<strong>Couldn't add the picture</strong><br/>${esc((e as Error).message)}`);
  }
}

/** Another file in the same place: size, position, caption and attribution stay. */
async function replacePicture(pos: number) {
  const old = editor.state.doc.nodeAt(pos);
  try {
    const a = unwrap(await wao.addImage());
    if (!a || !old || editor.state.doc.nodeAt(pos) !== old) return;
    S.book!.assets[a.id] = a;
    patchFigure(editor, pos, { assetId: a.id });
  } catch (e) {
    toast(`<strong>Couldn't replace the picture</strong><br/>${esc((e as Error).message)}`);
  }
}

function setLink() {
  const prev = editor.getAttributes("link").href ?? "";
  const pop = $("popover");
  pop.innerHTML = "";
  const input = h("input", { class: "pop-input", placeholder: "https://", value: prev }) as HTMLInputElement;
  const apply = () => {
    const v = input.value.trim();
    if (v) editor.chain().focus().extendMarkRange("link").setLink({ href: v }).run();
    else editor.chain().focus().extendMarkRange("link").unsetLink().run();
    pop.hidden = true;
  };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") apply(); if (e.key === "Escape") pop.hidden = true; });
  pop.append(h("div", { class: "pop-title" }, "Link"), input,
    h("div", { class: "pop-actions" }, h("span", { class: "spacer" }), h("button", { class: "small", onclick: () => { pop.hidden = true; } }, "Cancel"), h("button", { class: "small primary", onclick: apply }, "Apply")));
  showPopover($("tb-link"));
  input.focus();
}

function tableMenu() {
  const r = $("tb-insert").getBoundingClientRect();
  const at = { x: r.left, y: r.bottom + 4 };
  const ico = (d: string) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${d}</svg>`;
  const row = `<rect x="2" y="2.5" width="12" height="5" rx="0.8"/><path d="M8 2.5v5"/>`, col = `<rect x="2" y="2" width="5" height="12" rx="0.8"/><path d="M2 8h5"/>`;
  const plus = (x: number, y: number) => `<path d="M${x - 2} ${y}h4M${x} ${y - 2}v4" stroke="#4c9bff" stroke-width="1.4"/>`, minus = (x: number, y: number) => `<path d="M${x - 2} ${y}h4" stroke="#4c9bff" stroke-width="1.4"/>`;
  /** The first row of the table that the caret is in holds headings. */
  const headed = () => {
    const { $from } = editor.state.selection;
    for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === "table") return $from.node(d).firstChild?.firstChild?.type.name === "tableHeader";
    return false;
  };
  const c = () => editor.chain().focus();
  popupMenu((): Item[] => (editor.isActive("table")
    ? [
      { label: "Add row below", lead: ico(row + plus(8, 11.5)), run: () => c().addRowAfter().run() },
      { label: "Add column to the right", lead: ico(col + plus(11.5, 8)), run: () => c().addColumnAfter().run() },
      { label: "Delete row", lead: ico(row + minus(8, 11.5)), run: () => c().deleteRow().run() },
      { label: "Delete column", lead: ico(col + minus(11.5, 8)), run: () => c().deleteColumn().run() },
      { label: "", sep: true },
      { label: "Header row", lead: ico(`<rect x="2" y="2.5" width="12" height="11" rx="0.8"/><path d="M2 6h12M8 6v7.5"/><path d="M2.5 4.2h11" stroke="#4c9bff" stroke-width="2.4"/>`), checked: headed(), keepOpen: true, run: () => c().toggleHeaderRow().run() },
      { label: "", sep: true },
      { label: "Delete table", lead: ICONS.trash, run: () => c().deleteTable().run() },
    ]
    : [{ label: "Insert a 3 \u00D7 3 table", lead: ICONS.table, run: () => c().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run() }]), at);
}

const TEXT_ROW = "wao-text-row";
const textRowShown = () => !$("toolbar-text").hidden;
/** The T switches the second row, with everything about the text itself, on and off. */
function showTextRow(on: boolean) {
  $("toolbar-text").hidden = !on;
  const b = document.getElementById("tb-text");
  b?.classList.toggle("on", on);
  b?.setAttribute("aria-pressed", String(on));
  if (b) b.title = on ? "Hide the text style options" : "Show the text style options: style, typeface, bold, italic, small caps\u2026";
  localStorage.setItem(TEXT_ROW, on ? "1" : "0");
}

type TextTool = { id: string; name: string; keys?: string; icon: string; active: () => boolean; run: () => void };
const plainFace = () => !editor.isActive("fontSans") && !editor.isActive("fontMono");
function textTools(): (TextTool | "|")[] {
  const face = (f: "serif" | "sans" | "mono", name: string, active: () => boolean): TextTool => ({ id: f, name, icon: `<span class="tb-ff ${f}">Ag</span>`, active, run: () => setFont(f) });
  const mark = (id: string, name: string, m: string, icon: string, keys?: string): TextTool => ({ id, name, keys, icon, active: () => editor.isActive(m), run: () => { textItems(editor).find((x) => x.label === name)?.run?.(); } });
  const lead = (name: string) => textItems(editor).find((x) => x.label === name)?.lead ?? "";
  return [
    face("serif", "Serif (the book\u2019s typeface)", plainFace), face("sans", "Sans serif", () => editor.isActive("fontSans")), face("mono", "Monospaced", () => editor.isActive("fontMono")), "|",
    mark("bold", "Bold", "bold", lead("Bold"), "Ctrl+B"), mark("italic", "Italic", "italic", lead("Italic"), "Ctrl+I"), mark("underline", "Underline", "underline", lead("Underline"), "Ctrl+U"), mark("strike", "Strikethrough", "strike", lead("Strikethrough")), "|",
    mark("smallcaps", "Small caps", "smallCaps", lead("Small caps")), mark("super", "Superscript", "superscript", lead("Superscript")), mark("sub", "Subscript", "subscript", lead("Subscript")), "|",
    mark("redact", "Redacted", "redact", lead("Redacted")),
  ];
}
let textRow: { b: HTMLElement; t: TextTool }[] = [];
function buildTextRow() {
  const row = $("toolbar-text");
  row.append(stylePicker(), h("span", { class: "tb-sep" }));
  for (const t of textTools()) {
    if (t === "|") { row.append(h("span", { class: "tb-sep" })); continue; }
    const title = t.id === "redact" ? "Redacted: a black bar in the book. The words stay in your project but are never in the exported PDF or ebook." : t.name + (t.keys ? ` (${t.keys})` : "");
    const b = h("button", { id: `tb-${t.id}`, class: "tb", type: "button", title, "aria-label": t.name, "aria-pressed": "false", html: `<span class="tb-i">${t.icon}</span>` });
    b.addEventListener("mousedown", (e) => e.preventDefault()); // keep the editor's selection
    b.addEventListener("click", () => { t.run(); updateToolbar(); });
    row.append(b);
    textRow.push({ b, t });
  }
  showTextRow(localStorage.getItem(TEXT_ROW) === "1");
}

/**
 * One row, as tall as the sidebar's tabs: tools that do not fit at the right-hand end go
 * into a "more" menu at the end of the row.
 */
function fitToolbar() {
  const tb = $("toolbar");
  const right = tb.querySelector<HTMLElement>(".tb-right");
  const more = document.getElementById("tb-more");
  if (!right || !more) return;
  const tabs = document.querySelector<HTMLElement>(".sidebar .tabs, .tabs");
  if (tabs?.offsetHeight) tb.style.height = `${tabs.offsetHeight}px`;
  const tools = [...right.querySelectorAll<HTMLElement>(":scope > button.tb:not(#tb-more), :scope > .tb-sep")];
  tools.forEach((t) => (t.hidden = false));
  more.hidden = true;
  if (tb.scrollWidth <= tb.clientWidth + 1) return;
  more.hidden = false;
  for (let i = tools.length - 1; i >= 0 && tb.scrollWidth > tb.clientWidth + 1; i--) tools[i].hidden = true;
  // No separator left dangling at the end.
  for (let i = tools.length - 1; i >= 0 && tools[i].hidden; i--);
  const vis = tools.filter((t) => !t.hidden);
  if (vis.length && vis[vis.length - 1].classList.contains("tb-sep")) vis[vis.length - 1].hidden = true;
}

function buildToolbar() {
  const tb = $("toolbar");
  // Two areas: blocks, slices and the T (its row stands below) on the left, paragraph tools and inserts on the right.
  const groups: (Tool | "textblock" | "|" | "right")[] = [
    "textblock",
    "|",
    { id: "text", title: "Text style options", icon: `<span class="tb-t">T</span>`, run: () => showTextRow(!textRowShown()) },
    { id: "subheading", title: "Subheading: click to make this paragraph a subheading (Subheading 1), click again for body text", icon: ICONS.heading,
      run: () => { editor.chain().focus().toggleHeading({ level: 2 }).run(); updateToolbar(); }, active: () => editor.isActive("heading") },
    "|",
    { id: "slice", title: "Slice tool: click to turn it on, then click between paragraphs or blocks to slice there (click a slice again to remove it); Esc or click again to stop. Or drag it into a gap.", icon: ICON_SCALPEL,
      run: () => toggleSliceTool(editor, $("tb-slice")), active: () => isSlicing(), drag: { kind: "insert", json: () => ({ type: "divider", attrs: { look: "slice" } }) } },
    "right",
    { id: "align", title: "Alignment: click to step through left, centred, right, justified and the style's own; hold to pick one, drag onto a paragraph", icon: alignIcon("left"), run: cycleAlign, active: () => !!curAlign(),
      drag: { kind: "apply", apply: () => { if (dragAlign) { if (!alignIs(dragAlign)) applyAlign(dragAlign as never); } else cycleAlign(); updateToolbar(); },
        options: () => ([["left", "Left"], ["center", "Centred"], ["right", "Right"], ["justify", "Justified"]] as const).map(([a, label]) => ({ label, lead: alignIcon(a), checked: dragAlign === a,
          run: () => { dragAlign = a; if (!alignIs(a)) applyAlign(a); updateToolbar(); } })) } },
    { id: "outdent", title: "Decrease indent (Shift+Tab); drag onto a paragraph", icon: ICONS.outdent, run: () => indentBy(-1), drag: { kind: "apply" } },
    { id: "indent", title: "Increase indent (Tab); drag onto a paragraph", icon: ICONS.indent, run: () => indentBy(1), drag: { kind: "apply" } },
    "|",
    { id: "bullets", title: "Bulleted list; drag onto a paragraph", icon: ICONS.bullets, run: () => editor.chain().focus().toggleBulletList().run(), active: () => editor.isActive("bulletList"), drag: { kind: "apply" } },
    { id: "numbers", title: "Numbered list; drag onto a paragraph", icon: ICONS.numbers, run: () => editor.chain().focus().toggleOrderedList().run(), active: () => editor.isActive("orderedList"), drag: { kind: "apply" } },
    "|",
    { id: "spacer", title: "Spacer", icon: ICONS.spacer, run: spacerMenu,
      drag: { kind: "insert", json: () => ({ type: "spacer", attrs: { size: spacerSize } }),
        options: () => [
          ...SPACES.slice(1).map((sp) => ({ label: sp.label, note: `${sp.v} lines`, checked: spacerSize === sp.v, run: () => { spacerSize = sp.v; setSpacerTip(); } })),
          { label: "", sep: true },
          { label: "Custom\u2026", note: SPACES.some((sp) => sp.v === spacerSize) ? "" : `${spacerSize} lines`, checked: !SPACES.some((sp) => sp.v === spacerSize), run: () => customSpacer() },
        ] } },
    "|",
    { id: "insert", title: "Insert: ornamental or scene break, page break, spacer, picture, table, link, footnote\u2026", icon: `<span class="tb-ins">${ICONS.insert}<span>Insert</span><span class="tb-caret">\u25BE</span></span>`, run: insertMenu },
  ];
  const left = h("div", { class: "tb-area tb-left" });
  const tbBtn = h("button", { id: "tb-textblock", class: "tb", title: "Text block (Ctrl+T): hold this paragraph, or the selection, as an object with its own formatting", "aria-label": "Text block", html: `<span class="tb-i">${ICON_BRACKETS}</span>` });
  tbBtn.addEventListener("mousedown", (e) => e.preventDefault());
  tbBtn.addEventListener("click", () => blockHere(editor));
  makeDraggable(tbBtn, () => editor, { kind: "apply" }, () => blockHere(editor));
  // Blue when the caret is in a block; a click makes one, or takes it away again.
  tbBtn.title = "Block (Ctrl+T): makes this paragraph, or the selected text, a text block, or turns the block back into body text. In an empty line: makes the gap a spacer. Or drag it onto a paragraph.";
  tbBtn.setAttribute("aria-label", "Toggle text block on/off");
  // An outline drawn over the paragraph (not a class on it, which the editor would undo).
  const hintBox = h("div", { class: "tb-would-block", hidden: true });
  document.body.append(hintBox);
  const hint = (on: boolean) => {
    hintBox.hidden = true;
    if (!on || inTextBlock(editor)) return;
    const { $from } = editor.state.selection;
    if ($from.depth < 1) return;
    const dom = editor.view.nodeDOM($from.before(1)) as HTMLElement | null;
    if (!dom?.getBoundingClientRect) return;
    const r = dom.getBoundingClientRect();
    Object.assign(hintBox.style, { left: `${r.left - 11}px`, top: `${r.top}px`, width: `${r.width + 22}px`, height: `${r.height}px` });
    hintBox.hidden = false;
  };
  tbBtn.addEventListener("mouseenter", () => hint(true));
  tbBtn.addEventListener("mouseleave", () => hint(false));
  tbBtn.addEventListener("click", () => hint(false));
  const centre = h("div", { class: "tb-area tb-centre" });
  const right = h("div", { class: "tb-area tb-right" });
  tb.append(left, centre, right);
  let area = left;
  for (const g of groups) {
    if (g === "|") { area.append(h("span", { class: "tb-sep" })); continue; }
    if (g === "textblock") { area.append(tbBtn); continue; }
    if (g === "right") { area = right; continue; }
    const b = h("button", { id: `tb-${g.id}`, class: "tb", title: g.title, "aria-label": g.title, html: `<span class="tb-i">${g.icon}</span>` });
    b.addEventListener("mousedown", (e) => e.preventDefault()); // keep the editor's selection
    b.addEventListener("click", () => g.run());
    if (g.drag) { makeDraggable(b, () => editor, g.drag, g.run); b.classList.add("tb-drag"); }
    area.append(b);
  }
  const more = h("button", { id: "tb-more", class: "tb", title: "More tools", "aria-label": "More tools", hidden: true, html: `<span class="tb-i"><svg viewBox="0 0 16 16" width="16" height="16" fill="currentColor" aria-hidden="true"><circle cx="3.5" cy="8" r="1.3"/><circle cx="8" cy="8" r="1.3"/><circle cx="12.5" cy="8" r="1.3"/></svg></span>` });
  more.addEventListener("mousedown", (e) => e.preventDefault());
  more.addEventListener("click", () => {
    const r = more.getBoundingClientRect();
    const hiddenTools = [...right.querySelectorAll<HTMLButtonElement>(":scope > button.tb[hidden]:not(#tb-more)")];
    popupMenu(() => hiddenTools.map((b) => ({ label: (b.title.split(/[:;(]/)[0] || b.title).trim(), lead: b.querySelector(".tb-i")?.innerHTML ?? "", run: () => b.click() })), { x: r.right - 220, y: r.bottom + 4 });
  });
  right.append(more);
  buildTextRow();
  new ResizeObserver(() => fitToolbar()).observe(tb);
  requestAnimationFrame(fitToolbar);
  setSpacerTip();
}

function updateToolbar() {
  if (!editor) return;
  updatePicker();
  document.querySelectorAll<HTMLButtonElement>("#toolbar button.tb").forEach((b) => {
    const id = b.id.slice(3);
    const active: Record<string, () => boolean> = {
      text: textRowShown, textblock: () => inTextBlock(editor), align: () => !!curAlign(), slice: () => isSlicing(),
subheading: () => editor.isActive("heading"), bullets: () => editor.isActive("bulletList"),
      numbers: () => editor.isActive("orderedList"), table: () => editor.isActive("table"), link: () => editor.isActive("link"),
    };
    b.classList.toggle("on", !!active[id]?.());
  });
  for (const { b, t } of textRow) { const on = t.active(); b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }
  const ab = document.getElementById("tb-align");
  if (ab) {
    const a = curAlign();
    ab.innerHTML = `<span class="tb-i">${alignIcon((a ?? "left") as never)}</span>`;
    ab.title = `Alignment: ${a ? ({ left: "left", center: "centred", right: "right", justify: "justified" } as Record<string, string>)[a] : "the style's own"} (click for the next)`;
  }
}

const ALIGN_CYCLE = ["left", "center", "right", "justify"] as const;
function curAlign(): string | null {
  return ALIGN_CYCLE.find((a) => alignIs(a)) ?? null;
}
/** One alignment button: left, centred, right, justified, then back to the style's own. */
function cycleAlign() {
  const cur = curAlign();
  if (cur === "justify") applyAlign("justify"); // the same again: back to the style's own
  else applyAlign(ALIGN_CYCLE[cur ? ALIGN_CYCLE.indexOf(cur as never) + 1 : 0]);
  updateToolbar();
}

/** Alignment of the block at the caret (older files kept it in the role). */
function alignIs(a: string) {
  const at = editor.isActive("heading") ? editor.getAttributes("heading") : editor.getAttributes("paragraph");
  return (at.align ?? (at.role === "centered" ? "center" : at.role === "right" ? "right" : null)) === a;
}

export function getEditor() {
  return editor;
}

export { sectionName };
