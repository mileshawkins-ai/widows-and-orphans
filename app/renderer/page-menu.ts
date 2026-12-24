/**
 * Right-click menus for the print preview: a page number, a header, a chapter heading, a page,
 * or a thumbnail in the page strip. The preview says what was pointed at (preview.ts passes its
 * message on); the choices are kept with the section, by the page's place in it.
 */
import type { Section } from "../../src/model/types.js";
import { isTwoPage } from "../../src/model/outline.js";
import { ICONS } from "./icons.js";
import { headingCustomItems, STAR } from "./linked.js";
import { addBlankBeside, sideIcon, START_NAMES } from "./navigator.js";
import { popupMenu, SEP, type Item } from "./style-menu.js";
import { $, S, changed, emit, KIND_NAMES, sectionName, toast } from "./state.js";

const ico = (d: string) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const PAGE = `<rect x="3" y="1.5" width="10" height="13" rx="0.8"/>`;
const ICON = {
  folio: ico(`${PAGE}<path d="M7.2 12.2h1.6" stroke="#4c9bff" stroke-width="1.8"/>`),
  head: ico(`${PAGE}<path d="M5.5 4h5" stroke="#4c9bff" stroke-width="1.6"/>`),
  heading: ico(`${PAGE}<path d="M5.5 6h5M6.5 8h3" stroke="#4c9bff"/><path d="M5.5 11h5" opacity="0.5"/>`),
  number: ico(`<path d="M4 6.2 5.6 5v6"/><path d="M8.5 6.4c.3-1 1-1.5 1.9-1.5 1 0 1.8.7 1.8 1.6 0 1.6-2.4 2.4-3.7 4.5h3.9" stroke="#4c9bff"/>`),
  blankBefore: ico(`<rect x="8" y="2.5" width="6.5" height="10.5" rx="0.7"/><rect x="1.5" y="2.5" width="5" height="10.5" rx="0.7" stroke="#4c9bff" stroke-dasharray="1.5 1.2"/>`),
  blankAfter: ico(`<rect x="1.5" y="2.5" width="6.5" height="10.5" rx="0.7"/><rect x="9.5" y="2.5" width="5" height="10.5" rx="0.7" stroke="#4c9bff" stroke-dasharray="1.5 1.2"/>`),
};

const MARKS = {
  folio: { pages: "hiddenFolios", all: "noFolios" },
  head: { pages: "hiddenHeads", all: "noHeads" },
} as const;
export type PageMark = keyof typeof MARKS;

const byId = (id: string) => S.book?.sections.find((x) => x.id === id);

/** Is the page number (or header) left off this page of the section? */
function isOff(s: Section, mark: PageMark, nth: number): boolean {
  return !!s[MARKS[mark].all] || !!s[MARKS[mark].pages]?.includes(nth);
}

/** Leave a page's number or header off, or print it again. */
export function setPageMark(id: string, mark: PageMark, nth: number, hide: boolean) {
  const s = byId(id);
  if (!s) return;
  const { pages, all } = MARKS[mark];
  let list = s[pages] ?? [];
  if (s[all] && !hide) {
    // Off for the whole section, and wanted on this page only: every other page keeps its choice.
    s[all] = undefined;
    list = Array.from({ length: S.sectionPages[id]?.pages ?? 0 }, (_, i) => i);
  }
  list = list.filter((n) => n !== nth);
  if (hide) list = [...list, nth].sort((a, b) => a - b);
  s[pages] = list.length ? list : undefined;
  changed();
}

/** What the preview sends with a right-click. */
export interface PreviewTarget {
  el: "folio" | "head" | "heading" | "page" | "thumb";
  section: string;
  /** The page's place in its section, from 0; -1 on a blank page between sections. */
  nth: number;
  page: number;
  /** The page prints a number or a header at all. */
  folio: boolean;
  head: boolean;
  x: number;
  y: number;
}

const done = () => { emit("outline"); changed(); };

/** Print this page's number or header, and the same for the whole section. */
function markItems(s: Section, t: PreviewTarget, mark: PageMark): Item[] {
  const name = mark === "folio" ? "Page number" : "Header";
  const has = t[mark];
  const { pages, all } = MARKS[mark];
  return [
    { label: `${name} on this page`, lead: ICON[mark], checked: has && !isOff(s, mark, t.nth), disabled: !has || t.nth < 0, tip: has ? undefined : `This kind of page prints no ${name.toLowerCase()}`, keepOpen: true, run: () => setPageMark(s.id, mark, t.nth, !isOff(s, mark, t.nth)) },
    { label: `${name}s throughout`, note: KIND_NAMES[s.kind]?.toLowerCase(), lead: ICON[mark], checked: !s[all] && !s[pages]?.length, keepOpen: true, run: () => {
      const off = !s[all] && !s[pages]?.length;
      s[all] = off || undefined;
      s[pages] = undefined;
      changed();
    } },
  ];
}

const HEADED: Section["kind"][] = ["chapter", "part", "volume", "uncategorized", "acknowledgements", "about-author", "also-by", "testimonials"];
const NUMBERED: Section["kind"][] = ["chapter", "part", "volume"];

/** The heading's own choices: shown at all, with its number, and counted. */
export function headingItems(id: string): Item[] {
  const s = byId(id);
  if (!s) return [];
  const kind = (KIND_NAMES[s.kind] ?? "Section").toLowerCase();
  const custom = headingCustomItems(s);
  const items: Item[] = custom.length ? [{ label: "Customisations", lead: STAR, sub: () => headingCustomItems(s) }, { label: "", sep: true }] : [];
  if (HEADED.includes(s.kind)) items.push({ label: "Show heading", lead: ICON.heading, checked: !s.hideHeading, keepOpen: true, tip: "Off: the heading is left out of the book's pages. It stays in the contents.", run: () => { s.hideHeading = !s.hideHeading || undefined; done(); } });
  if (NUMBERED.includes(s.kind)) {
    const numbered = s.numbered ?? !!s.label;
    items.push({ label: `Show ${kind} number`, lead: ICON.number, checked: numbered && !s.hideLabel && !s.hideHeading, disabled: !numbered || s.hideHeading, keepOpen: true, tip: `Off: the number is left out of the heading, but the ${kind} is still counted`, run: () => { s.hideLabel = !s.hideLabel || undefined; done(); } },
      { label: "Numbered", lead: ICONS.numbers, checked: numbered, keepOpen: true, tip: `Off: the ${kind} is not counted, and the ones after it renumber`, run: () => { s.numbered = !numbered; if (!s.numbered) s.label = undefined; done(); } });
  }
  return items;
}

function startsItem(s: Section): Item {
  const locked = isTwoPage(s) || (s.kind === "full-page-image" && !!s.image?.spread);
  return { label: `\u201C${sectionName(s)}\u201D starts on`, lead: sideIcon(s.start ?? S.sectionPages[s.id]?.side ?? "right"), disabled: locked, sub: () => [
    { label: "Book default", lead: sideIcon("either"), checked: !s.start, run: () => { s.start = undefined; done(); }, keepOpen: true },
    ...(["right", "left", "either"] as const).map((v) => ({ label: START_NAMES[v], lead: sideIcon(v), checked: s.start === v, run: () => { s.start = v; done(); }, keepOpen: true })),
  ] };
}

function sectionSettings(s: Section): Item {
  return { label: "All settings\u2026", lead: "\u2731", run: () => {
    document.querySelector<HTMLElement>('#tabs [data-tab="contents-tab"]')?.click();
    setTimeout(() => document.querySelector<HTMLElement>(`#nav .row[data-id="${CSS.escape(s.id)}"] .gear`)?.click(), 60);
  } };
}

/** Open the Styles tab at one of its parts. */
export function goToStyle(part: string) {
  document.querySelector<HTMLElement>('#tabs [data-tab="styles-tab"]')?.click();
  setTimeout(() => document.getElementById(`sd-${part}`)?.scrollIntoView({ block: "start", behavior: "smooth" }), 120);
}

function blankItems(s: Section): Item[] {
  const add = (side: "before" | "after") => () => {
    if (side === "before" && S.sectionPages[s.id]?.blankBefore) { toast(`The page before \u201C${sectionName(s)}\u201D is blank already.`); return; }
    addBlankBeside(s.id, side);
  };
  return [
    { label: `Blank page before \u201C${sectionName(s)}\u201D`, lead: ICON.blankBefore, run: add("before") },
    { label: `Blank page after \u201C${sectionName(s)}\u201D`, lead: ICON.blankAfter, run: add("after") },
  ];
}

export function openPreviewMenu(t: PreviewTarget) {
  const build = (): Item[] => {
    const s = byId(t.section);
    if (!s) return [];
    const toc: Item = { label: "Include in contents", lead: ICONS.list, checked: s.inToc, keepOpen: true, run: () => { s.inToc = !s.inToc; done(); } };
    if (t.el === "folio" || t.el === "head") return [...markItems(s, t, t.el), SEP, { label: "Header and number style\u2026", lead: ICONS.page, run: () => goToStyle("pages") }];
    if (t.el === "heading") return [...headingItems(s.id), toc, SEP, { label: "Heading style\u2026", lead: ICONS.heading, run: () => goToStyle("headings") }];
    const marks = [...markItems(s, t, "folio"), ...markItems(s, t, "head")];
    if (t.el === "thumb") return [startsItem(s), SEP, ...blankItems(s), SEP, ...marks];
    return [...marks, SEP, ...headingItems(s.id), toc, SEP, startsItem(s), ...blankItems(s), SEP, sectionSettings(s)];
  };
  window.focus(); // keys go to the menu, not to the preview
  popupMenu(build, { x: t.x, y: t.y });
}

/** The heading above the text in the editor has the same choices as in the preview. */
export function initHeadMenu() {
  $("ed-head").addEventListener("contextmenu", (e) => {
    if (!headingItems(S.current).length) return;
    e.preventDefault(); e.stopPropagation();
    popupMenu(() => [...headingItems(S.current), SEP, { label: "Heading style\u2026", lead: ICONS.heading, run: () => goToStyle("headings") }], { x: e.clientX, y: e.clientY });
  });

}
