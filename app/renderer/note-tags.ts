/**
 * Note tags: the author's own markers on the right edge of the page, each with its tip at the middle
 * of a line. The tool in the toolbar turns the pointer into a tag; a click puts it beside the line,
 * and a tag that is there already is dragged to another one. A click on a tag opens its note and
 * colours. The Notes index, last in the Contents sidebar, lists them all. They live in Section.tags
 * and never reach the book. While a section is open the editor carries their places along as the
 * text changes (NoteTagPlaces), and they are written back with the text.
 */
import { Extension, type Editor } from "@tiptap/core";
import { Node as PmNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { colourOf, inOrder, TAG_COLOURS, tagCodes } from "../../src/model/note-tags.js";
import { isTwoPage } from "../../src/model/outline.js";
import type { NoteTag, Section } from "../../src/model/types.js";
import { blockToPm } from "./convert.js";
import { flushEditor } from "./editor.js";
import { setScalpel } from "./scalpel.js";
import { $, S, changed, emit, h, on, section, sectionName, toast } from "./state.js";

const H = 15, NOSE = 7;
/** The five-sided tag, its tip at the left. */
const shape = (w: number) => `M.5 ${H / 2} ${NOSE}.5 .5H${w - 0.5}V${H - 0.5}H${NOSE}.5Z`;
/** A small tag over the edge of a page. */
export const ICON_NOTE_TAG = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" aria-hidden="true"><path d="M11.5 1v2.9M11.5 12.1V15" stroke="#4c9bff" stroke-linecap="round"/><path d="M1.6 8 5.2 4.2H14.4V11.8H5.2Z"/></svg>`;

let editor: Editor;
let toolChanged = () => {};

// ------------------------------------------------------------------ where the tags of the open section stand

type Places = Map<string, number>;
const placesKey = new PluginKey<Places>("noteTags");
/** The place of each tag in the text, moved along with every change to it. */
export const NoteTagPlaces = Extension.create({
  name: "noteTagPlaces",
  addProseMirrorPlugins() {
    return [new Plugin<Places>({
      key: placesKey,
      state: {
        init: () => new Map(),
        apply: (tr, was) => (tr.getMeta(placesKey) as Places | undefined) ?? (tr.docChanged && was.size ? new Map([...was].map(([id, pos]) => [id, tr.mapping.map(pos, 1)])) : was),
      },
    })];
  },
});

function blockStart(doc: PmNode, block: number) {
  let pos = 0;
  for (let i = 0; i < block; i++) pos += doc.child(i).nodeSize;
  return pos;
}
/** Give the editor the places of a section's tags, after its text was put in. */
export function loadTags(s: Section) {
  const doc = editor.state.doc, places: Places = new Map();
  for (const t of s.tags ?? []) {
    if (t.block < 0) continue;
    const block = Math.min(t.block, doc.childCount - 1);
    places.set(t.id, blockStart(doc, block) + Math.max(0, Math.min(t.at, doc.child(block).nodeSize - 1)));
  }
  editor.view.dispatch(editor.state.tr.setMeta(placesKey, places).setMeta("addToHistory", false));
}
/** Write the places back into the section, with its text. */
export function keepTags(s: Section) {
  if (!s.tags?.length) return;
  const doc = editor.state.doc, places = placesKey.getState(editor.state)!;
  let moved = false;
  s.tags = s.tags.map((t) => {
    const pos = places.get(t.id);
    if (pos === undefined) return t;
    const r = doc.resolve(Math.min(pos, doc.content.size));
    const block = Math.min(r.index(0), doc.childCount - 1), at = r.pos - blockStart(doc, block);
    if (block === t.block && at === t.at) return t;
    moved = true;
    return { ...t, block, at };
  });
  if (moved) setTimeout(() => emit("tags"));
}

// ------------------------------------------------------------------ lines on the page

/** A line a tag can point at: its section, the place in the text, and the height of its middle on screen. */
interface Spot { id: string; block: number; at: number; y: number }

const scroller = () => $("editor-scroll");
const openSheet = () => document.querySelector<HTMLElement>("#editor-scroll > .sheet:not(.ed-peek)")!;
const otherSheets = () => [...document.querySelectorAll<HTMLElement>("#editor-scroll .cont-item")].map((c) => ({ id: c.dataset.id!, el: c.querySelector<HTMLElement>(".cont-sec")! }));
const sheets = () => [{ id: S.current, el: openSheet() }, ...otherSheets()];
const seen = (el: Element | null): el is HTMLElement => !!el && (el as HTMLElement).offsetHeight > 0;
const mid = (r: { top: number; bottom: number }) => (r.top + r.bottom) / 2;
const away = (r: { top: number; bottom: number }, y: number) => Math.max(r.top - y, y - r.bottom, 0);

/** What a tag beside the heading points at; on a page without words, the picture or the list that fills it. */
function headOf(sheet: HTMLElement): HTMLElement | null {
  return [...sheet.querySelectorAll<HTMLElement>("#ed-title, .cont-title, #pic-pane, .cont-pic, #toc-pane, #ed-note")].find(seen) ?? null;
}
/** Its height: a tall one is marked near its top. */
const headY = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return Math.min(mid(r), r.top + 60); };

const LINES = "p, h2, h3, h4, .verse-line";
/** The parts of a block that hold text: in the editor's document (where each starts), and drawn on a page that is not open. */
function textParts(node: PmNode): { start: number; node: PmNode }[] {
  if (node.isTextblock) return [{ start: 1, node }];
  const out: { start: number; node: PmNode }[] = [];
  node.descendants((n, p) => { if (n.isTextblock) { out.push({ start: p + 2, node: n }); return false; } return true; });
  return out;
}
const drawnParts = (el: HTMLElement) => (el.matches(LINES) ? [el] : [...el.querySelectorAll<HTMLElement>(LINES)]);
const isMark = (n: Node) => !!n.parentElement?.closest(".ix");

/** The line of the open section nearest to a height on screen. */
function openSpot(y: number): Spot | null {
  const id = S.current, sheet = openSheet(), head = headOf(sheet);
  let best: { d: number; block: number; from: number; r: DOMRect; node: PmNode | null } | null = null;
  if (seen($("editor"))) {
    const view = editor.view;
    editor.state.doc.forEach((n, start, block) => {
      const dom = view.nodeDOM(start);
      if (!(dom instanceof HTMLElement)) return;
      const r = dom.getBoundingClientRect(), d = away(r, y);
      if (r.height && (!best || d < best.d)) best = { d, block, from: start, r, node: n };
    });
  }
  const b = best as { d: number; block: number; from: number; r: DOMRect; node: PmNode | null } | null;
  if (head && (!b || Math.abs(headY(head) - y) < b.d)) return { id, block: -1, at: 0, y: headY(head) };
  if (!b) return head ? { id, block: -1, at: 0, y: headY(head) } : null;
  let near: { d: number; start: number; end: number; r: DOMRect } | null = null;
  for (const p of textParts(b.node!)) {
    const dom = p.node === b.node ? editor.view.nodeDOM(b.from) : editor.view.nodeDOM(b.from + p.start - 1);
    if (!(dom instanceof HTMLElement)) continue;
    const r = dom.getBoundingClientRect(), d = away(r, y);
    if (r.height && (!near || d < near.d)) near = { d, start: b.from + p.start, end: b.from + p.start + p.node.content.size, r };
  }
  if (!near) return { id, block: b.block, at: 0, y: mid(b.r) };
  const at = editor.view.posAtCoords({ left: near.r.left + 1, top: Math.max(near.r.top + 3, Math.min(near.r.bottom - 3, y)) });
  const pos = Math.max(near.start, Math.min(near.end, at?.pos ?? near.start));
  return { id, block: b.block, at: pos - b.from, y: mid(editor.view.coordsAtPos(pos, 1)) };
}

const blockNode = (s: Section, block: number) => { try { return PmNode.fromJSON(editor.schema, blockToPm(s.blocks[block])); } catch { return null; } };

/** The same on a page of the continuous view that is not open. */
function closedSpot(id: string, sheet: HTMLElement, y: number): Spot | null {
  const s = section(id), head = headOf(sheet), body = sheet.querySelector<HTMLElement>(".manuscript");
  if (!s) return null;
  const top = (): Spot | null => (head ? { id, block: -1, at: 0, y: headY(head) } : null);
  let block = -1, d = head ? Math.abs(headY(head) - y) : Infinity;
  if (body && s.blocks.length) [...body.children].forEach((c, i) => { const k = away(c.getBoundingClientRect(), y); if (i < s.blocks.length && seen(c) && k < d) { d = k; block = i; } });
  if (block < 0) return top();
  const el = body!.children[block] as HTMLElement, parts = drawnParts(el).filter(seen);
  const node = blockNode(s, block);
  if (!parts.length || !node) return { id, block, at: 0, y: mid(el.getBoundingClientRect()) };
  const part = parts.reduce((a, p) => (away(p.getBoundingClientRect(), y) < away(a.getBoundingClientRect(), y) ? p : a));
  const text = textParts(node)[drawnParts(el).indexOf(part)], r = part.getBoundingClientRect();
  if (!text) return { id, block, at: 0, y: mid(el.getBoundingClientRect()) };
  const c = document.caretRangeFromPoint(r.left + 1, Math.max(r.top + 3, Math.min(r.bottom - 3, y)));
  let chars = 0;
  if (c && part.contains(c.startContainer)) {
    const walk = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (n === c.startContainer) { chars += c.startOffset; break; }
      if (!(n.compareDocumentPosition(c.startContainer) & Node.DOCUMENT_POSITION_FOLLOWING)) break;
      if (!isMark(n)) chars += n.textContent!.length;
    }
  }
  const at = text.start + offsetOf(text.node, chars);
  return { id, block, at, y: closedY(sheet, block, node, at) ?? mid(r) };
}
/** From a count of letters to a place in a paragraph, before the letter that comes next. */
function offsetOf(p: PmNode, chars: number) {
  let left = chars, at = -1;
  p.forEach((n, o) => { if (at < 0 && n.isText) { if (left < n.text!.length) at = o + left; else left -= n.text!.length; } });
  return at < 0 ? p.content.size : at;
}
const charsTo = (p: PmNode, off: number) => { let n = 0; p.nodesBetween(0, Math.min(off, p.content.size), (x, o) => { if (x.isText) n += Math.min(x.text!.length, off - o); return true; }); return n; };

/** The height on screen of a place on a page that is not open. */
function closedY(sheet: HTMLElement, block: number, node: PmNode, at: number): number | null {
  const el = sheet.querySelector(".manuscript")?.children[block] as HTMLElement | undefined;
  if (!el) return null;
  const parts = textParts(node), k = parts.findIndex((p) => at <= p.start + p.node.content.size), part = k < 0 ? undefined : drawnParts(el)[k];
  if (!part || at < parts[k].start) return mid((part ?? el).getBoundingClientRect());
  let left = charsTo(parts[k].node, at - parts[k].start);
  const walk = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (isMark(n)) continue;
    const len = n.textContent!.length;
    if (left < len) { const r = document.createRange(); r.setStart(n, left); r.setEnd(n, left + 1); const b = r.getClientRects(); return b.length ? mid(b[b.length - 1]) : null; }
    left -= len;
  }
  const r = part.getBoundingClientRect(), line = parseFloat(getComputedStyle(part).lineHeight) || r.height;
  return r.bottom - line / 2;
}

/** The height on screen of a tag. */
function tagY(id: string, sheet: HTMLElement, t: NoteTag): number | null {
  const head = () => { const el = headOf(sheet); return el ? headY(el) : sheet.getBoundingClientRect().top + 40; };
  if (t.block < 0) return head();
  if (id !== S.current) {
    const s = section(id)!, block = Math.min(t.block, s.blocks.length - 1), node = block < 0 ? null : blockNode(s, block);
    return node ? closedY(sheet, block, node, block === t.block ? t.at : 0) : head();
  }
  if (!seen($("editor"))) return head();
  const pos = placesKey.getState(editor.state)!.get(t.id);
  if (pos === undefined) return null;
  const doc = editor.state.doc, r = doc.resolve(Math.min(pos, doc.content.size));
  if (r.parent.isTextblock) return mid(editor.view.coordsAtPos(r.pos, 1));
  const dom = editor.view.nodeDOM(blockStart(doc, Math.min(r.index(0), doc.childCount - 1)));
  return dom instanceof HTMLElement ? mid(dom.getBoundingClientRect()) : null;
}

// ------------------------------------------------------------------ drawing

let codes = new Map<string, string>();
const recode = () => { codes = S.book ? tagCodes(S.book.sections, S.book.settings?.autoNumber !== false, sectionName) : new Map(); };
export const codeOf = (t: NoteTag) => codes.get(t.id) ?? "";

/** The tag as drawn: wider, away from the text, for a long code. */
function face(code: string, c: { fill: string; line: string }, dashed = false) {
  const w = 28 + Math.max(0, code.length - 3) * 5;
  return { w, html: `<svg viewBox="0 0 ${w} ${H}" width="${w}" height="${H}" aria-hidden="true"><path d="${shape(w)}" fill="${dashed ? "none" : c.fill}" stroke="${c.line}" stroke-linejoin="round"${dashed ? ' stroke-dasharray="2 2"' : ""}/></svg>${code ? `<span>${code}</span>` : ""}` };
}

function layerOf(sheet: HTMLElement) {
  return sheet.querySelector<HTMLElement>(":scope > .tag-layer") ?? sheet.appendChild(h("div", { class: "tag-layer" }));
}

function placeOn(id: string, sheet: HTMLElement) {
  const tags = inOrder(section(id)?.tags);
  if (!tags.length && !sheet.querySelector(":scope > .tag-layer")) return;
  const layer = layerOf(sheet), top = layer.getBoundingClientRect().top;
  const had = new Map([...layer.querySelectorAll<HTMLButtonElement>(".note-tag[data-tag]")].map((b) => [b.dataset.tag!, b]));
  let last = -Infinity;
  for (const t of tags) {
    let b = had.get(t.id);
    had.delete(t.id);
    if (!b) { b = tagButton(t.id); layer.append(b); }
    const code = codeOf(t), look = `${code}|${t.colour}`;
    if (b.dataset.look !== look) {
      const f = face(code, colourOf(t));
      b.dataset.look = look;
      b.style.width = `${f.w}px`;
      b.style.right = `${20 - f.w}px`;
      b.innerHTML = f.html;
    }
    b.setAttribute("aria-label", `Note ${code}: ${t.note || "no note yet"}`);
    const y = tagY(id, sheet, t);
    b.hidden = y === null;
    if (y === null) continue;
    // Two that come to stand on one line hang one under the other.
    last = Math.max(last + H + 1, y - top - H / 2);
    b.style.top = `${last}px`;
  }
  for (const b of had.values()) { if (tipFor === b) hideTip(); b.remove(); }
}

/** The tags of the open page, after its text or its width changed. */
export function placeTags() { if (S.book && editor && seen(scroller()) && seen(openSheet())) placeOn(S.current, openSheet()); }
/** Those of the other pages in the continuous view. */
export function placeOtherTags() { if (S.book && editor) for (const { id, el } of otherSheets()) placeOn(id, el); }
function redraw() { recode(); placeTags(); placeOtherTags(); }

/** Is a tag under this point? */
export function tagUnder(x: number, y: number) {
  return [...document.querySelectorAll(".note-tag[data-tag]")].some((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1; });
}

// ------------------------------------------------------------------ changing them

const find = (id: string) => { for (const s of S.book?.sections ?? []) { const t = s.tags?.find((x) => x.id === id); if (t) return { s, t }; } return null; };
/** After any change: codes, tags, index and timeline follow; the preview of the book is left alone. */
function told() { emit("tags"); changed(300, false); }

function patch(id: string, p: Partial<NoteTag>) {
  const s = find(id)?.s;
  if (!s) return;
  s.tags = s.tags!.map((t) => (t.id === id ? { ...t, ...p } : t));
  told();
}
/** Put a tag beside a line, new or from another place. */
function put(t: NoteTag, spot: Spot) {
  flushEditor();
  const from = find(t.id)?.s, to = section(spot.id);
  if (!to) return;
  if (from) from.tags = from.tags!.filter((x) => x.id !== t.id);
  to.tags = [...(to.tags ?? []), { ...t, block: spot.block, at: spot.at }];
  loadTags(section()!);
  told();
}
function remove(id: string) {
  flushEditor();
  const hit = find(id);
  if (!hit) return;
  const code = codeOf(hit.t), sec = hit.s.id;
  hit.s.tags = hit.s.tags!.filter((t) => t.id !== id);
  loadTags(section()!);
  $("popover").hidden = true;
  told();
  toast(`Note tag ${code} removed. <button class="link" id="toast-undo" type="button">Undo</button>`, 8000);
  $("toast-undo").onclick = () => { $("toast").hidden = true; const s = section(sec); if (s && !find(id)) put(hit.t, { id: sec, block: Math.min(hit.t.block, s.blocks.length - 1), at: hit.t.at, y: 0 }); };
}

// ------------------------------------------------------------------ a tag on the page

let tipFor: HTMLElement | null = null;
const tip = h("div", { class: "note-tip", role: "tooltip", hidden: true });
function hideTip() { tip.hidden = true; tipFor = null; }
function showTip(b: HTMLElement, id: string) {
  const t = find(id)?.t;
  if (!t || drag || tool || !$("popover").hidden) return;
  tipFor = b;
  tip.replaceChildren(h("b", {}, codeOf(t)), t.note ? h("span", {}, t.note) : h("i", {}, "Click to write a note"));
  tip.hidden = false;
  const r = b.getBoundingClientRect(), up = r.bottom + 7 + tip.offsetHeight > innerHeight - 8;
  tip.style.left = `${Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, r.right - tip.offsetWidth))}px`;
  tip.style.top = `${up ? r.top - 7 - tip.offsetHeight : r.bottom + 7}px`;
}

function tagButton(id: string) {
  const b = h("button", { class: "note-tag", type: "button", "data-tag": id });
  b.addEventListener("mouseenter", () => showTip(b, id));
  b.addEventListener("focus", () => { if (b.matches(":focus-visible")) showTip(b, id); });
  b.addEventListener("mouseleave", hideTip);
  b.addEventListener("blur", hideTip);
  b.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation(); }); // the caret stays where it is
  b.addEventListener("contextmenu", (e) => { e.preventDefault(); e.stopPropagation(); openNote(id); });
  b.addEventListener("click", (e) => { e.stopPropagation(); if (!wasDragged) openNote(id); });
  b.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || tool) return;
    const y0 = e.clientY, x0 = e.clientX;
    wasDragged = false;
    const move = (ev: PointerEvent) => {
      if (!drag && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
      if (!drag) { drag = id; hideTip(); $("popover").hidden = true; b.classList.add("moving"); document.body.classList.add("tag-dragging"); showEdges(true); }
      aim(ev.clientX, ev.clientY);
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", up);
      if (!drag) return;
      const to = ev.type === "pointerup" ? ghostAt : null, t = find(id)?.t;
      drag = "";
      wasDragged = true;
      setTimeout(() => { wasDragged = false; });
      b.classList.remove("moving");
      document.body.classList.remove("tag-dragging");
      showEdges(false);
      if (to && t && !taken(to, id)) put(t, to);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", up);
  });
  return b;
}
/** The tag being dragged to another line. */
let drag = "";
let wasDragged = false;

/** The small box of a tag: its colour, and the note. What is typed is kept at once. */
export function openNote(id: string) {
  const hit = find(id), b = document.querySelector<HTMLElement>(`.note-tag[data-tag="${CSS.escape(id)}"]`);
  if (!hit || !b) return;
  hideTip();
  const pop = $("popover"), note = h("textarea", { class: "note-text", rows: 4, placeholder: "Write a note to yourself\u2026", "aria-label": "Note" }) as HTMLTextAreaElement;
  note.value = hit.t.note ?? "";
  note.addEventListener("input", () => patch(id, { note: note.value.trim() ? note.value : undefined }));
  const dots = TAG_COLOURS.map((c) => {
    const d = h("button", { class: "note-dot", type: "button", role: "radio", title: c.name, "aria-label": c.name, "aria-checked": String(colourOf(hit.t) === c), style: `--fill:${c.fill};--line:${c.line}` });
    d.onclick = () => { patch(id, { colour: c.id }); dots.forEach((x) => x.setAttribute("aria-checked", String(x === d))); note.focus(); };
    return d;
  });
  const done = h("button", { class: "small primary", type: "button", onclick: () => { pop.hidden = true; editor.view.focus(); } }, "Done");
  pop.replaceChildren(
    h("div", { class: "note-head" }, h("b", {}, codeOf(hit.t)), h("div", { class: "note-dots", role: "radiogroup", "aria-label": "Colour" }, ...dots)),
    note,
    h("div", { class: "note-foot" }, h("button", { class: "small danger", type: "button", onclick: () => remove(id) }, "Remove"), h("span", { class: "spacer" }), done));
  pop.hidden = false;
  pop.style.width = "250px";
  const r = b.getBoundingClientRect(), below = r.bottom + 7 + pop.offsetHeight < innerHeight - 8;
  pop.style.left = `${Math.max(12, Math.min(innerWidth - 262, r.right - 250))}px`;
  pop.style.top = `${below ? r.bottom + 7 : Math.max(12, r.top - 7 - pop.offsetHeight)}px`;
  note.focus();
  note.setSelectionRange(note.value.length, note.value.length);
}

// ------------------------------------------------------------------ the tool

let tool = false;
export const tagging = () => tool;
/** Pressed on the button and not let go yet: the tag can be dragged straight onto the page. */
let fromButton = false;
let ghostAt: Spot | null = null;
const ghost = h("div", { class: "note-tag ghost", "aria-hidden": "true" });

/** The right edges light up a little while they can take a tag. */
function showEdges(on: boolean) {
  document.body.classList.toggle("tag-edges", on);
  if (on) for (const { el } of sheets()) layerOf(el);
  else { ghost.remove(); ghostAt = null; }
}

export function setTagging(on: boolean) {
  if (on === tool) return;
  if (on) {
    if (!S.book || !seen(scroller())) return;
    setScalpel(editor, false);
    hideTip();
    $("popover").hidden = true;
  }
  tool = on;
  fromButton = false;
  document.body.classList.toggle("note-tagging", on);
  showEdges(on);
  toolChanged();
}

const taken = (to: Spot, but = "") => {
  const layer = document.querySelector<HTMLElement>(to.id === S.current ? "#editor-scroll > .sheet:not(.ed-peek) > .tag-layer" : `.cont-item[data-id="${CSS.escape(to.id)}"] .tag-layer`);
  return [...(layer?.querySelectorAll<HTMLElement>(".note-tag[data-tag]:not([hidden])") ?? [])].find((b) => b.dataset.tag !== but && Math.abs(mid(b.getBoundingClientRect()) - to.y) < H - 2);
};

/** Show where a tag would go: beside the line at the pointer's height, whatever the pointer is over. */
function aim(x: number, y: number) {
  const view = scroller().getBoundingClientRect(), all = sheets().filter((s) => seen(s.el));
  const hit = x < view.left || x > view.right || y < view.top || y > view.bottom ? undefined : all.find(({ el }) => { const r = el.getBoundingClientRect(); return y >= r.top && y <= r.bottom; });
  const to = !hit ? null : hit.id === S.current ? openSpot(y) : closedSpot(hit.id, hit.el, y);
  ghostAt = to;
  const other = to && taken(to, drag);
  document.body.classList.toggle("tag-close", !!hit && x > hit.el.getBoundingClientRect().right - 60);
  if (!to || other) { ghost.remove(); return; }
  const layer = layerOf(hit!.el), t = drag ? find(drag)?.t : undefined;
  const f = face(t ? codeOf(t) : "", t ? colourOf(t) : { fill: "none", line: "#8d8677" }, !t);
  ghost.innerHTML = f.html;
  ghost.style.width = `${f.w}px`;
  ghost.style.right = `${20 - f.w}px`;
  ghost.style.top = `${to.y - layer.getBoundingClientRect().top - H / 2}px`;
  if (ghost.parentElement !== layer) layer.append(ghost);
}

function drop(x: number, y: number) {
  aim(x, y);
  const to = ghostAt;
  if (!to) return;
  const there = taken(to);
  setTagging(false);
  if (there) { openNote(there.dataset.tag!); return; } // one tag to a line: the one there opens
  put({ id: `n-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`, block: 0, at: 0 }, to);
}

export function initNoteTags(ed: Editor, onTool: () => void) {
  editor = ed;
  toolChanged = onTool;
  document.body.append(tip);
  const cursor = `<svg xmlns="http://www.w3.org/2000/svg" width="28" height="19" viewBox="-1 -1 30 19"><path d="${shape(28)}" fill="#fffdf8" stroke="#6f6656" stroke-width="1.2" stroke-linejoin="round"/></svg>`;
  document.body.style.setProperty("--note-tag", `url("data:image/svg+xml,${encodeURIComponent(cursor)}") 1 9, crosshair`);
  const over = (e: Event) => !!(e.target as HTMLElement).closest?.("#editor-scroll");
  // While the tool is on, the page only takes the tag: nothing else on it answers.
  window.addEventListener("mousemove", (e) => { if (!tool) return; aim(e.clientX, e.clientY); if (over(e)) e.stopPropagation(); }, true);
  for (const ev of ["mousedown", "mouseup", "dblclick"] as const) window.addEventListener(ev, (e) => { if (tool && over(e)) { e.preventDefault(); e.stopPropagation(); } }, true);
  window.addEventListener("click", (e) => {
    if (!tool) return;
    if (over(e)) { e.preventDefault(); e.stopPropagation(); drop(e.clientX, e.clientY); }
    else if (!(e.target as HTMLElement).closest("#tb-notetag, #tb-more, .smenu")) setTagging(false);
  }, true);
  window.addEventListener("contextmenu", (e) => { if (tool) { e.preventDefault(); e.stopPropagation(); setTagging(false); } }, true);
  // Dragged off the button: let go over the page, the tag is there.
  window.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || !(e.target as HTMLElement).closest?.("#tb-notetag")) return;
    const x0 = e.clientX, y0 = e.clientY;
    const move = (ev: PointerEvent) => { if (!fromButton && Math.hypot(ev.clientX - x0, ev.clientY - y0) > 6) { setTagging(true); fromButton = tool; } if (fromButton) aim(ev.clientX, ev.clientY); };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      if (!fromButton) return;
      fromButton = false;
      if (document.elementFromPoint(ev.clientX, ev.clientY)?.closest("#editor-scroll")) drop(ev.clientX, ev.clientY);
      else if (!document.elementFromPoint(ev.clientX, ev.clientY)?.closest("#tb-notetag")) setTagging(false);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  }, true);
  window.addEventListener("keydown", (e) => { if (tool && e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setTagging(false); } }, true);
  scroller().addEventListener("scroll", () => { hideTip(); });
  const grown = new ResizeObserver(() => { placeTags(); placeOtherTags(); });
  for (const el of [openSheet(), $("ed-head"), $("toc-pane"), $("pic-pane"), $("ed-before")]) grown.observe(el);
  for (const ev of ["tags", "outline", "book-opened"] as const) on(ev, redraw);
  on("select", () => { setTagging(false); $("popover").hidden = true; recode(); });
  on("cover", () => setTagging(false));
}

// ------------------------------------------------------------------ pages, for the index and the timeline

/** The page of the print layout a tag is on, if its section is in the book. */
function pageOf(s: Section, t: NoteTag): number | undefined {
  const first = S.sectionPages[s.id]?.page;
  if (!first) return undefined;
  let page = first + (isTwoPage(s) ? 1 : 0);
  if (t.block < 0) return page;
  const node = s.blocks[t.block] ? blockNode(s, t.block) : null, chars = node ? node.textBetween(0, Math.max(0, Math.min(node.content.size, t.at - 1))).length : 0;
  for (const b of S.pageBreaks) if (b.id === s.id && (b.block > 0 || b.offset >= 0) && b.page > page && (b.block < t.block || (b.block === t.block && b.offset <= chars))) page = b.page;
  return page;
}
/** Colours of the tags on each page. */
export function tagsByPage() {
  const out: Record<number, { fill: string; line: string }[]> = {};
  for (const s of S.book?.sections ?? []) for (const t of inOrder(s.tags)) { const p = pageOf(s, t), c = colourOf(t); if (p) (out[p] ??= []).push({ fill: c.fill, line: c.line }); }
  return out;
}

// ------------------------------------------------------------------ the index

/** The first words of the line a tag stands beside. */
function words(s: Section, t: NoteTag): string {
  if (t.block < 0 || !s.blocks[t.block]) return s.title ?? "";
  const node = blockNode(s, t.block);
  if (!node) return "";
  const from = Math.max(0, Math.min(node.content.size, t.at - 1));
  const text = node.isAtom ? "" : node.textBetween(from, node.content.size, " ", " ").trim() || node.textContent.trim();
  return text.length > 90 ? `${text.slice(0, 90).replace(/\s+\S*$/, "")}\u2026` : text;
}

/** To the line of a tag, which lights up for a moment. */
export function goToTag(id: string) {
  const hit = find(id);
  if (!hit) return;
  emit("select", hit.s.id, hit.t.block >= 0 ? hit.t.block : undefined);
  requestAnimationFrame(() => {
    placeTags();
    const b = document.querySelector<HTMLElement>(`.note-tag[data-tag="${CSS.escape(id)}"]`);
    b?.scrollIntoView({ block: "center" });
    b?.classList.add("lit");
    setTimeout(() => b?.classList.remove("lit"), 1600);
  });
}

/** All notes of the book in its order, under their chapters. */
export function renderNotesIndex(root: HTMLElement) {
  flushEditor();
  const top = root.scrollTop, focus = (document.activeElement as HTMLElement | null)?.dataset.note;
  const with_ = (S.book?.sections ?? []).filter((s) => s.tags?.length), total = with_.reduce((n, s) => n + s.tags!.length, 0);
  recode();
  const row = (s: Section, t: NoteTag) => {
    const f = face(codeOf(t), colourOf(t)), p = pageOf(s, t), line = words(s, t);
    return h("li", { class: "ni-row" },
      h("button", { class: "ni-open", type: "button", "data-note": t.id, title: "Go to this line", onclick: () => goToTag(t.id) },
        h("span", { class: "ni-tag" }, h("span", { class: "note-tag still", style: `width:${f.w}px`, html: f.html })),
        h("span", { class: "ni-words" }, h("span", { class: `ni-note${t.note ? "" : " none"}` }, t.note || "Marked, no note"), line ? h("span", { class: "ni-line" }, line) : null),
        h("span", { class: "ni-page" }, p ? `p. ${p}` : "")),
      h("button", { class: "icon-btn ni-x", type: "button", title: "Remove this tag", "aria-label": `Remove note ${codeOf(t)}`, onclick: () => remove(t.id) }, "\u00D7"));
  };
  root.replaceChildren(h("div", { class: "ni" },
    h("div", { class: "ni-head" }, h("h2", {}, "Notes index"), h("span", { class: "muted" }, total ? `${total} note tag${total === 1 ? "" : "s"}. ` : "", "Only you see these: they are never in the finished book.")),
    ...with_.map((s) => {
      const code = codeOf(s.tags![0]).match(/^\d+/)?.[0], name = sectionName(s);
      return h("section", {}, h("h3", {}, s.kind === "chapter" && code && name !== `Chapter ${code}` ? `${code}. ${name}` : name), h("ul", {}, ...inOrder(s.tags).map((t) => row(s, t))));
    }),
    total ? "" : h("p", { class: "ni-empty" }, h("span", { html: ICON_NOTE_TAG }), "No notes yet. Choose the note tag to the left of Insert, then click beside a line of your text.")));
  root.scrollTop = top;
  if (focus) root.querySelector<HTMLElement>(`[data-note="${CSS.escape(focus)}"]`)?.focus({ preventScroll: true });
}
