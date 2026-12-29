/**
 * Contents tab: the book's navigator. Front matter, body and back matter as
 * collapsible groups; volumes, parts and chapters nested by depth; subheadings
 * under chapters. Entries are dragged by their handle, renamed with a double click, deleted
 * with the Delete key, and moved to a left or right-hand page by a click on their page icon;
 * their menus are in section-menu.ts.
 */
import { settingsAsterisk } from "../../src/util/asterisk.js";
import type { Matter, Section, SectionKind } from "../../src/model/types.js";
import { NOT_IN_TOC } from "../../src/model/change-kind.js";
import { fieldsFor, titleBlocks } from "../../src/model/title-blocks.js";
import { isNumbered, isTwoPage, renumber, openAsBook, fixDepths, indent, outdent, moveAcross, moveDown, moveUp, sectionDepths, subtreeRange, bookStart } from "../../src/model/outline.js";
import { plain } from "./convert.js";
import { EYE, EYE_OFF } from "../../src/render/eye-icons.js";
import { ICONS, NO_NUMBER } from "./icons.js";
import { ICON_NOTE_TAG } from "./note-tags.js";
import { coverOpen, showCover, pickCover } from "./cover.js";
import { kindIcon, pageDetail } from "./page-icons.js";
import { cycleState, deleteSection, EDITIONS, entryMenu, nextState, starMenu, startOf, swapArrow, switchSide, switchTip } from "./section-menu.js";
import { popupMenu, SEP, type Item } from "./style-menu.js";
import { $, KIND_NAMES, S, changed, emit, h, newSectionId, on, sectionName } from "./state.js";

const GROUPS: { matter: Matter; name: string; add: SectionKind[] }[] = [
  { matter: "front", name: "Front matter", add: ["half-title", "title-page", "copyright", "dedication", "epigraph", "testimonials", "toc"] },
  { matter: "body", name: "Body", add: ["chapter", "part", "volume"] },
  { matter: "back", name: "Back matter", add: ["endnotes", "acknowledgements", "about-author", "also-by"] },
];

interface NamedPage { title: string; note?: string; kind?: SectionKind; with?: Partial<Section>; where?: "start" | "end" }
/** Pages known by their title: added ready named, where they usually stand. */
const NAMED: Record<Matter, { label: string; pages: NamedPage[] }> = {
  front: { label: "Introductions", pages: [{ title: "Foreword", note: "by someone else" }, { title: "Preface" }, { title: "Introduction" }, { title: "Author\u2019s Note" }] },
  body: { label: "Prologue or epilogue", pages: [
    { title: "Prologue", note: "before chapter one", kind: "chapter", with: { numbered: false }, where: "start" },
    { title: "Interlude", kind: "chapter", with: { numbered: false } },
    { title: "Epilogue", note: "after the last chapter", kind: "chapter", with: { numbered: false }, where: "end" },
  ] },
  back: { label: "More pages", pages: [{ title: "Afterword" }, { title: "The Next Book", note: "an advertisement", with: { layout: "centred", inToc: false } }, { title: "Glossary" }, { title: "Bibliography" }, { title: "Further Reading" }] },
};

/** Chapter, part and volume numbers as the book will print them, by section id. */
let numbers = new Map<string, string>();
const groupCollapsed: Record<string, boolean> = JSON.parse(localStorage.getItem("nav-groups") ?? "{}");
/** Entries whose children are folded away. */
const folded = new Set<string>();
/** A chapter just added from the editor: its row lights up for a moment. The list is drawn anew meanwhile, so the time counts. */
let fresh = { id: "", at: 0 };
const FRESH_MS = 2200;
export function showFresh(id: string) {
  fresh = { id, at: Date.now() };
  // What it stands in opens, or it could not be seen.
  const secs = fixDepths(S.book!.sections), i = secs.findIndex((x) => x.id === id);
  for (let d = secs[i].depth!, n = i - 1; n >= 0 && d > 0; n--) if (secs[n].depth! < d) { folded.delete(secs[n].id); d = secs[n].depth!; }
  requestAnimationFrame(() => document.querySelector(`#nav .row[data-id="${CSS.escape(id)}"]`)?.scrollIntoView({ block: "nearest" }));
}
/** Chapters whose subheadings are shown. */
const showSubs = new Set<string>();

export function initNavigator() {
  on("book-opened", () => { folded.clear(); showSubs.clear(); render(); });
  on("outline", render);
  on("cover", () => markActive());
  on("select", () => markActive());
  on("content", () => { if (showSubs.has(S.current)) render(); });
  on("layout", render);
  on("tags", () => { const n = document.querySelector("#nav .notes-count"); if (n) n.textContent = tagCount(); });
  initKeys();
}

/** Folded, with other entries inside. */
const isFolded = (id: string) => {
  const secs = S.book!.sections, i = secs.findIndex((x) => x.id === id);
  return i >= 0 && folded.has(id) && subtreeRange(secs, i)[1] > i + 1;
};

/** Delete removes the chosen entry, F2 renames it: only while the sidebar was the last thing used, never while typing. */
function initKeys() {
  let here = false;
  document.addEventListener("pointerdown", (e) => { here = !!(e.target as HTMLElement).closest("#nav .row[data-id]:not(.sub)"); }, true);
  window.addEventListener("blur", () => { here = false; }); // e.g. a click in the preview
  document.addEventListener("keydown", (e) => {
    const el = document.activeElement as HTMLElement | null;
    const inRow = !!el?.closest("#nav .row[data-id]");
    if (!S.book || !(here || inRow) || e.ctrlKey || e.metaKey || e.altKey || (el && el !== document.body && !inRow) || el?.matches("input")) return;
    if (document.querySelector(".smenu, dialog[open]") || coverOpen()) return;
    const id = (inRow && el!.closest<HTMLElement>(".row")!.dataset.id) || S.current;
    if (e.key === "Delete" || (e.key === "Backspace" && /Mac/.test(navigator.platform))) { e.preventDefault(); void deleteSection(id, isFolded(id)); }
    if (e.key === "F2") { e.preventDefault(); rename(id); }
  });
}

/** Type a new name in the entry itself. A title page is only called what it is: the book's title is changed on the page or in Book details. */
function rename(id: string) {
  const s = S.book!.sections.find((x) => x.id === id);
  const el = document.querySelector<HTMLElement>(`#nav .row[data-id="${CSS.escape(id)}"] .name`);
  if (!s || !el || fieldsFor(s.kind).length) return;
  const input = h("input", { class: "name-edit", value: s.title ?? "", placeholder: s.kind === "chapter" ? "Untitled" : KIND_NAMES[s.kind], "aria-label": "Name" }) as HTMLInputElement;
  let over = false;
  const end = (keep: boolean) => {
    if (over) return;
    over = true;
    renaming = false;
    const v = input.value.trim();
    if (keep && v !== (s.title ?? "")) { const x = S.book!.sections.find((y) => y.id === id); if (x) { x.title = v || undefined; emit("outline"); changed(); } }
    render();
  };
  input.addEventListener("keydown", (e) => { e.stopPropagation(); if (e.key === "Enter" || e.key === "Escape") { e.preventDefault(); end(e.key === "Enter"); } });
  for (const ev of ["click", "dblclick", "pointerdown", "contextmenu"]) input.addEventListener(ev, (e) => e.stopPropagation());
  input.addEventListener("blur", () => end(true));
  renaming = true;
  el.replaceWith(input);
  input.focus();
  input.select();
}
let renaming = false;

const ONE_PAGE: SectionKind[] = ["half-title", "title-page", "copyright", "dedication", "epigraph", "full-page-image"];

/**
 * The entry's page icon: a small split square (left and right page). The page the entry
 * starts on is white with a hint of its layout; the facing page is a faint outline, or a
 * dotted outline with a dotted cross where the book has no page (before page 1, after a
 * last entry that is one left-hand page).
 */
/** The entry settings button: an asterisk. */
const ASTERISK = settingsAsterisk(14);

function startIcon(s: Section, index: number): { svg: string; title: string } {
  const at = S.sectionPages[s.id];
  const rule = bookStart(S.book! as never, index);
  const side: "left" | "right" | "either" = at ? at.side : rule;
  const spread = s.kind === "full-page-image" && !!s.image?.spread;
  const single = !spread && (at ? at.pages === 1 : ONE_PAGE.includes(s.kind));
  const L = 1.5, R = 11, W = 9.5, T = 1.5, H = 13;
  const frame = (x: number) => `<rect x="${x}" y="${T}" width="${W}" height="${H}" rx="0.8" fill="#fff" stroke="currentColor" stroke-width="0.8"/>`;
  const detail = (x: number) => pageDetail(s.kind, x);
  const realSide = side === "either" ? "right" : side;
  let body: string;
  const twoPage = isTwoPage(s);
  if (spread) body = frame(L) + detail(L) + frame(R) + detail(R);
  // A two-page part: both pages are the part's, so both are white; the title is on the right.
  else if (twoPage) body = frame(L) + frame(R) + detail(R);
  else {
    // The start page is white; the facing page of the theoretical spread is shaded, with a thin, faint outline. Where the book has no
    // page there (before page 1, or after a last entry that is one left-hand page), a dotted
    // outline with a dotted cross.
    const other = realSide === "right" ? L : R;
    const none = realSide === "right" ? !!at && at.page === 1 : !!at && at.last && at.pages === 1;
    const facing = none
      ? `<rect x="${other}" y="${T}" width="${W}" height="${H}" rx="0.8" fill="none" stroke="currentColor" stroke-width="0.7" stroke-dasharray="1.1 1" opacity="0.55"/><path d="M${other + 1.2} ${T + 1.2}L${other + W - 1.2} ${T + H - 1.2}M${other + W - 1.2} ${T + 1.2}L${other + 1.2} ${T + H - 1.2}" stroke="currentColor" stroke-width="0.6" stroke-dasharray="1 1" opacity="0.5"/>`
      : `<rect class="facing" x="${other}" y="${T}" width="${W}" height="${H}" rx="0.8" fill="#e2dbcd" stroke="currentColor" stroke-width="0.8" stroke-opacity="0.3"/>`;
    body = facing + (realSide === "right" ? frame(R) + detail(R) : frame(L) + detail(L));
  }
  const where = side === "either" ? "the next page" : `a ${side}-hand page`;
  const page = at ? ` (page ${at.page})` : "";
  const before = realSide === "right" && at ? (at.page === 1 ? "; no page before it" : at.blankBefore ? "; a blank page faces it" : "; the previous text ends opposite") : "";
  const rulePart = s.start ? "; chosen for this entry" : "";
  const title = spread ? `Double-page spread${page}` : twoPage ? `Two-page opening: a left-hand page facing the title${at ? ` (pages ${at.page}\u2013${at.page + 1})` : ""}` : single ? `One ${side === "either" ? "" : side + "-hand "}page${page}${before}${rulePart}` : `Starts on ${where}${page}${before}${rulePart}`;
  // Square: the spread is drawn taller, strokes kept at their width.
  const { side: from, locked } = startOf(s);
  return { svg: `<svg viewBox="0 0 22 22" width="19" height="19" aria-hidden="true" class="start-svg"><g transform="scale(1 1.375)">${body}${locked ? "" : swapArrow(from)}</g></svg>`, title: locked ? title : `${switchTip(s)}. ${title}` };
}

function headingsOf(s: Section) {
  return s.blocks.map((b, i) => ({ b, i })).filter(({ b }) => b.type === "heading") as { b: Extract<Section["blocks"][number], { type: "heading" }>; i: number }[];
}

export function render() {
  if (dragging) { renderPending = true; return; }
  if (renaming) return; // it is drawn again when the name is done
  const root = $("nav");
  root.innerHTML = "";
  const book = S.book;
  if (!book) return;
  const depths = sectionDepths(book.sections);
  numbers = new Map((book.settings?.autoNumber !== false ? renumber(book.sections) : book.sections).filter((x) => isNumbered(x) && x.label).map((x) => [x.id, x.label!]));
  sizeNumbers(root);
  root.append(coverGroup());

  for (const g of GROUPS) {
    const items = book.sections.map((s, i) => ({ s, i, d: depths[i] })).filter(({ s }) => s.matter === g.matter);
    const collapsed = !!groupCollapsed[g.matter];
    const head = h("div", { class: "acc-head" + (collapsed ? " collapsed" : "") },
      h("button", {
        class: "acc-toggle", "aria-expanded": String(!collapsed),
        onclick: () => { groupCollapsed[g.matter] = !collapsed; localStorage.setItem("nav-groups", JSON.stringify(groupCollapsed)); render(); },
      }, h("span", { class: "chev", html: ICONS.chevron }), h("span", { class: "acc-name" }, g.name)),
    );
    const list = h("ul", { class: "tree", role: "tree", "data-matter": g.matter });
    if (!collapsed) {
      let hideBelow = Infinity; // depth below which entries are folded away
      for (const { s, i, d } of items) {
        if (d > hideBelow) continue;
        hideBelow = Infinity;
        const [, end] = subtreeRange(book.sections, i);
        const hasKids = end > i + 1;
        const subs = s.kind === "chapter" || s.kind === "uncategorized" ? headingsOf(s) : [];
        const expandable = hasKids || subs.length > 0;
        const open = hasKids ? !folded.has(s.id) : showSubs.has(s.id);
        if (hasKids && !open) hideBelow = d;
        list.append(row(s, i, d, expandable, open, hasKids));
        if (open && subs.length) {
          for (const { b, i: bi } of subs) {
            list.append(h("li", { class: `row sub lvl${b.level}`, style: `--d:${d + 1 + (b.level - 2) * 0.6}`, onclick: () => emit("select", s.id, bi) },
              h("span", { class: "twist" }), numberSlot(), h("span", { class: "kind-ico", html: ICONS.heading }), h("span", { class: "name" }, plain(b.content) || "Untitled heading")));
          }
        }
      }
      if (!items.length) list.append(h("li", { class: "empty" }, "Nothing here yet. Use Add below to add a page."));
    }
    root.append(h("div", { class: "acc" + (collapsed ? " collapsed" : ""), "data-matter": g.matter }, head, list));
  }
  // One Add button for the whole book: below the contents, or wherever it was dragged to.
  const add = addButton();
  const docked = dock && book.sections.some((x) => x.id === dock!.after) ? root.querySelector(`.tree .row[data-id="${dock.after}"]`) : null;
  if (dock && (dock.after === null || docked)) {
    const li = h("li", { class: "nav-add-dock" }, add);
    if (docked) {
      // After the anchor's subtree rows.
      let last: Element = docked;
      const d = Number((docked as HTMLElement).style.getPropertyValue("--d") || 0);
      for (let n = docked.nextElementSibling; n && n.classList.contains("row"); n = n.nextElementSibling) {
        const nd = Number((n as HTMLElement).style.getPropertyValue("--d") || 0);
        if (n.classList.contains("sub") ? nd > d : nd > d) last = n; else break;
      }
      last.after(li);
    } else root.querySelector(`.tree[data-matter="${dock.matter}"]`)?.prepend(li);
  } else { dock = null; root.append(add); }
  root.append(notesRow());
  markActive();
}

/** Last of all, in italics: the way to the author's own note tags. It is no page of the book, unlike the Notes page. */
function notesRow() {
  const open = () => { showCover(true, "notes"); markActive(); };
  return h("div", { class: "row notes-row", role: "button", tabindex: "0", title: "All your note tags in one place. Private: never in the finished book.", onclick: open,
    onkeydown: (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } } },
  h("span", { class: "twist" }), numberSlot(), h("span", { class: "start-ico", html: ICON_NOTE_TAG }), h("span", { class: "name" }, "Notes index"), h("span", { class: "notes-count" }, tagCount()));
}
const tagCount = () => String((S.book?.sections ?? []).reduce((n, s) => n + (s.tags?.length ?? 0), 0) || "");

// ------------------------------------------------------------------ the Add button and where it adds

/** Where new pages go: after this section (null: at the start of the group). Unset: the usual place. */
let dock: { matter: Matter; after: string | null } | null = null;

function addButton() {
  const grip = h("span", { class: "nav-add-grip", title: "Drag to put Add somewhere else in the contents: new pages then go there", "aria-hidden": "true",
    html: `<svg viewBox="0 0 6 14" width="6" height="14" aria-hidden="true"><g fill="currentColor"><circle cx="1.5" cy="2" r="1"/><circle cx="4.5" cy="2" r="1"/><circle cx="1.5" cy="5.3" r="1"/><circle cx="4.5" cy="5.3" r="1"/><circle cx="1.5" cy="8.6" r="1"/><circle cx="4.5" cy="8.6" r="1"/><circle cx="1.5" cy="11.9" r="1"/><circle cx="4.5" cy="11.9" r="1"/></g></svg>` });
  const b = h("button", { class: "nav-add" + (dock ? " docked" : ""), id: "nav-add", type: "button", "aria-haspopup": "menu",
    title: dock ? "Add a page here" : "Add a page",
    onclick: (e: MouseEvent) => { if ((e.target as HTMLElement).closest(".nav-add-grip, .nav-add-home")) return; addMenu(e.currentTarget as HTMLElement); } },
    grip, h("span", { class: "nav-add-ico", html: ICONS.plus }), "Add",
    dock ? h("span", { class: "nav-add-home", role: "button", title: "Put Add back at the bottom", onclick: (e: MouseEvent) => { e.stopPropagation(); dock = null; render(); } }, "\u00d7") : "");
  grip.addEventListener("pointerdown", (e) => startAddDrag(e, b));
  return b;
}

function startAddDrag(e: PointerEvent, btn: HTMLElement) {
  e.preventDefault(); e.stopPropagation();
  const root = $("nav");
  const line = h("div", { class: "nav-add-line" });
  document.body.append(line);
  btn.classList.add("dragging-add");
  let target: { matter: Matter; after: string | null } | null | "bottom" = null;
  const move = (ev: PointerEvent) => {
    const rows = [...root.querySelectorAll<HTMLElement>(".tree .row:not(.sub), .acc-head")];
    let best: HTMLElement | null = null;
    for (const r of rows) { const b = r.getBoundingClientRect(); if (ev.clientY >= b.top - 4) best = r; }
    const lastTree = [...root.querySelectorAll<HTMLElement>(".acc")].pop();
    if (lastTree && ev.clientY > lastTree.getBoundingClientRect().bottom + 4) best = null;
    if (!best) { target = "bottom"; const b = (lastTree ?? root).getBoundingClientRect(); place(b.bottom + 2, b.left + 12, b.width - 24); return; }
    const b = best.getBoundingClientRect();
    if (best.classList.contains("acc-head")) {
      const matter = best.parentElement!.dataset.matter as Matter;
      target = { matter, after: null };
    } else {
      const id = best.dataset.id!;
      const sec = S.book!.sections.find((x) => x.id === id);
      target = sec ? { matter: sec.matter, after: id } : null;
    }
    place(b.bottom, b.left + 12, b.width - 24);
  };
  const place = (y: number, x: number, w: number) => Object.assign(line.style, { top: `${y - 1}px`, left: `${x}px`, width: `${w}px` });
  const up = () => {
    window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
    line.remove(); btn.classList.remove("dragging-add");
    if (target === "bottom") dock = null; else if (target) dock = target;
    render();
  };
  window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
}

/** The column of numbers, flush right against the page icons; every row has it, so the icons line up. */
const numberSlot = (pill: HTMLElement | null = null) => h("span", { class: "num-slot" }, pill);
/** As wide as the longest number in the book. */
function sizeNumbers(root: HTMLElement) {
  const secs = S.book!.sections, chars = Math.max(0, ...secs.filter((s) => s.kind === "chapter").map((s) => (numbers.get(s.id) ?? "").length));
  root.style.setProperty("--num-w", `${Math.max(16, Math.ceil(3 + chars * 6.8))}px`);
}

function row(s: Section, index: number, depth: number, expandable: boolean, open: boolean, hasKids: boolean) {
  const book = S.book!;
  const kindName = KIND_NAMES[s.kind]?.toLowerCase() ?? "";
  const edition = s.edition && EDITIONS.find((x) => x.edition === s.edition);
  const draft = s.edition === "draft";
  // Beside the page icon stands a chapter's number, a dotted circle when it has none, or the eye of a draft; a click
  // goes on to the next of the three. Other sections are only shown or hidden: their eye waits for the pointer
  // (a plain section, which stands among the chapters, has the circle until then).
  const label = numbers.get(s.id), chapter = s.kind === "chapter", plainSection = s.kind === "uncategorized";
  const state = draft ? "Draft content (hidden): kept here, but left out of the book." : !chapter ? "In the book." : !isNumbered(s) ? "Uncategorised: no number." : label ? `Numbered: chapter ${label}.` : "Numbered.";
  const next = { numbered: "put it back, with a number", unnumbered: "make it uncategorised, without a number; the ones after it renumber", hidden: "hide it: a draft, left out of the book", shown: "put it back" }[nextState(s)];
  const pill = h("button", {
    class: "num-pill" + (draft ? " is-draft" : !chapter ? ` is-shown${plainSection ? " circled" : ""}` : label ? "" : " off"), type: "button",
    title: `${state} Click to ${next}.`, "aria-label": `${state} Click to ${next}.`,
    ...(draft ? { html: EYE_OFF } : !chapter ? { html: (plainSection ? NO_NUMBER : "") + EYE } : label ? {} : { html: NO_NUMBER }),
    onclick: (e: MouseEvent) => { e.stopPropagation(); cycleState(s.id); },
  }, ...(!draft && chapter && label ? [label] : []));
  const isFresh = fresh.id === s.id && Date.now() - fresh.at < FRESH_MS;
  const ico = startIcon(s, index);
  const openMenu = (at: { x: number; y: number }) => { emit("select", s.id); entryMenu(s.id, at, () => isFolded(s.id)); };
  const li = h("li", {
    class: `row kind-${s.kind}` + (s.inToc ? "" : " not-in-toc") + (s.edition === "draft" ? " draft" : "") + (isFresh ? " fresh" : ""), "data-id": s.id, "data-depth": depth, style: `--d:${depth}${isFresh ? `;--since:-${Date.now() - fresh.at}ms` : ""}`, role: "treeitem", tabindex: 0,
    onclick: () => { if (justDragged) return; emit("select", s.id); },
    // Drag by any part of the entry: a move of a few pixels with the button held starts it.
    onpointerdown: (e: PointerEvent) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest("button, input, .grip")) return;
      const x0 = e.clientX, y0 = e.clientY, el = e.currentTarget as HTMLElement;
      const mv = (ev: PointerEvent) => {
        if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
        off();
        startDrag(ev, s.id, el);
      };
      const off = () => { window.removeEventListener("pointermove", mv); window.removeEventListener("pointerup", off); };
      window.addEventListener("pointermove", mv);
      window.addEventListener("pointerup", off);
    },
    ondblclick: (e: MouseEvent) => { if ((e.target as HTMLElement).closest("button, .grip, .start-ico")) return; rename(s.id); },
    oncontextmenu: (e: MouseEvent) => { e.preventDefault(); openMenu({ x: e.clientX, y: e.clientY }); },
    onkeydown: (e: KeyboardEvent) => {
      // Menu key / Shift+F10: the same menu as a right-click.
      if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
        e.preventDefault();
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        openMenu({ x: r.left + 40, y: r.bottom });
        return;
      }
      // Keyboard alternative to dragging: Alt+Up / Alt+Down, and Alt+Right / Alt+Left to go into the entry above or out of it.
      const move = { ArrowUp: moveUp, ArrowDown: moveDown, ArrowRight: indent, ArrowLeft: outdent }[e.key];
      if (!e.altKey || !move) return;
      e.preventDefault();
      const next = move(book.sections, index);
      if (!next) return;
      book.sections = next;
      emit("outline");
      changed();
      document.querySelector<HTMLElement>(`#nav .row[data-id="${CSS.escape(s.id)}"]`)?.focus();
    },
  },
  h("button", {
    class: "twist" + (open ? " open" : ""), title: expandable ? (open ? "Collapse" : "Expand") : undefined, disabled: !expandable, html: expandable ? ICONS.chevron : "",
    onclick: (e: MouseEvent) => {
      e.stopPropagation();
      const set = hasKids ? folded : showSubs;
      if (hasKids ? open : !open) set.add(s.id); else set.delete(s.id);
      if (!hasKids && open) showSubs.delete(s.id);
      render();
    },
  }),
  h("span", {
    class: "grip", title: "Drag to move (or Alt+\u2191 / Alt+\u2193)", "aria-hidden": "true",
    html: `<svg viewBox="0 0 6 16" width="6" height="16" fill="currentColor"><circle cx="1.6" cy="4" r="0.9"/><circle cx="4.4" cy="4" r="0.9"/><circle cx="1.6" cy="8" r="0.9"/><circle cx="4.4" cy="8" r="0.9"/><circle cx="1.6" cy="12" r="0.9"/><circle cx="4.4" cy="12" r="0.9"/></svg>`,
    onpointerdown: (e: PointerEvent) => startDrag(e, s.id),
    onclick: (e: MouseEvent) => e.stopPropagation(),
  }),
  numberSlot(pill),
  h("span", { class: "start-ico" + (s.start ? " overridden" : "") + (startOf(s).locked ? "" : " swaps"), title: ico.title, html: ico.svg,
    onclick: (e: MouseEvent) => { if (justDragged || startOf(s).locked) return; e.stopPropagation(); switchSide(s); } }),
  h("span", { class: "name", title: sectionName(s).toLowerCase() === kindName ? sectionName(s) : `${sectionName(s)} (${kindName})` }, sectionName(s)),
  edition && !draft ? h("span", { class: "in-edition", title: `${edition.name}: ${edition.tip.charAt(0).toLowerCase()}${edition.tip.slice(1)}`, html: edition.icon }) : null,
  h("span", { class: "actions" },
    h("button", { class: "icon-btn gear", title: "Section customisations", "aria-label": `Settings for ${sectionName(s)}`, html: ASTERISK, onclick: (e: MouseEvent) => { e.stopPropagation(); const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); starMenu(s.id, { x: r.right + 4, y: r.top - 4 }, () => isFolded(s.id)); } }),
  ));
  return li;
}

function markActive() {
  document.querySelectorAll("#nav .row.active").forEach((x) => x.classList.remove("active"));
  const c = coverOpen();
  if (c) document.querySelector(c === "notes" ? "#nav .notes-row" : c === "print" ? "#nav .row.print-cover-row" : "#nav .row.cover-row")?.classList.add("active");
  else document.querySelector(`#nav .row[data-id="${CSS.escape(S.current)}"]`)?.classList.add("active");
}

/** "Cover" above front matter: one entry that opens the ebook cover page. */
function coverGroup() {
  const book = S.book!;
  const collapsed = !!groupCollapsed.cover;
  const asset = book.meta.cover ? book.assets[book.meta.cover] : undefined;
  const head = h("div", { class: "acc-head" + (collapsed ? " collapsed" : "") },
    h("button", {
      class: "acc-toggle", "aria-expanded": String(!collapsed),
      onclick: () => { groupCollapsed.cover = !collapsed; localStorage.setItem("nav-groups", JSON.stringify(groupCollapsed)); render(); },
    }, h("span", { class: "chev", html: ICONS.chevron }), h("span", { class: "acc-name" }, "Cover")));
  // Drawn in the same square as the page icons below, on the right-hand page, so it lines up.
  const page = `x="11" y="1.5" width="9.5" height="13"`;
  const inner = asset?.url
    ? `<image href="${asset.url.replace(/"/g, "&quot;")}" ${page} preserveAspectRatio="xMidYMid slice"/><rect ${page} rx="0.8" fill="none" stroke="rgba(60,45,20,0.3)" stroke-width="1"/>`
    : `<rect ${page} rx="0.8" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="1.6 1.3"/><path class="thumb-plus" d="M15.75 5.5v5M13.25 8h5" stroke="currentColor" stroke-width="1.1" stroke-linecap="round"/>`;
  const thumb = h("span", { class: "start-ico cover-thumb" + (asset?.url ? "" : " no-cover"), title: asset?.url ? "Ebook cover" : "Upload the ebook cover (JPEG)",
    onclick: asset?.url ? undefined : (e: MouseEvent) => { e.stopPropagation(); showCover(true); markActive(); void pickCover(); }, html: `<svg viewBox="0 0 22 22" width="19" height="19" aria-hidden="true" class="start-svg"><g transform="scale(1 1.375)">${inner}</g></svg>` });
  const list = h("ul", { class: "tree", role: "tree" });
  if (!collapsed) list.append(h("li", { class: "row cover-row", role: "treeitem", tabindex: "0", onclick: () => { showCover(true); markActive(); } },
    h("span", { class: "twist" }), h("span", { class: "grip", style: "visibility:hidden", "aria-hidden": "true", html: `<svg width="6" height="16"></svg>` }), numberSlot(), thumb, h("span", { class: "name" }, "Ebook cover")));
  // The print cover: a wrap (back, spine, front), drawn as both halves of the square.
  const wrap = `<svg viewBox="0 0 22 22" width="19" height="19" aria-hidden="true" class="start-svg"><g transform="scale(1 1.375)"><rect x="1.5" y="1.5" width="8.3" height="13" rx="0.8" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="1.6 1.3"/><rect x="12.2" y="1.5" width="8.3" height="13" rx="0.8" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="1.6 1.3"/><rect class="spine" x="9.8" y="1.5" width="2.4" height="13" fill="none" stroke="currentColor" stroke-width="0.7" stroke-dasharray="0.6 1" opacity="0.55"/></g></svg>`;
  if (!collapsed) list.append(h("li", { class: "row cover-row print-cover-row", role: "treeitem", tabindex: "0", onclick: () => { showCover(true, "print"); markActive(); } },
    h("span", { class: "twist" }), h("span", { class: "grip", style: "visibility:hidden", "aria-hidden": "true", html: `<svg width="6" height="16"></svg>` }), numberSlot(),
    h("span", { class: "start-ico cover-thumb no-cover", html: wrap }), h("span", { class: "name" }, "Print cover")));
  return h("div", { class: "acc acc-cover" + (collapsed ? " collapsed" : "") }, head, list);
}

// ------------------------------------------------------------------ drag and drop

/** Drag an entry by its handle; a line shows where it will land (and at what depth). */
/** True while an entry is being dragged: re-rendering then would drop the drag. */
let dragging = false;
let renderPending = false;

let justDragged = false;

function startDrag(e: PointerEvent, id: string, rowEl?: HTMLElement) {
  dragging = true;
  e.preventDefault();
  e.stopPropagation();
  const book = S.book!;
  const srcRow = rowEl ?? (e.currentTarget as HTMLElement).closest<HTMLElement>(".row")!;
  const nav = $("nav");
  const indicator = h("div", { class: "drop-line" });
  document.body.append(indicator);
  srcRow.classList.add("dragging");
  document.body.classList.add("nav-dragging");
  let target: { beforeId: string | null; depth: number; matter: Matter } | null = null;
  /** The part or volume under the pointer: dropped there, the entry goes inside it, at its end. */
  let into: HTMLElement | null = null;
  const moved = book.sections.find((x) => x.id === id)!;
  const holds = (r: HTMLElement) => {
    const s = book.sections.find((x) => x.id === r.dataset.id);
    if (!s || moved.kind === "volume" || !(s.kind === "volume" || (s.kind === "part" && moved.kind !== "part"))) return false;
    const [a, b] = subtreeRange(book.sections, book.sections.indexOf(moved)), i = book.sections.indexOf(s);
    return i < a || i >= b;
  };

  /** Every place an entry can land, in every group: before each entry, and at the end of each group. */
  const gaps = () => {
    const out: { y: number; left: number; width: number; beforeId: string | null; depth: number; matter: Matter }[] = [];
    nav.querySelectorAll<HTMLElement>(".acc[data-matter]").forEach((acc) => {
      const matter = acc.dataset.matter as Matter;
      const rows = [...acc.querySelectorAll<HTMLElement>(".row[data-id]")].filter((r) => r !== srcRow);
      for (const r of rows) {
        const box = r.getBoundingClientRect();
        out.push({ y: box.top, left: box.left, width: box.width, beforeId: r.dataset.id!, depth: Number(r.dataset.depth ?? 0), matter });
      }
      const last = rows[rows.length - 1];
      const box = (last ?? acc.querySelector<HTMLElement>(".acc-head")!).getBoundingClientRect();
      out.push({ y: box.bottom, left: box.left, width: box.width, beforeId: null, depth: last ? Number(last.dataset.depth ?? 0) : 0, matter });
    });
    return out;
  };

  const move = (ev: PointerEvent) => {
    into?.classList.remove("drop-into");
    into = [...nav.querySelectorAll<HTMLElement>(".row[data-id]")].find((r) => { const b = r.getBoundingClientRect(); return r !== srcRow && ev.clientY > b.top + b.height * 0.28 && ev.clientY < b.bottom - b.height * 0.28 && holds(r); }) ?? null;
    if (into) { into.classList.add("drop-into"); indicator.hidden = true; return; }
    let best: ReturnType<typeof gaps>[number] | null = null;
    for (const g of gaps()) if (!best || Math.abs(g.y - ev.clientY) < Math.abs(best.y - ev.clientY)) best = g;
    if (!best) return;
    target = { beforeId: best.beforeId, depth: best.depth, matter: best.matter };
    indicator.style.left = `${best.left + 8 + best.depth * 16}px`;
    indicator.style.width = `${best.width - 12 - best.depth * 16}px`;
    indicator.style.top = `${best.y - 1}px`;
    indicator.hidden = false;
  };
  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
    window.removeEventListener("pointercancel", up);
    indicator.remove();
    srcRow.classList.remove("dragging");
    document.body.classList.remove("nav-dragging");
    dragging = false;
    // The click that ends a drag must not also open the entry.
    justDragged = true;
    setTimeout(() => { justDragged = false; }, 0);
    if (renderPending) { renderPending = false; render(); }
    into?.classList.remove("drop-into");
    if (into) {
      // After everything the part holds already, one level in.
      const rest = fixDepths(book.sections), a = rest.findIndex((x) => x.id === id);
      rest.splice(a, subtreeRange(rest, a)[1] - a);
      const p = rest.findIndex((x) => x.id === into!.dataset.id), after = rest[subtreeRange(rest, p)[1]];
      folded.delete(into.dataset.id!);
      target = { beforeId: after?.matter === rest[p].matter ? after.id : null, depth: rest[p].depth! + 1, matter: rest[p].matter };
    }
    if (!target) return;
    const index = book.sections.findIndex((x) => x.id === id);
    const next = moveAcross(book.sections, index, target.beforeId, target.depth, target.matter);
    if (!next) return;
    book.sections = next;
    emit("outline");
    changed();
  };
  indicator.hidden = true;
  move(e);
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
  window.addEventListener("pointercancel", up);
}

// ------------------------------------------------------------------ add

/** The Add menu: every kind of page, grouped by where it goes in the book. */
function addMenu(anchor: HTMLElement) {
  const r = anchor.getBoundingClientRect();
  const items: Item[] = [];
  GROUPS.forEach((g, gi) => {
    if (gi) items.push(SEP);
    items.push({ label: g.name, disabled: true, css: "font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#8a8f98" });
    for (const k of g.add) items.push({ label: KIND_NAMES[k] ?? k, lead: kindIcon(k), run: () => addSection(g.matter, k) });
    const named = NAMED[g.matter];
    items.push({ label: named.label, lead: kindIcon("uncategorized"), sub: () => named.pages.map((p) => ({ label: p.title!, note: p.note, lead: kindIcon(p.kind ?? "uncategorized"), run: () => addSection(g.matter, p.kind ?? "uncategorized", undefined, { title: p.title, ...p.with }, p.where) })) });
  });
  // Pages that can go anywhere: in the group where Add sits, or the open section's group.
  const here = (): Matter => dock?.matter ?? S.book?.sections.find((x) => x.id === S.current)?.matter ?? "body";
  items.push(SEP, { label: "Anywhere", disabled: true, css: "font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#8a8f98" },
    { label: KIND_NAMES["uncategorized"] ?? "Section", lead: kindIcon("uncategorized"), run: () => addSection(here(), "uncategorized") },
    { label: KIND_NAMES["full-page-image"] ?? "Full-page image", lead: kindIcon("full-page-image"), run: () => addSection(here(), "full-page-image") },
    { label: "Blank page", note: "the next page", lead: kindIcon("uncategorized"), run: () => addSection(here(), "uncategorized", "blank") },
    { label: "Double blank page", note: "a blank spread", lead: kindIcon("uncategorized"), run: () => addSection(here(), "uncategorized", "blank2") });
  popupMenu(() => items, { x: r.left, y: r.top - 8 });
  // Open upwards from the button when there is room.
  const m = document.querySelector<HTMLElement>(".smenu[data-level='0']");
  if (m && r.top - m.offsetHeight - 6 > 8) m.style.top = `${r.top - m.offsetHeight - 6}px`;
}

export function addSection(matter: Matter, kind: SectionKind, blank?: "blank" | "blank2", preset: Partial<Section> = {}, where?: "start" | "end") {
  const book = S.book!;
  const secs = fixDepths(book.sections);
  const cur = secs.findIndex((s) => s.id === S.current);
  let at: number;
  let depth = 0;
  const anchor = dock && dock.matter === matter ? (dock.after === null ? -2 : secs.findIndex((x) => x.id === dock!.after)) : -1;
  if (anchor === -2) {
    // Dragged to the top of the group.
    at = secs.findIndex((x) => x.matter === matter);
    if (at < 0) at = matter === "front" ? 0 : matter === "body" ? secs.filter((x) => x.matter === "front").length : secs.length;
  } else if (anchor >= 0) {
    const [, end] = subtreeRange(secs, anchor);
    const sel = secs[anchor];
    at = end;
    if (kind === "chapter" || kind === "uncategorized" || kind === "full-page-image") depth = sel.kind === "part" || sel.kind === "volume" ? sel.depth! + 1 : sel.depth!;
    else if (kind === "part") depth = sel.kind === "volume" ? 1 : sel.kind === "part" ? sel.depth! : Math.max(0, sel.depth! - 1);
  } else if (cur >= 0 && secs[cur].matter === matter) {
    const [, end] = subtreeRange(secs, cur);
    const sel = secs[cur];
    at = end;
    if (kind === "chapter" || kind === "uncategorized" || kind === "full-page-image") depth = sel.kind === "part" || sel.kind === "volume" ? sel.depth! + 1 : sel.depth!;
    else if (kind === "part") depth = sel.kind === "volume" ? 1 : sel.kind === "part" ? sel.depth! : Math.max(0, sel.depth! - 1);
  } else {
    const idx = secs.map((s, i) => (s.matter === matter ? i : -1)).filter((i) => i >= 0);
    at = idx.length ? idx[idx.length - 1] + 1 : matter === "front" ? 0 : matter === "body" ? secs.filter((s) => s.matter === "front").length : secs.length;
  }
  if (where === "end") { at = secs.map((x) => x.matter).lastIndexOf(matter) + 1 || secs.filter((x) => x.matter === "front").length; depth = 0; }
  if (where === "start") { at = secs.findIndex((x) => x.matter === matter); if (at < 0) at = secs.filter((x) => x.matter === "front").length; depth = 0; }
  const s: Section = {
    id: newSectionId(), kind, matter, depth,
    title: kind === "chapter" ? undefined : kind === "uncategorized" ? "New section" : KIND_NAMES[kind],
    inToc: !NOT_IN_TOC.includes(kind), blocks: titleBlocks(kind, book.meta), ...preset,
  };
  if (kind === "full-page-image") s.image = { assetId: "", alt: "", bleed: false, spread: false };
  if (blank) { s.title = undefined; s.inToc = false; s.start = blank === "blank2" ? "left" : "either"; s.blocks = blank === "blank2" ? [{ type: "page-break" } as Section["blocks"][number]] : []; }
  secs.splice(at, 0, openAsBook(s, book.settings));
  book.sections = secs;
  // The next page added here follows this one.
  if (dock && dock.matter === matter) dock = { matter, after: s.id };
  emit("outline");
  emit("select", s.id);
  changed();
  if (kind === "full-page-image") emit("section-settings", s.id);
}

/** Put a blank page straight before or after a section. */
export function addBlankBeside(id: string, side: "before" | "after") {
  const book = S.book!;
  const secs = fixDepths(book.sections);
  const i = secs.findIndex((x) => x.id === id);
  if (i < 0) return;
  const s = secs[i], next = secs[i + 1];
  // After a part comes its first chapter: the blank page goes inside the part with it.
  const depth = side === "after" && next && next.matter === s.matter ? Math.max(s.depth!, next.depth!) : s.depth!;
  secs.splice(side === "before" ? i : i + 1, 0, { id: newSectionId(), kind: "uncategorized", matter: s.matter, depth, inToc: false, start: "either", blocks: [] });
  book.sections = secs;
  emit("outline");
  changed();
}
