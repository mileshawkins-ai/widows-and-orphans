/** The window's shared state, a tiny event bus, and helpers used by every panel. */
import type { BookSettings, Section } from "../../src/model/types.js";
import type { AppOptions, BookDoc, Result, UserLibrary, WaoApi } from "../shared.js";

declare global {
  interface Window { wao: WaoApi }
}

export const wao = window.wao;

export type View = "single" | "spread" | "ebook";

export const S = {
  options: null as unknown as AppOptions,
  library: { templates: [], components: [] } as UserLibrary,
  book: null as BookDoc | null,
  fileName: "",
  projectPath: "",
  /** The section open in the editor. */
  current: "",
  dirty: false,
  view: (localStorage.getItem("view") as View) || "single",
  pages: 0,
  /** From the last print layout: each section's first page, its side and how many pages it fills. */
  /** From the last print layout: where each page begins in the manuscript. */
  layoutFlags: [] as { id: string; block: number; offset: number; length: number; kind: "widow" | "orphan" | "short"; page: number; folio?: string; text: string }[],
  /** The words of the open section that break at the end of a line in print. */
  hyphens: { id: "", words: [] as { id: string; block: number; offset: number; word: string; at: number; page: number }[] },
  /** The page that each full-page image in the text prints on. */
  imagePages: [] as { id: string; block: number; page: number; side: "left" | "right" }[],
  pageBreaks: [] as { page: number; side: "left" | "right"; id: string; block: number; offset: number }[],
  sectionPages: {} as Record<string, { page: number; side: "left" | "right"; pages: number; blankBefore?: boolean; last?: boolean }>,
  /** Pages in the print layout last shown. */
  pageTotal: 0,
};

// ------------------------------------------------------------------ events

type Events = {
  /** A new book was opened. */
  "book-opened": [];
  /** Sections added, removed, moved, renamed... */
  outline: [];
  /** A chapter was put in, or taken out again, while another section stays open. */
  "chapter-inserted": [];
  /** Book details or print settings changed. */
  settings: [];
  /** The template library or the book's template changed. */
  styles: [];
  /** The book's design changed, and the editor shows it already. */
  style: [];
  /** The cover page was opened or closed. */
  cover: [];
  /** The editor switched to another section. */
  select: [id: string, block?: number];
  /** The open section's text was changed from outside the editor: show it again. */
  "section-text": [];
  /** A saved section style was added, renamed or deleted. */
  look: [];
  /** Show a section's settings above its page. */
  "section-settings": [id: string];
  /** Text in the open section changed (after the editor has written it to S.book). */
  content: [];
  /** Show a widow, orphan or short last line in the preview. */
  "show-flag": [flag: { id: string; block: number; kind: "widow" | "orphan" | "short" | "hyphen"; page: number; text: string; at?: number }];
  /** The print layout found widows, orphans or short last lines (S.layoutFlags). */
  flags: [];
  /** A print layout finished (S.pages is up to date). */
  pages: [];
  /** A print layout reported where each section falls. */
  layout: [];
  /** Another spelling was chosen. */
  spelling: [];
  /** The author's note tags changed, or where they stand. */
  tags: [];
  /** A sidebar tab was opened (its panel id). */
  tab: [id: string];
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const handlers: Record<string, ((...a: any[]) => void)[]> = {};
export function on<K extends keyof Events>(ev: K, fn: (...a: Events[K]) => void) {
  (handlers[ev] ??= []).push(fn as (...a: unknown[]) => void);
}
export function emit<K extends keyof Events>(ev: K, ...a: Events[K]) {
  for (const fn of handlers[ev] ?? []) fn(...a);
}

// ------------------------------------------------------------------ helpers

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

export function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, unknown> = {}, ...kids: (Node | string | null | undefined | false)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v as EventListener);
    else if (k === "class") el.className = String(v);
    else if (k === "html") el.innerHTML = String(v);
    else if (k in el && typeof v !== "string") (el as unknown as Record<string, unknown>)[k] = v;
    else el.setAttribute(k, v === true ? "" : String(v));
  }
  for (const c of kids) if (c !== null && c !== undefined && c !== false) el.append(c);
  return el;
}

let toastTimer = 0;
export function toast(html: string, ms = 6000) {
  const t = $("toast");
  t.innerHTML = html;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { t.hidden = true; }, ms);
}

export function status(text: string) {
  $("status").textContent = text;
}

export function settings(): BookSettings {
  return S.book!.settings!;
}

export function section(id = S.current): Section | undefined {
  return S.book?.sections.find((s) => s.id === id);
}

export const KIND_NAMES: Record<string, string> = {
  "half-title": "Half title", "title-page": "Title page", copyright: "Copyright", dedication: "Dedication", epigraph: "Epigraph",
  testimonials: "Testimonials", toc: "Contents", volume: "Volume", part: "Part", chapter: "Chapter", uncategorized: "Section",
  "full-page-image": "Full-page image", acknowledgements: "Acknowledgements", "about-author": "About the author",
  "also-by": "Also by", endnotes: "Notes", index: "Index", generic: "Section",
};

/** The name a section goes by in the navigator. */
export function sectionName(s: Section): string {
  // A title page goes by what it is, not by the book's title.
  if (s.kind === "title-page") return "Title Page";
  if (s.kind === "half-title") return "Half Title";
  if (s.kind === "chapter") {
    // A chapter with neither a name nor any text yet says so; with text, its number names it.
    const empty = !s.blocks.some((b) => b.type !== "page-break" && !(b.type === "paragraph" && !b.content.length));
    return s.title || (s.label && !empty ? `Chapter ${s.label}` : "Unnamed chapter");
  }
  if (s.kind === "part" || s.kind === "volume") {
    const base = `${KIND_NAMES[s.kind]}${s.label ? " " + s.label : ""}`;
    return s.title ? `${base}: ${s.title}` : base;
  }
  if (!s.title && s.kind === "uncategorized" && !s.blocks.some((b) => b.type !== "page-break")) return s.blocks.length ? "Double blank page" : "Blank page";
  return s.title || KIND_NAMES[s.kind] || s.kind;
}

/** The Save button shows whether there is anything to save. */
export function showSaved() {
  $("save").classList.toggle("unsaved", S.dirty);
  $("save").title = S.dirty ? "Save your changes (Ctrl+S)" : "Everything is saved";
}

/** Record a change: marks the book as edited and (after a pause) syncs it to the main process and refreshes the preview. */
let syncTimer = 0;
let syncListeners: (() => void)[] = [];
/** Something the preview shows changed since the last sync. */
let shows = false;
/** `inBook` false: a change that no page shows (the author's own notes), so the preview has nothing to do. */
export function changed(delay = 300, inBook = true) {
  if (!S.book) return;
  if (!S.dirty) { S.dirty = true; showSaved(); wao.setDirty(true); }
  shows ||= inBook;
  clearTimeout(syncTimer);
  syncTimer = window.setTimeout(async () => {
    const tell = shows;
    shows = false;
    await wao.setBook(S.book!);
    if (tell) for (const fn of syncListeners) fn();
  }, delay);
}
/** Called after each sync (the preview refreshes here). */
export function onSynced(fn: () => void) {
  syncListeners.push(fn);
}

export function newSectionId() {
  return `s-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
}

// ------------------------------------------------------------------ info icons

let tipEl: HTMLElement | null = null;

/**
 * A small (i) icon whose explanation shows on hover or keyboard focus, so the
 * panels stay uncluttered.
 */
export function info(text: string): HTMLElement {
  const el = h("span", { class: "info", tabindex: "0", role: "img", "aria-label": text, "data-tip": text,
    html: '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><circle cx="8" cy="8" r="6.6" fill="none" stroke="currentColor" stroke-width="1.2"/><circle cx="8" cy="4.9" r="0.95" fill="currentColor"/><path d="M8 7.2v4.4" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>' });
  const show = () => {
    tipEl ??= document.body.appendChild(h("div", { class: "tip", role: "tooltip" }));
    tipEl.textContent = text;
    tipEl.hidden = false;
    const r = el.getBoundingClientRect();
    const w = Math.min(260, window.innerWidth - 16);
    tipEl.style.maxWidth = `${w}px`;
    const tw = tipEl.offsetWidth, th = tipEl.offsetHeight;
    tipEl.style.left = `${Math.max(8, Math.min(window.innerWidth - tw - 8, r.left + r.width / 2 - tw / 2))}px`;
    tipEl.style.top = `${r.bottom + 6 + th > window.innerHeight ? r.top - th - 6 : r.bottom + 6}px`;
  };
  const hide = () => { if (tipEl) tipEl.hidden = true; };
  el.addEventListener("mouseenter", show);
  el.addEventListener("mouseleave", hide);
  el.addEventListener("focus", show);
  el.addEventListener("blur", hide);
  // Inside a <label> or <summary>, a click on the icon shouldn't toggle anything.
  el.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); show(); });
  return el;
}
