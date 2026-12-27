/**
 * The scalpel, last in the toolbar's row for slices and gaps. It carries the last gap, break, line,
 * ornament or scene header that was chosen, with its size and style, and while it is on each click
 * between two blocks puts the same there. A click on a gap, break or line replaces it. While it is
 * on every slice of the page is in sight. Escape or another click on the scalpel puts it down.
 */
import type { Editor, JSONContent } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import { NodeSelection, type Transaction } from "@tiptap/pm/state";
import { cutAt, isStop, onSliceClick, showSlices } from "./slices.js";

export const ICON_SCALPEL = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 1.8 3.6 12.9C6.6 12.6 11.9 8.6 14.3 4.2Z"/><path d="M1.5 14.2h13" stroke="#4c9bff"/></svg>`;

let on = false, load: JSONContent | null = null;
let changed = () => {};
export const scalpelOn = () => on;
export const scalpelLoad = () => load;

export function loadScalpel(json: JSONContent) { load = json; changed(); }

/** A gap, break, line or ornament that is selected. */
const picked = (editor: Editor) => { const s = editor.state.selection; return s instanceof NodeSelection && isStop(s.node) ? s.node : null; };

export function setScalpel(editor: Editor, to: boolean) {
  if (on === to) return;
  on = to;
  const n = on && picked(editor);
  if (n) load = n.toJSON() as JSONContent;
  document.body.classList.toggle("scalpel", on);
  showSlices(on);
  changed();
}

/** Put what the scalpel carries at `pos`, in place of the `size` that stands there. One step to undo. */
function put(editor: Editor, pos: number, size = 0) {
  const { state } = editor, node = state.schema.nodeFromJSON(load), tr = closeHistory(state.tr);
  if (size) tr.replaceWith(pos, pos + size, node); else tr.insert(cutAt(tr, pos), node);
  editor.view.dispatch(tr.setMeta("scalpel", true));
  editor.view.focus();
}

/** At a slice; beside a break or gap it changes that one, so that two never stand together. */
function cut(editor: Editor, pos: number): boolean {
  if (!on || !load) return false;
  const { nodeBefore: a, nodeAfter: b } = editor.state.doc.resolve(pos);
  if (isStop(a)) put(editor, pos - a!.nodeSize, a!.nodeSize);
  else put(editor, pos, isStop(b) ? b!.nodeSize : 0);
  return true;
}

export function initScalpel(editor: Editor, onChange: () => void) {
  changed = onChange;
  onSliceClick((pos) => cut(editor, pos));
  document.body.style.setProperty("--scalpel", `url("data:image/svg+xml,${encodeURIComponent(ICON_SCALPEL.replace(/currentColor/g, "#1d2733").replace('width="16" height="16"', 'width="22" height="22"'))}") 4 19, crosshair`);
  // A click on a gap, break, line or ornament.
  editor.view.dom.addEventListener("mousedown", (e) => {
    if (!on || !load || e.button !== 0) return;
    let at = -1, size = 0;
    editor.state.doc.forEach((n, pos) => { if (isStop(n) && editor.view.nodeDOM(pos)?.contains(e.target as globalThis.Node)) { at = pos; size = n.nodeSize; } });
    if (at < 0) return;
    e.preventDefault(); e.stopImmediatePropagation();
    put(editor, at, size);
  }, true);
  document.addEventListener("keydown", (e) => {
    if (!on || e.key !== "Escape" || document.querySelector(".smenu, .tb-custom-size")) return;
    e.preventDefault(); e.stopPropagation();
    setScalpel(editor, false);
  }, true);
  // Whatever is made or changed in the ordinary way is what it carries next.
  editor.on("transaction", ({ transaction: tr }: { transaction: Transaction }) => {
    const n = tr.getMeta("scalpel") || tr.getMeta("history$") ? null : picked(editor);
    if (n && (tr.docChanged || (on && !load))) loadScalpel(n.toJSON() as JSONContent);
  });
  // What it carries goes along beside the pointer.
  const tip = document.createElement("div"), scroll = document.getElementById("editor-scroll")!;
  tip.className = "scalpel-tip"; tip.id = "scalpel-tip"; tip.hidden = true;
  document.body.append(tip);
  scroll.addEventListener("mousemove", (e) => { tip.hidden = !on || !load; tip.style.left = `${e.clientX + 14}px`; tip.style.top = `${e.clientY + 8}px`; });
  scroll.addEventListener("mouseleave", () => { tip.hidden = true; });
}
/** The icon of what it carries. */
export function scalpelTip(icon: string) {
  const tip = document.getElementById("scalpel-tip");
  if (!tip) return;
  tip.innerHTML = icon;
  if (!on || !icon) tip.hidden = true;
}
