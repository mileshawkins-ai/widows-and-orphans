/**
 * The template library of the special sections (title page, dedication, contents...): above
 * the page a row of small pages, one for each layout, ending with Custom; below the page the
 * choices a layout is made of. Changing one of them by hand makes the section Custom.
 */
import { fieldsOf, layoutId, layoutsOf, lookOf } from "../../src/model/looks.js";
import type { Section, SectionLook } from "../../src/model/types.js";
import type { LookThumbs } from "../../src/render/look-thumbs.js";
import { alignIcon, type Align } from "./style-menu.js";
import { folioOf } from "./toc-editor.js";
import { $, S, changed, h, onSynced, unwrap, wao } from "./state.js";

/** A blank page (an untitled section without text) has nothing to lay out. */
const isBlank = (s: Section) => s.kind === "uncategorized" && !s.title && s.blocks.every((b) => b.type === "page-break");
export const hasLooks = (s: Section) => layoutsOf(s.kind).length > 0 && !isBlank(s);
const open = () => S.book?.sections.find((x) => x.id === S.current && hasLooks(x));

const PAPER = 92; // width of a small page, in pixels

export function initSectionLook() {
  // The small pages follow the text, once the book has been handed to the layout side.
  onSynced(() => { if (open()) void drawThumbs(); });
}

// ------------------------------------------------------------------ above the page

const chevron = (d: string) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

export function lookGallery(s: Section): HTMLElement {
  const names = [...layoutsOf(s.kind), { id: "custom", name: "Custom", description: "Your own arrangement. Set it with the options below the page." }];
  const row = h("div", { class: "lk-row", role: "listbox", "aria-label": "Templates" }, ...names.map((l) => {
    const b = h("button", { class: "lk-thumb", type: "button", role: "option", "data-layout": l.id, title: l.description },
      h("span", { class: "lk-paper", "aria-hidden": "true" }), h("span", { class: "lk-name" }, l.name));
    b.addEventListener("click", () => choose(l.id));
    return b;
  }));
  const arrow = (dir: -1 | 1) => {
    const b = h("button", { class: `lk-arrow ${dir < 0 ? "prev" : "next"}`, type: "button", title: dir < 0 ? "Earlier templates" : "More templates", "aria-label": dir < 0 ? "Earlier templates" : "More templates", html: chevron(dir < 0 ? "M10 3 5 8l5 5" : "M6 3l5 5-5 5") });
    b.addEventListener("click", () => row.scrollBy({ left: dir * row.clientWidth * 0.8, behavior: "smooth" }));
    return b;
  };
  const prev = arrow(-1), next = arrow(1);
  const gallery = h("div", { class: "lk-gallery" }, prev, row, next);
  // Arrows only when the row is wider than the editor; each is greyed at its end.
  const fit = () => {
    gallery.classList.toggle("fits", gallery.clientWidth >= names.length * (PAPER + 14) - 14);
    prev.disabled = row.scrollLeft < 2;
    next.disabled = row.scrollLeft > row.scrollWidth - row.clientWidth - 2;
  };
  row.addEventListener("scroll", fit, { passive: true });
  new ResizeObserver(fit).observe(gallery);
  return gallery;
}

let drawn = "";
/** Fill the small pages with the section's text in each layout. */
export async function drawThumbs() {
  const id = S.current;
  const res = await wao.lookThumbs(id).catch(() => null);
  if (!res || S.current !== id) return;
  const t = unwrap(res) as LookThumbs;
  const papers = [...document.querySelectorAll<HTMLElement>("#ed-above .lk-thumb")];
  if (!papers.length) return;
  const key = id + JSON.stringify(t);
  const fresh = papers.some((p) => !p.querySelector(".lk-paper")!.firstChild);
  if (key === drawn && !fresh) return;
  drawn = key;
  const k = PAPER / t.page.width;
  for (const b of papers) {
    const it = t.items.find((x) => x.id === b.dataset.layout);
    const paper = b.querySelector<HTMLElement>(".lk-paper")!;
    paper.style.height = `${Math.round(t.page.height * k)}px`;
    const host = h("span", { class: "lk-host", style: `width:${t.page.width}px;height:${t.page.height}px;transform:scale(${k});` +
      `--pagedjs-pagebox-height:${t.page.height}px;--pagedjs-margin-top:${t.page.top}px;--pagedjs-margin-bottom:${t.page.bottom}px` });
    const root = host.attachShadow({ mode: "open" });
    const p = t.page;
    root.innerHTML = `<style>${t.css}
.wao-page { position: absolute; left: ${p.left}px; top: ${p.top}px; width: ${p.width - p.left - p.right}px; height: ${p.height - p.top - p.bottom}px; margin: 0; overflow: hidden; }</style><div class="wao-page">${it?.html ?? ""}</div>`;
    // Pictures and page numbers, which only the window knows.
    for (const img of root.querySelectorAll("img")) {
      const a = Object.values(S.book!.assets).find((x) => img.getAttribute("src") === `images/${x.fileName}`);
      if (a) img.src = a.url; else img.remove();
    }
    for (const a of root.querySelectorAll<HTMLElement>("ol.lb-toc a")) a.dataset.waoPage = folioOf(a.getAttribute("href")!.slice(1));
    paper.replaceChildren(host);
  }
}

function choose(id: string) {
  const s = open();
  if (!s) return;
  // The first time, Custom starts from the look the section has now.
  if (id === "custom") s.look ??= { ...lookOf(s) };
  s.layout = id === "classic" ? undefined : id;
  s.vAlign = undefined;
  changed();
  syncLook();
  if (id === "custom") {
    const el = document.querySelector<HTMLElement>("#ed-below .lk-options");
    el?.scrollIntoView({ block: "nearest", behavior: "smooth" });
    el?.classList.remove("lk-point"); void el?.offsetWidth; el?.classList.add("lk-point");
  }
}

// ------------------------------------------------------------------ below the page

const svg = (d: string) => `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true">${d}</svg>`;
const PAGE = `<rect x="2" y="1" width="12" height="14" rx="1" opacity="0.45"/>`;
const at = (y: number) => svg(`${PAGE}<path d="M5 ${y}h6M5 ${y + 2}h6M5 ${y + 4}h4" stroke="#4c9bff"/>`);
const ICON: Partial<Record<keyof SectionLook, Record<string, string>>> = {
  place: { top: at(3.5), upper: at(5), middle: at(6), bottom: at(8.5) },
  align: Object.fromEntries(["left", "center", "right", "justify"].map((a) => [a, alignIcon(a as Align)])),
  head: Object.fromEntries(["left", "center", "right"].map((a) => [a, svg(`<path d="M${a === "left" ? 2 : a === "center" ? 5 : 8} 3.5h6" stroke="#4c9bff" stroke-width="1.8"/><path d="M2 7.5h12M2 10h12M2 12.5h8" opacity="0.5"/>`)])),
  width: { full: svg(`<path d="M2 4h12M2 7h12M2 10h12M2 13h8"/>`), narrow: svg(`<path d="M4.5 4h7M4.5 7h7M4.5 10h7M4.5 13h4"/><path d="M1.5 3v11M14.5 3v11" stroke="#4c9bff"/>`) },
  rules: { none: svg(`<path d="M4 6.5h8M4 9.5h8"/>`), lines: svg(`<path d="M4 6.5h8M4 9.5h8" opacity="0.6"/><path d="M2 3h12M2 13h12" stroke="#4c9bff"/>`), frame: svg(`<path d="M5 6.5h6M5 9.5h6" opacity="0.6"/><rect x="2" y="2.5" width="12" height="11" stroke="#4c9bff"/>`) },
};

export function lookOptions(s: Section): HTMLElement {
  return h("div", { class: "lk-options" }, h("div", { class: "cb-head" }, h("span", { class: "cr-label" }, "Options")),
    h("div", { class: "lk-fields" }, ...fieldsOf(s.kind).map(({ field, label, values }) =>
      h("div", { class: "cr-row", "data-field": field }, h("span", { class: "cr-label" }, label),
        ...values.map(([v, name]) => {
          const icon = ICON[field]?.[v];
          const b = h("button", { class: "chip v-chip" + (icon ? " icon-chip" : ""), type: "button", "data-value": v, title: name, "aria-label": `${label}: ${name}`, html: icon ?? "" });
          if (!icon) b.textContent = name;
          b.addEventListener("click", () => set(field, v));
          return b;
        })))));
}

/** A choice made by hand: the section keeps everything else as it is and becomes Custom. */
function set(field: keyof SectionLook, value: string) {
  const s = open();
  if (!s || lookOf(s)[field] === value) return;
  s.look = { ...lookOf(s), [field]: value } as SectionLook;
  s.layout = "custom";
  s.vAlign = undefined;
  changed();
  syncLook();
}

/** Show the section's present look: in the gallery, in the choices and on the editor's page. */
export function syncLook() {
  const s = open();
  const ed = $("editor");
  for (const c of [...ed.classList]) if (c.startsWith("ek-")) ed.classList.remove(c);
  if (!s) return;
  const now = layoutId(s), look = lookOf(s);
  for (const [f, v] of Object.entries(look)) ed.classList.add(`ek-${f}-${v}`);
  for (const b of document.querySelectorAll<HTMLElement>("#ed-above .lk-thumb")) {
    const on = b.dataset.layout === now;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", String(on));
  }
  for (const b of document.querySelectorAll<HTMLElement>("#ed-below .lk-fields .v-chip")) {
    const on = look[b.parentElement!.dataset.field as keyof SectionLook] === b.dataset.value;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
  }
}

/** Bring the chosen small page into view, without moving the editor. */
export function revealChosen() {
  const row = document.querySelector<HTMLElement>("#ed-above .lk-row"), on = row?.querySelector<HTMLElement>(".lk-thumb.on");
  if (row && on) row.scrollLeft = on.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
}
