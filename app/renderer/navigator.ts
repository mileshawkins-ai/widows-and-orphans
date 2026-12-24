/**
 * Contents tab: the book's navigator. Front matter, body and back matter as
 * collapsible groups; volumes, parts and chapters nested by depth; subheadings
 * under chapters. Hovering an entry shows arrows to move it up or down and to
 * nest it inside the entry above (right) or take it out again (left), and a
 * settings button for the entry's type, title, numbering, start page and so on.
 */
import { SECTION_KINDS, type Matter, type Section, type SectionKind, type StartPage } from "../../src/model/types.js";
import { isNumbered, isTwoPage, renumber, openAsBook } from "../../src/model/outline.js";
import { fixDepths, indent, moveAcross, moveDown, moveInto, moveTo, moveUp, outdent, parentOf, sectionDepths, subtreeRange, bookStart } from "../../src/model/outline.js";
import { plain } from "./convert.js";
import { ICONS } from "./icons.js";
import { coverOpen, showCover, pickCover } from "./cover.js";
import { showPopover } from "./editor.js";
import { popupMenu, SEP, type Item } from "./style-menu.js";
import { $, KIND_NAMES, S, changed, emit, esc, h, info, newSectionId, on, sectionName, settings, toast, unwrap, wao } from "./state.js";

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

const FRONT_ONLY: SectionKind[] = ["half-title", "title-page", "copyright", "testimonials", "toc"];
const BODY_ONLY: SectionKind[] = ["chapter", "part", "volume"];
const NOT_IN_TOC: SectionKind[] = ["half-title", "title-page", "copyright", "toc", "full-page-image", "testimonials", "dedication", "epigraph"];

/** Chapter, part and volume numbers as the book will print them, by section id. */
let numbers = new Map<string, string>();
const groupCollapsed: Record<string, boolean> = JSON.parse(localStorage.getItem("nav-groups") ?? "{}");
/** Entries whose children are folded away. */
const folded = new Set<string>();
/** Chapters whose subheadings are shown. */
const showSubs = new Set<string>();

export function initNavigator() {
  on("book-opened", () => { folded.clear(); showSubs.clear(); render(); });
  on("outline", render);
  on("cover", () => markActive());
  on("select", () => markActive());
  on("content", () => { if (showSubs.has(S.current)) render(); });
  on("layout", render);
}

const ONE_PAGE: SectionKind[] = ["half-title", "title-page", "copyright", "dedication", "epigraph", "full-page-image"];

/**
 * Where a section opens, drawn as an open book: a split square for sections that
 * run over several pages (the half it starts on is filled), or a single half for a
 * one-page section (on the left or the right). Uses the last print layout when known.
 */
const PG = { T: 1.5, H: 13, W: 9.5 };
const pgLines = (x: number, y0: number, n: number, op = 0.55) => Array.from({ length: n }, (_, i) => `<path d="M${x + 1.8} ${y0 + i * 1.7}h${i === n - 1 ? 3.5 : 5.9}" stroke="currentColor" stroke-width="0.8" opacity="${op}"/>`).join("");

/** A hint of a page's layout, by kind, drawn in a 9.5 x 13 page at x. */
function pageDetail(kind: SectionKind, x: number): string {
  const { T, H, W } = PG;
  const lines = pgLines;
  const cx = x + W / 2;
  switch (kind) {
    case "title-page": return `<path d="M${cx - 3} 6h6M${cx - 2} 8h4" stroke="currentColor" stroke-width="1"/><path d="M${cx - 1.5} 12h3" stroke="currentColor" stroke-width="0.7" opacity="0.6"/>`;
    case "half-title": return `<path d="M${cx - 2.8} 6.5h5.6" stroke="currentColor" stroke-width="1"/>`;
    case "copyright": return [9.5, 11, 12.5].map((y, i) => `<path d="M${cx - (i === 1 ? 3 : 2.5)} ${y}h${i === 1 ? 6 : 5}" stroke="currentColor" stroke-width="0.7" opacity="0.65"/>`).join("");
    case "part": case "volume": return `<path d="M${cx - 1.5} 6.5h3M${cx - 3} 8.5h6" stroke="currentColor" stroke-width="1"/>`;
    case "epigraph": case "dedication": return `<path d="M${cx - 2.5} 5h5M${cx - 2} 6.6h4" stroke="currentColor" stroke-width="0.7" opacity="0.75"/>`;
    case "endnotes": return [4.5, 6.5, 8.5, 10.5].map((y) => `<path d="M${x + 1.8} ${y}h.8M${x + 3.6} ${y}h4.2" stroke="currentColor" stroke-width="0.7" opacity="0.65"/>`).join("");
    case "toc": return [4.5, 6.5, 8.5, 10.5].map((y) => `<path d="M${x + 1.8} ${y}h4M${x + 7} ${y}h.8" stroke="currentColor" stroke-width="0.7" opacity="0.65"/>`).join("");
    case "full-page-image": return `<rect x="${x + 1.5}" y="${T + 1.5}" width="${W - 3}" height="${H - 3}" fill="currentColor" fill-opacity="0.35"/>`;
    case "chapter": case "uncategorized": return `<path d="M${cx - 2} 5.5h4" stroke="currentColor" stroke-width="1.1"/>` + lines(x, 8.5, 4);
    default: return lines(x, 4.5, 6);
  }
}

/** A one-page icon for a section type (type menus). */
export function kindIcon(kind: SectionKind): string {
  return `<svg viewBox="0 0 12 16" width="12" height="16" aria-hidden="true"><rect x="1" y="1.5" width="9.5" height="13" rx="0.8" fill="#fff" stroke="currentColor" stroke-width="1"/>${pageDetail(kind, 1)}</svg>`;
}

/**
 * The entry's page icon: a small split square (left and right page). The page the entry
 * starts on is white with a hint of its layout; the facing page is a faint outline, or a
 * dotted outline with a dotted cross where the book has no page (before page 1, after a
 * last entry that is one left-hand page).
 */
/** The entry settings button: an asterisk. */
const ASTERISK = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M8 2.5v11M3.2 5.25l9.6 5.5M12.8 5.25l-9.6 5.5"/></svg>`;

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
  const rulePart = s.start ? " \u2014 set in this entry's settings" : "";
  const title = spread ? `Double-page spread${page}` : twoPage ? `Two-page opening: a left-hand page facing the title${at ? ` (pages ${at.page}\u2013${at.page + 1})` : ""}. Turn it off in this entry's settings.` : single ? `One ${side === "either" ? "" : side + "-hand "}page${page}${before}${rulePart}` : `Starts on ${where}${page}${before}${rulePart}`;
  // Square: the spread is drawn taller, strokes kept at their width.
  return { svg: `<svg viewBox="0 0 22 22" width="19" height="19" aria-hidden="true" class="start-svg"><g transform="scale(1 1.375)">${body}</g></svg>`, title };
}

function headingsOf(s: Section) {
  return s.blocks.map((b, i) => ({ b, i })).filter(({ b }) => b.type === "heading") as { b: Extract<Section["blocks"][number], { type: "heading" }>; i: number }[];
}

export function render() {
  if (dragging) { renderPending = true; return; }
  const root = $("nav");
  root.innerHTML = "";
  const book = S.book;
  if (!book) return;
  const depths = sectionDepths(book.sections);
  numbers = new Map((book.settings?.autoNumber !== false ? renumber(book.sections) : book.sections).filter((x) => isNumbered(x) && x.label).map((x) => [x.id, x.label!]));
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
              h("span", { class: "twist" }), h("span", { class: "kind-ico", html: ICONS.heading }), h("span", { class: "name" }, plain(b.content) || "Untitled heading")));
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
  markActive();
}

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

function row(s: Section, index: number, depth: number, expandable: boolean, open: boolean, hasKids: boolean) {
  const book = S.book!;
  const kindName = KIND_NAMES[s.kind]?.toLowerCase() ?? "";
  const tag = s.kind === "chapter" || s.kind === "part" || s.kind === "volume" || sectionName(s).toLowerCase() === kindName ? "" : kindName;
  // Chapters carry their number in a pill (parts and volumes already show it in their name).
  const numberable = s.kind === "chapter";
  const label = numbers.get(s.id);
  const pill = numberable ? h("button", {
    class: "num-pill" + (label ? "" : " off"), type: "button",
    title: label ? `Numbered ${KIND_NAMES[s.kind]?.toLowerCase() ?? ""} ${label}. Click to make it unnumbered; the ones after it renumber.` : "Unnumbered. Click to number it.",
    "aria-label": label ? `Number ${label}: click to make unnumbered` : "Unnumbered: click to number",
    onclick: (e: MouseEvent) => { e.stopPropagation(); s.numbered = !isNumbered(s); if (!s.numbered) s.label = undefined; emit("outline"); changed(); },
  }, label ?? "") : null;
  const ico = startIcon(s, index);
  const li = h("li", {
    class: `row kind-${s.kind}` + (s.inToc ? "" : " not-in-toc"), "data-id": s.id, "data-depth": depth, style: `--d:${depth}`, role: "treeitem", tabindex: 0,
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
    oncontextmenu: (e: MouseEvent) => { e.preventDefault(); entryMenu(s.id, { x: e.clientX, y: e.clientY }); },
    onkeydown: (e: KeyboardEvent) => {
      // Menu key / Shift+F10: the same menu as a right-click.
      if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
        e.preventDefault();
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        entryMenu(s.id, { x: r.left + 40, y: r.bottom });
        return;
      }
      // Keyboard alternative to dragging: Alt+Up / Alt+Down.
      if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
      e.preventDefault();
      const next = (e.key === "ArrowUp" ? moveUp : moveDown)(book.sections, index);
      if (!next) return;
      book.sections = next;
      emit("outline");
      changed();
      document.querySelector<HTMLElement>(`#nav .row[data-id="${CSS.escape(s.id)}"]`)?.focus();
    },
  },
  h("span", {
    class: "grip", title: "Drag to move (or Alt+\u2191 / Alt+\u2193)", "aria-hidden": "true",
    html: `<svg viewBox="0 0 6 16" width="6" height="16" fill="currentColor"><circle cx="1.6" cy="4" r="0.9"/><circle cx="4.4" cy="4" r="0.9"/><circle cx="1.6" cy="8" r="0.9"/><circle cx="4.4" cy="8" r="0.9"/><circle cx="1.6" cy="12" r="0.9"/><circle cx="4.4" cy="12" r="0.9"/></svg>`,
    onpointerdown: (e: PointerEvent) => startDrag(e, s.id),
    onclick: (e: MouseEvent) => e.stopPropagation(),
  }),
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
  h("span", { class: "start-ico" + (s.start ? " overridden" : ""), title: ico.title, html: ico.svg }),
  pill,
  h("span", { class: "name", title: sectionName(s) }, sectionName(s)),
  tag ? h("span", { class: "tag" }, tag) : null,
  h("span", { class: "actions" },
    h("button", { class: "icon-btn gear", title: "Settings", "aria-label": `Settings for ${sectionName(s)}`, html: ASTERISK, onclick: (e: MouseEvent) => { e.stopPropagation(); entrySettings(s, e.currentTarget as HTMLElement); } }),
  ));
  return li;
}

function flash(el: HTMLElement) {
  el.classList.remove("nope");
  void el.offsetWidth;
  el.classList.add("nope");
}

function markActive() {
  document.querySelectorAll("#nav .row.active").forEach((x) => x.classList.remove("active"));
  const c = coverOpen();
  if (c) document.querySelector(c === "print" ? "#nav .row.print-cover-row" : "#nav .row.cover-row")?.classList.add("active");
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
    h("span", { class: "grip", style: "visibility:hidden", "aria-hidden": "true", html: `<svg width="6" height="16"></svg>` }), h("span", { class: "twist" }), thumb, h("span", { class: "name" }, "Ebook cover")));
  // The print cover: a wrap (back, spine, front), drawn as both halves of the square.
  const wrap = `<svg viewBox="0 0 22 22" width="19" height="19" aria-hidden="true" class="start-svg"><g transform="scale(1 1.375)"><rect x="1.5" y="1.5" width="8.3" height="13" rx="0.8" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="1.6 1.3"/><rect x="12.2" y="1.5" width="8.3" height="13" rx="0.8" fill="none" stroke="currentColor" stroke-width="1" stroke-dasharray="1.6 1.3"/><rect class="spine" x="9.8" y="1.5" width="2.4" height="13" fill="none" stroke="currentColor" stroke-width="0.7" stroke-dasharray="0.6 1" opacity="0.55"/></g></svg>`;
  if (!collapsed) list.append(h("li", { class: "row cover-row print-cover-row", role: "treeitem", tabindex: "0", onclick: () => { showCover(true, "print"); markActive(); } },
    h("span", { class: "grip", style: "visibility:hidden", "aria-hidden": "true", html: `<svg width="6" height="16"></svg>` }), h("span", { class: "twist" }),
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
    inToc: !NOT_IN_TOC.includes(kind), blocks: [], ...preset,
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
  if (kind === "full-page-image") setTimeout(() => { const g = document.querySelector<HTMLElement>(`#nav .row[data-id="${s.id}"] .gear`); if (g) entrySettings(s, g); }, 50);
}

// ------------------------------------------------------------------ per-entry settings

/** Move a section (and its children) to another group, next to where the groups meet. */
function moveToMatter(s: Section, matter: Matter) {
  const book = S.book!;
  const secs = fixDepths(book.sections);
  const i = secs.findIndex((x) => x.id === s.id);
  const [a, b] = subtreeRange(secs, i);
  const top = secs[a].depth!;
  const block = secs.splice(a, b - a).map((x) => ({ ...x, matter, depth: x.depth! - top }));
  // Insert where the groups meet: going later, at the start of the new group; going earlier, at its end.
  const order: Matter[] = ["front", "body", "back"];
  const later = order.indexOf(matter) > order.indexOf(s.matter);
  let at: number;
  if (later) { at = secs.findIndex((x) => order.indexOf(x.matter) >= order.indexOf(matter)); if (at < 0) at = secs.length; }
  else { at = secs.length; for (let k = secs.length - 1; k >= 0; k--) if (order.indexOf(secs[k].matter) <= order.indexOf(matter)) { at = k + 1; break; } if (!secs.some((x) => order.indexOf(x.matter) <= order.indexOf(matter))) at = 0; }
  secs.splice(at, 0, ...block);
  book.sections = secs;
}

/**
 * The type menu: chapters (numbered, unnumbered, or an uncategorised section) and the
 * body's parts and volumes, then front and back matter in their own submenus, each with
 * a small page icon.
 */
function typeItems(sec: () => Section, done: () => void): Item[] {
  const name = (k: SectionKind) => SECTION_KINDS.find((x) => x.kind === k)?.name ?? KIND_NAMES[k] ?? k;
  const kindItem = (k: SectionKind): Item => ({ label: name(k), lead: kindIcon(k), checked: sec().kind === k, run: () => { setKind(sec(), k); done(); } });
  const isChapter = () => sec().kind === "chapter" || sec().kind === "uncategorized";
  const numberedNow = () => sec().kind === "chapter" && (sec().numbered ?? !!sec().label);
  return [
    {
      label: "Chapter", lead: kindIcon("chapter"), checked: isChapter(),
      sub: () => [
        { label: "Numbered chapter", lead: kindIcon("chapter"), checked: numberedNow(), run: () => { const x = sec(); setKind(x, "chapter"); x.numbered = true; done(); } },
        { label: "Unnumbered chapter", lead: kindIcon("chapter"), checked: sec().kind === "chapter" && !numberedNow(), run: () => { const x = sec(); setKind(x, "chapter"); x.numbered = false; done(); } },
        { label: "Uncategorised section", note: "No number, not a chapter", lead: kindIcon("uncategorized"), checked: sec().kind === "uncategorized", run: () => { setKind(sec(), "uncategorized"); done(); } },
      ],
    },
    kindItem("part"),
    kindItem("volume"),
    SEP,
    { label: "Front matter", checked: FRONT_KINDS.includes(sec().kind), sub: () => FRONT_KINDS.map(kindItem) },
    { label: "Back matter", checked: BACK_KINDS.includes(sec().kind), sub: () => BACK_KINDS.map(kindItem) },
    SEP,
    kindItem("full-page-image"),
  ];
}
const FRONT_KINDS: SectionKind[] = ["half-title", "title-page", "copyright", "dedication", "epigraph", "testimonials", "toc"];
const BACK_KINDS: SectionKind[] = ["endnotes", "acknowledgements", "about-author", "also-by"];

/** Change an entry's type, moving it to the group that type belongs in. */
function setKind(sec: Section, k: SectionKind) {
  sec.kind = k;
  sec.inToc = !NOT_IN_TOC.includes(k);
  if (k === "full-page-image" && !sec.image) sec.image = { assetId: "", alt: sec.title ?? "", bleed: false, spread: false };
  if (FRONT_ONLY.includes(k) && sec.matter !== "front") moveToMatter(sec, "front");
  if (BODY_ONLY.includes(k) && sec.matter !== "body") moveToMatter(sec, "body");
}

/** Parts and volumes an entry could be put inside (same group, not itself or its own children). */
function containersFor(sec: Section): Section[] {
  const book = S.book!;
  const i = book.sections.findIndex((x) => x.id === sec.id);
  const [a, b] = subtreeRange(book.sections, i);
  return book.sections.filter((x, k) => (x.kind === "part" || x.kind === "volume") && x.matter === sec.matter && (k < a || k >= b));
}

function putInside(sec: Section, parentId: string | null): boolean {
  const book = S.book!;
  const next = moveInto(book.sections, book.sections.findIndex((x) => x.id === sec.id), parentId);
  if (!next) return false;
  book.sections = next;
  return true;
}

export const START_NAMES: Record<StartPage, string> = { right: "Right-hand page", left: "Left-hand page", either: "Next page, left or right" };
/** A spread with the page shaded that a section starts on. */
export const sideIcon = (side: StartPage) => `<svg viewBox="0 0 18 14" width="18" height="14" aria-hidden="true"><rect x="1" y="1" width="7.5" height="12" rx="1" fill="currentColor" fill-opacity="${side === "left" ? 0.35 : 0}" stroke="currentColor" stroke-width="1"/><rect x="9.5" y="1" width="7.5" height="12" rx="1" fill="currentColor" fill-opacity="${side === "right" ? 0.35 : 0}" stroke="currentColor" stroke-width="1"/></svg>`;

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

/**
 * Right-click menu for an entry: the everyday settings without opening the
 * settings panel (start page, contents, numbering, which part it sits in, type,
 * moving), plus "Settings…" for everything else.
 */
function entryMenu(id: string, at: { x: number; y: number }) {
  const sec = () => S.book!.sections.find((x) => x.id === id)!;
  const done = () => { emit("outline"); changed(); };
  const startName = START_NAMES;
  const build = (): Item[] => {
    const s = sec();
    if (!s) return [];
    const book = S.book!;
    const idx = book.sections.indexOf(s);
    const withoutOwn = { ...book, sections: book.sections.map((x) => (x === s ? { ...x, start: undefined } : x)) };
    const dflt = bookStart(withoutOwn as never, idx);
    const spreadLocked = (s.kind === "full-page-image" && !!s.image?.spread) || isTwoPage(s);
    const numberable = s.kind === "chapter" || s.kind === "part" || s.kind === "volume";
    const parent = parentOf(book.sections, idx);
    const containers = containersFor(s);
    const move = (fn: (secs: Section[], i: number) => Section[] | null) => () => { const n = fn(book.sections, book.sections.indexOf(sec())); if (n) { book.sections = n; done(); } };
    return [
      { label: `Settings for \u201C${sectionName(s)}\u201D\u2026`, lead: ASTERISK, run: () => { const row = document.querySelector<HTMLElement>(`#nav .row[data-id="${CSS.escape(id)}"]`); if (row) entrySettings(sec(), row); } },
      SEP,
      {
        label: "Starts on", lead: sideIcon(s.start ?? dflt), note: s.start ? startName[s.start].split(",")[0].replace("Next page", "Next page") : "Book default", disabled: spreadLocked,
        sub: () => [
          { label: `Book default (${startName[dflt].toLowerCase()})`, lead: sideIcon(dflt), checked: !sec().start, run: () => { sec().start = undefined; done(); }, keepOpen: true },
          ...(["right", "left", "either"] as StartPage[]).map((v) => ({ label: startName[v], lead: sideIcon(v), checked: sec().start === v, run: () => { sec().start = v; done(); }, keepOpen: true })),
        ],
      },
      s.kind === "part" ? { label: "Two-page opening", lead: ICONS.spread, note: "left page faces the title", checked: isTwoPage(s), run: () => { const x = sec(); x.twoPage = !isTwoPage(x); done(); }, keepOpen: true } : null,
      { label: "Include in contents", lead: ICONS.list, checked: s.inToc, run: () => { sec().inToc = !sec().inToc; done(); }, keepOpen: true },
      numberable ? { label: "Numbered", lead: ICONS.numbers, checked: s.numbered ?? !!s.label, run: () => { const x = sec(); x.numbered = !(x.numbered ?? !!x.label); done(); }, keepOpen: true } : null,
      {
        label: "Put inside", lead: ICONS.part, note: parent ? sectionName(parent) : "Not inside a part", disabled: !containers.length && !parent,
        sub: () => [
          { label: "Not inside a part or volume", lead: ICONS.front, checked: !parentOf(S.book!.sections, S.book!.sections.indexOf(sec())), run: () => { if (putInside(sec(), null)) done(); }, keepOpen: true },
          ...containersFor(sec()).map((c) => ({
            label: sectionName(c), lead: kindIcon(c.kind), note: KIND_NAMES[c.kind],
            checked: parentOf(S.book!.sections, S.book!.sections.indexOf(sec()))?.id === c.id,
            run: () => { if (putInside(sec(), c.id)) done(); }, keepOpen: true,
          })),
        ],
      },
      {
        label: "Type", lead: kindIcon(s.kind), note: KIND_NAMES[s.kind],
        sub: () => typeItems(sec, done),
      },
      SEP,
      { label: "Move up", lead: ICONS.up, note: "Alt+\u2191", run: move(moveUp), keepOpen: true },
      { label: "Move down", lead: ICONS.down, note: "Alt+\u2193", run: move(moveDown), keepOpen: true },
      { label: "Nest inside the entry above", lead: ICONS.right, run: move(indent), keepOpen: true },
      { label: "Move out a level", lead: ICONS.left, run: move(outdent), keepOpen: true },
    ].filter(Boolean) as Item[];
  };
  emit("select", id);
  popupMenu(build, at);
}

function entrySettings(sec: Section, anchor: HTMLElement) {
  const book = S.book!;
  const pop = $("popover");
  pop.innerHTML = "";
  const done = () => { emit("outline"); changed(); };
  const field = (label: string, el: HTMLElement, hint?: string) => h("label", { class: "pf" }, h("span", {}, label, hint ? info(hint) : null), el);

  const kindName = SECTION_KINDS.find((k) => k.kind === sec.kind)?.name ?? KIND_NAMES[sec.kind];
  const kind = h("button", { class: "type-pick", type: "button", "aria-haspopup": "menu" },
    h("span", { class: "tp-ico", html: kindIcon(sec.kind) }), h("span", { class: "tp-name" }, kindName), h("span", { class: "tp-caret", "aria-hidden": "true" }, "\u25BE"));
  kind.addEventListener("click", (e) => {
    e.preventDefault();
    const r = kind.getBoundingClientRect();
    const self = () => book.sections.find((x) => x.id === sec.id)!;
    popupMenu(() => typeItems(self, () => { done(); entrySettings(self(), anchor); }), { x: r.left, y: r.bottom + 2 });
  });

  const title = h("input", { value: sec.title ?? "", placeholder: sec.kind === "chapter" ? "Untitled (number only)" : "" }) as HTMLInputElement;
  title.oninput = () => { sec.title = title.value || undefined; done(); };
  const subtitle = h("input", { value: sec.subtitle ?? "", placeholder: "Optional" }) as HTMLInputElement;
  subtitle.oninput = () => { sec.subtitle = subtitle.value || undefined; done(); };

  const matter = h("select", {}, ...GROUPS.map((g) => h("option", { value: g.matter, selected: g.matter === sec.matter }, g.name))) as HTMLSelectElement;
  matter.onchange = () => { moveToMatter(sec, matter.value as Matter); done(); };

  const inToc = h("input", { type: "checkbox", checked: sec.inToc }) as HTMLInputElement;
  inToc.onchange = () => { sec.inToc = inToc.checked; done(); };

  const numberable = sec.kind === "chapter" || sec.kind === "part" || sec.kind === "volume";
  const numbered = h("input", { type: "checkbox", checked: sec.numbered ?? !!sec.label }) as HTMLInputElement;
  numbered.onchange = () => { sec.numbered = numbered.checked; done(); };
  const label = h("input", { value: sec.label ?? "", class: "narrow", disabled: settings().autoNumber }) as HTMLInputElement;
  label.oninput = () => { sec.label = label.value || undefined; done(); };

  const idx = book.sections.indexOf(sec);
  const withoutOwn = { ...book, sections: book.sections.map((x) => (x === sec ? { ...x, start: undefined } : x)) };
  const dflt = bookStart(withoutOwn as never, idx);
  const startName: Record<StartPage, string> = { right: "Right-hand page", left: "Left-hand page", either: "Either page (next page)" };
  const start = h("select", {},
    h("option", { value: "" }, `Book default (${startName[dflt].toLowerCase()})`),
    ...(["right", "left", "either"] as StartPage[]).map((v) => h("option", { value: v, selected: sec.start === v }, startName[v]))) as HTMLSelectElement;
  start.onchange = () => { sec.start = (start.value || undefined) as StartPage | undefined; done(); };
  if ((sec.kind === "full-page-image" && sec.image?.spread) || isTwoPage(sec)) start.disabled = true;
  const twoPage = h("input", { type: "checkbox", checked: isTwoPage(sec) }) as HTMLInputElement;
  twoPage.onchange = () => { sec.twoPage = twoPage.checked; done(); entrySettings(book.sections.find((x) => x.id === sec.id)!, anchor); };

  const curParent = parentOf(book.sections, idx);
  const containers = containersFor(sec);
  const inside = h("select", {}, h("option", { value: "" }, "Not inside a part or volume"),
    ...containers.map((c) => h("option", { value: c.id, selected: curParent?.id === c.id }, `${KIND_NAMES[c.kind]}: ${sectionName(c)}`))) as HTMLSelectElement;
  inside.onchange = () => {
    if (putInside(sec, inside.value || null)) { done(); entrySettings(book.sections.find((x) => x.id === sec.id)!, anchor); }
  };
  if (!containers.length && !curParent) inside.disabled = true;

  const parts: (HTMLElement | null)[] = [
    h("div", { class: "pop-title" }, `Settings: ${sectionName(sec)}`),
    field("Type", kind),
    sec.kind !== "toc" && sec.kind !== "title-page" && sec.kind !== "half-title" ? field("Title", title) : null,
    numberable || sec.kind === "uncategorized" ? field("Subtitle", subtitle) : null,
    field("Placement", matter),
    field("Inside", inside, "Put this entry inside a part or volume, as its last entry. You can also drag it, or right-click it in the list."),
    numberable ? h("div", { class: "pf-row" }, h("label", { class: "check" }, numbered, " Numbered"), h("label", { class: "check" }, "Number ", label),
      settings().autoNumber ? info("Numbers follow the order of the book. Turn off automatic numbering under Book details to type your own.") : null) : null,
    h("label", { class: "check" }, inToc, " Include in contents"),
    sec.kind === "part" ? h("label", { class: "check" }, twoPage, " Two-page opening", info("A left-hand page faces the part's title page, which sits on the right. Leave it blank, or use it for an image or a quotation.")) : null,
    field("Starts on", start, sec.kind === "full-page-image" && sec.image?.spread ? "A double-page spread always starts on a left-hand page." : isTwoPage(sec) ? "A two-page opening always starts on a left-hand page." : undefined),
  ];

  if (sec.kind === "full-page-image") {
    const img = sec.image ?? (sec.image = { assetId: "", alt: "", bleed: false, spread: false });
    const asset = img.assetId ? book.assets[img.assetId] : undefined;
    const alt = h("input", { value: img.alt, placeholder: "Describe the picture for readers who can't see it" }) as HTMLInputElement;
    alt.oninput = () => { img.alt = alt.value; changed(); };
    const bleed = h("input", { type: "checkbox", checked: img.bleed }) as HTMLInputElement;
    bleed.onchange = () => { img.bleed = bleed.checked; done(); };
    const spread = h("input", { type: "checkbox", checked: img.spread }) as HTMLInputElement;
    spread.onchange = () => { img.spread = spread.checked; done(); entrySettings(sec, anchor); };
    parts.push(
      h("div", { class: "pf-pic" },
        asset ? h("img", { src: asset.url, alt: "" }) : h("span", { class: "muted" }, "No picture chosen"),
        h("button", {
          class: "small", onclick: async () => {
            try {
              const a = unwrap(await wao.addImage());
              if (!a) return;
              book.assets[a.id] = a;
              img.assetId = a.id;
              if (!img.alt) img.alt = sec.title ?? "";
              done();
              entrySettings(sec, anchor);
            } catch (e) { toast(esc((e as Error).message)); }
          },
        }, asset ? "Change picture\u2026" : "Choose picture\u2026")),
      field("Description (alt text)", alt),
      h("label", { class: "check" }, bleed, " Full bleed (runs to the page edge)"),
      h("label", { class: "check" }, spread, " Double-page spread"),
    );
  }

  const words = sec.blocks.length;
  let armed = false;
  const del = h("button", { class: "small danger" }, h("span", { html: ICONS.trash }), " Delete");
  del.onclick = () => {
    if (words && !armed) { armed = true; del.textContent = `Delete with its ${words} paragraph${words === 1 ? "" : "s"}?`; return; }
    const i = book.sections.indexOf(sec);
    const [a, b] = subtreeRange(book.sections, i);
    // Children move up a level rather than disappear.
    const kids = book.sections.slice(a + 1, b).map((x) => ({ ...x, depth: Math.max(0, (x.depth ?? 1) - 1) }));
    book.sections.splice(a, b - a, ...kids);
    pop.hidden = true;
    if (S.current === sec.id) emit("select", (book.sections[Math.max(0, a - 1)] ?? book.sections[0]).id);
    done();
  };
  parts.push(h("div", { class: "pop-actions" }, del, h("span", { class: "spacer" }), h("button", { class: "small primary", onclick: () => { pop.hidden = true; } }, "Done")));
  for (const p of parts) if (p) pop.append(p);
  showPopover(anchor, 300);
}

