/**
 * The template library of the special sections (title page, dedication, contents...): above
 * the page a row of small pages, one for each layout, then the author's own; and the choices a
 * layout is made of. A choice changed by hand is kept at once as a style of the project's own, which
 * can be put in the style library for other books.
 */
import { fieldsOf, layoutId, layoutsOf, lookOf } from "../../src/model/looks.js";
import type { Section, SectionKind, SectionLook } from "../../src/model/types.js";
import { newId, type HeadingComponent } from "../../src/themes/templates.js";
import { changeLook } from "../../src/themes/type-spec.js";
import { favouriteMark, favouritesFirst } from "./favourites.js";
import { ICONS } from "./icons.js";
import { settingIcon } from "./setting-icons.js";
import { customOf, nextName, styleName } from "./style-names.js";
import { keepInProject, moveToLibrary, ownComponents, ownLooks, ownProject, project } from "./project-styles.js";
import { currentSpec, LIBRARY_ICON, saveLibrary, templateHeading } from "./styles-tab.js";
import type { LookThumbs, SavedLook } from "../../src/render/look-thumbs.js";
import { alignIcon, popupMenu, type Align } from "./style-menu.js";
import { folioOf } from "./toc-editor.js";
import { $, KIND_NAMES, S, changed, emit, h, onSynced, toast, unwrap, wao } from "./state.js";

/** A blank page (an untitled section without text) has nothing to lay out. */
const isBlank = (s: Section) => s.kind === "uncategorized" && !s.title && s.blocks.every((b) => b.type === "page-break");
export const hasLooks = (s: Section) => s.kind === "chapter" || (layoutsOf(s.kind).length > 0 && !isBlank(s));
const open = () => S.book?.sections.find((x) => x.id === S.current && hasLooks(x));

const PAPER = 92; // width of a small page, in pixels

export function initSectionLook() {
  // The small pages follow the text, once the book has been handed to the layout side.
  onSynced(() => { if (open()) void drawThumbs(); });
}

// ------------------------------------------------------------------ above the page

const chevron = (d: string) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

export function lookGallery(s: Section): HTMLElement {
  const type = favouritesOf(s), names = choices(s);
  const row = h("div", { class: "lk-row", role: "listbox", "aria-label": "Templates" }, ...names.map((l) => {
    const b = h("button", { class: `lk-thumb${l.own ? " own" : ""}`, type: "button", role: "option", "data-layout": l.id, title: l.description },
      h("span", { class: "lk-paper", "aria-hidden": "true" }), h("span", { class: "lk-name" }, ...styleName(l.name, !!l.own)));
    b.addEventListener("click", () => choose(l.id));
    if (l.own) b.addEventListener("contextmenu", (e) => { e.preventDefault(); ownMenu(l.id, { x: e.clientX, y: e.clientY }); });
    // Only what can be found again gets a mark: not the book's own style, nor a look without a name.
    return h("div", { class: "lk-cell", role: "presentation" }, b, ["book", "own", "custom"].includes(l.id) ? null : favouriteMark(type, l, () => emit("look")));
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
  const id = S.current, s = open();
  if (!s || !document.querySelector("#ed-above .lk-thumb")) return;
  const own: SavedLook[] = s.kind === "chapter" ? [...headings(), ...(s.ownHeading ? [s.ownHeading] : [])].map((c) => ({ id: c.id, heading: c })) : [...saved(s.kind).map((x) => ({ id: x.id, look: x.value as SectionLook })), ...(s.look ? [{ id: "custom", look: s.look }] : [])];
  const res = await wao.lookThumbs(id, own).catch(() => null);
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

/** Take a template or a saved style. */
function choose(id: string) {
  const s = open();
  if (!s) return;
  if (s.kind === "chapter") {
    const c = headings().find((x) => x.id === id);
    s.ownHeading = c ? structuredClone(c) : undefined;
    emit("outline");
  } else {
    const mine = saved(s.kind).find((x) => x.id === id);
    if (mine) s.look = structuredClone(mine.value) as SectionLook;
    s.lookId = mine ? mine.id : undefined;
    s.layout = mine || id === "custom" ? "custom" : id;
    s.vAlign = undefined;
  }
  changed();
  syncLook();
}

// ------------------------------------------------------------------ saved styles

/** A section's saved styles are kept by its kind, in the project or in the style library. */
const typeOf = (kind: SectionKind) => `section:${kind}`;
const saved = (kind: SectionKind) => ownLooks(typeOf(kind));
const inProject = (id: string) => !!project().looks?.some((x) => x.id === id) || project().components.some((x) => x.id === id);
const headings = () => [...S.options.builtInComponents, ...ownComponents().reverse()].filter((c): c is HeadingComponent => c.kind === "heading");

interface Choice { id: string; name: string; description: string; own?: boolean }
/** Which favourites a section's gallery has: chapter headings are the same ones as in the Styles tab. */
const favouritesOf = (s: Section) => (s.kind === "chapter" ? "heading" : typeOf(s.kind));
/** Everything the gallery offers: the favourites, the ready-made templates, then the author's own. */
function choices(s: Section): Choice[] {
  const own = (id: string) => (inProject(id) ? "This project's own style. Right-click to put it in your style library, rename or delete it." : "From your style library, for every book. Right-click to rename or delete it.");
  if (s.kind === "chapter") {
    const list: Choice[] = [{ id: "book", name: "Book style", description: "As the book's template sets its chapter headings" }, ...favouritesFirst("heading", headings()).map((c) => ({ id: c.id, name: c.name, description: c.builtIn ? `Heading: ${c.name}` : own(c.id), own: !c.builtIn }))];
    if (s.ownHeading && !list.some((c) => c.id === s.ownHeading!.id)) list.push({ id: s.ownHeading.id, name: s.ownHeading.id === "own" ? "This chapter" : s.ownHeading.name, description: "The look this chapter has now", own: true });
    return list;
  }
  const list: Choice[] = favouritesFirst(favouritesOf(s), [...layoutsOf(s.kind), ...saved(s.kind).map((x) => ({ id: x.id, name: x.name, description: own(x.id), own: true }))]);
  // From a file made elsewhere, or before styles were saved by themselves.
  if (s.layout === "custom" && !saved(s.kind).some((x) => x.id === s.lookId)) list.push({ id: "custom", name: "This section", description: "The look this section has now", own: true });
  return list;
}
const chosenId = (s: Section) => (s.kind === "chapter" ? s.ownHeading?.id ?? "book" : s.layout === "custom" ? (saved(s.kind).some((x) => x.id === s.lookId) ? s.lookId! : "custom") : layoutId(s));
/** The style a section has now, by name, for the bar above the page. */
export function lookName(s: Section): { name: string; own: boolean } {
  const c = choices(s).find((x) => x.id === chosenId(s));
  return { name: c?.name ?? "", own: !!c?.own };
}

function ownMenu(id: string, at: { x: number; y: number }) {
  const s = open();
  const entry = (s && saved(s.kind).find((x) => x.id === id)) ?? ownComponents().find((x) => x.id === id), here = inProject(id);
  if (!s || !entry) return;
  popupMenu(() => [
    ...(here ? [{ label: "Save to style library", lead: LIBRARY_ICON, tip: "Offer it in every book", run: () => toLibrary(id) }] : []),
    { label: "Rename", lead: RENAME, run: () => {
      const label = document.querySelector<HTMLElement>(`#ed-above .lk-thumb[data-layout="${CSS.escape(id)}"] .lk-name`);
      if (!label) return;
      const input = h("input", { class: "name-edit lk-rename", value: entry.name, "aria-label": "Name of the style" }) as HTMLInputElement;
      const end = (keep: boolean) => { if (keep && input.value.trim()) { entry.name = input.value.trim(); if (s.ownHeading?.id === id) s.ownHeading.name = entry.name; if (!here) saveLibrary(); changed(); } emit("look"); };
      input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter") input.blur(); if (e.key === "Escape") { input.value = ""; input.blur(); } });
      input.addEventListener("blur", () => end(true));
      input.addEventListener("click", (e) => e.stopPropagation());
      label.replaceWith(input);
      setTimeout(() => { input.focus(); input.select(); });
    } },
    { label: "Delete", lead: ICONS.trash, tip: "Sections that have this style keep their look", run: () => {
      if (here) {
        if (project().templates.some((t) => t.heading === id)) { toast("This project's template uses this heading. Choose another there first."); return; }
        const own = ownProject();
        own.looks = own.looks?.filter((x) => x.id !== id);
        own.components = own.components.filter((x) => x.id !== id);
        emit("look");
        changed();
        return;
      }
      if (S.library.templates.some((t) => t.heading === id)) { toast("One of your templates uses this heading. Choose another there first."); return; }
      S.library.looks = S.library.looks?.filter((x) => x.id !== id);
      const gone = S.library.components.find((x) => x.id === id);
      if (gone) keepInProject(gone);
      S.library.components = S.library.components.filter((x) => x.id !== id);
      saveLibrary();
      emit("look");
    } },
  ], at);
}
function toLibrary(id: string) {
  moveToLibrary(id);
  saveLibrary();
  emit("look");
  changed();
  toast("Saved to your style library. Every book can use it now.");
}
const RENAME = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M3 13l.7-2.8L10.9 3l2.1 2.1-7.2 7.2Z"/><path d="M9.6 4.3l2.1 2.1"/></svg>`;

/** True while a saved style belongs to this section alone, so that a further change can go into it. */
const alone = (s: Section, id: string) => !S.book!.sections.some((x) => x !== s && (x.lookId === id || x.ownHeading?.id === id)) && currentSpec().heading !== id;

/**
 * A setting changed by hand is kept at once as a style of the project's own: "Title page 1", or
 * "Ruled (* Custom)" when it began as a template. Further changes go into the same style, unless
 * another section has it too or it is in the library, which only changes when told to.
 */
function keep(s: Section, look: SectionLook) {
  const list = (ownProject().looks ??= []), mine = s.layout === "custom" ? saved(s.kind).find((x) => x.id === s.lookId) : undefined;
  if (mine && inProject(mine.id) && alone(s, mine.id)) mine.value = { ...look };
  else {
    const taken = saved(s.kind).map((x) => x.name), from = mine ? mine.name : s.layout && s.layout !== "custom" ? layoutsOf(s.kind).find((l) => l.id === s.layout)?.name : undefined;
    const name = from && (!mine || / \(\* Custom/.test(from)) ? customOf(from, taken) : nextName(KIND_NAMES[s.kind], taken);
    s.lookId = newId("sl");
    list.push({ id: s.lookId, type: typeOf(s.kind), name, value: { ...look } });
    emit("look");
  }
  s.look = look;
  s.layout = "custom";
  s.vAlign = undefined;
}
/** The same for a chapter's heading. */
export function setHeading(s: Section, key: keyof HeadingComponent, value: unknown) {
  const now = s.ownHeading ?? templateHeading(), mine = project().components.find((c): c is HeadingComponent => c.id === s.ownHeading?.id && c.kind === "heading");
  const look = { ...changeLook(now, key, value), builtIn: false };
  if (mine && alone(s, mine.id)) { Object.assign(mine, look); s.ownHeading = structuredClone(mine); }
  else {
    const taken = ownComponents().filter((c) => c.kind === "heading").map((c) => c.name);
    const name = s.ownHeading && s.ownHeading.id !== "own" && (s.ownHeading.builtIn || / \(\* Custom/.test(now.name)) ? customOf(now.name, taken) : nextName("Chapter heading", taken);
    const c: HeadingComponent = { ...structuredClone(look), id: newId("hd"), name };
    ownProject().components.unshift(c);
    s.ownHeading = structuredClone(c);
    emit("look");
  }
  emit("outline");
  changed();
  syncLook();
}

// ------------------------------------------------------------------ the choices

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

const chip = (label: string, name: string, v: string | number, icon: string | undefined, run: () => void) => {
  const b = h("button", { class: "chip v-chip" + (icon ? " icon-chip" : ""), type: "button", "data-value": String(v), title: name, "aria-label": `${label}: ${name}`, html: icon ?? "" });
  if (!icon) b.textContent = name;
  b.addEventListener("click", run);
  return b;
};
const fieldRow = (field: string, icon: string, label: string, chips: HTMLElement[]) =>
  h("div", { class: "cr-row", "data-field": field }, h("span", { class: "lk-ico", html: settingIcon(field, icon || undefined) }), h("span", { class: "cr-label" }, label), h("span", { class: "cr-chips" }, ...chips));

/** What a special page’s template is made of, under the templates. A chapter’s look is edited in the Styles tab. */
export function lookOptions(s: Section): HTMLElement {
  const rows = fieldsOf(s.kind).map(({ field, label, values }) => fieldRow(field, FIELD_ICON[field] ?? "", label, values.map(([v, name]) => chip(label, name, v, ICON[field]?.[v], () => set(field, v)))));
  const save = h("button", { class: "small lk-save", id: "lk-save", type: "button", title: "Offer this style in every book", html: LIBRARY_ICON });
  save.append(" Save to style library");
  save.addEventListener("click", () => toLibrary(chosenId(open()!)));
  return h("div", { class: "lk-options" }, h("div", { class: "lk-fields" }, ...rows), save);
}
/** An icon for each setting, for those the menus have none for. */
const FIELD_ICON: Partial<Record<keyof SectionLook, string>> = {
  place: at(6), head: svg(`<path d="M5 3.5h6" stroke="#4c9bff" stroke-width="1.8"/><path d="M2 7.5h12M2 10h12M2 12.5h8" opacity="0.5"/>`), align: alignIcon("center"),
  width: svg(`<path d="M4.5 4h7M4.5 7h7M4.5 10h7M4.5 13h4"/><path d="M1.5 3v11M14.5 3v11" stroke="#4c9bff"/>`),
  size: svg(`<path d="M1.5 12.5 4 6l2.5 6.5M2.4 10.4h3.2"/><path d="M7.5 12.5 11 3l3.5 9.5M8.7 9.4h4.6" stroke="#4c9bff"/>`),
  letter: svg(`<path d="M5 13 11 13M6 3h6M10 3 7 13" stroke="#4c9bff"/>`), lead: svg(`<path d="M2 3.5h12" stroke="#4c9bff" stroke-width="1.8"/><path d="M2 7h12M2 10h12M2 13h7" opacity="0.5"/>`),
  leaders: svg(`<path d="M1.5 9h3M12.5 9h2"/><path d="M6 9h.01M8.3 9h.01M10.6 9h.01" stroke="#4c9bff" stroke-width="1.8"/>`), rules: svg(`<path d="M4 6.5h8M4 9.5h8" opacity="0.6"/><path d="M2 3h12M2 13h12" stroke="#4c9bff"/>`),
  ornament: ICONS.scene,
};

/** A choice made by hand: the section keeps everything else as it is, and its look is saved as a style of its own. */
function set(field: keyof SectionLook, value: string) {
  const s = open();
  if (!s || lookOf(s)[field] === value) return;
  keep(s, { ...lookOf(s), [field]: value } as SectionLook);
  changed();
  syncLook();
}

/** Show the section's present look: in the gallery, in the choices, in the bar and on the editor's page. */
export function syncLook() {
  const s = open();
  const ed = $("editor");
  for (const c of [...ed.classList]) if (c.startsWith("ek-")) ed.classList.remove(c);
  if (!s) return;
  const now = chosenId(s), look: Record<string, unknown> = s.kind === "chapter" ? { ...(s.ownHeading ?? templateHeading()) } : { ...lookOf(s) };
  if (s.kind !== "chapter") for (const [f, v] of Object.entries(look)) ed.classList.add(`ek-${f}-${v}`);
  for (const b of document.querySelectorAll<HTMLElement>("#ed-above .lk-thumb")) {
    const on = b.dataset.layout === now;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", String(on));
  }
  for (const b of document.querySelectorAll<HTMLElement>("#ed-above .lk-fields .v-chip")) {
    const on = String(look[b.closest<HTMLElement>("[data-field]")!.dataset.field!]) === b.dataset.value;
    b.classList.toggle("on", on);
    b.setAttribute("aria-pressed", String(on));
  }
  const { name, own } = lookName(s), save = document.getElementById("lk-save");
  if (save) save.hidden = !inProject(now);
  document.getElementById("sb-look")?.replaceChildren(...styleName(name, own));
}

/** Bring the chosen small page into view, without moving the editor. */
export function revealChosen() {
  const row = document.querySelector<HTMLElement>("#ed-above .lk-row"), on = row?.querySelector<HTMLElement>(".lk-thumb.on");
  if (row && on) row.scrollLeft = on.parentElement!.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
}
