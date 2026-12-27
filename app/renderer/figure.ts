/**
 * Pictures in the text. A click selects one and shows handles at its corners, which resize it in
 * proportion; a right-click opens its menu: size, position, full page, caption and attribution.
 * Like a spacer, a picture can be dragged into another gap between blocks, or copied with Ctrl.
 */
import { Node, type Editor } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import type { Node as PMNode } from "@tiptap/pm/model";
import { hangRoom, TRIM_SIZES } from "../../src/export/trims.js";
import { alignIcon, popupMenu, showOwnCss, type Item } from "./style-menu.js";
import { ownKey } from "../../src/themes/block-styles.js";
import { makeBlockDraggable } from "./tool-drag.js";
import type { ImagePage } from "../../src/model/types.js";
import { S, h, onSynced } from "./state.js";
import { ICONS } from "./icons.js";

const ico = (d: string) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${d}</svg>`;
const HILLS = `<path d="M3.5 11.5l3-3.5 2 2 1.5-1.5 2.5 3"/>`;
export const ICON_PICTURE = ico(`<rect x="2" y="3" width="12" height="10" rx="1"/>${HILLS}`);
const sizeIcon = (w: number) => ico(`<path d="M1.5 2v12M14.5 2v12" opacity="0.4"/><rect x="${8 - w / 2}" y="${8 - w * 0.35}" width="${w}" height="${w * 0.7}" fill="currentColor" fill-opacity="0.15"/>`);
/** The text wraps: a picture against the margin line, or across it. */
const wrapIcon = (side: "left" | "right", out: boolean) => {
  const x = out ? 1 : 3.5;
  const d = `<path d="M3.5 1.5v13" opacity="0.4"/><rect x="${x}" y="3.5" width="5.5" height="6" fill="#4c9bff" fill-opacity="0.25" stroke="#4c9bff"/><path d="M${x + 7.5} 4h${15 - x - 7.5}M${x + 7.5} 6.5h${15 - x - 7.5}M${x + 7.5} 9h${15 - x - 7.5}M5.5 12h9.5"/>`;
  return ico(side === "left" ? d : `<g transform="matrix(-1 0 0 1 16 0)">${d}</g>`);
};
const ICON_REPLACE = ico(`<rect x="1.5" y="5" width="9" height="8" rx="1"/><path d="M3 11.5l2-2.5 1.5 1.5 1-1 1.5 2"/><path d="M8 2.5h4.5a1.5 1.5 0 0 1 1.5 1.5v4M12.3 6.5L14 8.2l1.5-1.7" stroke="#4c9bff"/>`);
/** Where a full-page image goes: a spread with the text as lines and the image shaded. */
const pageIcon = (where: ImagePage) => {
  const page = (x: number) => `<rect x="${x}" y="2.5" width="6.5" height="11" rx="0.6"/>`, image = (x: number) => `<rect x="${x}" y="2.5" width="6.5" height="11" rx="0.6" fill="#4c9bff" fill-opacity="0.35" stroke="#4c9bff"/>`;
  const lines = (x: number, n: number) => Array.from({ length: n }, (_, i) => `<path d="M${x + 1.5} ${4.7 + i * 2.2}h3.5" stroke-width="0.9"/>`).join("");
  return ico({
    next: page(1) + lines(1, 4) + image(8.5),
    left: image(1) + page(8.5),
    right: page(1) + image(8.5),
    end: page(1) + lines(1, 2) + image(8.5) + `<path d="M2.5 9.8h3.5" stroke-width="1.8"/>`,
    here: page(1) + lines(1, 1) + image(8.5),
  }[where]);
};
const PLACES: [ImagePage, string, string][] = [
  ["next", "Next page", "The text runs on to fill the page, the image takes the page after it, left or right, and the text goes on behind it."],
  ["left", "Next left-hand page", "The image waits for a left-hand page. Text fills the pages up to it, so none is left blank."],
  ["right", "Next right-hand page", "The image waits for a right-hand page. Text fills the pages up to it, so none is left blank."],
  ["end", "End of the chapter", "The image moves away from this place in the text: it prints after the chapter\u2019s last page of text."],
  ["here", "Exactly here, leaving a gap", "The text stops at the image, so the rest of the page before it stays empty."],
];
const ICON_BLEED = ico(`<rect x="3" y="1" width="10" height="14" fill="currentColor" fill-opacity="0.2"/><path d="M4.5 10.5l2.5-3 2 2 1-1 1.8 2"/>`);
const ICON_CAPTION = ico(`<rect x="3" y="2" width="10" height="7.5"/><path d="M4 12h8M6 14.2h4" stroke="#4c9bff"/>`);
const ICON_CREDIT = ico(`<rect x="3" y="2" width="10" height="7.5"/><path d="M8 12.6h5" stroke="#4c9bff"/>`);
const ICON_BIN = ico(`<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/>`);

/** Narrowest and widest a picture can be, as a share of the text width. */
const MIN = 10, MAX = 100;
const SIZES: [number, string, number][] = [[100, "Full width, to the margins", 13], [75, "Large", 9.5], [50, "Medium", 6.5], [33, "Small", 4]];
/** Beside text: the widest a picture can be, and where it starts. */
const MAX_WRAP = 60, START_WRAP = 33;
/** Print wants about 300 dots per inch; below this a picture starts to look soft. */
const LOW_DPI = 200;

/**
 * Dots per inch when the picture is printed at a share of the text width, at its original size
 * (null) or on a full page; 0 when it does not apply (a drawing, or not loaded yet).
 */
function dpiAt(img: HTMLImageElement | null, size: number | null | "page"): number {
  const st = S.book?.settings;
  if (!img?.naturalWidth || !st || /\.svg|image\/svg/.test(img.src)) return 0;
  const trim = TRIM_SIZES[st.trim], m = st.margins ?? trim.margins, w = img.naturalWidth, ht = img.naturalHeight;
  // A full page is filled edge to edge, so the shorter side decides.
  if (size === "page") return Math.round(Math.min(w / trim.widthIn, ht / trim.heightIn));
  const text = trim.widthIn - m.inside - m.outside;
  // As in print: an original is 96 dots to the inch until it meets the margins, and none is taller than 90% of the text.
  const wide = Math.min(size === null ? Math.min(w / 96, text) : (text * size) / 100, ((trim.heightIn - m.top - m.bottom) * 0.9 * w) / ht);
  return Math.round(w / wide);
}

/** Why a picture would look soft in print at a size, or nothing when it is sharp enough. */
function lowRes(img: HTMLImageElement | null, size: number | null | "page"): string | undefined {
  const dpi = dpiAt(img, size);
  return dpi && dpi < LOW_DPI ? `Low resolution: ${dpi} dpi at this size, so it may look soft in print. Print needs at least ${LOW_DPI} dpi, ideally 300. Choose a smaller size or a larger image file. Ebooks are not affected.` : undefined;
}

/** Pictures on screen look at their resolution again when the page size or margins change. */
const checks = new Set<() => void>();
/** The same for the page numbers on full-page images, after each new layout. */
const labels = new Set<() => void>();
export const showImagePages = () => labels.forEach((f) => f());
let listening = false;

/** How far a picture hangs outside the margin, as a share of the text width: half of it, or what the outside margin has room for. */
function hangShare(width: number): number {
  const st = S.book?.settings;
  if (!st) return 0;
  const trim = TRIM_SIZES[st.trim], m = st.margins ?? trim.margins;
  return Math.min(width / 2, (hangRoom(m, S.pages, false).outside / (trim.widthIn - m.inside - m.outside)) * 100);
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
    width: { default: null }, align: { default: null }, wrap: { default: null }, page: { default: null }, noCaption: { default: false }, own: { default: null },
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
      const label = h("span", { class: "fig-where", hidden: true });
      box.append(label);
      // Which page a full-page image prints on, from the latest layout.
      const where = () => {
        const a = node.attrs;
        label.hidden = !a.page;
        if (!a.page) return;
        const p = pos(), block = p === undefined ? -1 : editor.state.doc.resolve(p).index(0);
        const at = S.imagePages.find((i) => i.id === S.current && i.block === block);
        label.textContent = `Full page image${at ? ` \u00B7 prints on page ${at.page}` : ""}`;
        label.title = PLACES.find(([v]) => v === a.page)?.[2] ?? "";
      };
      labels.add(where);
      const sign = h("span", { class: "fig-warn", role: "img", hidden: true, html: ICONS.warning });
      box.append(sign);
      const check = (width: number | null) => {
        const a = node.attrs, why = lowRes(img, a.page ? "page" : a.wrap ? width ?? START_WRAP : width);
        sign.hidden = !why;
        sign.title = why ?? "";
        sign.setAttribute("aria-label", why ?? "");
      };
      const recheck = () => check(node.attrs.width);
      img?.addEventListener("load", recheck);
      checks.add(recheck);
      if (!listening) { listening = true; onSynced(() => checks.forEach((f) => f())); }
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
          const wrap = !!node.attrs.wrap, room = wrap ? dom.parentElement!.clientWidth : dom.clientWidth, w0 = box.offsetWidth, x0 = e.clientX;
          // A centred picture grows on both sides at once.
          const by = (corner.endsWith("e") ? 1 : -1) * (node.attrs.align ? 1 : 2);
          let width: number | null = null;
          const move = (ev: PointerEvent) => {
            if (width === null && Math.abs(ev.clientX - x0) < 3) return;
            width = Math.round(Math.max(MIN, Math.min(wrap ? MAX_WRAP : MAX, ((w0 + by * (ev.clientX - x0)) / room) * 100)));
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
        // Beside text, the caption keeps to the picture's width.
        const { wrap, align } = node.attrs, w = wrap ? width ?? START_WRAP : width;
        dom.style.width = wrap ? `${w}%` : "";
        dom.style.marginLeft = dom.style.marginRight = "";
        if (wrap === "out") dom.style[align === "left" ? "marginLeft" : "marginRight"] = `-${hangShare(w ?? START_WRAP)}%`;
        box.style.width = wrap ? "100%" : w ? `${w}%` : "";
        box.classList.toggle("sized", !!w);
        check(width);
      };
      const apply = (n: PMNode) => {
        node = n;
        const a = n.attrs;
        draw(a.page ? null : a.width);
        dom.classList.toggle("fig-page", !!a.page);
        dom.classList.toggle("fig-wrap", !!a.wrap && !a.page);
        dom.dataset.align = a.align ?? "center";
        if (a.own?.picture) { dom.dataset.own = ownKey("picture", a.own); showOwnCss("picture", a.own); } else delete dom.dataset.own;
        caption.hidden = !!a.noCaption;
        credit.hidden = a.credit === null;
        where();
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
        destroy: () => { checks.delete(recheck); labels.delete(where); },
      };
    };
  },
});

export function patchFigure(editor: Editor, pos: number, attrs: Record<string, unknown>) {
  const n = editor.state.doc.nodeAt(pos);
  if (n?.type.name !== "figure") return;
  const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...n.attrs, ...attrs });
  if (editor.state.selection instanceof NodeSelection && editor.state.selection.from === pos) tr.setSelection(NodeSelection.create(tr.doc, pos));
  editor.view.dispatch(tr);
}

/** How big a picture is and where it stands in the text. */
function sizeAndPlace(editor: Editor, pos: number): { size: Item; place: Item[] } | null {
  const set = (attrs: Record<string, unknown>) => patchFigure(editor, pos, attrs);
  const n = editor.state.doc.nodeAt(pos);
  if (n?.type.name !== "figure") return null;
  const a = n.attrs, img = (editor.view.nodeDOM(pos) as HTMLElement | null)?.querySelector("img") ?? null;
  const place = (align: "left" | "right", wrap: "in" | "out") => () => set({ align, wrap, page: null, width: a.width && a.width <= MAX_WRAP ? a.width : START_WRAP });
  const beside = !!a.wrap && !a.page;
  return {
    size: { label: "Size", lead: sizeIcon(8), warn: a.page ? undefined : lowRes(img, a.width ?? (a.wrap ? START_WRAP : null)), note: a.page ? "" : a.width ? `${a.width}%` : "Original", sub: () => [
      ...SIZES.map(([v, label, w]) => ({ label, note: `${v}%`, warn: lowRes(img, v), lead: sizeIcon(w), checked: a.width === v && !a.page, keepOpen: true,
        tip: beside && v > MAX_WRAP ? "Too wide for text beside it: turns text wrap off" : undefined,
        run: () => set({ width: v, page: null, ...(v > MAX_WRAP ? { wrap: null } : {}) }) })),
      { label: "", sep: true },
      { label: "Original", lead: ICON_PICTURE, warn: lowRes(img, null), checked: !a.width && !a.page, keepOpen: true, run: () => set({ width: null, page: null, wrap: null }) },
    ] },
    place: [
      ...([["left", "Align left"], ["center", "Centre"], ["right", "Align right"]] as const).map(([v, label]) => ({
        label, lead: alignIcon(v), checked: (a.align ?? "center") === v && !beside, disabled: !!a.page, keepOpen: true, run: () => set({ align: v === "center" ? null : v, wrap: null }) })),
      { label: "Text wrap", lead: wrapIcon("left", false), checked: beside, tip: "The text runs beside the picture; for small pictures", sub: () => [
        ...([["left", "in", "Left, at the margin"], ["right", "in", "Right, at the margin"], ["left", "out", "Left, half outside the margin"], ["right", "out", "Right, half outside the margin"]] as const).map(([align, wrap, label]) => ({
          label, lead: wrapIcon(align, wrap === "out"), checked: beside && a.align === align && a.wrap === wrap, keepOpen: true, run: place(align, wrap),
          tip: wrap === "out" ? "In print it stays clear of the trimmed edge and the binding, so less than half hangs out where the margin is narrow. Ebooks have no margin: it sits at the edge of the text." : undefined })),
        { label: "", sep: true },
        { label: "No text wrap", checked: !beside, keepOpen: true, run: () => set({ wrap: null }) },
      ] },
    ],
  };
}
/** The same, for the picture's customisations. */
export function figureStyleItems(editor: Editor, pos: number): Item[] {
  const s = sizeAndPlace(editor, pos);
  return s ? [s.size, ...s.place] : [];
}

/** A picture's right-click menu. */
export function figureMenu(editor: Editor, pos: number, at: { x: number; y: number }, replace?: (pos: number) => void, custom: () => Item[] = () => []) {
  const set = (attrs: Record<string, unknown>) => patchFigure(editor, pos, attrs);
  const dom = editor.view.nodeDOM(pos) as HTMLElement | null;
  const focusField = (cls: string) => setTimeout(() => dom?.querySelector<HTMLInputElement>(cls)?.focus(), 0);
  popupMenu((): Item[] => {
    const n = editor.state.doc.nodeAt(pos), s = sizeAndPlace(editor, pos);
    if (!n || !s) return [];
    const a = n.attrs, img = dom?.querySelector("img") ?? null;
    const top = editor.state.doc.resolve(pos).depth === 0;
    return [
      ...(replace ? [{ label: "Replace image\u2026", lead: ICON_REPLACE, tip: "Choose another file; size, position, caption and attribution stay", run: () => replace(pos) }, { label: "", sep: true }] : []),
      s.size,
      ...(top ? [{ label: a.page ? "Full page image" : "Convert to full page image", lead: ICON_BLEED, warn: lowRes(img, "page"), ...(a.page ? { checked: true } : {}),
        tip: a.page ? undefined : "In print the image fills a page of its own, out to the edges: the next page, unless you choose another. In ebooks it stays here.",
        run: a.page ? undefined : () => set({ page: "next" }), sub: () => [
          ...PLACES.map(([v, label, tip]) => ({ label, tip, lead: pageIcon(v), checked: a.page === v, keepOpen: true, run: () => set({ page: v }) })),
          ...(a.page ? [{ label: "", sep: true }, { label: "Convert to ordinary image", lead: ICON_PICTURE, run: () => set({ page: null }) }] : []),
        ] }] : []),
      { label: "", sep: true },
      ...s.place,
      { label: "", sep: true },
      { label: "Caption", lead: ICON_CAPTION, note: a.page ? "ebook only" : "", checked: !a.noCaption, run: () => { set({ noCaption: !a.noCaption }); if (a.noCaption) focusField(".fig-caption"); } },
      { label: "Attribution", lead: ICON_CREDIT, note: a.page ? "ebook only" : "", checked: a.credit !== null, run: () => { set({ credit: a.credit === null ? "" : null }); if (a.credit === null) focusField(".fig-credit"); } },
      { label: "", sep: true },
      ...custom(),
      { label: "Delete", lead: ICON_BIN, note: "Del", run: () => editor.chain().focus().deleteRange({ from: pos, to: pos + n.nodeSize }).run() },
    ];
  }, at);
}
