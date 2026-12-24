/**
 * Pictures in the text. A click selects one and shows handles at its corners, which resize it in
 * proportion; a right-click opens its menu: size, position, full page, caption and attribution.
 * Like a spacer, a picture can be dragged into another gap between blocks, or copied with Ctrl.
 */
import { Node, type Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import type { Node as PMNode } from "@tiptap/pm/model";
import { TRIM_SIZES } from "../../src/export/trims.js";
import { alignIcon, popupMenu, type Item } from "./style-menu.js";
import { makeBlockDraggable } from "./tool-drag.js";
import { S, h } from "./state.js";

const ico = (d: string) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${d}</svg>`;
const HILLS = `<path d="M3.5 11.5l3-3.5 2 2 1.5-1.5 2.5 3"/>`;
export const ICON_PICTURE = ico(`<rect x="2" y="3" width="12" height="10" rx="1"/>${HILLS}`);
const sizeIcon = (w: number) => ico(`<path d="M1.5 2v12M14.5 2v12" opacity="0.4"/><rect x="${8 - w / 2}" y="${8 - w * 0.35}" width="${w}" height="${w * 0.7}" fill="currentColor" fill-opacity="0.15"/>`);
const ICON_BLEED = ico(`<rect x="3" y="1" width="10" height="14" fill="currentColor" fill-opacity="0.2"/><path d="M4.5 10.5l2.5-3 2 2 1-1 1.8 2"/>`);
const ICON_CAPTION = ico(`<rect x="3" y="2" width="10" height="7.5"/><path d="M4 12h8M6 14.2h4" stroke="#4c9bff"/>`);
const ICON_CREDIT = ico(`<rect x="3" y="2" width="10" height="7.5"/><path d="M8 12.6h5" stroke="#4c9bff"/>`);
const ICON_BIN = ico(`<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/>`);

/** Narrowest and widest a picture can be, as a share of the text width. */
const MIN = 10, MAX = 100;
const SIZES: [number, string, number][] = [[33, "Small", 4], [50, "Medium", 6.5], [75, "Large", 9.5], [100, "Full width", 13]];
/** Print wants about 300 dots per inch; below this a picture starts to look soft. */
const LOW_DPI = 200;

/** Dots per inch when the picture is printed at this share of the text width; 0 when it does not apply. */
function dpiAt(img: HTMLImageElement | null, pct: number): number {
  const st = S.book?.settings;
  if (!img?.naturalWidth || !st || /\.svg|image\/svg/.test(img.src)) return 0;
  const trim = TRIM_SIZES[st.trim], m = st.margins ?? trim.margins;
  return Math.round(img.naturalWidth / ((trim.widthIn - m.inside - m.outside) * pct / 100));
}

const plain = (json: string | null) => {
  try { return json ? (JSON.parse(json) as { text?: string }[]).map((i) => i.text ?? "").join("") : ""; } catch { return ""; }
};

export const Figure = Node.create({
  name: "figure",
  group: "block",
  atom: true,
  addAttributes: () => ({
    assetId: { default: "" }, alt: { default: "" }, caption: { default: null }, credit: { default: null },
    width: { default: null }, align: { default: null }, page: { default: false }, noCaption: { default: false },
  }),
  parseHTML: () => [{ tag: "figure[data-asset]", getAttrs: (el) => { try { return JSON.parse((el as HTMLElement).dataset.fig ?? "{}"); } catch { return {}; } } }],
  // The whole picture travels with a cut or copy.
  renderHTML: ({ node }) => ["figure", { "data-asset": node.attrs.assetId, "data-fig": JSON.stringify(node.attrs) }],
  addNodeView() {
    return ({ node, getPos, editor }) => {
      const pos = () => (typeof getPos === "function" ? getPos() : undefined);
      const patch = (attrs: Record<string, unknown>) => { const p = pos(); if (p !== undefined) patchFigure(editor, p, attrs); };
      const url = S.book?.assets[node.attrs.assetId]?.url ?? "";
      const img = url ? h("img", { src: url, alt: node.attrs.alt, draggable: "false" }) as HTMLImageElement : null;
      const tag = h("span", { class: "fig-size", hidden: true });
      const box = h("span", { class: "fig-box" }, img ?? h("div", { class: "fig-missing" }, "Picture missing"), tag);
      const field = (cls: string, hint: string, save: (v: string) => void) => {
        const el = h("input", { class: cls, placeholder: hint, "aria-label": hint }) as HTMLInputElement;
        el.addEventListener("change", () => save(el.value.trim()));
        el.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); el.blur(); editor.commands.focus(); } });
        return el;
      };
      const caption = field("fig-caption", "Caption (optional)", (v) => patch({ caption: v ? JSON.stringify([{ type: "text", text: v }]) : null, alt: node.attrs.alt || v }));
      const credit = field("fig-caption fig-credit", "Attribution, e.g. Photograph: Jane Smith", (v) => patch({ credit: v }));
      const dom = h("figure", { class: "fig", contenteditable: "false" }, box, caption, credit);

      if (img) for (const corner of ["nw", "ne", "sw", "se"]) {
        const grip = h("span", { class: `fig-grip ${corner}`, title: "Drag to resize; double-click for the original size" });
        grip.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation(); });
        grip.addEventListener("dblclick", () => patch({ width: null }));
        grip.addEventListener("pointerdown", (e) => {
          if (e.button !== 0) return;
          e.preventDefault(); e.stopPropagation();
          grip.setPointerCapture(e.pointerId);
          const room = dom.clientWidth, w0 = box.offsetWidth, x0 = e.clientX;
          // A centred picture grows on both sides at once.
          const by = (corner.endsWith("e") ? 1 : -1) * (node.attrs.align ? 1 : 2);
          let width: number | null = null;
          const move = (ev: PointerEvent) => {
            if (width === null && Math.abs(ev.clientX - x0) < 3) return;
            width = Math.round(Math.max(MIN, Math.min(MAX, ((w0 + by * (ev.clientX - x0)) / room) * 100)));
            for (const [v] of SIZES) if (Math.abs(width - v) <= 1) width = v;
            draw(width);
            const dpi = dpiAt(img, width);
            tag.hidden = false;
            tag.textContent = `${width}%${dpi && dpi < LOW_DPI ? ` \u00B7 ${dpi} dpi, low for print` : ""}`;
            tag.classList.toggle("low", !!dpi && dpi < LOW_DPI);
          };
          const end = (ev: PointerEvent) => {
            grip.removeEventListener("pointermove", move);
            grip.removeEventListener("pointerup", end);
            grip.removeEventListener("pointercancel", end);
            tag.hidden = true;
            if (ev.type === "pointerup" && width !== null && width !== node.attrs.width) patch({ width });
            else draw(node.attrs.width);
          };
          grip.addEventListener("pointermove", move);
          grip.addEventListener("pointerup", end);
          grip.addEventListener("pointercancel", end);
        });
        box.append(grip);
      }

      const draw = (width: number | null) => {
        box.style.width = width ? `${width}%` : "";
        box.classList.toggle("sized", !!width);
      };
      const apply = (n: PMNode) => {
        node = n;
        const a = n.attrs;
        draw(a.page ? null : a.width);
        dom.classList.toggle("fig-page", !!a.page);
        dom.dataset.align = a.align ?? "center";
        caption.hidden = !!a.noCaption;
        credit.hidden = a.credit === null;
        if (document.activeElement !== caption) caption.value = plain(a.caption);
        if (document.activeElement !== credit) credit.value = a.credit ?? "";
      };
      apply(node);
      makeBlockDraggable(editor, dom, pos, () => ICON_PICTURE);
      return {
        dom,
        update: (n: PMNode) => { if (n.type.name !== "figure" || n.attrs.assetId !== node.attrs.assetId) return false; apply(n); return true; },
        stopEvent: (e: Event) => !!(e.target as HTMLElement).closest?.("input, .fig-grip"),
        ignoreMutation: () => true,
      };
    };
  },
});

function patchFigure(editor: Editor, pos: number, attrs: Record<string, unknown>) {
  const n = editor.state.doc.nodeAt(pos);
  if (n?.type.name !== "figure") return;
  const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...n.attrs, ...attrs });
  if (editor.state.selection instanceof NodeSelection && editor.state.selection.from === pos) tr.setSelection(NodeSelection.create(tr.doc, pos));
  editor.view.dispatch(tr);
}

/** A picture's right-click menu. */
export function figureMenu(editor: Editor, pos: number, at: { x: number; y: number }) {
  const set = (attrs: Record<string, unknown>) => patchFigure(editor, pos, attrs);
  const dom = editor.view.nodeDOM(pos) as HTMLElement | null;
  const focusField = (cls: string) => setTimeout(() => dom?.querySelector<HTMLInputElement>(cls)?.focus(), 0);
  popupMenu((): Item[] => {
    const n = editor.state.doc.nodeAt(pos);
    if (n?.type.name !== "figure") return [];
    const a = n.attrs, img = dom?.querySelector("img") ?? null;
    const soft = (pct: number) => { const d = dpiAt(img, pct); return d && d < LOW_DPI ? `${d} dpi, low` : `${pct}%`; };
    const top = editor.state.doc.resolve(pos).depth === 0;
    return [
      { label: "Size", lead: sizeIcon(8), note: a.page ? "Full page" : a.width ? `${a.width}%` : "Original", sub: () => [
        { label: "Original", lead: ICON_PICTURE, checked: !a.width && !a.page, keepOpen: true, run: () => set({ width: null, page: false }) },
        ...SIZES.map(([v, label, w]) => ({ label: v === 100 ? "Full width, to the margins" : label, note: soft(v), lead: sizeIcon(w), checked: a.width === v && !a.page, keepOpen: true, run: () => set({ width: v, page: false }) })),
        ...(top ? [{ label: "Full page, to the edges", note: "own page, bleeds", lead: ICON_BLEED, checked: !!a.page, keepOpen: true, run: () => set({ page: !a.page }) }] : []),
      ] },
      { label: "", sep: true },
      ...([["left", "Align left"], ["center", "Centre"], ["right", "Align right"]] as const).map(([v, label]) => ({
        label, lead: alignIcon(v), checked: (a.align ?? "center") === v, disabled: !!a.page, keepOpen: true, run: () => set({ align: v === "center" ? null : v }) })),
      { label: "", sep: true },
      { label: "Caption", lead: ICON_CAPTION, note: a.page ? "ebook only" : "", checked: !a.noCaption, run: () => { set({ noCaption: !a.noCaption }); if (a.noCaption) focusField(".fig-caption"); } },
      { label: "Attribution", lead: ICON_CREDIT, note: a.page ? "ebook only" : "", checked: a.credit !== null, run: () => { set({ credit: a.credit === null ? "" : null }); if (a.credit === null) focusField(".fig-credit"); } },
      { label: "", sep: true },
      { label: "Delete", lead: ICON_BIN, note: "Del", run: () => editor.chain().focus().deleteRange({ from: pos, to: pos + n.nodeSize }).run() },
    ];
  }, at);
}
