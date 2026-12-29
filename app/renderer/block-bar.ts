/**
 * The second row of the toolbar for the [ ] button. With the caret in a text block, a quotation,
 * verse or a subheading it holds the types of block; with a slice, gap, break, line or ornament
 * selected, all that it can become. A click converts; a click on the one that is lit opens its
 * choices (alignments, widths...), as the small triangle at its foot says; an ornament or a line
 * opens them at the first click. The H is a switch: only its triangle opens the types.
 */
import type { Editor } from "@tiptap/core";
import { h } from "./state.js";
import { popupMenu } from "./style-menu.js";
import { scalpelLoad, scalpelOn, scalpelTip } from "./scalpel.js";
import { rowTools, type RowTool } from "./text-block.js";

let shown = "", timer = 0;

function draw(editor: Editor) {
  timer = 0;
  const row = document.getElementById("toolbar-block")!, scroll = document.getElementById("editor-scroll")!;
  const tools = editor.isEditable && !document.getElementById("editor")!.hidden ? rowTools(editor) : [];
  const key = JSON.stringify(tools.map((t) => (t === "|" ? t : [t.id, t.icon, t.title, t.on, !!t.off, !!t.more, t.window])));
  const carried = scalpelOn() && scalpelLoad() ? tools.find((t): t is RowTool => t !== "|" && t.on && t.id !== "scalpel") : undefined;
  scalpelTip(carried?.icon ?? "");
  if (key === shown) return;
  shown = key;
  const top = scroll.getBoundingClientRect().top;
  row.replaceChildren(...tools.map((t) => (t === "|" ? h("span", { class: "tb-sep" }) : button(editor, t))));
  row.hidden = !tools.length;
  // The row takes its room from the top of the page's window; the page itself stays where it is.
  scroll.scrollTop += scroll.getBoundingClientRect().top - top;
}

/** The part of a button around the triangle at its foot, larger than it looks: opens the choices, while the rest of the button is a switch. */
function triangle(title: string, open: (b: HTMLElement) => void): HTMLElement {
  const z = h("span", { class: "tb-tri", title });
  z.addEventListener("click", (e) => { e.stopPropagation(); open(z.parentElement!); });
  return z;
}

function button(editor: Editor, t: RowTool): HTMLElement {
  const menu = t.more && (t.on || t.menu || t.split), corner = menu || t.opens || t.below;
  const b = h("button", { id: `bk-${t.id}`, class: `tb${t.on ? " on" : ""}${corner ? " has-more" : ""}${t.type ? " bk-type" : ""}`, type: "button", title: t.on && menu && !t.split ? `${t.title}: click for its choices` : t.title, "aria-label": t.title, "aria-pressed": String(t.on), "aria-haspopup": t.below ? "dialog" : corner ? "menu" : null, disabled: !!t.off, html: `<span class="tb-i">${t.icon}</span>${t.window === undefined ? "" : `<span class="bk-window">${t.window}</span>`}` });
  b.addEventListener("mousedown", (e) => e.preventDefault()); // keep the editor's selection
  if (t.split && menu) b.append(triangle("Types of heading", () => open()));
  const open = () => { const r = b.getBoundingClientRect(); popupMenu(t.more!, { x: r.left, y: r.bottom + 4 }, () => { b.classList.remove("open"); updateBlockBar(editor); }); b.classList.add("open"); };
  b.addEventListener("click", () => {
    if (menu && !t.split) { open(); return; }
    t.run();
    editor.view.focus();
    updateBlockBar(editor, true);
    // The row is drawn again by now, with the default lit; its choices are for that one.
    if (t.opens) document.getElementById(b.id)?.click();
  });
  return b;
}

/** A moment later, so that the row does not flicker while the arrow keys pass over slices. */
export function updateBlockBar(editor: Editor, now = false) {
  clearTimeout(timer);
  if (now) draw(editor);
  else timer = window.setTimeout(() => draw(editor), 120);
}
