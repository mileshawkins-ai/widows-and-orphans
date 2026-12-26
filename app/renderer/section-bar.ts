/**
 * The bar above the page of the open section. What kind of section it is (its icon changes
 * that), its templates, a plus for what can be added, and the asterisk for its own settings, which
 * begin with its number and name. The templates and the settings open below, one at a time.
 */
import { headingShown, isAutomatic, NAMELESS, showsSubtitle } from "../../src/model/change-kind.js";
import { isNumbered } from "../../src/model/outline.js";
import { addField, BOOK_FIELD_NAMES, fieldOf, fieldsFor } from "../../src/model/title-blocks.js";
import type { BookField, Section } from "../../src/model/types.js";
import { EYE, EYE_OFF } from "../../src/render/eye-icons.js";
import { copyrightBar, copyrightBuilder } from "./copyright-page.js";
import { setDetail } from "./details.js";
import { flushEditor, goToField } from "./editor.js";
import { ICONS } from "./icons.js";
import { STAR } from "./linked.js";
import { kindIcon } from "./page-icons.js";
import { drawThumbs, hasLooks, lookGallery, lookOptions, revealChosen, syncLook } from "./section-look.js";
import { kindItems, numberOf, setNumbered } from "./section-menu.js";
import { popupMenu, type Item } from "./style-menu.js";
import { showTocOptions } from "./toc-editor.js";
import { $, KIND_NAMES, S, changed, emit, esc, h, info, on, sectionName, toast, unwrap, wao } from "./state.js";

const COUNTED = ["chapter", "part", "volume"];
const TEMPLATES = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M1.5 4v8M14.5 4v8" opacity="0.6"/><rect x="4" y="2" width="8" height="12" rx="0.8" stroke="#4c9bff"/><path d="M6 5h4M6.8 7.2h2.4" stroke="#4c9bff"/></svg>`;
const DOWN = `<svg viewBox="0 0 10 10" width="9" height="9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3.5 5 6.8l3-3.3"/></svg>`;

const open = () => S.book?.sections.find((x) => x.id === S.current);
type Panel = "templates" | "custom" | "";
let panel: Panel = "", shown = "";
/** A subtitle field opened with the plus, still empty. */
let adding = "";

/** "Chapter 3", "Unnumbered chapter", "Title page": what a section is, as its label says it. */
export function kindLabel(s: Section): string {
  const name = (KIND_NAMES[s.kind] ?? "Section").replace(/ page$/, "");
  if (s.kind === "chapter" && !isNumbered(s)) return "Unnumbered chapter";
  const n = COUNTED.includes(s.kind) ? numberOf(s) : undefined;
  return n ? `${name} ${n}` : name;
}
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

/** Whether the page shows a field for the subtitle. */
export const subtitleShown = (s: Section) => showsSubtitle(s.kind) && (!!s.subtitle || adding === s.id);

/** The empty subtitle field on the page was left. */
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
  if (names && !(names.contains(document.activeElement) && document.activeElement instanceof HTMLInputElement)) names.replaceChildren(...nameRow(s).filter((x): x is HTMLElement => !!x));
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
  const custom = tool("sb-custom", STAR, "Custom settings for this section: name, number and look", () => openPanel(panel === "custom" ? "" : "custom"), panel === "custom");
  const plus = addItems(s).length ? tool("sb-add", ICONS.plus, "Add to this section", () => { const r = plus!.getBoundingClientRect(); popupMenu(() => addItems(s), { x: r.left, y: r.bottom + 4 }); }) : null;
  rows.replaceChildren(h("div", { class: "sb-row sb-first" }, kindButton(s), templates, h("span", { class: "sb-end" }, plus, custom)));
  syncLook();
}

/** The first line of the settings: the number, the name with the eye that prints it or not, the subtitle. */
function nameRow(s: Section): (HTMLElement | null)[] {
  const auto = S.book!.settings?.autoNumber !== false, counted = COUNTED.includes(s.kind), numbered = counted && isNumbered(s);
  const name = KIND_NAMES[s.kind], row: (HTMLElement | null)[] = [];
  if (counted) {
    if (numbered) {
      const n = h("input", { class: "sb-number", id: "sb-number", type: "text", spellcheck: "false", autocomplete: "off", value: numberOf(s) ?? "", placeholder: "No.", title: auto ? `${name} number. Type another to count on from there; clear it to number automatically.` : `${name} number`, "aria-label": `${name} number` });
      n.addEventListener("change", () => { setNumber(s, n.value.trim(), auto); n.value = numberOf(s) ?? ""; });
      n.addEventListener("keydown", (e) => { if (e.key === "Enter") n.blur(); });
      n.addEventListener("focus", () => n.select());
      row.push(n);
    }
    row.push(tool("sb-numbered", ICONS.numbers, numbered ? "Numbered. Click to leave it unnumbered." : "Unnumbered. Click to number it.", () => setNumbered(s, !numbered), numbered));
  }
  // A title page is named by the book itself.
  const own = fieldsFor(s.kind).length > 0;
  const field = h("input", { class: "sb-name", id: "sb-name", type: "text", spellcheck: "true", value: own ? S.book!.meta.title : s.title ?? "", placeholder: own ? "Title of the book" : s.kind === "chapter" ? "Chapter name" : `${name} name`, "aria-label": own ? "Title of the book" : "Name of the section", title: own ? "The book\u2019s title, here and under Book details" : "" });
  if (own) field.addEventListener("change", () => { flushEditor(); setDetail("title", field.value); field.value = S.book!.meta.title; });
  else field.addEventListener("input", () => { s.title = field.value || undefined; emit("outline"); changed(); });
  field.addEventListener("keydown", (e) => { if (e.key === "Enter") field.blur(); });
  if (NAMELESS.includes(s.kind)) row.push(field);
  else {
    // The eye sits in the box, before the name it shows or hides.
    const on = headingShown(s);
    row.push(h("div", { class: "sb-name-box" + (on ? "" : " unprinted") }, tool("sb-shown", on ? EYE : EYE_OFF, on ? "The name is printed on the page. Click to hide it." : "The name is not printed on the page. Click to show it.", () => { s.hideHeading = on; emit("outline"); changed(); }, on), field));
  }
  if (subtitleShown(s)) {
    const sub = h("input", { class: "sb-name sb-subtitle", id: "sb-subtitle", type: "text", spellcheck: "true", value: s.subtitle ?? "", placeholder: "Subtitle", "aria-label": "Subtitle" });
    sub.addEventListener("input", () => { adding = s.id; s.subtitle = sub.value || undefined; emit("outline"); changed(); });
    sub.addEventListener("keydown", (e) => { if (e.key === "Enter") sub.blur(); });
    sub.addEventListener("blur", () => { if (sub.value || !sub.isConnected) return; adding = ""; emit("outline"); });
    row.push(sub);
  }
  if (own) {
    const b = h("button", { class: "sb-link", type: "button", id: "sb-details", title: "Open the book\u2019s title, subtitle, author and publisher in the sidebar" }, "Book details");
    b.addEventListener("click", () => goToField("title"));
    row.push(b);
  }
  return row;
}

/** The number typed for a section: the count goes on from it. */
function setNumber(s: Section, value: string, auto: boolean) {
  if (!auto) s.label = value || undefined;
  else {
    s.numberFrom = undefined;
    const n = Number(value);
    if (value && !(Number.isInteger(n) && n >= 0 && n < 10000)) toast("Type a whole number, such as 7.");
    else if (value && value !== numberOf(s)) s.numberFrom = n;
  }
  emit("outline");
  changed();
}

const TITLE = (blue: string) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true">${blue}</svg>`;
const ADD: Record<BookField, string> = {
  title: TITLE(`<path d="M3 4h10" stroke="#4c9bff" stroke-width="2"/><path d="M5 8h6M5.5 13h5" opacity="0.5"/>`),
  subtitle: TITLE(`<path d="M3 4h10" stroke-width="2" opacity="0.5"/><path d="M4.5 8h7" stroke="#4c9bff"/>`),
  author: TITLE(`<path d="M3 3.5h10" opacity="0.5"/><circle cx="8" cy="8" r="1.8" stroke="#4c9bff"/><path d="M4.8 13.5c.3-3 6.1-3 6.4 0" stroke="#4c9bff"/>`),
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
  if (showsSubtitle(s.kind) && !subtitleShown(s)) items.push({ label: "Subtitle", lead: ADD.subtitle, run: () => { adding = s.id; emit("outline"); setTimeout(() => document.getElementById("ed-subtitle")?.focus()); } });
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
    el.replaceChildren(lookGallery(s));
    syncLook();
    revealChosen();
    void drawThumbs();
  } else if (panel === "custom") {
    el.replaceChildren(h("div", { class: "sb-row sb-names" }, ...nameRow(s)), ...(hasLooks(s) ? [lookOptions(s)] : []), ...(s.kind === "toc" ? [h("div", { id: "toc-options" })] : []), ...(s.kind === "copyright" ? [copyrightBar(), copyrightBuilder()] : []), ...(s.kind === "full-page-image" ? [pictureOptions(s)] : []));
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
