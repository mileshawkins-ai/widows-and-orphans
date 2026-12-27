/**
 * The bar above the page of the open section. What kind of section it is (its icon changes
 * that), its templates, a plus for what can be added, and the asterisk for the options of this
 * section alone. The templates and the options open below, one at a time.
 */
import { chapterIcon, iconNamed } from "../../src/model/chapter-icons.js";
import { headingShown, partHidden, isAutomatic, NAMELESS, showsSubtitle } from "../../src/model/change-kind.js";
import { isNumbered } from "../../src/model/outline.js";
import { addField, BOOK_FIELD_NAMES, fieldOf, fieldsFor } from "../../src/model/title-blocks.js";
import type { BookField, HeadPart, Section } from "../../src/model/types.js";
import { EYE, EYE_CLOSED } from "../../src/render/eye-icons.js";
import { copyrightBar, copyrightBuilder } from "./copyright-page.js";
import { setDetail } from "./details.js";
import { flushEditor, goToField } from "./editor.js";
import { openIconLibrary } from "./icon-picker.js";
import { ICONS } from "./icons.js";
import { STAR } from "./linked.js";
import { kindIcon } from "./page-icons.js";
import { drawThumbs, hasLooks, lookGallery, lookOptions, revealChosen, syncLook } from "./section-look.js";
import { cycleState, EDITIONS, kindItems, numberOf, setEdition, tocItem } from "./section-menu.js";
import { popupMenu, type Item } from "./style-menu.js";
import { openStyles } from "./styles-tab.js";
import { showTocOptions } from "./toc-editor.js";
import { $, KIND_NAMES, S, changed, emit, esc, h, info, on, sectionName, toast, unwrap, wao } from "./state.js";

const COUNTED = ["chapter", "part", "volume"];
const TEMPLATES = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M1.5 4v8M14.5 4v8" opacity="0.6"/><rect x="4" y="2" width="8" height="12" rx="0.8" stroke="#4c9bff"/><path d="M6 5h4M6.8 7.2h2.4" stroke="#4c9bff"/></svg>`;
const DOWN = `<svg viewBox="0 0 10 10" width="9" height="9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3.5 5 6.8l3-3.3"/></svg>`;

const open = () => S.book?.sections.find((x) => x.id === S.current);
type Panel = "templates" | "custom" | "";
let panel: Panel = "", shown = "";
/** A line added to the open section that has nothing in it yet: a subtitle, an author or an icon. */
type Extra = "subtitle" | "author" | "icon";
let adding: Extra | "" = "";

/** What kind of section follows, and only that: "Chapter", "Title". Its number stands in the sidebar and under the asterisk. */
export const kindLabel = (s: Section) => (KIND_NAMES[s.kind] ?? "Section").replace(/ page$/, "");
/** The label above a page. Its icon opens the menu that changes what the section is. */
export function kindButton(s: Section): HTMLElement {
  const icon = kindIcon(s.kind).replace('fill="#fff"', 'fill="none"');
  const words = h("span", { class: "sb-type-name" }, kindLabel(s));
  if (isAutomatic(s.kind)) return h("div", { class: "sb-type", title: "Made from the rest of the book, so it can\u2019t become another type" }, h("span", { class: "sb-kind-ico", "aria-hidden": "true", html: icon }), words);
  const b = h("button", { class: "sb-kind-ico", type: "button", "aria-haspopup": "menu", title: "Convert section to\u2026", "aria-label": `Convert section to\u2026 (now: ${kindLabel(s)})`, html: icon });
  b.addEventListener("mousedown", (e) => e.stopPropagation());
  b.addEventListener("click", (e) => { e.stopPropagation(); const r = b.getBoundingClientRect(); popupMenu(() => kindItems(s.id), { x: r.left, y: r.bottom + 4 }); });
  return h("div", { class: "sb-type" }, b, words);
}

/** Whether a section shows its line for a subtitle, an author or an icon. */
export const extraShown = (s: Section, x: Extra) => showsSubtitle(s.kind) && (!!s[x] || (adding === x && s.id === S.current));
/** The icon over a section's heading, for the editor. */
export const iconOf = (s: Section) => (showsSubtitle(s.kind) ? chapterIcon(s, (id) => S.book!.assets[id]?.url) : "");

/** An empty field on the page was left. */
export function stopAdding() { if (adding) { adding = ""; emit("outline"); } }

export function initSectionBar() {
  on("outline", refresh);
  on("look", () => { if (panel === "templates") drawPanel(); syncLook(); });
  on("section-settings", (id) => { if (id === S.current) openPanel("custom"); });
}

/** The bar for the section that was just opened. */
export function showSectionBar(s: Section) {
  if (shown !== s.id) { panel = ""; adding = ""; }
  shown = s.id;
  if (panel === "templates" && !hasLooks(s)) panel = "";
  const el = $("ed-above");
  el.hidden = false;
  el.replaceChildren(h("div", { class: "sb-rows" }), h("div", { class: "sb-panel", hidden: true }));
  drawRows();
  drawPanel();
}

/** After a change elsewhere: the rows again, unless the author is typing in one of them. */
function refresh() {
  const s = open(), rows = document.querySelector<HTMLElement>("#ed-above .sb-rows");
  if (!s || !rows || shown !== s.id) return;
  drawRows();
  const names = document.querySelector<HTMLElement>("#ed-above .sb-names");
  if (names && !(names.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement)) names.replaceChildren(...settingRows(s));
}

function tool(id: string, icon: string, title: string, run: () => void, on?: boolean): HTMLElement {
  const b = h("button", { class: "sb-tool" + (on ? " on" : ""), type: "button", id, title, "aria-label": title, "aria-pressed": on === undefined ? null : String(on), html: icon });
  b.addEventListener("click", run);
  return b;
}

function drawRows() {
  const s = open(), rows = document.querySelector<HTMLElement>("#ed-above .sb-rows");
  if (!s || !rows) return;
  const templates = hasLooks(s) ? h("button", { class: "sb-templates", type: "button", id: "sb-templates", title: "Templates", "aria-label": "Templates", "aria-expanded": String(panel === "templates") },
    h("span", { "aria-hidden": "true", html: TEMPLATES }), h("span", { class: "sb-look", id: "sb-look" }), h("span", { class: "sb-down", "aria-hidden": "true", html: DOWN })) : h("span");
  templates.addEventListener("click", () => openPanel(panel === "templates" ? "" : "templates"));
  const custom = tool("sb-custom", STAR, "Options for this section", () => openPanel(panel === "custom" ? "" : "custom"), panel === "custom");
  const plus = addItems(s).length ? tool("sb-add", ICONS.plus, "Add to this section", () => { const r = plus!.getBoundingClientRect(); popupMenu(() => addItems(s), { x: r.left, y: r.bottom + 4 }); }) : null;
  rows.replaceChildren(h("div", { class: "sb-row sb-first" }, kindButton(s), templates, h("span", { class: "sb-end" }, plus, custom)));
  syncLook();
}

interface Pick { value: string; label: string; on: boolean; tip?: string; icon?: string; off?: boolean; run: () => void }
/** One line of the options: an icon, what it is about, and the choices or the field. */
function line(id: string, icon: string, label: string, ...rest: (HTMLElement | null)[]): HTMLElement {
  return h("div", { class: "cr-row", "data-option": id }, h("span", { class: "lk-ico", html: icon }), h("span", { class: "cr-label" }, label), ...rest);
}
const picks = (label: string, list: Pick[]) => h("span", { class: "cr-chips" }, ...list.map((p) => {
  const b = h("button", { class: `chip v-chip${p.icon ? " icon-chip" : ""}${p.on ? " on" : ""}`, type: "button", "data-value": p.value, "aria-pressed": String(p.on), "aria-label": `${label}: ${p.label}`, title: p.tip ?? p.label, disabled: !!p.off, html: p.icon ?? "" });
  if (!p.icon) b.textContent = p.label;
  b.addEventListener("click", () => { if (!p.on) p.run(); });
  return b;
}));
/** The cross at the end of a line that was added. */
function remove(s: Section, x: Extra, name: string): HTMLElement {
  return tool(`sb-no-${x}`, CROSS, `Remove the ${name}`, () => { adding = ""; s[x] = undefined; s.hide = s.hide?.filter((y) => y !== x); emit("outline"); changed(); });
}

/** Draft on or off; off, the section is as it was before, with or without its number. */
function draftChip(s: Section, on: boolean): HTMLElement {
  const b = h("button", { class: `chip v-chip${on ? " on" : ""}`, type: "button", id: "sb-draft", "aria-pressed": String(on), title: on ? "Click to put it back in the book" : "Keep it here, but leave it out of the book and its numbering" }, "Draft");
  b.addEventListener("click", () => cycleState(s.id, on ? "shown" : "hidden"));
  return b;
}

/** The options of this section alone. How sections of its kind look is in the Styles tab. */
function settingRows(s: Section): HTMLElement[] {
  const name = KIND_NAMES[s.kind], kind = name.toLowerCase(), rows: HTMLElement[] = [];
  const save = () => { emit("outline"); changed(); };
  const hidden = s.edition === "draft", toc = tocItem(s);
  // The first eye shows the heading as a whole. Where a heading has several parts, each has an eye of its own under it.
  const eye = (id: string, on: boolean, tip: string, flip: () => void, off = false) => {
    const b = tool(id, on ? EYE : EYE_CLOSED, tip, () => { flip(); save(); document.getElementById(id)?.focus(); }, on);
    b.toggleAttribute("disabled", off);
    return b;
  };
  const block = headingShown(s), parts = showsSubtitle(s.kind), what = COUNTED.includes(s.kind) ? `${kind} header` : "header";
  const heading = NAMELESS.includes(s.kind) ? null : eye("sb-heading", block, block ? `Hide the ${what} block: the text then starts at the top of the page` : `Show the ${what} block`, () => { s.hideHeading = block; });
  heading?.classList.add("sb-eye");
  /** The eye of one part. While the block is hidden it is closed, and what was chosen for it waits. */
  const partEye = (x: HeadPart, label: string) => {
    if (!parts) return null;
    const on = block && !partHidden(s, x);
    const b = eye(`sb-eye-${x}`, on, !block ? `Hidden with the ${what} block` : on ? `Hide the ${label}: its space on the page stays, empty` : `Show the ${label}`, () => {
      const rest = (s.hide ?? []).filter((y) => y !== x), next = on ? [...rest, x] : rest;
      s.hide = next.length ? next : undefined;
    }, !block);
    b.classList.add("sb-eye");
    return b;
  };
  const noEye = () => (parts ? h("span", { class: "sb-eye" }) : null);
  const listed = toc && eye("sb-toc", s.inToc, hidden ? "A draft is never in the table of contents" : s.inToc ? "Listed in the table of contents. Click to leave it out." : "Left out of the table of contents. Click to list it.", () => { s.inToc = !s.inToc; }, hidden);
  if (heading) rows.push(line("heading", ICONS.heading, "Header", heading, ...(listed ? [h("span", { class: "lk-ico sb-second", html: ICONS.list }), h("span", { class: "cr-label" }, "Contents"), listed] : [])));
  else if (listed) rows.push(line("heading", ICONS.list, "Contents", listed));
  if (COUNTED.includes(s.kind)) {
    // The number follows from the order of the book, so it is plain text; only whether it has one is a choice.
    // A draft is not in the book, so it has no number: the choice waits, greyed, until the draft is over.
    const numbered = isNumbered(s), number = !hidden && numbered && numberOf(s);
    const half = (v: "numbered" | "unnumbered", label: string, tip: string) => {
      const on = !hidden && (v === "numbered") === numbered;
      const b = h("button", { class: on ? "on" : "", type: "button", "data-value": v, "aria-pressed": String(on), title: hidden ? "A draft has no number" : tip, disabled: hidden }, label);
      b.addEventListener("click", () => cycleState(s.id, numbered ? "unnumbered" : "numbered"));
      return b;
    };
    const row = line("number", ICONS.numbers, number ? `${name} ${number}` : "", noEye(),
      h("span", { class: "sb-seg", role: "group", "aria-label": "Number" }, half("numbered", "Numbered", "Numbered automatically, in the order of the book"), half("unnumbered", "Unnumbered", `The ${kind} has no number; the ones after it renumber`)),
      h("span", { class: "cr-chips" }, draftChip(s, hidden)));
    const label = row.querySelector<HTMLElement>(".cr-label")!;
    label.classList.add("sb-number");
    label.id = "sb-number";
    if (number) label.title = "Counted in the order of the book";
    rows.push(row);
  }
  // A title page is named by the book itself.
  const own = fieldsFor(s.kind).length > 0;
  const field = h("input", { class: "sb-name", id: "sb-name", type: "text", spellcheck: "true", value: own ? S.book!.meta.title : s.title ?? "", placeholder: own ? "Title of the book" : s.kind === "chapter" ? "Chapter name" : `${name} name`, "aria-label": own ? "Title of the book" : "Name of the section", title: own ? "The book\u2019s title, here and under Book details" : "" });
  if (own) field.addEventListener("change", () => { flushEditor(); setDetail("title", field.value); field.value = S.book!.meta.title; });
  else field.addEventListener("input", () => { s.title = field.value || undefined; save(); });
  field.addEventListener("keydown", (e) => { if (e.key === "Enter") field.blur(); });
  let details: HTMLElement | null = null;
  if (own) {
    details = h("button", { class: "sb-link", type: "button", id: "sb-details", title: "Open the book\u2019s title, subtitle, author and publisher in the sidebar" }, "Book details");
    details.addEventListener("click", () => goToField("title"));
  }
  rows.push(line("title", ADD.title, "Title", partEye("title", "title"), field, details));

  const words = (x: "subtitle" | "author", label: string, placeholder: string) => {
    if (!extraShown(s, x)) return;
    const el = h("input", { class: `sb-name${x === "subtitle" ? " sb-subtitle" : ""}`, id: `sb-${x}`, type: "text", spellcheck: String(x === "subtitle"), value: s[x] ?? "", placeholder, "aria-label": placeholder });
    el.addEventListener("input", () => { adding = x; s[x] = el.value || undefined; save(); });
    el.addEventListener("keydown", (e) => { if (e.key === "Enter") el.blur(); });
    rows.push(line(x, ADD[x], label, partEye(x, label.toLowerCase()), el, remove(s, x, label.toLowerCase())));
  };
  words("subtitle", "Subtitle", "Subtitle");
  words("author", "Author", `${name} author`);
  if (extraShown(s, "icon")) {
    const now = s.icon, own = now && "assetId" in now, shown = iconOf(s);
    const button = (id: string, icon: string, label: string, title: string, run: (b: HTMLElement) => void) => {
      const b = h("button", { class: "chip v-chip", type: "button", id, title, html: icon });
      b.append(label);
      b.addEventListener("click", () => run(b));
      return b;
    };
    const box = h("span", { class: "cr-chips" },
      shown ? h("span", { class: "sb-icon-now", title: own ? "Your image" : iconNamed((now as { name: string }).name)?.name ?? "", html: shown }) : null,
      button("sb-icon", LIBRARY, "Choose icon", "Pick a drawing from the icon library", (b) => openIconLibrary(b, now && "name" in now ? now.name : "", (name) => { s.icon = { name }; save(); })),
      button("sb-icon-upload", UPLOAD, "Upload image", "Use an image of your own: PNG, JPEG, SVG, GIF or WebP. A small drawing prints best.", () => void uploadIcon(s)));
    rows.push(line("icon", ADD.icon, "Icon", partEye("icon", "icon"), box, remove(s, "icon", "icon")));
  }
  const more = showsSubtitle(s.kind) ? (["subtitle", "author", "icon"] as const).filter((x) => !extraShown(s, x)) : [];
  if (more.length) rows.push(line("add", ICONS.plus, "Add", noEye(), h("span", { class: "cr-chips" }, ...more.map((x) => {
    const b = h("button", { class: "chip", type: "button", "data-add": x, title: ADD_TIP[x] }, addName(s, x));
    b.addEventListener("click", () => { addExtra(x); document.getElementById(`sb-${x}`)?.focus(); });
    return b;
  }))));
  if (!COUNTED.includes(s.kind)) rows.push(line("edition", EDITIONS[0].icon, "Included in", noEye(), picks("Included in", EDITIONS.map((e) => ({ value: e.edition ?? "both", label: e.edition === "draft" ? "Draft" : e.name, tip: e.tip, on: s.edition === e.edition, run: () => setEdition(s.id, e.edition) })))));
  return rows;
}

/** Where the look of a section of this kind is edited, as the last line of its options. */
function styleLink(s: Section): HTMLElement | null {
  const to = (what: string, run: () => void) => {
    const b = h("button", { class: "sb-link", type: "button", id: "sb-style" }, "click here");
    b.addEventListener("click", run);
    return h("p", { class: "sb-style-line" }, `To edit ${what}, `, b, ".");
  };
  if (s.kind === "part" || s.kind === "volume") return to(`${s.kind} style`, () => openStyles("parts"));
  if (s.kind === "chapter" || (s.kind === "uncategorized" && s.matter === "body")) return to("chapter style", () => openStyles("headings"));
  if (s.kind === "full-page-image") return null;
  // Pages set by a template of their own, not by a heading style.
  if (!showsSubtitle(s.kind) && !["toc", "endnotes", "testimonials"].includes(s.kind)) return hasLooks(s) ? to("the layout of this page", () => openPanel("templates")) : null;
  return to("the heading style of front and back matter", () => openStyles("matter"));
}

const ADD_TIP: Record<Extra, string> = { subtitle: "A line under the title", author: "Who wrote it, under the title: for a book by several people", icon: "A small picture above the heading" };
const addName = (s: Section, x: Extra) => (x === "subtitle" ? "Subtitle" : `${COUNTED.includes(s.kind) ? `${s.kind} ` : ""}${x}`.replace(/^./, (c) => c.toUpperCase()));
function addExtra(x: Extra) { adding = x; emit("outline"); }

async function uploadIcon(s: Section) {
  try {
    const a = unwrap(await wao.addImage());
    if (!a) return;
    S.book!.assets[a.id] = a;
    s.icon = { assetId: a.id };
    emit("outline"); changed();
  } catch (e) {
    toast(`<strong>Couldn't add the image</strong><br/>${esc((e as Error).message)}`);
  }
}

const TITLE = (blue: string) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true">${blue}</svg>`;
const LIBRARY = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" aria-hidden="true"><path d="M2.2 2.2h4.6v4.6H2.2ZM2.2 9.2h4.6v4.6H2.2ZM9.2 9.2h4.6v4.6H9.2Z" opacity="0.7"/><circle cx="11.5" cy="4.5" r="2.5" stroke="#4c9bff"/></svg>`;
const UPLOAD = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 10v2.5a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1V10"/><path d="M8 10V2.8M5.2 5.4 8 2.6l2.8 2.8" stroke="#4c9bff"/></svg>`;
const CROSS = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><path d="M4.8 4.8l6.4 6.4M11.2 4.8l-6.4 6.4"/></svg>`;
const ADD: Record<BookField | "icon", string> = {
  title: TITLE(`<path d="M3 4h10" stroke="#4c9bff" stroke-width="2"/><path d="M5 8h6M5.5 13h5" opacity="0.5"/>`),
  subtitle: TITLE(`<path d="M3 4h10" stroke-width="2" opacity="0.5"/><path d="M4.5 8h7" stroke="#4c9bff"/>`),
  author: TITLE(`<path d="M3 3.5h10" opacity="0.5"/><circle cx="8" cy="8" r="1.8" stroke="#4c9bff"/><path d="M4.8 13.5c.3-3 6.1-3 6.4 0" stroke="#4c9bff"/>`),
  icon: TITLE(`<path d="m8 1.8 1.1 2.4 2.6.3-1.9 1.8.5 2.6L8 7.6 5.7 8.9l.5-2.6L4.3 4.5l2.6-.3Z" stroke="#4c9bff"/><path d="M3 12.8h10" stroke-width="2" opacity="0.5"/>`),
  publisher: TITLE(`<path d="M3 3.5h10M5 7h6" opacity="0.5"/><path d="M5 12.5h6" stroke="#4c9bff" stroke-width="1.8"/>`),
};
const QUOTE = TITLE(`<path d="M3 9.5h10M3 12.5h10" opacity="0.5"/><path d="M5 6.2C3.6 6.2 3.6 3 5.6 2.6M9.4 6.2C8 6.2 8 3 10 2.6" stroke="#4c9bff"/>`);

/** What the plus offers: only what the section can have and has not got yet. */
function addItems(s: Section): Item[] {
  const items: Item[] = fieldsFor(s.kind).filter((f) => !s.blocks.some((b) => fieldOf(b) === f)).map((f) => ({ label: BOOK_FIELD_NAMES[f], lead: ADD[f], note: S.book!.meta[f] ?? "", run: () => {
    flushEditor();
    s.blocks = addField(s.blocks, f, S.book!.meta[f] ?? "");
    emit("outline"); changed();
    emit("select", s.id, s.blocks.findIndex((b) => fieldOf(b) === f)); // ready to type in
  } }));
  if (showsSubtitle(s.kind)) for (const x of ["subtitle", "author", "icon"] as const) if (!extraShown(s, x)) items.push({ label: addName(s, x), lead: ADD[x], tip: ADD_TIP[x], run: () => {
    addExtra(x);
    if (x === "icon") openPanel("custom"); else setTimeout(() => document.getElementById(`ed-${x}`)?.focus());
  } });
  if (showsSubtitle(s.kind) && s.blocks[0]?.type !== "blockquote") items.push({ label: "Opening quotation", lead: QUOTE, run: () => {
    flushEditor();
    s.blocks = [{ type: "blockquote", blocks: [{ type: "paragraph", content: [] }] }, ...s.blocks];
    emit("select", s.id, 0); emit("outline"); changed();
  } });
  return items;
}

// ------------------------------------------------------------------ below the rows

export function openPanel(p: Panel) {
  const s = open();
  if (!s) return;
  panel = p === "templates" && !hasLooks(s) ? "" : p;
  drawRows();
  drawPanel();
  if (p) $("editor-scroll").scrollTop = Math.max(0, $("editor-scroll").scrollTop + $("ed-above").getBoundingClientRect().top - $("editor-scroll").getBoundingClientRect().top - 12);
}

function drawPanel() {
  const s = open(), el = document.querySelector<HTMLElement>("#ed-above .sb-panel");
  if (!s || !el) return;
  el.hidden = !panel;
  el.dataset.panel = panel;
  if (panel === "templates") {
    el.replaceChildren(lookGallery(s), ...(s.kind === "chapter" ? [] : [h("div", { class: "sb-look-box" }, lookOptions(s))]));
    syncLook();
    revealChosen();
    void drawThumbs();
  } else if (panel === "custom") {
    const link = styleLink(s);
    el.replaceChildren(h("div", { class: "cr-bar sb-names" }, ...settingRows(s)), ...(s.kind === "toc" ? [h("div", { id: "toc-options" })] : []), ...(s.kind === "copyright" ? [copyrightBar(), copyrightBuilder()] : []), ...(s.kind === "full-page-image" ? [pictureOptions(s)] : []), ...(link ? [link] : []));
    if (s.kind === "toc") showTocOptions();
    syncLook();
  } else el.replaceChildren();
}

// ------------------------------------------------------------------ a full-page image

const picture = (s: Section) => (s.image ??= { assetId: "", alt: "", bleed: false, spread: false });
export async function choosePicture(s: Section) {
  try {
    const a = unwrap(await wao.addImage());
    if (!a) return;
    S.book!.assets[a.id] = a;
    const img = picture(s);
    img.assetId = a.id;
    img.alt ||= s.title ?? "";
    emit("outline"); emit("section-text"); changed();
    if (panel === "custom") drawPanel();
  } catch (e) {
    toast(`<strong>Couldn't add the picture</strong><br/>${esc((e as Error).message)}`);
  }
}

function pictureOptions(s: Section): HTMLElement {
  const img = picture(s);
  const alt = h("input", { class: "cb-value sb-alt", type: "text", value: img.alt, placeholder: "What the picture shows", "aria-label": "Description of the picture" });
  alt.addEventListener("input", () => { img.alt = alt.value; changed(); });
  const row = (icon: string, label: string, ...rest: (HTMLElement | null)[]) => h("div", { class: "cr-row" }, h("span", { class: "lk-ico", html: icon }), h("span", { class: "cr-label" }, label), ...rest);
  const chip = (key: "bleed" | "spread", v: boolean, label: string, icon: string, title: string) => {
    const b = h("button", { class: "chip v-chip" + (img[key] === v ? " on" : ""), type: "button", "data-pic": `${key}-${v}`, "aria-pressed": String(img[key] === v), title, html: icon }, label);
    b.addEventListener("click", () => { img[key] = v; emit("outline"); emit("section-text"); changed(); drawPanel(); });
    return b;
  };
  const choose = h("button", { class: "chip", type: "button", id: "sb-picture" }, img.assetId ? "Another picture\u2026" : "Choose a picture\u2026");
  choose.addEventListener("click", () => void choosePicture(s));
  return h("div", { class: "cr-bar" },
    row(ICONS.picture, "Picture", choose, h("span", { class: "muted" }, S.book!.assets[img.assetId]?.fileName ?? "")),
    row(ICONS.list, "Description", alt, info("For readers who can't see the picture. Ebook shops ask for it.")),
    row(ICONS.page, "Edges", chip("bleed", false, "Inside the margins", "", "The picture stays inside the page's margins"), chip("bleed", true, "To the page edge", "", "Full bleed: the picture runs off the page on every side")),
    row(ICONS.spread, "Pages", chip("spread", false, "One page", "", "The picture fills one page"), chip("spread", true, "Two facing pages", "", "The picture runs across a left-hand and a right-hand page")));
}

/** The picture on the editor's page, with a button to choose it. */
export function pictureView(s: Section): HTMLElement {
  const img = picture(s), a = S.book!.assets[img.assetId];
  const b = h("button", { class: "small", type: "button", id: "pic-choose" }, a ? "Choose another picture\u2026" : "Choose a picture\u2026");
  b.addEventListener("click", () => void choosePicture(s));
  return h("div", { class: `pic-view${img.spread ? " spread" : ""}${img.bleed ? " bleed" : ""}` }, a ? h("img", { src: a.url, alt: img.alt || sectionName(s) }) : h("div", { class: "pic-none", "aria-hidden": "true", html: ICONS.picture }), b);
}
