/**
 * The bar above the page of the open section. What kind of section it is (its icon changes
 * that), its templates, and the asterisk for the options of this
 * section alone. The templates and the options open below, one at a time.
 */
import { chapterIcon, iconNamed } from "../../src/model/chapter-icons.js";
import { headingShown, partHidden, isAutomatic, NAMELESS, showsSubtitle } from "../../src/model/change-kind.js";
import { isNumbered } from "../../src/model/outline.js";
import { addField, BOOK_FIELD_NAMES, fieldOf, fieldsFor } from "../../src/model/title-blocks.js";
import type { BookField, HeadPart, Section, SectionKind } from "../../src/model/types.js";
import { EYE, EYE_CLOSED } from "../../src/render/eye-icons.js";
import { asterisk } from "../../src/util/asterisk.js";
import { copyrightBar, copyrightBuilder } from "./copyright-page.js";
import { setDetail } from "./details.js";
import { flushEditor, goToField } from "./editor.js";
import { openIconLibrary } from "./icon-picker.js";
import { ICONS } from "./icons.js";
import { STAR } from "./linked.js";
import { drawThumbs, hasLooks, lookGallery, lookOptions, revealChosen, syncLook } from "./section-look.js";
import { cycleState, EDITIONS, kindItems, numberOf, setEdition, tocItem } from "./section-menu.js";
import { popupMenu, type Item } from "./style-menu.js";
import { openStyles } from "./styles-tab.js";
import { showTocOptions } from "./toc-editor.js";
import { $, KIND_NAMES, S, changed, emit, esc, h, info, on, sectionName, toast, unwrap, wao } from "./state.js";

const COUNTED = ["chapter", "part", "volume"];
const TEMPLATES = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="M1.5 4v8M14.5 4v8" opacity="0.6"/><rect x="4" y="2" width="8" height="12" rx="0.8" stroke="#4c9bff"/><path d="M6 5h4M6.8 7.2h2.4" stroke="#4c9bff"/></svg>`;
const DOWN = `<svg viewBox="0 0 10 10" width="9" height="9" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 3.5 5 6.8l3-3.3"/></svg>`;

/** What a chapter without a number is called in the options. */
const UNNUMBERED = "Uncategorised";
const box = (inner: string) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="1" y="1" width="14" height="14" rx="1.6" opacity="0.55"/>${inner}</svg>`;
/** The three ways to count a chapter: with a number, without (the dotted circle of the sidebar), or not in the book. */
const BOXED = {
  number: box(`<path d="M6.9 4.4 6 11.6M10 4.4l-.9 7.2M4.6 6.7h7.1M4.3 9.3h7.1" stroke="#4c9bff"/>`),
  none: box(`<circle cx="8" cy="8" r="3.7" stroke-dasharray="0 2.325"/>`),
  draft: box(`<path d="M4 7s1.5 2.3 4 2.3S12 7 12 7M8 9.3v1.6M5.7 8.8l-.7 1.4M10.3 8.8l.7 1.4"/>`),
};
/** A chapter's number over its title. */
const NUMBERED_TITLE = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 1.9 8.2 1v4.1"/><path d="M2.5 8h11" stroke="#4c9bff" stroke-width="2"/><path d="M4.5 11.3h7M5.5 14.2h5" opacity="0.5"/></svg>`;
/**
 * The first page of a section, as tall as the brackets beside it and drawn pixel for pixel, all lines 1 px:
 * opening with its header, the drawing that stands beside the title but in grey, in brackets, which may be
 * empty; or with the text at once.
 */
const pageOf = (inner: string) => `<svg viewBox="0 0 40 58" width="40" height="58" fill="none" stroke="currentColor" stroke-width="1" aria-hidden="true"><rect x="0.5" y="0.5" width="39" height="57" rx="1"/>${inner}</svg>`;
const pageWithHeader = (header: string) => pageOf(`<path d="M11.5 7.5h-3v19h3M28.5 7.5h3v19h-3" stroke="#4c9bff"/>${header.replaceAll("#4c9bff", "currentColor").replace("<svg ", '<svg x="12" y="9" ').replace('stroke-width="1.2"', 'stroke-width="1"')}<path d="M8 32.5h24M8 35.5h24M8 38.5h24M8 41.5h10M8 46.5h24M8 49.5h9" opacity="0.6"/>`);
const PAGE_OF_TEXT = pageOf(`<path d="M8 8.5h24M8 11.5h24M8 14.5h24M8 17.5h10M8 22.5h24M8 25.5h24M8 28.5h13M8 33.5h24M8 36.5h24M8 39.5h24M8 42.5h9M8 47.5h24M8 50.5h15" opacity="0.75"/>`);

const open = () => S.book?.sections.find((x) => x.id === S.current);
type Panel = "templates" | "custom" | "";
let panel: Panel = "", shown = "";
/** A line added to the open section that has nothing in it yet: a subtitle, an author or an icon. */
type Extra = "subtitle" | "author" | "icon";
let adding: Extra | "" = "";

/** What kind of section follows, and only that: "Chapter", "Title". Its number stands in the sidebar and under the asterisk. */
export const kindLabel = (s: Section) => (KIND_NAMES[s.kind] ?? "Section").replace(/ page$/, "");
/** What stands on the page of the icon above a section, line by line on whole pixels: [start, width, height on the page, faint]. */
const ON_PAGE = (kind: SectionKind): [number, number, number, boolean?][] => {
  const text = (from: number): [number, number, number, boolean][] => { const l: [number, number, number, boolean][] = []; for (let y = from; y < 18; y += 2) l.push([10, 5, y, true]); l[l.length - 1][1] = 3; return l; };
  switch (kind) {
    case "chapter": case "uncategorized": return [[11, 3, 8.5], ...text(11.5)];
    case "title-page": return [[10, 5, 8.5], [11, 3, 10.5], [11, 3, 16.5, true]];
    case "half-title": return [[10, 5, 9.5]];
    case "part": case "volume": return [[11, 3, 9.5], [10, 5, 11.5]];
    case "dedication": case "epigraph": return [[10, 5, 8.5, true], [11, 3, 10.5, true]];
    case "copyright": return text(13.5);
    case "toc": return [8.5, 10.5, 12.5, 14.5].flatMap((y): [number, number, number, boolean][] => [[10, 3, y, true], [14, 1, y, true]]);
    case "endnotes": return [8.5, 10.5, 12.5, 14.5].flatMap((y): [number, number, number, boolean][] => [[10, 1, y, true], [12, 3, y, true]]);
    case "full-page-image": return Array.from({ length: 9 }, (_, i) => [10, 5, 8.5 + i, true]);
    default: return text(8.5);
  }
};
/**
 * The icon of a section above its page: one page in square brackets. Under the pointer the brackets turn blue, the pages
 * of a carousel appear behind it, two pixels from the brackets on every side, and an asterisk takes the place of its lines; page and brackets stay where they are.
 */
const kindPage = (kind: SectionKind, brackets: boolean) => `<svg viewBox="-1 2 27 21" width="27" height="21" fill="none" stroke="currentColor" stroke-width="1" aria-hidden="true">${brackets ? `<path class="sb-kind-brackets" d="M3 2.5H-0.5v20H3M22 2.5h3.5v20H22"/><path class="sb-kind-behind" d="M7 7.5H5.5v10H7M4 10.5H2.5v4H4M18 7.5h1.5v10H18M21 10.5h1.5v4H21"/>` : ""}<rect class="sb-kind-front" x="8.5" y="5.5" width="8" height="14"/><g class="sb-kind-lines">${ON_PAGE(kind).map(([x, w, y, faint]) => `<path d="M${x} ${y}h${w}"${faint ? ' opacity="0.6"' : ""}/>`).join("")}</g>${brackets ? asterisk(7).replace("<svg ", '<svg x="9" y="9" class="sb-kind-star" stroke="none" ') : ""}</svg>`;
/** The label above a page. Its icon opens the menu that changes what the section is. */
export function kindButton(s: Section): HTMLElement {
  const words = h("span", { class: "sb-type-name" }, kindLabel(s));
  if (isAutomatic(s.kind)) return h("div", { class: "sb-type", title: "Made from the rest of the book, so it can\u2019t become another type" }, h("span", { class: "sb-kind-ico", "aria-hidden": "true", html: kindPage(s.kind, false) }), words);
  const tip = `Convert ${s.kind === "chapter" ? "chapter" : "section"} to\u2026`;
  const b = h("button", { class: "sb-kind-ico", type: "button", "aria-haspopup": "menu", title: tip, "aria-label": `${tip} (now: ${kindLabel(s)})`, html: kindPage(s.kind, true) });
  b.addEventListener("mousedown", (e) => e.stopPropagation());
  b.addEventListener("click", (e) => { e.stopPropagation(); const r = b.getBoundingClientRect(); b.classList.add("open"); popupMenu(() => kindItems(s.id), { x: r.left, y: r.bottom + 4 }, () => b.classList.remove("open")); });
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
  rows.replaceChildren(h("div", { class: "sb-row sb-first" }, kindButton(s), templates, h("span", { class: "sb-end" }, custom)));
  syncLook();
}

/**
 * One line of the options, in four columns that stand under each other: at the left what the section counts as
 * or what the line is for, then the icon of a field, the field itself, and a button after it.
 */
function line(id: string, left: HTMLElement[], icon: string, what: string, field: HTMLElement, end?: HTMLElement | null): HTMLElement {
  return h("div", { class: "so-row", "data-option": id }, h("span", { class: "so-left" }, ...left), h("span", { class: "lk-ico", title: what, html: icon }), field, end ?? h("span"));
}
const ico = (html: string, title = "") => h("span", { class: "lk-ico", title, html });
/** A box that opens a menu and shows what was chosen there. */
function choice(id: string, now: string, label: string, tip: string, items: () => Item[]): HTMLElement {
  const b = h("button", { class: "so-choice", type: "button", id, title: tip, "aria-haspopup": "menu", "aria-label": `${label}: ${now}` }, h("span", { class: "so-now" }, now), h("span", { class: "so-down", "aria-hidden": "true", html: DOWN }));
  b.addEventListener("click", () => { const r = b.getBoundingClientRect(); popupMenu(items, { x: r.left, y: r.bottom + 4 }); });
  return b;
}
/** The cross at the end of a line that was added. */
function remove(s: Section, x: Extra, name: string): HTMLElement {
  return tool(`sb-no-${x}`, CROSS, `Remove the ${name}`, () => { adding = ""; s[x] = undefined; s.hide = s.hide?.filter((y) => y !== x); emit("outline"); changed(); });
}

/** The options of this section alone. How sections of its kind look is in the Styles tab. */
function settingRows(s: Section): HTMLElement[] {
  const name = KIND_NAMES[s.kind], kind = name.toLowerCase(), rows: HTMLElement[] = [];
  const save = () => { emit("outline"); changed(); };
  const hidden = s.edition === "draft", toc = tocItem(s);
  // The brackets show the heading as a whole. Where a heading has several parts, each has an eye of its own in its field.
  const eye = (id: string, on: boolean, tip: string, flip: () => void, off = false) => {
    const b = tool(id, on ? EYE : EYE_CLOSED, tip, () => { flip(); save(); document.getElementById(id)?.focus(); }, on);
    b.toggleAttribute("disabled", off);
    return b;
  };
  const block = headingShown(s), parts = showsSubtitle(s.kind), what = COUNTED.includes(s.kind) ? `${kind} header` : "header";
  // Every part closed one by one, and no number: then the header is as empty as when it is emptied as a whole.
  const has = { title: s.title, subtitle: s.subtitle, author: s.author, icon: s.icon }, present = (Object.keys(has) as HeadPart[]).filter((x) => has[x]);
  const allClosed = parts && !(COUNTED.includes(s.kind) && isNumbered(s) && !s.hideLabel) && present.length > 0 && present.every((x) => s.hide?.includes(x));
  const state = !block ? "hidden" : s.emptyHeading || allClosed ? "empty" : "on", waiting = !block || !!s.emptyHeading;
  const titleIcon = COUNTED.includes(s.kind) ? NUMBERED_TITLE : ADD.title;
  if (!NAMELESS.includes(s.kind)) {
    // Three states: on, on but empty, hidden. The page goes round all three; the box, with the eye on top of it, hides the
    // header or shows it. The words name the state; the brackets are blue as long as the header has its place on the page.
    const go = (id: string, to: typeof state) => {
      s.hideHeading = to === "hidden";
      s.emptyHeading = to === "empty" || undefined;
      if (to === "on" && allClosed) s.hide = undefined; // on means that something shows
      save();
      document.getElementById(id)?.focus();
    };
    const next = ({ on: "empty", empty: "hidden", hidden: "on" } as const)[state];
    const does = { on: `show the ${what} block`, empty: `keep its space on the page but show nothing in it`, hidden: `hide the ${what} block: the text then starts at the top of the page` };
    const page = h("button", { class: "so-page", type: "button", id: "sb-page", "data-state": state, title: `Click to ${does[next]}`, "aria-label": `Header block: ${state}. Click to ${does[next]}`, html: state === "hidden" ? PAGE_OF_TEXT : pageWithHeader(state === "on" ? titleIcon : "") });
    page.addEventListener("click", () => go("sb-page", next));
    const flip = state === "on" ? "hidden" : "on";
    const b = h("button", { class: "so-block", type: "button", id: "sb-heading", "aria-pressed": String(block), title: `Click to ${does[flip]}` },
      h("span", { class: "so-brackets" }, `${COUNTED.includes(s.kind) ? name : "Section"} header`, h("br"), { on: "block on", empty: "block on, empty", hidden: "block hidden" }[state]), h("span", { class: "so-block-eye", "aria-hidden": "true", html: state === "on" ? EYE : EYE_CLOSED }));
    b.addEventListener("click", () => go("sb-heading", flip));
    rows.push(h("div", { class: `so-top is-${state}`, "data-option": "heading" }, page, b));
  }
  /** The eye of one part. While the block is hidden or empty it is closed, and what was chosen for it waits. */
  const partEye = (x: HeadPart, label: string) => {
    if (!parts) return null;
    const on = block && !partHidden(s, x);
    const b = eye(`sb-eye-${x}`, on, !block ? `Hidden with the ${what} block` : waiting ? `The ${what} block is empty` : on ? `Hide the ${label}: its space on the page stays, empty` : `Show the ${label}`, () => {
      const rest = (s.hide ?? []).filter((y) => y !== x), next = on ? [...rest, x] : rest;
      s.hide = next.length ? next : undefined;
    }, waiting);
    b.classList.add("sb-eye");
    return b;
  };
  const listed = toc ? tool("sb-toc", ICONS.list, hidden ? "A draft is never in the Table of Contents" : s.inToc ? "Included in Table of Contents" : "Not included in Table of Contents", () => { s.inToc = !s.inToc; save(); document.getElementById("sb-toc")?.focus(); }, s.inToc && !hidden) : null;
  listed?.toggleAttribute("disabled", hidden);
  let left: HTMLElement[];
  if (COUNTED.includes(s.kind)) {
    // The number follows from the order of the book; only whether there is one is a choice.
    const numbered = isNumbered(s), number = !hidden && numbered && numberOf(s);
    const to = (v: "numbered" | "unnumbered" | "hidden", on: boolean, label: string, lead: string, tip: string, css?: string): Item => ({ label, lead, tip, css, checked: on, run: () => { if (!on) cycleState(s.id, v); } });
    left = [ico(ICONS.numbers), choice("sb-number", hidden ? "Draft" : !numbered ? UNNUMBERED : number ? `${name} ${number}` : name, "Number", number ? "Numbered automatically, in the order of the book" : "", () => [
      to("numbered", !hidden && numbered, `${name} #`, BOXED.number, "Numbered automatically, in the order of the book", "font-style:italic"),
      to("unnumbered", !hidden && !numbered, UNNUMBERED, BOXED.none, `The ${kind} has no number; the ones after it renumber`),
      to("hidden", hidden, "Draft", BOXED.draft, "Kept here, but left out of the book and its numbering"),
    ])];
  } else {
    // Other sections have no number; in the same place stands which books they are in.
    const now = EDITIONS.find((e) => e.edition === s.edition) ?? EDITIONS[0], label = (e: typeof now) => (e.edition === "draft" ? "Draft" : e.name);
    left = [ico(now.edition === "draft" ? EYE_CLOSED : now.icon), choice("sb-edition", label(now), "Included in", now.tip, () => EDITIONS.map((e) => ({ label: label(e), lead: e.edition === "draft" ? BOXED.draft : e.icon, tip: e.tip, checked: e === now, run: () => setEdition(s.id, e.edition) })))];
  }
  /** A field with the eye of its part inside it, at the left. */
  const boxed = (eye: HTMLElement | null, el: HTMLElement) => h("span", { class: `so-field${eye ? "" : " plain"}` }, eye, el);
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
  rows.push(line("title", left, titleIcon, "Title", boxed(partEye("title", "title"), field), details ?? listed));
  if (details && listed) rows[rows.length - 1].append(listed);

  const words = (x: "subtitle" | "author", label: string, placeholder: string) => {
    if (!extraShown(s, x)) return;
    const el = h("input", { class: `sb-name${x === "subtitle" ? " sb-subtitle" : ""}`, id: `sb-${x}`, type: "text", spellcheck: String(x === "subtitle"), value: s[x] ?? "", placeholder, "aria-label": placeholder });
    el.addEventListener("input", () => { adding = x; s[x] = el.value || undefined; save(); });
    el.addEventListener("keydown", (e) => { if (e.key === "Enter") el.blur(); });
    rows.push(line(x, [], ADD[x], label, boxed(partEye(x, label.toLowerCase()), el), remove(s, x, label.toLowerCase())));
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
    const box = h("span", { class: "cr-chips" }, partEye("icon", "icon"),
      shown ? h("span", { class: "sb-icon-now", title: own ? "Your image" : iconNamed((now as { name: string }).name)?.name ?? "", html: shown }) : null,
      button("sb-icon", LIBRARY, "Choose icon", "Pick a drawing from the icon library", (b) => openIconLibrary(b, now ? ("name" in now ? now.name : now.assetId) : "", (icon) => { s.icon = icon; save(); })),
      button("sb-icon-upload", UPLOAD, "Upload image", "Use an image of your own: PNG, JPEG, SVG, GIF or WebP. A small drawing prints best.", () => void uploadIcon(s)));
    rows.push(line("icon", [], ADD.icon, "Icon", box, remove(s, "icon", "icon")));
  }
  const more = showsSubtitle(s.kind) ? (["subtitle", "author", "icon"] as const).filter((x) => !extraShown(s, x)) : [];
  const add = (id: string, label: string, tip: string, run: () => void) => {
    const b = h("button", { class: "chip", type: "button", "data-add": id, title: tip }, label);
    b.addEventListener("click", run);
    return b;
  };
  const chips = more.map((x) => add(x, addName(s, x), ADD_TIP[x], () => { addExtra(x); document.getElementById(`sb-${x}`)?.focus(); }));
  // A title page: the details of the book it does not show yet.
  for (const f of fieldsFor(s.kind)) if (!s.blocks.some((b) => fieldOf(b) === f)) chips.push(add(f, BOOK_FIELD_NAMES[f], S.book!.meta[f] || "Put it on the page, ready to type in", () => {
    flushEditor();
    s.blocks = addField(s.blocks, f, S.book!.meta[f] ?? "");
    save();
    emit("select", s.id, s.blocks.findIndex((b) => fieldOf(b) === f));
  }));
  if (parts && s.blocks[0]?.type !== "blockquote") chips.push(add("quotation", "Opening quotation", "A quotation before the text begins, ready to type in", () => {
    flushEditor();
    s.blocks = [{ type: "blockquote", blocks: [{ type: "paragraph", content: [] }] }, ...s.blocks];
    emit("select", s.id, 0);
    save();
  }));
  if (chips.length) rows.push(line("add", [ico(ICONS.insert), h("span", { class: "so-add" }, "Add")], "", "", h("span", { class: "cr-chips" }, ...chips)));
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
    el.replaceChildren(lookGallery(s), h("div", { class: "sb-look-box" }, lookOptions(s)));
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
