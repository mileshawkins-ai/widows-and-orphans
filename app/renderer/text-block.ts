/**
 * Text blocks (Ctrl+T): paragraphs held together as one object with formatting of its own.
 *
 * In the editor a block shows faint square brackets on hover, blue ones while the caret
 * is inside, a label naming its style and an asterisk that opens its settings. The same
 * settings are in the editor's right-click menu, which also inserts breaks and splits a
 * chapter. A small toolbar floats above any text selection, text block toggle first.
 */
import { Editor, Node } from "@tiptap/core";
import { NodeRange, type Node as PMNode, type ResolvedPos } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { h, toast } from "./state.js";
import { popupMenu, SEP, type Item } from "./style-menu.js";

const TB = "textBlock";
const HOLDS = ["paragraph", "heading"];

export const ICON_TEXT_BLOCK = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 2.5H2.5v11H5M11 2.5h2.5v11H11"/><path d="M5.5 6h5M5.5 8.5h5M5.5 11h3" stroke-width="1" opacity="0.6"/></svg>`;
const EYE_OFF = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><path d="M1.8 8s2.3-4 6.2-4 6.2 4 6.2 4-2.3 4-6.2 4-6.2-4-6.2-4z"/><circle cx="8" cy="8" r="1.8"/><path d="M2.5 13.5 13.5 2.5"/></svg>`;
const EYE = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><path d="M1.8 8s2.3-4 6.2-4 6.2 4 6.2 4-2.3 4-6.2 4-6.2-4-6.2-4z"/><circle cx="8" cy="8" r="1.8"/></svg>`;

const SC_NAME: Record<string, string> = { false: "None", true: "First line", line: "First line", clause: "First clause", words: "First words" };
const ALIGN_NAME: Record<string, string> = { left: "left", center: "centred", right: "right", justify: "justified" };
const SPACES: { v: number; label: string }[] = [
  { v: 0, label: "None" }, { v: 0.35, label: "Slight space" }, { v: 1, label: "Line space" },
  { v: 1.5, label: "Paragraph space" }, { v: 2, label: "Double line space" },
];

/** The label inside the bracket: what the block holds, then what it changes. */
function labelFor(n: PMNode): string {
  const a = n.attrs;
  const firstKind = n.firstChild?.type.name === "heading" ? `Subheading ${Number(n.firstChild.attrs.level) - 1}` : "Body";
  const bits = [a.hidden ? "Hidden" : firstKind];
  if (a.align) bits.push(ALIGN_NAME[a.align]);
  if (a.indent || a.indentRight) bits.push("indented");
  if (a.spaceAbove || a.spaceBelow) bits.push("spaced");
  if (a.dropCap === true) bits.push("drop cap");
  if (a.smallCaps && a.smallCaps !== false) bits.push("small caps");
  return bits.join(" \u00B7 ");
}

const attr = (name: string, def: unknown = null) => ({ [name]: { default: def, rendered: false } });

export const TextBlockNode = Node.create({
  name: TB,
  group: "block",
  content: "(paragraph | heading)+",
  defining: true,
  addAttributes: () => ({
    ...attr("align"), ...attr("indent", 0), ...attr("indentRight", 0), ...attr("spaceAbove", 0), ...attr("spaceBelow", 0),
    ...attr("firstIndent"), ...attr("dropCap"), ...attr("smallCaps"), ...attr("hidden", false),
  }),
  parseHTML: () => [{ tag: "div.tblock" }],
  renderHTML: () => ["div", { class: "tblock" }, 0],
  addKeyboardShortcuts() {
    return {
      "Mod-t": () => { toggleTextBlock(this.editor); return true; },
      // Ctrl+A inside a block selects the block's text, not the chapter's.
      "Mod-a": () => {
        const { $from, $to } = this.editor.state.selection;
        const d = tbDepth($from);
        if (!d) return false;
        const from = $from.start(d), to = $from.end(d);
        if ($from.pos <= from + 1 && $to.pos >= to - 1) return false; // already all selected: select the chapter
        this.editor.view.dispatch(this.editor.state.tr.setSelection(TextSelection.between(this.editor.state.doc.resolve(from), this.editor.state.doc.resolve(to))));
        return true;
      },
    };
  },
  addNodeView() {
    return ({ node, getPos, editor }) => {
      const body = h("div", { class: "tb-body" });
      const label = h("span", { class: "tb-label", contenteditable: "false" });
      const star = h("button", { class: "tb-star", type: "button", contenteditable: "false", title: "Text block settings", "aria-label": "Text block settings" }, "\u2731");
      const eye = h("button", { class: "tb-eye", type: "button", contenteditable: "false" });
      const dom = h("div", { class: "tblock" }, label, star, eye, body);
      const pos = () => (typeof getPos === "function" ? getPos() : undefined);
      for (const b of [star, eye]) b.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation(); });
      star.addEventListener("click", (e) => {
        e.stopPropagation();
        const p = pos();
        if (p === undefined) return;
        const r = star.getBoundingClientRect();
        popupMenu(() => blockItems(editor, p), { x: r.right + 4, y: r.top });
      });
      eye.addEventListener("click", (e) => {
        e.stopPropagation();
        const p = pos();
        if (p !== undefined) setBlockAttrs(editor, p, { hidden: !editor.state.doc.nodeAt(p)?.attrs.hidden });
      });
      const apply = (n: PMNode) => {
        const a = n.attrs;
        dom.dataset.align = a.align ?? "";
        if (a.indent) dom.dataset.indent = String(a.indent); else delete dom.dataset.indent;
        if (a.indentRight) dom.dataset.indentR = String(a.indentRight); else delete dom.dataset.indentR;
        dom.style.marginTop = a.spaceAbove ? `${a.spaceAbove}em` : "";
        dom.style.marginBottom = a.spaceBelow ? `${a.spaceBelow}em` : "";
        dom.classList.toggle("tb-hidden", !!a.hidden);
        dom.classList.toggle("tb-noindent", a.firstIndent === false);
        dom.classList.toggle("tb-indent", a.firstIndent === true);
        label.textContent = labelFor(n);
        eye.innerHTML = a.hidden ? EYE_OFF : EYE;
        eye.title = a.hidden ? "Hidden from the preview, the PDF and the ebook. Click to show it." : "Hide this block from the preview, the PDF and the ebook";
        eye.setAttribute("aria-label", eye.title);
      };
      apply(node);
      return {
        dom,
        contentDOM: body,
        update: (n: PMNode) => { if (n.type.name !== TB) return false; apply(n); return true; },
        stopEvent: (e: Event) => star.contains(e.target as globalThis.Node) || eye.contains(e.target as globalThis.Node),
        ignoreMutation: (m: MutationRecord | { type: "selection"; target: globalThis.Node }) => m.type !== "selection" && !body.contains(m.target),
      };
    };
  },
  addProseMirrorPlugins() {
    // Blue brackets on the block that holds the caret.
    const key = new PluginKey("tbActive");
    return [new Plugin({
      key,
      props: {
        decorations: (state) => {
          const d = tbDepth(state.selection.$from);
          if (!d) return null;
          const p = state.selection.$from.before(d);
          return DecorationSet.create(state.doc, [Decoration.node(p, p + state.selection.$from.node(d).nodeSize, { class: "tb-active" })]);
        },
      },
    })];
  },
});

/** Depth of the text block around a position, or 0. */
function tbDepth($p: ResolvedPos): number {
  for (let d = $p.depth; d > 0; d--) if ($p.node(d).type.name === TB) return d;
  return 0;
}

export function inTextBlock(editor: Editor): boolean {
  return tbDepth(editor.state.selection.$from) > 0;
}

function setBlockAttrs(editor: Editor, pos: number, patch: Record<string, unknown>) {
  const n = editor.state.doc.nodeAt(pos);
  if (!n || n.type.name !== TB) return;
  editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...n.attrs, ...patch }));
}

/**
 * Ctrl+T. Inside a block: take the block away; its text goes back to plain body paragraphs. Otherwise: the caret's
 * paragraph, or every paragraph the selection touches, becomes one block; a selection
 * inside one paragraph is first split off into a paragraph of its own, in body style.
 * With `each`, every selected paragraph becomes a block of its own.
 */
export function toggleTextBlock(editor: Editor, each = false) {
  const { state } = editor;
  const { $from, $to, from, to, empty } = state.selection;
  const d = tbDepth($from);
  if (d && !each) {
    // Toggling off returns the text to plain body paragraphs (inline marks stay).
    const pos = $from.before(d), node = $from.node(d);
    const para = state.schema.nodes.paragraph;
    const plain: PMNode[] = [];
    node.forEach((child) => plain.push(para.create({ role: null, align: null, indent: 0, indentRight: 0, textStyle: null }, child.content)));
    editor.view.dispatch(state.tr.replaceWith(pos, pos + node.nodeSize, plain));
    editor.commands.focus();
    return;
  }
  if ($from.depth < 1 || d) return;
  const tr = state.tr;
  let a = from, b = to;
  const p = $from.parent;
  if (!empty && $from.depth === 1 && $from.sameParent($to) && p.type.name === "paragraph" && (from > $from.start() || to < $from.end())) {
    if (to < $to.end()) tr.split(to);
    if (from > $from.start()) { tr.split(from); a = from + 2; b = to + 2; }
    const $a = tr.doc.resolve(a);
    tr.setNodeMarkup($a.before(1), undefined, { role: null, align: null, indent: 0, indentRight: 0, textStyle: null });
  }
  const $a = tr.doc.resolve(a), $b = tr.doc.resolve(b);
  const range = $a.blockRange($b, (n) => n.type.name === "doc");
  if (!range) return;
  for (let i = range.startIndex; i < range.endIndex; i++) {
    if (!HOLDS.includes(tr.doc.child(i).type.name)) { toast("A text block can hold paragraphs and subheadings, not lists, tables, breaks or other blocks."); return; }
  }
  const type = state.schema.nodes[TB];
  if (each) {
    const starts: number[] = [];
    let pos = 0;
    for (let i = 0; i < range.endIndex; i++) { if (i >= range.startIndex) starts.push(pos); pos += tr.doc.child(i).nodeSize; }
    for (const s of starts.reverse()) {
      const n = tr.doc.nodeAt(s)!;
      tr.wrap(new NodeRange(tr.doc.resolve(s + 1), tr.doc.resolve(s + n.nodeSize - 1), 0), [{ type }]);
    }
  } else tr.wrap(range, [{ type }]);
  editor.view.dispatch(tr.scrollIntoView());
  editor.commands.focus();
}

/** The block's settings, for the asterisk and the right-click menu. */
function blockItems(editor: Editor, pos: number): Item[] {
  const n = () => editor.state.doc.nodeAt(pos)!;
  const a = () => n().attrs;
  const set = (patch: Record<string, unknown>) => setBlockAttrs(editor, pos, patch);
  const toggle = (k: string) => ({ checked: a()[k] === true, run: () => set({ [k]: a()[k] === true ? false : true }), keepOpen: true });
  const space = (k: "spaceAbove" | "spaceBelow") => () => [
    ...SPACES.map((s) => ({ label: s.label, checked: (a()[k] || 0) === s.v, run: () => set({ [k]: s.v }), keepOpen: true })),
    SEP,
    { label: "Custom\u2026", checked: !!a()[k] && !SPACES.some((s) => s.v === a()[k]), note: SPACES.some((s) => s.v === (a()[k] || 0)) ? "" : `${a()[k]} lines`, run: () => customSpace(editor, pos, k) },
  ];
  const spaceNote = (k: "spaceAbove" | "spaceBelow") => SPACES.find((s) => s.v === (a()[k] || 0))?.label ?? `${a()[k]} lines`;
  return [
    {
      label: "Paragraph begins", sub: () => [
        { label: "Indent first line", ...toggle("firstIndent") },
        { label: "Drop cap", ...toggle("dropCap") },
        { label: "Small caps", note: SC_NAME[String(a().smallCaps)] ?? "As the text", sub: () => ([[null, "As the text around it"], [false, "None"], ["line", "First line"], ["clause", "First clause"], ["words", "First few words"]] as [unknown, string][])
          .map(([v, label]) => ({ label, checked: (a().smallCaps === true ? "line" : a().smallCaps) === v, run: () => set({ smallCaps: v }), keepOpen: true })) },
      ],
    },
    {
      label: "Alignment", note: a().align ? ALIGN_NAME[a().align] : "As the text", sub: () => [
        { label: "As the text around it", checked: !a().align, run: () => set({ align: null }), keepOpen: true },
        SEP,
        ...(["left", "center", "right", "justify"] as const).map((v) => ({ label: v === "left" ? "Left (ragged edge)" : v === "justify" ? "Justified" : v === "center" ? "Centred" : "Right", checked: a().align === v, run: () => set({ align: v }), keepOpen: true })),
      ],
    },
    {
      label: "Indent", sub: () => [
        { label: "Left", checked: a().indent === 1, run: () => set({ indent: a().indent === 1 ? 0 : 1 }), keepOpen: true },
        { label: "Deep inset left", checked: a().indent >= 2, run: () => set({ indent: a().indent >= 2 ? 0 : 2 }), keepOpen: true },
        { label: "Right", checked: a().indentRight === 1, run: () => set({ indentRight: a().indentRight === 1 ? 0 : 1 }), keepOpen: true },
        { label: "Deep inset right", checked: a().indentRight >= 2, run: () => set({ indentRight: a().indentRight >= 2 ? 0 : 2 }), keepOpen: true },
      ],
    },
    { label: "Space above", note: spaceNote("spaceAbove"), sub: space("spaceAbove") },
    { label: "Space below", note: spaceNote("spaceBelow"), sub: space("spaceBelow") },
    SEP,
    { label: a().hidden ? "Show in the book" : "Hide from the book", icon: a().hidden ? EYE : EYE_OFF, run: () => set({ hidden: !a().hidden }) },
    { label: "Remove text block", note: "Ctrl+T", run: () => { editor.commands.setTextSelection(pos + 2); toggleTextBlock(editor); } },
  ];
}

/** A small box for a space of any size, in lines (0 to 10, in steps of 0.05). */
function customSpace(editor: Editor, pos: number, k: "spaceAbove" | "spaceBelow") {
  document.querySelector(".tb-space-pop")?.remove();
  const dom = editor.view.nodeDOM(pos) as HTMLElement | null;
  const r = dom?.getBoundingClientRect();
  const cur = Number(editor.state.doc.nodeAt(pos)?.attrs[k] || 0);
  const input = h("input", { type: "number", min: "0", max: "10", step: "0.05", value: String(cur || 1), "aria-label": "Space in lines" }) as HTMLInputElement;
  const pop = h("div", { class: "tb-space-pop", role: "dialog", "aria-label": k === "spaceAbove" ? "Space above" : "Space below" },
    h("span", {}, k === "spaceAbove" ? "Space above" : "Space below"), input, h("span", { class: "muted" }, "lines"));
  const close = () => { pop.remove(); document.removeEventListener("mousedown", outside, true); };
  const outside = (e: MouseEvent) => { if (!pop.contains(e.target as globalThis.Node)) close(); };
  const apply = () => {
    const v = Math.max(0, Math.min(10, Math.round(Number(input.value) * 100) / 100));
    if (Number.isFinite(v)) setBlockAttrs(editor, pos, { [k]: v });
    close();
    editor.commands.focus();
  };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); apply(); } if (e.key === "Escape") close(); });
  pop.style.left = `${Math.max(8, (r?.right ?? 300) + 30)}px`;
  pop.style.top = `${Math.max(8, (k === "spaceAbove" ? r?.top : r?.bottom) ?? 200)}px`;
  document.body.append(pop);
  document.addEventListener("mousedown", outside, true);
  input.focus(); input.select();
}

// ------------------------------------------------------------------ right-click menu

export interface EditorMenuHooks {
  splitSection: () => void;
}

export function initEditorMenus(editor: Editor, hooks: EditorMenuHooks) {
  editor.view.dom.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    // A right-click outside the selection moves the caret there first.
    const at = editor.view.posAtCoords({ left: e.clientX, top: e.clientY });
    const { from, to } = editor.state.selection;
    if (at && (at.pos < from || at.pos > to)) editor.commands.setTextSelection(at.pos);
    popupMenu(() => contextItems(editor, hooks), { x: e.clientX, y: e.clientY });
  });
  initBubble(editor);
}

function contextItems(editor: Editor, hooks: EditorMenuHooks): Item[] {
  const { $from, $to, empty } = editor.state.selection;
  const d = tbDepth($from);
  const items: Item[] = [];
  if (d) {
    items.push({ label: "Text block", note: labelFor($from.node(d)), disabled: true }, ...blockItems(editor, $from.before(d)));
  } else {
    items.push({ label: empty ? "Make this paragraph a text block" : "Make the selection a text block", note: "Ctrl+T", icon: ICON_TEXT_BLOCK, run: () => toggleTextBlock(editor) });
    if ($from.index(0) !== $to.index(0)) items.push({ label: "Make each paragraph a text block", run: () => toggleTextBlock(editor, true) });
  }
  items.push(
    SEP,
    { label: "Cut", note: "Ctrl+X", disabled: empty, run: () => document.execCommand("cut") },
    { label: "Copy", note: "Ctrl+C", disabled: empty, run: () => document.execCommand("copy") },
    { label: "Paste", note: "Ctrl+V", run: () => { editor.commands.focus(); document.execCommand("paste"); } },
    SEP,
    { label: "Insert page break here", run: () => editor.chain().focus().insertContent({ type: "pageBreak" }).run() },
    { label: "Insert scene break here", run: () => editor.chain().focus().insertContent({ type: "sceneBreak" }).run() },
    { label: "Split the chapter here", run: hooks.splitSection },
  );
  return items;
}

// ------------------------------------------------------------------ selection toolbar

let bubble: HTMLElement | undefined;

function initBubble(editor: Editor) {
  const tool = (title: string, html: string, run: () => void, active: () => boolean) => {
    const b = h("button", { class: "bb", type: "button", title, "aria-label": title, html });
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", () => { run(); refresh(); });
    return { b, active };
  };
  const tools = [
    tool("Text block (Ctrl+T)", ICON_TEXT_BLOCK, () => toggleTextBlock(editor), () => inTextBlock(editor)),
    tool("Bold (Ctrl+B)", "<b>B</b>", () => editor.chain().focus().toggleBold().run(), () => editor.isActive("bold")),
    tool("Italic (Ctrl+I)", "<i>I</i>", () => editor.chain().focus().toggleItalic().run(), () => editor.isActive("italic")),
    tool("Underline (Ctrl+U)", "<u>U</u>", () => editor.chain().focus().toggleUnderline().run(), () => editor.isActive("underline")),
    tool("Small capitals (Ctrl+Shift+K)", `<span class="tb-sc">Sc</span>`, () => editor.chain().focus().toggleMark("smallCaps").run(), () => editor.isActive("smallCaps")),
  ];
  bubble = h("div", { class: "bubble", role: "toolbar", "aria-label": "Selection" }, tools[0].b, h("span", { class: "bb-sep" }), ...tools.slice(1).map((t) => t.b));
  bubble.hidden = true;
  document.body.append(bubble);
  const refresh = () => {
    const { empty, from, to } = editor.state.selection;
    if (empty || !editor.isFocused || !editor.isEditable) { bubble!.hidden = true; return; }
    for (const t of tools) t.b.classList.toggle("on", t.active());
    const a = editor.view.coordsAtPos(from), b = editor.view.coordsAtPos(to);
    bubble!.hidden = false;
    const w = bubble!.offsetWidth;
    const x = Math.max(8, Math.min(window.innerWidth - w - 8, (Math.min(a.left, b.left) + Math.max(a.right, b.right)) / 2 - w / 2));
    // Clear the block's label when the selection is inside a text block.
    const y = Math.min(a.top, b.top) - bubble!.offsetHeight - (inTextBlock(editor) ? 22 : 8);
    bubble!.style.left = `${x}px`;
    bubble!.style.top = `${y < 60 ? Math.max(a.bottom, b.bottom) + 8 : y}px`;
  };
  editor.on("selectionUpdate", refresh);
  editor.on("transaction", refresh);
  editor.on("blur", () => setTimeout(() => { if (!editor.isFocused) bubble!.hidden = true; }, 120));
  document.getElementById("editor-scroll")?.addEventListener("scroll", () => { if (!bubble!.hidden) refresh(); });
}
