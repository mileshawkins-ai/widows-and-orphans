/**
 * The second row of the toolbar for the [ ] button. With the caret in a text block, a quotation,
 * verse or a subheading it holds the types of block; with a slice, gap, break, line or ornament
 * selected, all that it can become. A click converts; a click on the one that is lit opens its
 * choices (levels, alignments, widths...), as the small corner on it says.
 */
import type { Editor } from "@tiptap/core";
import { h } from "./state.js";
import { popupMenu } from "./style-menu.js";
import { rowTools, type RowTool } from "./text-block.js";

let shown = "", timer = 0;

function draw(editor: Editor) {
  timer = 0;
  const row = document.getElementById("toolbar-block")!, scroll = document.getElementById("editor-scroll")!;
  const tools = editor.isEditable && !document.getElementById("editor")!.hidden ? rowTools(editor) : [];
  const key = JSON.stringify(tools.map((t) => (t === "|" ? t : [t.id, t.icon, t.title, t.on, !!t.more])));
  if (key === shown) return;
  shown = key;
  const top = scroll.getBoundingClientRect().top;
  row.replaceChildren(...tools.map((t) => (t === "|" ? h("span", { class: "tb-sep" }) : button(editor, t))));
  row.hidden = !tools.length;
  // The row takes its room from the top of the page's window; the page itself stays where it is.
  scroll.scrollTop += scroll.getBoundingClientRect().top - top;
}

function button(editor: Editor, t: RowTool): HTMLElement {
  const menu = t.more && (t.on || t.menu);
  const b = h("button", { id: `bk-${t.id}`, class: `tb${t.on ? " on" : ""}${menu ? " has-more" : ""}`, type: "button", title: t.on && menu ? `${t.title}: click for its choices` : t.title, "aria-label": t.title, "aria-pressed": String(t.on), "aria-haspopup": menu ? "menu" : null, html: `<span class="tb-i">${t.icon}</span>` });
  b.addEventListener("mousedown", (e) => e.preventDefault()); // keep the editor's selection
  b.addEventListener("click", () => {
    if (menu) { const r = b.getBoundingClientRect(); popupMenu(t.more!, { x: r.left, y: r.bottom + 4 }, () => { b.classList.remove("open"); updateBlockBar(editor); }); b.classList.add("open"); return; }
    t.run();
    editor.view.focus();
    updateBlockBar(editor, true);
  });
  return b;
}

/** A moment later, so that the row does not flicker while the arrow keys pass over slices. */
export function updateBlockBar(editor: Editor, now = false) {
  clearTimeout(timer);
  if (now) draw(editor);
  else timer = window.setTimeout(() => draw(editor), 120);
}
