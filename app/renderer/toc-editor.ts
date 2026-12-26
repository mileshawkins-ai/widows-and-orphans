/**
 * The contents editor: when the contents page is open, the editor shows it as a table of
 * chapter numbers, titles and page numbers. Titles are typed straight into it and change
 * across the book; Enter adds the next chapter, Tab nests an entry, the arrows move between
 * entries, and a right-click includes, numbers or moves one.
 */
import type { Inline, Section, TocColumn, TocSettings } from "../../src/model/types.js";
import { plainText } from "../../src/model/types.js";
import { fixDepths, indent, isNumbered, isTwoPage, moveDown, moveUp, outdent, parentOf, renumber, subtreeRange } from "../../src/model/outline.js";
import { tocColumns, tocEntries, tocSettings, type TocEntry } from "../../src/model/toc.js";
import { ICONS } from "./icons.js";
import { kindIcon } from "./page-icons.js";
import { popupMenu, SEP, type Item } from "./style-menu.js";
import { $, KIND_NAMES, S, changed, emit, h, info, newSectionId, on, settings } from "./state.js";

/** Set while a title is typed here, so the table isn't redrawn under the caret. */
let typing = false;

const isOpen = () => S.book?.sections.find((x) => x.id === S.current)?.kind === "toc";
const keyOf = (e: TocEntry) => `${e.section.id}:${e.block ?? ""}`;

export function initTocEditor() {
  on("outline", () => { if (!typing) redraw(); });
  on("layout", () => fillPages());
}

/** Draw (or put away) the contents table for the open section. */
export function showTocEditor() {
  const pane = $("toc-pane");
  pane.hidden = !isOpen();
  if (pane.hidden) { pane.replaceChildren(); return; }
  showTocOptions();
  drawTable();
}

/** What the contents list, in the bar above the page while its settings are open. */
export const showTocOptions = () => document.getElementById("toc-options")?.replaceChildren(optionsBar());

/** Redraw, keeping the caret where it is. */
function redraw() {
  if (!isOpen()) return;
  const el = document.activeElement as HTMLInputElement | null;
  const key = el?.classList.contains("toc-title") ? el.closest<HTMLElement>(".toc-row")!.dataset.key! : "";
  const caret = el?.selectionStart ?? 0;
  showTocEditor();
  if (key) focusRow(key, caret);
}

function focusRow(key: string, caret?: number) {
  const input = document.querySelector<HTMLInputElement>(`#toc-pane .toc-row[data-key="${CSS.escape(key)}"] .toc-title`);
  if (!input) return;
  input.focus();
  const at = Math.min(caret ?? input.value.length, input.value.length);
  input.setSelectionRange(at, at);
}

function setToc(patch: TocSettings) {
  const s = settings();
  s.toc = { ...(s.toc ?? {}), ...patch };
  changed();
  redraw();
}

function optionsBar(): HTMLElement {
  const t = tocSettings(S.book!);
  const chip = (key: "volumes" | "parts" | "chapters" | "subheadings" | "subsubheadings" | "numbers" | "pages", label: string, title: string) =>
    h("button", { class: "chip v-chip" + (t[key] ? " on" : ""), type: "button", "data-toc": key, "aria-pressed": String(t[key]), title, onclick: () => setToc({ [key]: !t[key] }) },
      label, h("span", { class: "toc-tick", "aria-hidden": "true" }, t[key] ? "\u2713" : ""));
  return h("div", { class: "cr-bar" },
    h("div", { class: "cr-row" }, h("span", { class: "lk-ico", html: ICONS.list }), h("span", { class: "cr-label" }, "Include"),
      chip("volumes", "Volumes", "List volumes"), chip("parts", "Parts", "List parts"), chip("chapters", "Chapters", "List chapters"),
      chip("subheadings", "Subheadings", "List subheadings under their chapter"), chip("subsubheadings", "Sub-subheadings", "List the second level of subheadings"),
      info("Type in the table to rename an entry everywhere in the book. Enter adds a chapter below. Tab puts an entry inside the part above, Shift+Tab takes it out. Up and Down move between titles. Right-click an entry to leave it out or change its numbering. Drag a column heading to move the column, or its edge to resize it.")),
    h("div", { class: "cr-row" }, h("span", { class: "lk-ico", html: ICONS.table }), h("span", { class: "cr-label" }, "Columns"),
      chip("numbers", "Chapter numbers", "Show the chapter-number column"), chip("pages", "Page numbers", "Show the page-number column in print (ebooks have no pages)")));
}

const COL_NAME: Record<TocColumn, string> = { number: "No.", title: "Title", page: "Page" };

function drawTable() {
  const pane = $("toc-pane");
  const book = S.book!;
  const t = tocSettings(book);
  const cols = tocColumns(t);
  pane.style.setProperty("--toc-n", `${t.numberWidth}em`);
  pane.style.setProperty("--toc-p", `${t.pageWidth}em`);
  const numbers = new Map((book.settings?.autoNumber !== false ? renumber(book.sections) : book.sections).map((x) => [x.id, x.label]));
  const head = h("div", { class: "toc-cols", role: "row" }, ...cols.map((c) => headCell(c, cols)));
  const rows = tocEntries(book, true).map((e) => row(e, cols, numbers.get(e.section.id)));
  pane.replaceChildren(head, h("div", { class: "toc-rows" }, ...rows));
  if (!rows.length) pane.append(h("p", { class: "muted" }, "Nothing is included yet."));
  fillPages();
}

const cellClass = (c: TocColumn, cols: TocColumn[]) => `toc-c toc-c-${c}` + (c === "page" && cols[cols.length - 1] === "page" ? " end" : "");

function headCell(c: TocColumn, cols: TocColumn[]): HTMLElement {
  const cell = h("div", { class: cellClass(c, cols), role: "columnheader", "data-col": c, title: "Drag to move this column" }, h("span", {}, COL_NAME[c]));
  cell.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const x0 = e.clientX;
    let to: TocColumn | null = null;
    const heads = () => [...document.querySelectorAll<HTMLElement>("#toc-pane .toc-cols .toc-c")];
    const move = (ev: PointerEvent) => {
      if (Math.abs(ev.clientX - x0) < 5) return;
      cell.classList.add("dragging");
      to = null;
      for (const o of heads()) {
        const r = o.getBoundingClientRect();
        const hit = o !== cell && ev.clientX >= r.left && ev.clientX <= r.right;
        o.classList.toggle("toc-drop", hit);
        if (hit) to = o.dataset.col as TocColumn;
      }
    };
    const up = (ev: PointerEvent) => {
      move(ev);
      window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
      cell.classList.remove("dragging");
      heads().forEach((o) => o.classList.remove("toc-drop"));
      if (!to) return;
      const order = [...tocSettings(S.book!).columns];
      const from = order.indexOf(c), dest = order.indexOf(to);
      order.splice(from, 1);
      order.splice(dest, 0, c);
      setToc({ columns: order });
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  });
  if (c === "title") return cell;
  // The edge facing the title resizes the column.
  const before = cols.indexOf(c) > cols.indexOf("title");
  const grip = h("span", { class: "toc-grip " + (before ? "left" : "right"), title: "Drag to resize the column" });
  grip.addEventListener("pointerdown", (e) => {
    e.preventDefault(); e.stopPropagation();
    const pane = $("toc-pane");
    const em = parseFloat(getComputedStyle(cell.parentElement!.nextElementSibling ?? pane).fontSize) || 16;
    const key = c === "number" ? "numberWidth" : "pageWidth";
    const w0 = tocSettings(S.book!)[key], x0 = e.clientX;
    let w = w0;
    const move = (ev: PointerEvent) => {
      w = Math.round(Math.max(1.5, Math.min(8, w0 + ((ev.clientX - x0) * (before ? -1 : 1)) / em)) * 10) / 10;
      pane.style.setProperty(c === "number" ? "--toc-n" : "--toc-p", `${w}em`);
    };
    const up = () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); if (w !== w0) setToc({ [key]: w }); };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
  });
  cell.append(grip);
  return cell;
}

function row(e: TocEntry, cols: TocColumn[], label: string | undefined): HTMLElement {
  const s = e.section;
  const part = !e.heading && (s.kind === "part" || s.kind === "volume");
  const input = h("input", {
    class: "toc-title", spellcheck: "true", value: e.heading ? plainText(e.heading.content) : s.title ?? "",
    placeholder: part ? "Title" : s.kind === "chapter" ? (label ? `Chapter ${label}` : "Untitled chapter") : KIND_NAMES[s.kind] ?? "Title",
    "aria-label": e.heading ? "Subheading" : `${KIND_NAMES[s.kind] ?? "Section"} title`,
  }) as HTMLInputElement;
  input.addEventListener("input", () => {
    if (e.heading) e.heading.content = retitle(e.heading.content, input.value);
    else s.title = input.value || undefined;
    typing = true;
    emit("outline");
    typing = false;
    changed();
  });
  input.addEventListener("keydown", (ev) => onKey(ev, e, input));
  const cells: Record<TocColumn, () => HTMLElement> = {
    number: () => h("div", { class: cellClass("number", cols) }, part || e.heading ? "" : s.kind === "chapter" ? label ?? "" : ""),
    title: () => h("div", { class: cellClass("title", cols) }, part ? h("span", { class: "toc-part" }, `${KIND_NAMES[s.kind]}${label ? ` ${label}` : ""}`) : "", input),
    page: () => h("div", { class: cellClass("page", cols) }),
  };
  const li = h("div", { class: `toc-row kind-${e.heading ? "heading" : s.kind}` + (e.included ? "" : " out"), "data-key": keyOf(e), style: `--d:${e.depth}`, title: e.included ? undefined : "Not in the contents (right-click to include it)" },
    // A part's name runs from the number column, as it is printed.
    ...cols.filter((c, i) => !(part && c === "number" && cols[i + 1] === "title")).map((c) => cells[c]()));
  li.addEventListener("contextmenu", (ev) => { ev.preventDefault(); rowMenu(e, { x: ev.clientX, y: ev.clientY }); });
  return li;
}

/** New words for a subheading; its footnotes and index markers stay, after the text. */
function retitle(content: Inline[], text: string): Inline[] {
  const first = content.find((i) => i.type === "text");
  const marks = first?.type === "text" && content.filter((i) => i.type === "text").length === 1 ? first.marks : undefined;
  return [...(text ? [{ type: "text" as const, text, ...(marks ? { marks } : {}) }] : []), ...content.filter((i) => i.type !== "text" && i.type !== "line-break")];
}

function onKey(ev: KeyboardEvent, e: TocEntry, input: HTMLInputElement) {
  const book = S.book!;
  const s = e.section;
  if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
    const all = [...document.querySelectorAll<HTMLInputElement>("#toc-pane .toc-title")];
    const next = all[all.indexOf(input) + (ev.key === "ArrowDown" ? 1 : -1)];
    if (next) { const at = Math.min(input.selectionStart ?? 0, next.value.length); next.focus(); next.setSelectionRange(at, at); }
    ev.preventDefault();
  } else if (ev.key === "Enter") {
    ev.preventDefault();
    addAfter(e);
  } else if (ev.key === "Tab") {
    ev.preventDefault();
    if (e.heading) return;
    nest(s, ev.shiftKey ? "out" : "in", input);
  } else if (ev.key === "Escape") {
    input.blur();
  } else if (ev.key === "Backspace" && !input.value && !e.heading && s.kind === "chapter" && !s.blocks.length) {
    // An empty new chapter: Backspace takes it away again.
    ev.preventDefault();
    const list = tocEntries(book, true);
    const prev = list[list.findIndex((x) => keyOf(x) === keyOf(e)) - 1];
    book.sections.splice(book.sections.indexOf(s), 1);
    commit(prev ? keyOf(prev) : "");
  }
}

function commit(focus: string) {
  emit("outline");
  changed();
  if (focus) focusRow(focus);
}

/** Enter: a new chapter straight after this entry (inside it, for a part or volume). */
function addAfter(e: TocEntry) {
  const book = S.book!;
  book.sections = fixDepths(book.sections);
  const i = book.sections.findIndex((x) => x.id === e.section.id);
  const s = book.sections[i];
  const inside = s.kind === "part" || s.kind === "volume";
  const body = s.matter === "body";
  const at = inside ? i + 1 : subtreeRange(book.sections, i)[1];
  const next: Section = { id: newSectionId(), kind: body ? "chapter" : "uncategorized", matter: s.matter, depth: s.depth! + (inside ? 1 : 0), inToc: true, blocks: [] };
  book.sections.splice(at, 0, next);
  commit(`${next.id}:`);
}

/** Tab and Shift+Tab: into the part above, or out of it. Chapters only go inside parts and volumes. */
function nest(s: Section, dir: "in" | "out", el: HTMLElement) {
  const book = S.book!;
  const i = book.sections.findIndex((x) => x.id === s.id);
  const next = (dir === "in" ? indent : outdent)(book.sections, i);
  const ok = next && (dir === "out" || ["part", "volume"].includes(parentOf(next, i)?.kind ?? ""));
  if (!next || !ok) { el.classList.remove("nope"); void el.offsetWidth; el.classList.add("nope"); return; }
  book.sections = next;
  commit(`${s.id}:`);
}

function rowMenu(e: TocEntry, at: { x: number; y: number }) {
  const book = S.book!;
  const id = e.section.id;
  const sec = () => S.book!.sections.find((x) => x.id === id)!;
  const done = () => { emit("outline"); changed(); };
  if (e.heading) {
    const hd = e.heading;
    popupMenu(() => [
      { label: "Include in Table of Contents", lead: ICONS.list, checked: !hd.noToc, run: () => { hd.noToc = hd.noToc ? undefined : true; done(); }, keepOpen: true },
      SEP,
      { label: "Go to this subheading", lead: ICONS.heading, run: () => emit("select", id, e.block) },
    ], at);
    return;
  }
  const numberable = ["chapter", "part", "volume"].includes(e.section.kind);
  const move = (fn: typeof moveUp) => () => { const n = fn(book.sections, book.sections.findIndex((x) => x.id === id)); if (n) { book.sections = n; done(); } };
  popupMenu((): Item[] => [
    { label: "Include in Table of Contents", lead: ICONS.list, checked: sec().inToc, run: () => { sec().inToc = !sec().inToc; done(); }, keepOpen: true },
    ...(numberable ? [{ label: "Numbered", lead: ICONS.numbers, checked: isNumbered(sec()), run: () => { const x = sec(); x.numbered = !isNumbered(x); if (!x.numbered) x.label = undefined; done(); }, keepOpen: true }] : []),
    SEP,
    { label: "Move up", lead: ICONS.up, run: move(moveUp), keepOpen: true },
    { label: "Move down", lead: ICONS.down, run: move(moveDown), keepOpen: true },
    { label: "Put inside the part above", lead: ICONS.right, note: "Tab", run: () => { const el = document.querySelector<HTMLElement>(`#toc-pane .toc-row[data-key="${CSS.escape(`${id}:`)}"] .toc-title`); if (el) nest(sec(), "in", el); }, keepOpen: true },
    { label: "Take out of its part", lead: ICONS.left, note: "Shift+Tab", run: () => { const el = document.querySelector<HTMLElement>(`#toc-pane .toc-row[data-key="${CSS.escape(`${id}:`)}"] .toc-title`); if (el) nest(sec(), "out", el); }, keepOpen: true },
    SEP,
    { label: "Open in the editor", lead: kindIcon(sec().kind), run: () => emit("select", id) },
  ], at);
}

/** The page number printed on a section's first page, from the last layout: body pages count from 1, front matter has none. */
export function folioOf(id: string, page = S.sectionPages[id]?.page): string {
  const secs = S.book!.sections;
  const firstBody = secs.find((s) => s.matter !== "front");
  const at = firstBody && S.sectionPages[firstBody.id]?.page;
  // A two-page part counts from its title page, on the right.
  const start = at && isTwoPage(firstBody) ? at + 1 : at;
  const own = secs.find((x) => x.id === id);
  const p = page && own && isTwoPage(own) ? page + 1 : page;
  return p && start && p >= start ? String(p - start + 1) : "";
}

function fillPages() {
  if (!isOpen()) return;
  for (const el of document.querySelectorAll<HTMLElement>("#toc-pane .toc-row")) {
    const cell = el.querySelector<HTMLElement>(".toc-c-page");
    if (!cell) continue;
    const cut = el.dataset.key!.lastIndexOf(":");
    const id = el.dataset.key!.slice(0, cut), block = el.dataset.key!.slice(cut + 1);
    let page = S.sectionPages[id]?.page;
    if (block !== "") for (const b of S.pageBreaks) if (b.id === id && (b.block < Number(block) || (b.block === Number(block) && b.offset <= 0))) page = b.page;
    cell.textContent = el.classList.contains("out") ? "" : folioOf(id, page);
  }
}
