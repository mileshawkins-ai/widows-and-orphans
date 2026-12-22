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
import { NodeSelection, Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { h, toast } from "./state.js";
import { alignIcon, indentIcon, popupMenu, SEP, type Item } from "./style-menu.js";

const ico = (d: string) => `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const LEAD = {
  callout: `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.2" fill="currentColor" fill-opacity="0.18"/><path d="M4.5 6.5h7M4.5 9.5h5" stroke-width="1" opacity="0.7"/></svg>`,
  cut: ico(`<circle cx="4.5" cy="12" r="2"/><circle cx="11.5" cy="12" r="2"/><path d="M5.9 10.6 11 2.5M10.1 10.6 5 2.5"/>`),
  copy: ico(`<rect x="5.5" y="5.5" width="8" height="8.5" rx="1.2"/><path d="M10.5 5.5V3.2a1.2 1.2 0 0 0-1.2-1.2H3.7a1.2 1.2 0 0 0-1.2 1.2v6.1a1.2 1.2 0 0 0 1.2 1.2h1.8"/>`),
  paste: ico(`<rect x="3" y="3" width="10" height="11.5" rx="1.2"/><path d="M6 3V2h4v1"/><path d="M5.5 7.5h5M5.5 10h3.5"/>`),
  pageBreak: ico(`<path d="M4 1.5v3.5h8V1.5M4 14.5V11h8v3.5"/><path d="M1.5 8h2M5.5 8h2M9.5 8h2M13.5 8h1"/>`),
  scene: ico(`<path d="M2 8h3.5M10.5 8H14"/><path d="M8 5.5 10.5 8 8 10.5 5.5 8Z"/>`),
  split: ico(`<path d="M3.5 1.5h9v4.5h-9zM3.5 10h9v4.5h-9z"/><path d="M1 8h14" stroke-dasharray="1.6 1.4"/>`),
  begins: ico(`<path d="M2.5 3h4.5v5H2.5z"/><path d="M9 4h4.5M9 7h4.5M2.5 10.5h11M2.5 13.5h8"/>`),
  above: ico(`<path d="M3 2.5h10"/><path d="M8 4.5v4M6.2 6.3 8 4.5l1.8 1.8"/><path d="M3 11h10M3 13.5h7"/>`),
  below: ico(`<path d="M3 2.5h10M3 5h7"/><path d="M8 7.5v4M6.2 9.7 8 11.5l1.8-1.8"/><path d="M3 13.5h10"/>`),
  divider: ico(`<path d="M2 8h12"/><path d="M4 4.5h8M4 11.5h5" opacity="0.45"/>`),
  slice: ico(`<path d="M1.5 8h13" stroke-dasharray="1.6 1.6"/><path d="M1.5 5.5v5M14.5 5.5v5" opacity="0.5"/>`),
  dotted: ico(`<path d="M2 8h12" stroke-dasharray="0.1 2.2" stroke-width="1.6"/>`),
  element: ico(`<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M8 5.5v5M5.5 8h5"/>`),
  heading: ico(`<path d="M3 3.5v9M9 3.5v9M3 8h6M11.5 7v5.5"/>`),
  para: ico(`<path d="M2.5 4h11M2.5 7h11M2.5 10h11M2.5 13h7"/>`),
  inum: ico(`<path d="M4 4.5h8M4 11.5h8" opacity="0.5"/><path d="M7.2 6.3 8.4 5.6v4.8"/>`),
  verse: ico(`<path d="M3 4h8M5 7h8M3 10h7M5 13h6"/>`),
  quote: ico(`<path d="M3 4v8" stroke-width="1.6"/><path d="M6 5h7.5M6 8h7.5M6 11h5"/>`),
  image: ico(`<rect x="2" y="3" width="12" height="10" rx="1.2"/><circle cx="5.5" cy="6.5" r="1.2"/><path d="m2.5 12 3.5-3.5 2.5 2.5 2-2 3 3"/>`),
  table: ico(`<rect x="2" y="3" width="12" height="10" rx="1"/><path d="M2 6.5h12M2 9.8h12M6.5 3v10M10 3v10"/>`),
  lineBreak: ico(`<path d="M3 3.5h10M3 12.5h10" opacity="0.6"/><path d="M8 5.5v5M6.5 7 8 5.5 9.5 7M6.5 9 8 10.5 9.5 9"/>`),
  paraBreak: ico(`<path d="M3 2.5h10M3 4.5h7M5 11.5h8M3 13.5h10" opacity="0.6"/><path d="M8 6.2v3.6"/>`),
  chapter: ico(`<path d="M4 2h6l2.5 2.5V14H4Z"/><path d="M6 7h4.5M6 9.5h4.5"/>`),
  trash: ico(`<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 9h5.8l.6-9"/>`),
  each: ico(`<path d="M2 2.5v4M14 2.5v4M2 9.5v4M14 9.5v4"/><path d="M4.5 4.5h7M4.5 11.5h7"/>`),
};

const TB = "textBlock";
const HOLDS = ["paragraph", "heading"];

export const ICON_TEXT_BLOCK = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 2.5H2.5v11H5M11 2.5h2.5v11H11"/><path d="M5.5 6h5M5.5 8.5h5M5.5 11h3" stroke-width="1" opacity="0.6"/></svg>`;
const EYE_OFF = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><path d="M1.8 8s2.3-4 6.2-4 6.2 4 6.2 4-2.3 4-6.2 4-6.2-4-6.2-4z"/><circle cx="8" cy="8" r="1.8"/><path d="M2.5 13.5 13.5 2.5"/></svg>`;
const EYE = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><path d="M1.8 8s2.3-4 6.2-4 6.2 4 6.2 4-2.3 4-6.2 4-6.2-4-6.2-4z"/><circle cx="8" cy="8" r="1.8"/></svg>`;

const SC_NAME: Record<string, string> = { false: "None", true: "First line", line: "First line", clause: "First clause", words: "First words" };
const ALIGN_NAME: Record<string, string> = { left: "left", center: "centred", right: "right", justify: "justified" };
export const SPACES: { v: number; label: string }[] = [
  { v: 0, label: "None" }, { v: 0.35, label: "Slight break" }, { v: 1, label: "Line break" },
  { v: 1.5, label: "Paragraph break" }, { v: 2.5, label: "Scene break" },
];

/** The label inside the bracket: what the block holds, then what it changes. */
function labelFor(n: PMNode): string {
  const a = n.attrs;
  const firstKind = n.firstChild?.type.name === "heading" ? `Subheading ${Number(n.firstChild.attrs.level) - 1}` : "Body";
  const bits = [a.hidden ? "Hidden" : a.callout ? "Callout" : firstKind];
  if (a.align) bits.push(ALIGN_NAME[a.align]);
  if (a.indent || a.indentRight) bits.push("indented");
  if (a.spaceAbove || a.spaceBelow) bits.push("spaced");
  if (a.dropCap === true) bits.push("drop cap");
  if (a.smallCaps && a.smallCaps !== false) bits.push("small caps");
  return bits.join(" \u00B7 ");
}

/** The same, stacked in the left margin: the kind, then one short line per change. */
function marginLabel(n: PMNode): string {
  const a = n.attrs;
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const kind = a.hidden ? "Hidden" : a.callout ? "Callout" : n.firstChild?.type.name === "heading" ? `Sub ${Number(n.firstChild.attrs.level) - 1}` : "Body";
  const lines = [`<span class="tb-l-kind">${esc(kind)}</span>`];
  if (a.align) lines.push(`<span class="tb-l-ico" title="${ALIGN_NAME[a.align]}">${alignIcon(a.align)}</span>`);
  if (a.indent || a.indentRight) lines.push("Indent");
  if (a.spaceAbove || a.spaceBelow) lines.push("Space");
  if (a.dropCap === true) lines.push("Drop cap");
  if (a.smallCaps && a.smallCaps !== false) lines.push("Sm caps");
  return lines.map((l) => `<span class="tb-l">${l}</span>`).join("");
}

const attr = (name: string, def: unknown = null) => ({ [name]: { default: def, rendered: false } });

export const TextBlockNode = Node.create({
  name: TB,
  group: "block",
  content: "(paragraph | heading)+",
  defining: true,
  addAttributes: () => ({
    ...attr("align"), ...attr("indent", 0), ...attr("indentRight", 0), ...attr("spaceAbove", 0), ...attr("spaceBelow", 0),
    ...attr("firstIndent"), ...attr("dropCap"), ...attr("smallCaps"), ...attr("hidden", false), ...attr("callout", false),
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
      // The space above and below, when set: light corner marks, and a grip to drag it taller or shorter.
      const spacer = (k: "spaceAbove" | "spaceBelow") => {
        const grip = h("span", { class: "tb-spacer-grip", title: `Drag to change the space ${k === "spaceAbove" ? "above" : "below"}`, html: `<svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><path d="M6 1.5v9M3.8 3.7 6 1.5l2.2 2.2M3.8 8.3 6 10.5l2.2-2.2"/></svg>` });
        const step = (dir: 1 | -1) => (e: MouseEvent) => {
          e.preventDefault(); e.stopPropagation();
          const p = pos();
          if (p === undefined) return;
          setBlockAttrs(editor, p, { [k]: stepSpace(Number(editor.state.doc.nodeAt(p)?.attrs[k]) || 0, dir) });
        };
        const minus = h("button", { class: "tb-step minus", type: "button", title: "Less space (one step)", "aria-label": "Less space", html: `<svg viewBox="0 0 10 10" width="10" height="10" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M2 5h6"/></svg>` });
        const plus = h("button", { class: "tb-step plus", type: "button", title: "More space (one step)", "aria-label": "More space", html: `<svg viewBox="0 0 10 10" width="10" height="10" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M2 5h6M5 2v6"/></svg>` });
        for (const b of [minus, plus]) b.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation(); });
        minus.addEventListener("click", step(-1)); plus.addEventListener("click", step(1));
        const el = h("div", { class: `tb-spacer ${k === "spaceAbove" ? "above" : "below"}`, contenteditable: "false" }, minus, grip, plus);
        grip.addEventListener("mousedown", (e) => {
          e.preventDefault(); e.stopPropagation();
          const p = pos();
          if (p === undefined) return;
          const em = parseFloat(getComputedStyle(dom).fontSize) || 16;
          const start = Number(editor.state.doc.nodeAt(p)?.attrs[k]) || 0;
          const y0 = e.clientY;
          let v = start;
          dom.classList.add("tb-resizing");
          const move = (ev: MouseEvent) => {
            const dy = (ev.clientY - y0) * (k === "spaceAbove" ? -1 : 1);
            v = Math.max(0, Math.min(8, Math.round((start + dy / em) * 20) / 20));
            if (k === "spaceAbove") { dom.style.marginTop = `${v}em`; el.style.top = `-${v}em`; el.style.height = `${v}em`; }
            else { dom.style.marginBottom = `${v}em`; el.style.bottom = `-${v}em`; el.style.height = `${v}em`; }
            grip.dataset.v = `${v} line${v === 1 ? "" : "s"}`;
          };
          const up = () => {
            window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up);
            dom.classList.remove("tb-resizing");
            delete grip.dataset.v;
            if (v !== start) setBlockAttrs(editor, p, { [k]: v });
          };
          window.addEventListener("mousemove", move); window.addEventListener("mouseup", up);
        });
        return el;
      };
      const above = spacer("spaceAbove"), below = spacer("spaceBelow");
      // Near the bracket's top or bottom corners: a light blue plus that adds space there.
      const adder = (k: "spaceAbove" | "spaceBelow") => {
        const b = h("button", { class: `tb-add ${k === "spaceAbove" ? "above" : "below"}`, type: "button", contenteditable: "false",
          title: `Add space ${k === "spaceAbove" ? "above" : "below"} the block`, "aria-label": `Add space ${k === "spaceAbove" ? "above" : "below"}`,
          html: `<svg viewBox="0 0 10 10" width="10" height="10" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M2 5h6M5 2v6"/></svg>` });
        b.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation(); });
        b.addEventListener("click", (e) => {
          e.stopPropagation();
          const p = pos();
          if (p !== undefined) setBlockAttrs(editor, p, { [k]: stepSpace(Number(editor.state.doc.nodeAt(p)?.attrs[k]) || 0, 1) });
        });
        return b;
      };
      const addAbove = adder("spaceAbove"), addBelow = adder("spaceBelow");
      const dom = h("div", { class: "tblock" }, label, star, eye, above, below, addAbove, addBelow, body);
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
        addAbove.hidden = !!a.spaceAbove; addBelow.hidden = !!a.spaceBelow;
        above.hidden = !a.spaceAbove; above.style.top = `-${a.spaceAbove || 0}em`; above.style.height = `${a.spaceAbove || 0}em`;
        below.hidden = !a.spaceBelow; below.style.bottom = `-${a.spaceBelow || 0}em`; below.style.height = `${a.spaceBelow || 0}em`;
        dom.classList.toggle("tb-hidden", !!a.hidden);
        dom.classList.toggle("tb-callout", !!a.callout);
        dom.classList.toggle("tb-noindent", a.firstIndent === false);
        dom.classList.toggle("tb-indent", a.firstIndent === true);
        label.innerHTML = marginLabel(n);
        label.title = labelFor(n);
        eye.innerHTML = a.hidden ? EYE_OFF : EYE;
        eye.title = a.hidden ? "Hidden from the preview, the PDF and the ebook. Click to show it." : "Hide this block from the preview, the PDF and the ebook";
        eye.setAttribute("aria-label", eye.title);
      };
      apply(node);
      return {
        dom,
        contentDOM: body,
        update: (n: PMNode) => { if (n.type.name !== TB) return false; apply(n); return true; },
        stopEvent: (e: Event) => [star, eye, above, below, addAbove, addBelow].some((x) => x.contains(e.target as globalThis.Node)),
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
/** Icons for the spacer sizes: a long square bracket, taller each time. */
const SIZE_ICON = (gap: number) => { const t = 8 - gap / 2 - 1, u = 8 + gap / 2 + 1; return `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 ${t}H3V${u}H13"/></svg>`; };
const SPACER_SIZES: { v: number; label: string; icon: string }[] = [
  { v: 0.35, label: "Slight space", icon: SIZE_ICON(1) }, { v: 1, label: "Line space", icon: SIZE_ICON(4) },
  { v: 1.5, label: "Paragraph space", icon: SIZE_ICON(7) }, { v: 2.5, label: "Scene space", icon: SIZE_ICON(10) },
];
const GEAR = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round" aria-hidden="true"><path d="M6.9 1.5h2.2l.35 1.75a5 5 0 0 1 1.3.75l1.7-.57 1.1 1.9-1.35 1.18a5 5 0 0 1 0 1.5l1.35 1.18-1.1 1.9-1.7-.57a5 5 0 0 1-1.3.75l-.35 1.75H6.9l-.35-1.75a5 5 0 0 1-1.3-.75l-1.7.57-1.1-1.9 1.35-1.18a5 5 0 0 1 0-1.5L2.45 5.33l1.1-1.9 1.7.57a5 5 0 0 1 1.3-.75Z"/><circle cx="8" cy="8" r="2"/></svg>`;

/** A spacer: a block of empty space. Like a text block it has brackets and an asterisk;
 *  inside, icons switch between the main sizes, and the gear takes an exact height. */
export const SpacerNode = Node.create({
  name: "spacer",
  group: "block",
  atom: true,
  selectable: true,
  addAttributes: () => ({ size: { default: 0.35, rendered: false } }),
  parseHTML: () => [{ tag: "div.ed-spacer", getAttrs: (el) => ({ size: Number((el as HTMLElement).dataset.size) || 0.35 }) }],
  renderHTML: ({ node }) => ["div", { class: "ed-spacer", "data-size": String(node.attrs.size) }],
  addNodeView() {
    return ({ node, getPos, editor }) => {
      const pos = () => (typeof getPos === "function" ? getPos() : undefined);
      const set = (size: number) => { const p = pos(); if (p !== undefined) editor.view.dispatch(editor.state.tr.setNodeMarkup(p, undefined, { size })); };
      const btns = SPACER_SIZES.map((sz) => {
        const b = h("button", { class: "sp-size", type: "button", title: `${sz.label} (${sz.v} line${sz.v === 1 ? "" : "s"})`, "aria-label": sz.label, html: sz.icon });
        b.addEventListener("click", (e) => { e.stopPropagation(); set(sz.v); });
        return b;
      });
      const custom = h("input", { class: "sp-custom", type: "number", min: "0", max: "12", step: "0.05", title: "Exact height in lines; Enter to apply" }) as HTMLInputElement;
      custom.hidden = true;
      const gear = h("button", { class: "sp-size gear", type: "button", title: "Exact height\u2026", "aria-label": "Exact height", html: GEAR });
      gear.addEventListener("click", (e) => { e.stopPropagation(); custom.hidden = !custom.hidden; if (!custom.hidden) { custom.value = String(node.attrs.size); custom.focus(); custom.select(); } });
      custom.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") { const v = parseFloat(custom.value); if (isFinite(v) && v >= 0) set(Math.min(12, Math.round(v * 100) / 100)); custom.hidden = true; editor.commands.focus(); }
        if (e.key === "Escape") { custom.hidden = true; editor.commands.focus(); }
      });
      const val = h("span", { class: "sp-val" });
      const star = h("button", { class: "sp-star", type: "button", title: "Spacer settings", "aria-label": "Spacer settings" }, "\u2731");
      star.addEventListener("click", (e) => {
        e.stopPropagation();
        const p = pos(); if (p === undefined) return;
        const r = star.getBoundingClientRect();
        popupMenu(() => breakItems(editor, p, menuHooks), { x: r.right + 4, y: r.top });
      });
      const dom = h("div", { class: "ed-spacer", contenteditable: "false" }, h("span", { class: "sp-sizes" }, ...btns, gear, custom, val), star);
      for (const b of [...btns, gear, star]) b.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation(); });
      const apply = (n: PMNode) => {
        node = n;
        const v = Number(n.attrs.size) || 0;
        dom.style.height = `max(26px, ${v}em)`;
        dom.dataset.size = String(v);
        btns.forEach((b, i) => b.classList.toggle("on", Math.abs(SPACER_SIZES[i].v - v) < 1e-6));
        gear.classList.toggle("on", !SPACER_SIZES.some((s) => Math.abs(s.v - v) < 1e-6));
        val.textContent = `${v} line${v === 1 ? "" : "s"}`;
      };
      apply(node);
      return {
        dom,
        update: (n: PMNode) => { if (n.type.name !== "spacer") return false; apply(n); return true; },
        stopEvent: (e: Event) => dom.contains(e.target as globalThis.Node) && (e.target as HTMLElement).closest("button, input") !== null,
        ignoreMutation: () => true,
      };
    };
  },
});

/** One step more or less space: none, slight, line, paragraph, scene break, then a line at a time. */
export function stepSpace(v: number, dir: 1 | -1): number {
  const steps = [0, ...SPACES.slice(1).map((s) => s.v)];
  const top = steps[steps.length - 1];
  if (dir > 0) return steps.find((s) => s > v + 1e-6) ?? Math.min(12, Math.floor(v - top + 1e-6) + top + 1);
  if (v > top + 1e-6) return Math.max(top, Math.ceil(v - top - 1e-6) + top - 1);
  return [...steps].reverse().find((s) => s < v - 1e-6) ?? 0;
}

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

/** A getter for the text block being formatted (its position), and its attributes. */
type BlockRef = () => number | undefined;

function refAt(pos: number): BlockRef { return () => pos; }

/** The block around the selection, made first when the selection isn't in one yet. */
function refSelection(editor: Editor): BlockRef {
  return () => {
    let $p = editor.state.selection.$from;
    let d = tbDepth($p);
    if (!d) { toggleTextBlock(editor); $p = editor.state.selection.$from; d = tbDepth($p); }
    return d ? $p.before(d) : undefined;
  };
}

function groups(editor: Editor, ref: BlockRef) {
  const attrs = (): Record<string, any> => { const p = ref(); return (p !== undefined ? editor.state.doc.nodeAt(p)?.attrs : undefined) ?? {}; };
  const set = (patch: Record<string, unknown>) => { const p = ref(); if (p !== undefined) setBlockAttrs(editor, p, patch); };
  const toggle = (k: string) => ({ checked: attrs()[k] === true, run: () => set({ [k]: attrs()[k] === true ? false : true }), keepOpen: true });
  const begins = (): Item[] => [
    { label: "Indent first line", ...toggle("firstIndent") },
    { label: "Drop cap", ...toggle("dropCap") },
    { label: "Small caps", note: SC_NAME[String(attrs().smallCaps)] ?? "", sub: () => ([[false, "None"], ["words", "First words"], ["clause", "First clause"], ["line", "First line"]] as [unknown, string][])
      .map(([v, label]) => ({ label, checked: (attrs().smallCaps === true ? "line" : attrs().smallCaps ?? false) === v, run: () => set({ smallCaps: v }), keepOpen: true })) },
  ];
  const align = (): Item[] => {
    const cur = attrs().align as string | null;
    const side = cur === "justify" ? "left" : cur;
    return [
      { label: "As preceding text", checked: !cur, run: () => set({ align: null }), keepOpen: true },
      SEP,
      ...(["left", "center", "right"] as const).map((v) => ({ label: v === "left" ? "Left" : v === "center" ? "Centred" : "Right", icon: alignIcon(v), checked: side === v, run: () => set({ align: v === "left" && cur === "justify" ? "justify" : v }), keepOpen: true })),
      SEP,
      { label: "Edge", disabled: cur === "center" || cur === "right", segs: [
        { label: "Ragged", icon: alignIcon("left"), on: cur !== "justify", run: () => set({ align: "left" }) },
        { label: "Justified", icon: alignIcon("justify"), on: cur === "justify", run: () => set({ align: "justify" }) },
      ] },
    ];
  };
  const indent = (): Item[] => [
    { label: "Left indent", checked: attrs().indent === 1, run: () => set({ indent: attrs().indent === 1 ? 0 : 1 }), keepOpen: true },
    { label: "Left deep inset", checked: attrs().indent >= 2, run: () => set({ indent: attrs().indent >= 2 ? 0 : 2 }), keepOpen: true },
    { label: "Right indent", checked: attrs().indentRight === 1, run: () => set({ indentRight: attrs().indentRight === 1 ? 0 : 1 }), keepOpen: true },
    { label: "Right deep inset", checked: attrs().indentRight >= 2, run: () => set({ indentRight: attrs().indentRight >= 2 ? 0 : 2 }), keepOpen: true },
  ];
  const space = (k: "spaceAbove" | "spaceBelow"): Item[] => [
    ...SPACES.map((sp) => ({ label: sp.label, checked: (attrs()[k] || 0) === sp.v, run: () => set({ [k]: sp.v }), keepOpen: true })),
    SEP,
    { label: "Custom\u2026", checked: !!attrs()[k] && !SPACES.some((sp) => sp.v === attrs()[k]), note: SPACES.some((sp) => sp.v === (attrs()[k] || 0)) ? "" : `${attrs()[k]} lines`, run: () => { const p = ref(); if (p !== undefined) customSpace(editor, p, k); } },
  ];
  /** Click to step through the spacer sizes: none, slight, line, paragraph, scene break, none... */
  const cycle = (k: "spaceAbove" | "spaceBelow") => {
    const i = SPACES.findIndex((sp) => sp.v === (attrs()[k] || 0));
    set({ [k]: SPACES[(i + 1) % SPACES.length].v });
  };
  const spaceNote = (k: "spaceAbove" | "spaceBelow") => SPACES.find((sp) => sp.v === (attrs()[k] || 0))?.label ?? `${attrs()[k]} lines`;
  return { attrs, set, begins, align, indent, space, cycle, spaceNote };
}

/** Character formatting, for the selection toolbar's Text menu. */
export function textItems(editor: Editor): Item[] {
  const mark = (label: string, name: string, cmd: () => void, css?: string): Item => ({ label, css, checked: editor.isActive(name), run: () => { cmd(); }, keepOpen: true });
  const font = (f: "serif" | "sans" | "mono") => { const c = editor.chain().focus().unsetMark("fontSans").unsetMark("fontMono"); if (f === "sans") c.setMark("fontSans"); if (f === "mono") c.setMark("fontMono"); c.run(); };
  return [
    mark("Bold", "bold", () => editor.chain().focus().toggleBold().run(), "font-weight:700"),
    mark("Italic", "italic", () => editor.chain().focus().toggleItalic().run(), "font-style:italic"),
    mark("Underline", "underline", () => editor.chain().focus().toggleUnderline().run(), "text-decoration:underline"),
    mark("Strikethrough", "strike", () => editor.chain().focus().toggleStrike().run(), "text-decoration:line-through"),
    mark("Small caps", "smallCaps", () => editor.chain().focus().toggleMark("smallCaps").run(), "font-variant:small-caps"),
    mark("Superscript", "superscript", () => editor.chain().focus().toggleSuperscript().run()),
    mark("Subscript", "subscript", () => editor.chain().focus().toggleSubscript().run()),
    SEP,
    { label: "Serif (the book's typeface)", checked: !editor.isActive("fontSans") && !editor.isActive("fontMono"), run: () => font("serif"), keepOpen: true },
    { label: "Sans serif", css: "font-family:'Source Sans 3','Segoe UI',sans-serif", checked: editor.isActive("fontSans"), run: () => font("sans"), keepOpen: true },
    { label: "Monospaced", css: "font-family:'IBM Plex Mono',Consolas,monospace", checked: editor.isActive("fontMono"), run: () => font("mono"), keepOpen: true },
  ];
}

/** The block's settings, for the asterisk and the right-click menu. */
function blockItems(editor: Editor, pos: number): Item[] {
  const g = groups(editor, refAt(pos));
  const a = g.attrs();
  return [
    { label: "Un-Block Text", lead: `<span class="lead-on">${ICON_TEXT_BLOCK}</span>`, note: "Ctrl+T", run: () => { editor.commands.setTextSelection(pos + 2); toggleTextBlock(editor); } },
    SEP,
    { label: "Paragraph begins", lead: LEAD.begins, sub: g.begins },
    { label: "Alignment", lead: alignIcon(a.align === "justify" ? "justify" : a.align ?? "left"), note: a.align ? ALIGN_NAME[a.align] : "as preceding", sub: g.align },
    { label: "Indent", lead: indentIcon(a.indentRight && !a.indent ? "right" : "left", (a.indent || a.indentRight) >= 2), sub: g.indent },
    { label: "Space above", lead: LEAD.above, note: g.spaceNote("spaceAbove"), sub: () => g.space("spaceAbove") },
    { label: "Space below", lead: LEAD.below, note: g.spaceNote("spaceBelow"), sub: () => g.space("spaceBelow") },
    SEP,
    { label: a.hidden ? "Show in the book" : "Hide from the book", lead: a.hidden ? EYE : EYE_OFF, run: () => g.set({ hidden: !a.hidden }) },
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
  splitSection: (atBlock?: number) => void;
  insertPicture?: () => void;
}

let menuHooks: EditorMenuHooks = { splitSection: () => {} };

export function initEditorMenus(editor: Editor, hooks: EditorMenuHooks) {
  menuHooks = hooks;
  editor.view.dom.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    // A right-click outside the selection moves the caret there first.
    // Several blocks selected (Shift+click): merge spacers or text blocks, or un-block them all.
    const multi = multiItems(editor);
    const at0 = editor.view.posAtCoords({ left: e.clientX, top: e.clientY });
    const sel = editor.state.selection;
    if (multi.length && at0 && at0.pos >= sel.from - 1 && at0.pos <= sel.to + 1) {
      popupMenu(() => [...multiItems(editor), SEP, ...contextItems(editor, hooks).filter((it) => !it.sep && ["Cut", "Copy", "Paste"].includes(it.label))], { x: e.clientX, y: e.clientY });
      return;
    }
    // On a divider or a break: select it and offer what it can become.
    const brk = (e.target as HTMLElement).closest?.(".ed-divider, .scene-break, .ed-spacer, .page-break");
    if (brk) {
      const p = editor.view.posAtDOM(brk, 0);
      const n = editor.state.doc.nodeAt(p);
      if (n && ["divider", "sceneBreak", "spacer", "pageBreak"].includes(n.type.name)) {
        editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, p)));
        popupMenu(() => breakItems(editor, p, hooks), { x: e.clientX, y: e.clientY });
        return;
      }
    }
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
    items.push(...blockItems(editor, $from.before(d)));
  } else {
    items.push({ label: "Convert to text block", note: "Ctrl+T", lead: ICON_TEXT_BLOCK, run: () => toggleTextBlock(editor) });
    if ($from.index(0) !== $to.index(0)) items.push({ label: "Convert each paragraph to a text block", lead: LEAD.each, run: () => toggleTextBlock(editor, true) });
  }
  items.push({ label: "Insert slice", lead: LEAD.slice, run: () => insertDivider(editor) },
    { label: "Insert spacer", lead: LEAD.above, run: () => insertDivider(editor, { type: "spacer", attrs: { size: 0.35 } }) });
  items.push(
    SEP,
    { label: "Cut", lead: LEAD.cut, note: "Ctrl+X", disabled: empty, run: () => document.execCommand("cut") },
    { label: "Copy", lead: LEAD.copy, note: "Ctrl+C", disabled: empty, run: () => document.execCommand("copy") },
    { label: "Paste", lead: LEAD.paste, note: "Ctrl+V", run: () => { editor.commands.focus(); document.execCommand("paste"); } },
    SEP,
    { label: "Insert page break here", lead: LEAD.pageBreak, run: () => editor.chain().focus().insertContent({ type: "pageBreak" }).run() },
    { label: "Insert scene break here", lead: LEAD.scene, run: () => editor.chain().focus().insertContent({ type: "sceneBreak" }).run() },
    ...(d ? [
      { label: "Split chapter before block", lead: LEAD.split, run: () => hooks.splitSection($from.index(0)) },
      { label: "Split chapter after block", lead: LEAD.split, run: () => hooks.splitSection($from.index(0) + 1) },
    ] : [{ label: "Split the chapter here", lead: LEAD.split, run: () => hooks.splitSection() }]),
  );
  return items;
}

/** The top-level blocks the selection touches, with their positions. */
function selectedTop(editor: Editor): { node: PMNode; pos: number }[] {
  const { from, to } = editor.state.selection;
  const out: { node: PMNode; pos: number }[] = [];
  editor.state.doc.forEach((node, pos) => { if (pos + node.nodeSize > from && pos < to) out.push({ node, pos }); });
  return out;
}

function multiItems(editor: Editor): Item[] {
  const top = selectedTop(editor);
  if (top.length < 2) return [];
  const spacers = top.filter((t) => t.node.type.name === "spacer");
  const blocks = top.filter((t) => t.node.type.name === TB);
  const items: Item[] = [];
  if (spacers.length >= 2) {
    const total = Math.round(spacers.reduce((s, t) => s + (Number(t.node.attrs.size) || 0), 0) * 100) / 100;
    items.push({ label: `Merge ${spacers.length} spacers into one`, note: `${total} lines`, lead: LEAD.above, run: () => {
      let tr = editor.state.tr;
      for (const t of [...spacers].reverse()) tr = tr.delete(tr.mapping.map(t.pos), tr.mapping.map(t.pos + t.node.nodeSize));
      tr = tr.insert(tr.mapping.map(spacers[0].pos, -1), editor.state.schema.nodes.spacer.create({ size: total }));
      editor.view.dispatch(tr);
    } });
  }
  if (blocks.length >= 2) {
    const first = blocks[0], last = blocks[blocks.length - 1];
    items.push({ label: `Merge ${blocks.length} text blocks into one`, lead: ICON_TEXT_BLOCK, run: () => {
      // Everything from the first block to the last becomes one block, with the first one's settings.
      const kids: PMNode[] = [];
      editor.state.doc.nodesBetween(first.pos, last.pos + last.node.nodeSize, (n, pos) => {
        if (pos < first.pos) return false;
        if (n.type.name === TB) { n.forEach((c) => kids.push(c)); return false; }
        if (n.type.name === "paragraph" || n.type.name === "heading") kids.push(n);
        return false;
      });
      const merged = editor.state.schema.nodes[TB].create(first.node.attrs, kids);
      editor.view.dispatch(editor.state.tr.replaceWith(first.pos, last.pos + last.node.nodeSize, merged));
    } });
    items.push({ label: `Un-Block Text (all ${blocks.length})`, lead: ICON_TEXT_BLOCK, run: () => {
      const para = editor.state.schema.nodes.paragraph;
      let tr = editor.state.tr;
      for (const t of [...blocks].reverse()) {
        const plain: PMNode[] = [];
        t.node.forEach((c) => plain.push(para.create({ role: null, align: null, indent: 0, indentRight: 0, textStyle: null }, c.content)));
        tr = tr.replaceWith(t.pos, t.pos + t.node.nodeSize, plain);
      }
      editor.view.dispatch(tr);
    } });
  }
  return items;
}

/** A slice goes between paragraphs: after the block that holds the caret. */
function insertDivider(editor: Editor, json: Record<string, unknown> = { type: "divider", attrs: { look: "slice" } }) {
  const { $from } = editor.state.selection;
  const at = $from.depth >= 1 ? $from.after(1) : $from.pos;
  editor.chain().focus().insertContentAt(at, json).run();
}

/** A short rule in a box, as long as the line it stands for. */
const DASH: Record<string, string> = { line: "", dotted: ` stroke-dasharray="0.1 2.2" stroke-width="1.6"`, dashed: ` stroke-dasharray="2.4 1.6"`, dashdot: ` stroke-dasharray="2.6 1.4 0.1 1.4"` };
const lineIcon = (w: "full" | "two-thirds" | "half", look = "line") => { const half = w === "full" ? 6 : w === "two-thirds" ? 4 : 3; return ico(`<path d="M${8 - half} 8h${half * 2}"${DASH[look] ?? ""}/><path d="M2 5v6M14 5v6" opacity="0.35"/>`); };
const LINE_LOOKS: [string, string, string][] = [
  ["line", "Horizontal line", ico(`<path d="M2 8h12"/>`)],
  ["dotted", "Dotted line", ico(`<path d="M2 8h12"${DASH.dotted}/>`)],
  ["dashed", "Dashed line", ico(`<path d="M2 8h12"${DASH.dashed}/>`)],
  ["dashdot", "Dash-dot line", ico(`<path d="M2 8h12"${DASH.dashdot}/>`)],
];

/** What a slice (or break) can be replaced by: a paragraph, subheading, block or picture. */
function elementItems(editor: Editor, pos: number, size: number, hooks: EditorMenuHooks): Item[] {
  const put = (json: Record<string, unknown>) => {
    editor.chain().focus().insertContentAt({ from: pos, to: pos + size }, json).run();
    editor.commands.setTextSelection(Math.min(pos + 2, editor.state.doc.content.size));
  };
  /** An empty paragraph in the slice's place, with the caret in it, for tools that insert at the caret. */
  const atCaret = (fn: () => void) => { put({ type: "paragraph" }); fn(); };
  const ALIGNS: [string, string][] = [["left", "Left"], ["center", "Centred"], ["right", "Right"], ["justify", "Justified"]];
  const para = (text?: string, role?: string) => ({ type: "paragraph", ...(role ? { attrs: { role } } : {}), ...(text ? { content: [{ type: "text", text }] } : {}) });
  return [
    // A click inserts a text block in the body style; the arrow offers it already aligned.
    { label: "Text block", note: "body", lead: ICON_TEXT_BLOCK, run: () => put({ type: TB, content: [para()] }), sub: () =>
      ALIGNS.map(([a, label]) => ({ label: `${label} block`, lead: alignIcon(a as never), run: () => put({ type: TB, attrs: { align: a }, content: [para()] }) })) },
    // A grey, full-width box for information set apart from the text, with space above and below.
    { label: "Callout block", lead: LEAD.callout, run: () => put({ type: TB, attrs: { callout: true, spaceAbove: 1, spaceBelow: 1, firstIndent: false }, content: [para()] }) },
    { label: "Subheading", lead: LEAD.heading, run: () => put({ type: "heading", attrs: { level: 2 } }), sub: () => [2, 3, 4].map((lv, i) => ({ label: `Subheading ${i + 1}`, run: () => put({ type: "heading", attrs: { level: lv } }) })) },
    { label: "Quote block", lead: LEAD.quote, run: () => put({ type: "blockquote", content: [para()] }), sub: () => [
      { label: "Quotation", run: () => put({ type: "blockquote", content: [para()] }) },
      { label: "Quotation with attribution", note: "\u2014 name", run: () => put({ type: "blockquote", content: [para(), para("\u2014 ", "attribution")] }) },
    ] },
    { label: "Verse block", lead: LEAD.verse, run: () => put({ type: "verse", content: [{ type: "verseLine" }] }) },
    { label: "Internal number", note: "1, 2, 3\u2026", lead: LEAD.inum, run: () => put({ type: "internalNumber" }) },
    { label: "Table block", lead: LEAD.table, note: "pick a size", run: () => tableGrid(editor, (rows, cols) => atCaret(() => editor.chain().focus().insertTable({ rows, cols, withHeaderRow: false }).run())) },
    SEP,
    { label: "Picture\u2026", lead: LEAD.image, disabled: !hooks.insertPicture, run: () => atCaret(() => hooks.insertPicture?.()) },
  ];
}

/** The most columns and rows a table can sensibly have on this book's text block. */
let tableLimits: () => { cols: number; rows: number } = () => ({ cols: 6, rows: 16 });
export function setTableLimits(fn: () => { cols: number; rows: number }) { tableLimits = fn; }

/**
 * A grid that starts at 1 x 1 and grows outwards as the pointer moves right and down, up to
 * what fits the trim size; a click inserts a table of that size.
 */
function tableGrid(editor: Editor, insert: (rows: number, cols: number) => void) {
  document.querySelector(".table-grid")?.remove();
  const lim = tableLimits();
  const at = (window as unknown as { __lastMenuAt?: { x: number; y: number } }).__lastMenuAt ?? { x: innerWidth / 2 - 100, y: innerHeight / 2 - 100 };
  const box = h("div", { class: "table-grid", role: "dialog", "aria-label": "Table size" });
  const grid = h("div", { class: "tg-cells" });
  const label = h("div", { class: "tg-label" }, "1 \u00D7 1");
  box.append(grid, label);
  let shown = { r: 1, c: 1 }, pick = { r: 1, c: 1 };
  const draw = () => {
    grid.style.gridTemplateColumns = `repeat(${shown.c}, 16px)`;
    grid.replaceChildren(...Array.from({ length: shown.r * shown.c }, (_, i) => {
      const r = Math.floor(i / shown.c) + 1, c = (i % shown.c) + 1;
      const cell = h("span", { class: "tg-cell" + (r <= pick.r && c <= pick.c ? " on" : ""), "data-r": String(r), "data-c": String(c) });
      return cell;
    }));
    label.textContent = `${pick.r} \u00D7 ${pick.c}` + (pick.c >= lim.cols ? `  (widest for this trim)` : "");
  };
  grid.addEventListener("mousemove", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>(".tg-cell");
    if (!t) return;
    pick = { r: Number(t.dataset.r), c: Number(t.dataset.c) };
    // Grow one row and column beyond the pointer, up to the limits.
    shown = { r: Math.min(lim.rows, Math.max(shown.r, pick.r + 1)), c: Math.min(lim.cols, Math.max(shown.c, pick.c + 1)) };
    draw();
  });
  const close = () => { box.remove(); document.removeEventListener("mousedown", outside, true); document.removeEventListener("keydown", key, true); };
  const outside = (e: MouseEvent) => { if (!box.contains(e.target as HTMLElement)) close(); };
  const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
  grid.addEventListener("click", () => { close(); insert(pick.r, pick.c); });
  box.style.left = `${Math.min(at.x, innerWidth - 220)}px`; box.style.top = `${Math.min(at.y, innerHeight - 260)}px`;
  document.body.append(box);
  draw();
  setTimeout(() => { document.addEventListener("mousedown", outside, true); document.addEventListener("keydown", key, true); });
  void editor;
}

/** Turn a divider or break at pos into another kind of break, or into space on a neighbour. */
function breakItems(editor: Editor, pos: number, hooks: EditorMenuHooks): Item[] {
  const n = editor.state.doc.nodeAt(pos)!;
  const look = n.type.name === "divider" ? (n.attrs.look ?? "line") : "";
  const kind = n.type.name === "divider" ? (look === "slice" ? "slice" : "divider") : n.type.name === "spacer" ? "spacer" : n.type.name === "pageBreak" ? "page" : n.attrs.plain ? "plain" : "ornament";
  const replace = (json: Record<string, unknown>) => editor.chain().focus().insertContentAt({ from: pos, to: pos + n.nodeSize }, json).run();
  const index = editor.state.doc.resolve(pos).index(0);
  // What it is now shows as a highlighted icon, not a tick.
  const on = (icon: string, yes: boolean) => (yes ? `<span class="lead-on">${icon}</span>` : icon);
  /** Remove the break and give the next (or previous) block that much space instead. */
  const toSpace = (size: number, where: "next" | "prev") => {
    editor.chain().focus().deleteRange({ from: pos, to: pos + n.nodeSize }).run();
    const doc = editor.state.doc;
    const i = where === "next" ? index : index - 1;
    if (i < 0 || i >= doc.childCount) return;
    let start = 0;
    for (let j = 0; j < i; j++) start += doc.child(j).nodeSize;
    const k = where === "next" ? "spaceAbove" : "spaceBelow";
    if (doc.child(i).type.name !== TB) {
      editor.commands.setTextSelection(start + 1);
      toggleTextBlock(editor);
    }
    const now = editor.state.doc;
    let s2 = 0;
    for (let j = 0; j < i; j++) s2 += now.child(j).nodeSize;
    if (now.child(i)?.type.name === TB) setBlockAttrs(editor, s2, { [k]: Math.max(size, Number(now.child(i).attrs[k]) || 0) });
  };
  const del = () => editor.chain().focus().deleteRange({ from: pos, to: pos + n.nodeSize }).run();
  const sizes = SPACES.slice(1);
  const ORN: [string, string][] = [["", "The template's ornament"], ["diamond-rule", "Diamond on a rule"], ["three-dots", "Three dots"], ["sprig", "Sprig"], ["short-rule", "Short rule"], ["asterisks", "Asterisks * * *"]];
  return [
    // On a slice the first choice takes it away; on anything else it turns it back into a slice.
    kind === "slice"
      ? { label: "Unslice", lead: LEAD.slice, note: "Del", run: () => editor.chain().focus().deleteRange({ from: pos, to: pos + n.nodeSize }).run() }
      : { label: "Convert to slice", lead: LEAD.slice, run: () => replace({ type: "divider", attrs: { look: "slice" } }) },
    SEP,
    // Each conversion does its default on click; its arrow holds the other choices.
    { label: "Convert to spacer", note: "gap",  lead: on(LEAD.above, kind === "spacer"), run: () => replace({ type: "spacer", attrs: { size: 0.35 } }), sub: () => [
      ...SPACER_SIZES.map((sp) => ({ label: sp.label, lead: on(sp.icon, kind === "spacer" && Math.abs(Number(n.attrs.size) - sp.v) < 1e-6), run: () => replace({ type: "spacer", attrs: { size: sp.v } }) })),
      SEP,
      ...sizes.map((sp) => ({ label: `${sp.label} above the next block`, run: () => toSpace(sp.v, "next") })),
      ...sizes.map((sp) => ({ label: `${sp.label} below the previous block`, run: () => toSpace(sp.v, "prev") })),
    ] },
    { label: "Convert to break", note: "scene", lead: on(LEAD.scene, kind === "plain"), run: () => replace({ type: "sceneBreak", attrs: { plain: true } }), sub: () => [
      { label: "Line break", note: "one blank line", lead: LEAD.lineBreak, run: () => toSpace(1, "next") },
      { label: "Paragraph break", note: "1\u00BD lines", lead: LEAD.paraBreak, run: () => toSpace(1.5, "next") },
      { label: "Scene break", note: "blank space", lead: on(LEAD.scene, kind === "plain"), run: () => replace({ type: "sceneBreak", attrs: { plain: true } }) },
      { label: "Page break", lead: on(LEAD.pageBreak, kind === "page"), run: () => replace({ type: "pageBreak" }) },
      { label: "Chapter break", note: "starts a new chapter", lead: LEAD.chapter, run: () => { del(); hooks.splitSection(index); } },
    ] },
    { label: "Convert to divider", lead: on(LEAD.divider, kind === "divider" || kind === "ornament"), run: () => replace({ type: "divider", attrs: { look: "line" } }), sub: () => [
      { label: "Ornament", lead: on(`<span style="font-size:13px;line-height:1">\u2767</span>`, kind === "ornament"), sub: () =>
        ORN.map(([id, label]) => ({ label, lead: on(`<span style="font-size:11px;line-height:1">\u2042</span>`, kind === "ornament" && (n.attrs.ornament ?? "") === id), run: () => replace({ type: "sceneBreak", attrs: { plain: false, ornament: id || null } }) })) },
      // Horizontal line: solid, dotted, dashed or dash-dot, each in three widths.
      { label: "Horizontal line", lead: on(LEAD.divider, kind === "divider"), run: () => replace({ type: "divider", attrs: { look: "line", width: "full" } }), sub: () =>
        LINE_LOOKS.map(([lk, label, icon]) => ({ label: label.replace("Horizontal line", "Solid line"), lead: on(icon, kind === "divider" && look === lk),
          run: () => replace({ type: "divider", attrs: { look: lk, width: n.attrs.width ?? "full" } }), sub: () =>
            ([["full", "Full width"], ["two-thirds", "Two thirds"], ["half", "Half width"]] as const).map(([w, wl]) => ({ label: wl, lead: on(lineIcon(w, lk), kind === "divider" && look === lk && (n.attrs.width ?? "full") === w), run: () => replace({ type: "divider", attrs: { look: lk, width: w } }) })) })) },
    ] },
    SEP,
    { label: "Block", lead: LEAD.element, sub: () => elementItems(editor, pos, n.nodeSize, hooks) },
    SEP,
    { label: "Copy", lead: LEAD.copy, note: "Ctrl+C", run: () => document.execCommand("copy") },
    ...(kind === "slice" ? [] : [{ label: "Delete", lead: LEAD.trash, note: "Del", run: del }]),
  ];
}

// ------------------------------------------------------------------ selection toolbar

let bubble: HTMLElement | undefined;

const SPACE_ABOVE = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke-linecap="round" aria-hidden="true"><path d="M2.5 4.2V1.8h1.6M2.5 4.2v2.4h1.6M13.5 1.8h-1.6M13.5 1.8v4.8h-1.6" stroke="#4c9bff" stroke-width="1.1"/><path d="M3 9.5h10M3 12h10M3 14.5h7" stroke="currentColor" stroke-width="1.2"/></svg>`;
const SPACE_BELOW = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke-linecap="round" aria-hidden="true"><path d="M3 1.5h10M3 4h10M3 6.5h7" stroke="currentColor" stroke-width="1.2"/><path d="M2.5 9.4v4.8h1.6M2.5 9.4h1.6M13.5 9.4h-1.6M13.5 9.4v4.8h-1.6" stroke="#4c9bff" stroke-width="1.1"/></svg>`;
const BEGINS = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><path d="M2.5 3h4.5v5H2.5z" fill="currentColor" fill-opacity="0.25"/><path d="M9 4h4.5M9 7h4.5M2.5 10.5h11M2.5 13.5h8"/></svg>`;

function initBubble(editor: Editor) {
  const ref = refSelection(editor);
  const g = groups(editor, ref);
  const tool = (title: string, html: string, run: (b: HTMLButtonElement) => void, active: () => boolean, menu = false) => {
    const b = h("button", { class: "bb" + (menu ? " bb-menu" : ""), type: "button", title, "aria-label": title, html, "aria-haspopup": menu ? "menu" : null }) as HTMLButtonElement;
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", () => { run(b); refresh(); });
    return { b, active };
  };
  const open = (build: () => Item[]) => (b: HTMLButtonElement) => { const r = b.getBoundingClientRect(); popupMenu(build, { x: r.left, y: r.bottom + 4 }, refresh); };
  const blockOn = (k: string) => () => inTextBlock(editor) && !!g.attrs()[k];
  const tools = [
    tool("Text block (Ctrl+T)", ICON_TEXT_BLOCK, () => toggleTextBlock(editor), () => inTextBlock(editor)),
    tool("Paragraph begins: indent, drop cap, small caps", BEGINS, open(g.begins), () => inTextBlock(editor) && ["firstIndent", "dropCap", "smallCaps"].some((k) => g.attrs()[k] && g.attrs()[k] !== false), true),
    tool("Alignment", alignIcon("left"), open(g.align), blockOn("align"), true),
    tool("Indent", `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true"><path d="M7 4h7M7 8h7M7 12h7M2 5.5 4.5 8 2 10.5"/></svg>`, open(g.indent), () => inTextBlock(editor) && (!!g.attrs().indent || !!g.attrs().indentRight), true),
    tool("Space above (click to step through: slight, line, paragraph, scene break)", SPACE_ABOVE, () => g.cycle("spaceAbove"), blockOn("spaceAbove")),
    tool("Space below (click to step through: slight, line, paragraph, scene break)", SPACE_BELOW, () => g.cycle("spaceBelow"), blockOn("spaceBelow")),
    tool("Text: bold, italic, small caps, typeface\u2026", `<span class="bb-aa">Aa</span>`, open(() => textItems(editor)), () => ["bold", "italic", "underline", "strike", "smallCaps", "fontSans", "fontMono"].some((m) => editor.isActive(m)), true),
  ];
  const label = h("span", { class: "bb-space" });
  bubble = h("div", { class: "bubble", role: "toolbar", "aria-label": "Selection" }, tools[0].b, h("span", { class: "bb-sep" }), ...tools.slice(1, 6).map((t) => t.b), h("span", { class: "bb-sep" }), tools[6].b, label);
  bubble.hidden = true;
  document.body.append(bubble);
  const spaceTitles = () => {
    tools[4].b.title = `Space above: ${inTextBlock(editor) ? g.spaceNote("spaceAbove") : "None"} (click for the next size)`;
    tools[5].b.title = `Space below: ${inTextBlock(editor) ? g.spaceNote("spaceBelow") : "None"} (click for the next size)`;
  };
  const refresh = () => {
    const { empty, from, to } = editor.state.selection;
    if (empty || !editor.isFocused || !editor.isEditable || editor.state.selection instanceof NodeSelection) { bubble!.hidden = true; return; }
    for (const t of tools) t.b.classList.toggle("on", t.active());
    spaceTitles();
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
  editor.on("blur", () => setTimeout(() => { if (!editor.isFocused && !document.querySelector(".smenu")) bubble!.hidden = true; }, 120));
  document.getElementById("editor-scroll")?.addEventListener("scroll", () => { if (!bubble!.hidden) refresh(); });
}
