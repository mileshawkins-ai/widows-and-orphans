/**
 * Toolbar tools that can be dragged into the document.
 *
 * Click: the tool applies to the selection, or to the paragraph or text block at the caret.
 * Drag: the tool follows the pointer and applies where it is dropped. Inserts (divider,
 *   spacer, breaks) snap to the gap between two blocks, shown by a light grey line; styles
 *   (text block, alignment, typeface...) apply to the paragraph or text block under the pointer.
 * Long press: a spinning ring fills, then a menu offers the tool's settings (e.g. the spacer's
 *   size). The choice stays on the button for the next click or drag.
 */
import type { Editor } from "@tiptap/core";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { closeHistory } from "@tiptap/pm/history";
import { popupMenu, type Item } from "./style-menu.js";

export interface DragSpec {
  /** "insert" goes between blocks; "apply" goes onto a block. */
  kind: "insert" | "apply";
  /** The node to insert. */
  json?: () => Record<string, unknown>;
  /** Run the tool on the block that it was dropped on (from..to spans the block). */
  apply?: (from: number, to: number) => void;
  /** Settings offered by a long press. */
  options?: () => Item[];
}

const HOLD_MS = 550;
const MOVE_PX = 5;

let line: HTMLElement | null = null;
let ghost: HTMLElement | null = null;

/** The document's top-level blocks with their positions and elements. */
function blocks(editor: Editor) {
  const out: { pos: number; size: number; dom: HTMLElement }[] = [];
  editor.state.doc.forEach((node, pos) => {
    const dom = editor.view.nodeDOM(pos) as HTMLElement | null;
    if (dom && dom.nodeType === 1) out.push({ pos, size: node.nodeSize, dom });
  });
  return out;
}

/** The gap between blocks nearest to y: its document position and its height on screen. */
function gapAt(editor: Editor, y: number) {
  const bs = blocks(editor);
  if (!bs.length) return null;
  let best = { pos: bs[0].pos, y: bs[0].dom.getBoundingClientRect().top, d: Infinity };
  for (let i = 0; i <= bs.length; i++) {
    const above = bs[i - 1]?.dom.getBoundingClientRect(), below = bs[i]?.dom.getBoundingClientRect();
    const gy = above && below ? (above.bottom + below.top) / 2 : above ? above.bottom + 2 : below!.top - 2;
    const pos = i < bs.length ? bs[i].pos : bs[i - 1].pos + bs[i - 1].size;
    const d = Math.abs(gy - y);
    if (d < best.d) best = { pos, y: gy, d };
  }
  return best;
}

/** The block under (x, y), for tools that apply to a block. */
function blockAt(editor: Editor, x: number, y: number) {
  for (const b of blocks(editor)) {
    const r = b.dom.getBoundingClientRect();
    if (y >= r.top - 3 && y <= r.bottom + 3) return b;
  }
  return null;
}

function clearMarks() {
  line?.remove(); line = null;
  ghost?.remove(); ghost = null;
  document.querySelectorAll(".drop-target").forEach((e) => e.classList.remove("drop-target"));
  document.body.classList.remove("tool-dragging");
}

export function makeDraggable(btn: HTMLElement, editor: () => Editor, spec: DragSpec, run: () => void) {
  let suppress = false;
  btn.addEventListener("click", (e) => {
    if (suppress) { suppress = false; e.stopImmediatePropagation(); e.preventDefault(); }
  }, true);
  btn.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    suppress = false; // a drag that ended off the button leaves no click behind to clear it
    const x0 = e.clientX, y0 = e.clientY;
    let dragging = false, held = false;
    // The long press: a ring fills around the button, then the settings open.
    const timer = spec.options ? window.setTimeout(() => {
      held = true; btn.classList.remove("holding");
      const r = btn.getBoundingClientRect();
      popupMenu(spec.options!, { x: r.left, y: r.bottom + 4 });
    }, HOLD_MS) : 0;
    if (spec.options) btn.classList.add("holding");
    const ed = editor();
    const sheet = ed.view.dom as HTMLElement;
    const move = (ev: PointerEvent) => {
      if (held) return;
      if (!dragging && Math.hypot(ev.clientX - x0, ev.clientY - y0) < MOVE_PX) return;
      if (!dragging) {
        dragging = true; window.clearTimeout(timer); btn.classList.remove("holding");
        document.body.classList.add("tool-dragging");
        ghost = document.createElement("div");
        ghost.className = "tool-ghost";
        ghost.innerHTML = btn.innerHTML;
        document.body.append(ghost);
      }
      ghost!.style.left = `${ev.clientX + 10}px`;
      ghost!.style.top = `${ev.clientY + 10}px`;
      const sr = sheet.getBoundingClientRect();
      const over = ev.clientX >= sr.left - 40 && ev.clientX <= sr.right + 40 && ev.clientY >= sr.top - 20 && ev.clientY <= sr.bottom + 20;
      document.querySelectorAll(".drop-target").forEach((el) => el.classList.remove("drop-target"));
      if (spec.kind === "insert") {
        const g = over ? gapAt(ed, ev.clientY) : null;
        if (!g) { line?.remove(); line = null; return; }
        if (!line) { line = document.createElement("div"); line.className = "drop-line"; document.body.append(line); }
        line.style.left = `${sr.left}px`; line.style.width = `${sr.width}px`; line.style.top = `${g.y - 1}px`;
      } else {
        const b = over ? blockAt(ed, ev.clientX, ev.clientY) : null;
        b?.dom.classList.add("drop-target");
      }
    };
    const up = (ev: PointerEvent) => {
      window.clearTimeout(timer); btn.classList.remove("holding");
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      if (held) { suppress = true; return; }
      if (!dragging) return; // a plain click: the click handler runs the tool
      suppress = true;
      const sr = sheet.getBoundingClientRect();
      const over = ev.clientX >= sr.left - 40 && ev.clientX <= sr.right + 40 && ev.clientY >= sr.top - 20 && ev.clientY <= sr.bottom + 20;
      clearMarks();
      if (!over) return;
      if (spec.kind === "insert") {
        const g = gapAt(ed, ev.clientY);
        if (g && spec.json) ed.chain().focus().insertContentAt(g.pos, spec.json()).run();
      } else {
        const b = blockAt(ed, ev.clientX, ev.clientY);
        if (!b) return;
        // Put the caret at the start of the block's first text, then run the tool there.
        const $p = ed.state.doc.resolve(Math.min(b.pos + 1, ed.state.doc.content.size));
        const sel = TextSelection.near($p);
        ed.view.dispatch(ed.state.tr.setSelection(sel));
        ed.commands.focus();
        if (spec.apply) spec.apply(b.pos, b.pos + b.size); else run();
      }
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
  });
}

// ------------------------------------------------------------------ moving a block that is already there

const MAC = /Mac/.test(navigator.platform);
/** The key that makes a drag leave a copy: Ctrl, or Option on a Mac (where Ctrl+click opens menus). */
export const COPY_KEY = MAC ? "Option" : "Ctrl";
const copying = (e: MouseEvent | KeyboardEvent) => (MAC ? e.altKey : e.ctrlKey);

/**
 * Drag a block (a spacer) by its brackets or its empty middle. A line shows the gap that it will
 * snap into, between any two top-level blocks. With the copy key held when it is dropped, the
 * original stays and a copy goes there. Esc gives up; near the top or bottom the page scrolls.
 */
export function makeBlockDraggable(editor: Editor, dom: HTMLElement, getPos: () => number | undefined, icon: () => string) {
  dom.addEventListener("dragstart", (e) => { e.preventDefault(); e.stopPropagation(); });
  dom.addEventListener("mousedown", (e) => { if (e.button === 0 && !(e.target as HTMLElement).closest("button, input")) e.preventDefault(); });
  dom.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest("button, input")) return;
    const sheet = editor.view.dom as HTMLElement;
    const scroller = sheet.closest<HTMLElement>("#editor-scroll");
    const x0 = e.clientX, y0 = e.clientY;
    let x = x0, y = y0, dragging = false, copy = copying(e), frame = 0;
    /** The gap to drop into; none when the pointer is away from the page, or a move would change nothing. */
    const target = () => {
      const r = sheet.getBoundingClientRect(), from = getPos();
      if (from === undefined || x < r.left - 120 || x > r.right + 120 || y < r.top - 30 || y > r.bottom + 30) return null;
      const g = gapAt(editor, y);
      const size = editor.state.doc.nodeAt(from)?.nodeSize ?? 0;
      return g && (copy || g.pos < from || g.pos > from + size) ? g : null;
    };
    const draw = () => {
      ghost!.style.left = `${x + 10}px`;
      ghost!.style.top = `${y + 10}px`;
      ghost!.classList.toggle("copy", copy);
      dom.classList.toggle("moving", !copy);
      const g = target();
      if (!g) { line?.remove(); line = null; return; }
      if (!line) { line = document.createElement("div"); line.className = "drop-line spacer-line"; document.body.append(line); }
      const r = sheet.getBoundingClientRect();
      line.style.left = `${r.left}px`; line.style.width = `${r.width}px`; line.style.top = `${g.y - 1}px`;
    };
    const scroll = () => {
      frame = requestAnimationFrame(scroll);
      const r = scroller!.getBoundingClientRect(), edge = 48;
      const by = y < r.top + edge ? y - r.top - edge : y > r.bottom - edge ? y - r.bottom + edge : 0;
      if (!by) return;
      const was = scroller!.scrollTop;
      scroller!.scrollTop += Math.max(-14, Math.min(14, by / 3));
      if (scroller!.scrollTop !== was) draw();
    };
    const move = (ev: PointerEvent) => {
      x = ev.clientX; y = ev.clientY; copy = copying(ev);
      if (!dragging) {
        if (Math.hypot(x - x0, y - y0) < MOVE_PX) return;
        dragging = true;
        document.body.classList.add("tool-dragging");
        ghost = document.createElement("div");
        ghost.className = "tool-ghost";
        ghost.innerHTML = icon();
        document.body.append(ghost);
        if (scroller) frame = requestAnimationFrame(scroll);
      }
      draw();
    };
    const key = (ev: KeyboardEvent) => {
      if (!dragging) return;
      if (ev.type === "keydown" && ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); end(); return; }
      if (copying(ev) !== copy) { copy = copying(ev); draw(); }
    };
    const end = () => {
      cancelAnimationFrame(frame);
      document.removeEventListener("pointermove", move);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", end);
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("keyup", key, true);
      dom.classList.remove("moving");
      clearMarks();
    };
    const up = (ev: PointerEvent) => {
      x = ev.clientX; y = ev.clientY; copy = copying(ev);
      const g = dragging ? target() : null, from = getPos();
      end();
      const node = from === undefined ? null : editor.state.doc.nodeAt(from);
      if (from === undefined || !node) return;
      // A plain click selects the block; a drop moves or copies it, as one step to undo.
      const tr = editor.state.tr;
      let at = from;
      if (g) {
        closeHistory(tr);
        at = g.pos;
        if (!copy) { tr.delete(from, from + node.nodeSize); at = tr.mapping.map(g.pos); }
        tr.insert(at, node.type.create(node.attrs, node.content, node.marks));
      } else if (dragging) return;
      editor.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, at)));
      editor.view.focus();
    };
    document.addEventListener("pointermove", move);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", end);
    document.addEventListener("keydown", key, true);
    document.addEventListener("keyup", key, true);
  });
}
