/**
 * Slices: the places between paragraphs, text blocks and other blocks. There is one between every
 * two neighbours, always; none is part of the book. A slice is asleep and unseen until the pointer
 * is on it (a light grey hairline) or it is active (blue): after a click, or when the caret passes
 * through on its way from one block to the next. On an active slice Enter makes a gap, and each
 * further Enter makes the gap larger, then starts again with the smallest. A right-click turns the
 * slice into a gap, a break, a line or ornament, or a scene header.
 */
import { Extension, type Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { Slice, type Node as PMNode, type ResolvedPos } from "@tiptap/pm/model";
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection, type EditorState, type SelectionBookmark, type Transaction } from "@tiptap/pm/state";
import type { Mappable } from "@tiptap/pm/transform";
import { paragraphGap } from "../../src/themes/template-theme.js";
import { h } from "./state.js";
import { currentTemplate } from "./style-menu.js";
import { restAttrs, SPACER_SIZES } from "./text-block.js";

/** Blocks that are a break themselves: the arrow keys stop on them, not on the slices beside them. */
const STOPS = ["divider", "spacer", "sceneBreak", "pageBreak"];
export const isStop = (n: PMNode | null | undefined) => !!n && STOPS.includes(n.type.name);

// ------------------------------------------------------------------ an active slice

/** An active slice is a kind of selection: a place between two blocks, with nothing in it. */
export class SliceSelection extends Selection {
  constructor($pos: ResolvedPos) { super($pos, $pos); }
  map(doc: PMNode, mapping: Mappable): Selection {
    const $p = doc.resolve(mapping.map(this.head));
    return SliceSelection.valid($p) ? new SliceSelection($p) : Selection.near($p);
  }
  content() { return Slice.empty; }
  eq(other: Selection) { return other instanceof SliceSelection && other.head === this.head; }
  toJSON() { return { type: "blockSlice", pos: this.head }; }
  static fromJSON(doc: PMNode, json: { pos: number }) { return new SliceSelection(doc.resolve(json.pos)); }
  getBookmark(): SelectionBookmark { return new SliceBookmark(this.head); }
  /** Between two blocks of the text, or two paragraphs of a text block. A title stays with its callout, and a scene header is one thing. */
  static valid($p: ResolvedPos): boolean {
    const { nodeBefore: a, nodeAfter: b, parent } = $p;
    if (!a || !b || !a.isBlock || !b.isBlock) return false;
    if ($p.depth === 0) return true;
    return parent.type.name === "textBlock" && parent.attrs.look !== "scene" && !parent.attrs.field && a.attrs.role !== "callout-title";
  }
}
SliceSelection.prototype.visible = false;
Selection.jsonID("blockSlice", SliceSelection);
class SliceBookmark implements SelectionBookmark {
  constructor(readonly pos: number) {}
  map(mapping: Mappable) { return new SliceBookmark(mapping.map(this.pos)); }
  resolve(doc: PMNode) { const $p = doc.resolve(this.pos); return SliceSelection.valid($p) ? new SliceSelection($p) : Selection.near($p); }
}

/** Where the caret stood across the line before it passed onto a slice, so that it goes on from there. */
let goalX: number | null = null;

export function activate(editor: Editor, pos: number, x: number | null = null) {
  const $p = editor.state.doc.resolve(pos);
  if (!SliceSelection.valid($p)) return;
  goalX = x;
  editor.view.dispatch(editor.state.tr.setSelection(new SliceSelection($p)));
  editor.view.focus();
}

/** Room at a slice for a block of its own: inside a text block, the block is cut in two there. Gives the place between the blocks. */
export function cutAt(tr: Transaction, pos: number): number {
  const $p = tr.doc.resolve(pos);
  if ($p.depth === 0) return pos;
  const block = $p.parent, at = $p.before(), first: PMNode[] = [], rest: PMNode[] = [];
  block.forEach((c, _o, i) => (i < $p.index() ? first : rest).push(c));
  const a = block.type.create({ ...block.attrs, spaceBelow: 0 }, first);
  tr.replaceWith(at, at + block.nodeSize, [a, block.type.create(restAttrs(block.attrs), rest)]);
  return at + a.nodeSize;
}

// ------------------------------------------------------------------ Enter: gaps

/**
 * The first gap that Enter makes at a slice. An empty line is one Enter away in the text already, so
 * the gap is the first size that is clearly larger than what an empty line leaves: with indented
 * paragraphs one line, with spaced ones also the space above and below it.
 */
export function firstGap(gap = paragraphGap(currentTemplate())): number {
  const line = 1.4, empty = line + 2 * gap;
  return (SPACER_SIZES.find((s) => s.v + gap >= empty + line / 2) ?? SPACER_SIZES[SPACER_SIZES.length - 1]).v;
}
/** The next size up; after the largest, the smallest. */
export const nextGap = (v: number): number => (SPACER_SIZES.find((s) => s.v > v + 1e-6) ?? SPACER_SIZES[0]).v;

function enterOnSlice(editor: Editor): boolean {
  const { state } = editor, sel = state.selection;
  const spacer = state.schema.nodes.spacer;
  const tr = closeHistory(state.tr);
  if (sel instanceof SliceSelection) {
    const at = cutAt(tr, sel.head);
    tr.insert(at, spacer.create({ size: firstGap() }));
    tr.setSelection(NodeSelection.create(tr.doc, at));
  } else if (sel instanceof NodeSelection && sel.node.type === spacer) {
    tr.setNodeMarkup(sel.from, undefined, { ...sel.node.attrs, size: nextGap(Number(sel.node.attrs.size) || 0) });
    tr.setSelection(NodeSelection.create(tr.doc, sel.from));
  } else return false;
  editor.view.dispatch(tr.scrollIntoView());
  // The height in lines stands in the gap for a moment.
  const dom = editor.view.nodeDOM(editor.state.selection.from);
  if (dom instanceof HTMLElement) { dom.classList.add("sized"); clearTimeout(shown); shown = window.setTimeout(() => document.querySelectorAll(".ed-spacer.sized").forEach((x) => x.classList.remove("sized")), 1400); }
  return true;
}
let shown = 0;

// ------------------------------------------------------------------ the arrow keys

/** The place just past the edge of the block the caret is in, when the caret is at that edge. */
function gapBeyond($h: ResolvedPos, dir: 1 | -1, vertical: boolean): number | null {
  for (let d = $h.depth; d > 0; d--) {
    const parent = $h.node(d - 1), i = $h.index(d - 1), last = dir > 0 ? i === parent.childCount - 1 : i === 0;
    if (!last && (d === 1 || parent.type.name === "textBlock")) return dir > 0 ? $h.after(d) : $h.before(d);
    // Any cell of a table's last row is at its lower edge.
    if (!last && !(vertical && parent.type.name === "tableRow")) return null;
  }
  return null;
}

function arrow(editor: Editor, dir: 1 | -1, vertical: boolean): boolean {
  const { view, state } = editor, { doc, selection: sel, tr } = state;
  const set = (s: Selection) => { view.dispatch(tr.setSelection(s).scrollIntoView()); return true; };
  /** Onto the block beside a place: into its text, at the same spot across, or the whole of it when it has none. */
  const into = (pos: number): boolean => {
    const $p = doc.resolve(pos), next = dir > 0 ? $p.nodeAfter : $p.nodeBefore;
    if (!next) return false;
    const at = dir > 0 ? pos : pos - next.nodeSize;
    if (next.isAtom || isStop(next)) return set(NodeSelection.create(doc, at));
    const edge = Selection.near(doc.resolve(dir > 0 ? at + 1 : at + next.nodeSize - 1), dir);
    const x = goalX;
    goalX = null;
    if (!vertical || x === null || !(edge instanceof TextSelection)) return set(edge);
    const line = view.coordsAtPos(edge.head, dir > 0 ? 1 : -1), hit = view.posAtCoords({ left: x, top: (line.top + line.bottom) / 2 });
    return set(hit && hit.pos > at && hit.pos < at + next.nodeSize ? TextSelection.near(doc.resolve(hit.pos), dir) : edge);
  };
  /** Onto the place between two blocks: the break beside it, if there is one, else its slice. */
  const onto = (pos: number): boolean => {
    const $p = doc.resolve(pos), next = dir > 0 ? $p.nodeAfter : $p.nodeBefore, from = dir > 0 ? $p.nodeBefore : $p.nodeAfter;
    if (isStop(next) || isStop(from)) return into(pos);
    return SliceSelection.valid($p) && set(new SliceSelection($p));
  };
  if (sel instanceof SliceSelection) return into(sel.head);
  if (sel instanceof NodeSelection) return sel.node.isBlock && sel.$from.depth === 0 && onto(dir > 0 ? sel.to : sel.from);
  if (!(sel instanceof TextSelection) || !sel.empty) return false;
  if (!view.endOfTextblock(vertical ? (dir > 0 ? "down" : "up") : dir > 0 ? "forward" : "backward")) return false;
  const beyond = gapBeyond(sel.$head, dir, vertical);
  if (beyond === null) return false;
  goalX = vertical ? view.coordsAtPos(sel.head).left : null;
  return onto(beyond);
}

// ------------------------------------------------------------------ one empty line at most

const isBlank = (n: PMNode | null | undefined) => n?.type.name === "paragraph" && !n.content.size;
/** The second empty paragraph in a row, made by Enter to write in: it goes again if the caret leaves it empty. */
const spareKey = new PluginKey<number | null>("spareLine");

/** In the running text Enter leaves one empty line at most; any other space is a gap. */
function oneEmptyLine(editor: Editor): boolean {
  const { $from, empty } = editor.state.selection, p = $from.parent;
  if (!empty || $from.depth !== 1 || p.type.name !== "paragraph") return false;
  const doc = editor.state.doc, i = $from.index(0), before = i > 0 && isBlank(doc.child(i - 1)), after = i < doc.childCount - 1 && isBlank(doc.child(i + 1));
  if (p.content.size) return $from.parentOffset === 0 && before;
  if (before || after) return true;
  return editor.chain().splitBlock().command(({ tr }) => { tr.setMeta(spareKey, tr.selection.$from.before(1)); return true; }).scrollIntoView().run();
}

function dropSpare(old: EditorState, now: EditorState): Transaction | null {
  const pos = spareKey.getState(now);
  if (typeof pos !== "number" || old.selection.eq(now.selection)) return null;
  const n = now.doc.nodeAt(pos), $p = now.doc.resolve(pos), { from, to } = now.selection;
  if (!isBlank(n) || (from <= pos + 1 && to >= pos + 1)) return null;
  return isBlank($p.nodeBefore) || isBlank(now.doc.resolve(pos + 2).nodeAfter) ? now.tr.delete(pos, pos + 2).setMeta(spareKey, null) : null;
}

// ------------------------------------------------------------------ what is seen of it

interface Place { pos: number; a: HTMLElement; b: HTMLElement }
interface Seen extends Place { y: number; top: number; bottom: number }

/** Every slice of the open section, down the page. */
function places(editor: Editor): Place[] {
  const { doc } = editor.state, out: Place[] = [];
  const dom = (pos: number) => { const d = editor.view.nodeDOM(pos); return d instanceof HTMLElement ? d : null; };
  const walk = (parent: PMNode, start: number) => {
    let prev: HTMLElement | null = null;
    parent.forEach((n, o) => {
      const pos = start + o, el = dom(pos);
      if (prev && el && SliceSelection.valid(doc.resolve(pos))) out.push({ pos, a: prev, b: el });
      if (n.type.name === "textBlock") walk(n, pos + 1);
      prev = el;
    });
  };
  walk(doc, 0);
  return out;
}
function measure(p: Place): Seen {
  const a = p.a.getBoundingClientRect(), b = p.b.getBoundingClientRect(), y = (a.bottom + b.top) / 2;
  return { ...p, y, top: Math.min(a.bottom, y) - 3, bottom: Math.max(b.top, y) + 3 };
}

const TIP = "Slice. Click it, then press Enter for a gap, and again for a larger one. Right-click for a gap, break, line, ornament or scene.";
let showAll = false;
let redraw = () => {};
/** The scalpel's use of a click on a slice: true when it did something there. */
let clicked: (pos: number) => boolean = () => false;
export function onSliceClick(fn: (pos: number) => boolean) { clicked = fn; }
/** While the scalpel is on: every slice of the page in sight at once, not only the one under the pointer. */
export function showSlices(on: boolean) { showAll = on; redraw(); }

/** The lines are drawn over the page, beside the text and never in it. */
export function initSliceLines(editor: Editor, menu: (pos: number, at: { x: number; y: number }) => void) {
  const scroll = document.getElementById("editor-scroll")!, sheet = document.getElementById("editor")!.parentElement!;
  const hot = h("button", { class: "slice-hot", type: "button", tabindex: "-1", title: TIP, "aria-label": "Slice", hidden: true });
  const active = h("div", { class: "slice-mark active", hidden: true }), all = h("div", { class: "slice-all", "aria-hidden": "true" });
  sheet.append(all, active, hot);
  let list: Place[] | null = null, over: Place | null = null, frame = 0, x = 0, y = 0, looking = 0;
  const box = () => { const s = sheet.getBoundingClientRect(), m = editor.view.dom.getBoundingClientRect(); return { left: m.left - s.left, width: m.width, top: s.top }; };
  const put = (el: HTMLElement, top: number, b = box()) => { el.style.left = `${b.left}px`; el.style.width = `${b.width}px`; el.style.top = `${top - b.top}px`; };
  const off = () => { over = null; hot.hidden = true; };
  const all_ = () => (list ??= places(editor));

  const draw = () => {
    frame = 0;
    const sel = editor.state.selection, on = sel instanceof SliceSelection ? all_().find((p) => p.pos === sel.head) : undefined;
    active.hidden = !on;
    if (on) put(active, Math.round(measure(on).y));
    const b = box();
    all.replaceChildren(...(showAll ? all_().map((p) => { const el = h("div", { class: "slice-mark" }); put(el, Math.round(measure(p).y), b); return el; }) : []));
  };
  redraw = () => { frame ||= requestAnimationFrame(draw); };

  const look = () => {
    looking = 0;
    const m = editor.view.dom.getBoundingClientRect();
    if (!editor.isEditable || document.body.classList.contains("tool-dragging") || (document.querySelector(".smenu") && !showAll) || !m.height || x < m.left || x > m.right) return off();
    // A button of a block's own that sits there comes first.
    if (document.elementsFromPoint(x, y).some((e) => e !== hot && e.closest("button, input") && !e.closest(".slice-hot"))) return off();
    // The slices go down the page, so halve the list until the pointer's place is found.
    const l = all_();
    let lo = 0, hi = l.length - 1, found: Seen | null = null;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1, s = measure(l[mid]);
      if (y < s.top) hi = mid - 1; else if (y > s.bottom) lo = mid + 1; else { found = s; break; }
    }
    if (!found) return off();
    over = found;
    put(hot, found.top);
    hot.style.height = `${found.bottom - found.top}px`;
    hot.style.setProperty("--y", `${Math.round(found.y - found.top)}px`);
    hot.hidden = false;
  };
  scroll.addEventListener("mousemove", (e) => {
    if (e.buttons) return off();
    x = e.clientX; y = e.clientY;
    looking ||= requestAnimationFrame(look);
  });
  scroll.addEventListener("mouseleave", off);
  scroll.addEventListener("scroll", off, { passive: true });
  hot.addEventListener("mousedown", (e) => { e.preventDefault(); if (over && !(e.button === 0 && clicked(over.pos))) activate(editor, over.pos, e.clientX); });
  hot.addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); if (over) { const { pos } = over; activate(editor, pos, e.clientX); menu(pos, { x: e.clientX, y: e.clientY }); } });
  // The menu key, with a slice active.
  editor.view.dom.addEventListener("contextmenu", (e) => {
    const sel = editor.state.selection;
    if (e.button === 2 || !(sel instanceof SliceSelection)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const r = active.getBoundingClientRect();
    menu(sel.head, { x: r.left + 40, y: r.bottom + 4 });
  }, true);
  editor.on("transaction", ({ transaction }) => { list = null; if (transaction.docChanged) off(); redraw(); });
  new ResizeObserver(() => redraw()).observe(document.getElementById("editor")!);
}

export const Slices = Extension.create({
  name: "slices",
  // Before the keys of single kinds of block, which read the block the caret is in.
  priority: 1200,
  addKeyboardShortcuts() {
    const ed = this.editor;
    /** Nothing is deleted at a slice: the caret goes back into the text beside it. */
    const leave = (dir: 1 | -1) => () => ed.state.selection instanceof SliceSelection && arrow(ed, dir, false);
    return {
      Enter: () => enterOnSlice(ed),
      ArrowDown: () => arrow(ed, 1, true), ArrowUp: () => arrow(ed, -1, true),
      ArrowRight: () => arrow(ed, 1, false), ArrowLeft: () => arrow(ed, -1, false),
      Backspace: leave(-1), Delete: leave(1), Escape: leave(1),
    };
  },
  addProseMirrorPlugins() {
    /** A gap that is selected. */
    const gap = (sel: Selection) => (sel instanceof NodeSelection && sel.node.type.name === "spacer" ? sel : null);
    const writable = (sel: Selection) => sel instanceof SliceSelection || !!gap(sel);
    const write = (text: string) => {
      const { view, state } = this.editor, { schema, selection } = state, at = gap(selection), block = schema.nodes.textBlock;
      if (at && at.$from.parent.canReplaceWith(at.$from.index(), at.$from.index() + 1, block)) {
        const tr = closeHistory(state.tr).replaceWith(at.from, at.to, block.create(null, schema.nodes.paragraph.create(null, text ? schema.text(text) : null)));
        view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at.from + 2 + text.length)).scrollIntoView());
        return;
      }
      const tr = state.tr.insert(selection.head, schema.nodes.paragraph.create(null, text ? schema.text(text) : null));
      view.dispatch(tr.setSelection(TextSelection.create(tr.doc, selection.head + 1 + text.length)).scrollIntoView());
    };
    return [new Plugin({
      props: {
        // Writing at a slice starts a paragraph there; writing in a gap makes it a text block.
        handleTextInput: (view, _f, _t, text) => { if (!writable(view.state.selection)) return false; write(text); return true; },
        handleDOMEvents: { beforeinput: (view, e) => { if (e.inputType === "insertCompositionText" && writable(view.state.selection)) write(""); return false; } },
      },
    }), new Plugin<number | null>({
      key: spareKey,
      state: {
        init: () => null,
        apply: (tr, pos) => {
          const m = tr.getMeta(spareKey) as number | null | undefined;
          if (m !== undefined) return m;
          if (pos === null) return null;
          const r = tr.mapping.mapResult(pos, 1);
          return r.deleted || !isBlank(tr.doc.nodeAt(r.pos)) ? null : r.pos;
        },
      },
      appendTransaction: (_trs, old, now) => dropSpare(old, now),
    })];
  },
});

/** After the keys of single kinds of block, which come first in their own blocks. */
export const OneEmptyLine = Extension.create({
  name: "oneEmptyLine",
  priority: 250,
  addKeyboardShortcuts() { return { Enter: () => oneEmptyLine(this.editor) }; },
});
