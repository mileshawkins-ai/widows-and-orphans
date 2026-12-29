/**
 * Live preview (right panel): the printed book one page at a time (default), as
 * two-page spreads, or as an ebook. A new layout is built after each pause in
 * typing, in a hidden frame, and swapped in when ready so the page never flickers.
 */
import { showImagePages } from "./figure.js";
import { kdpMinGutter, TRIM_SIZES } from "../../src/export/trims.js";
import type { Block, Inline } from "../../src/model/types.js";
import type { Instance } from "../../src/model/instances.js";
import { roman } from "../../src/themes/templates.js";
import { isNumbered, isTwoPage, renumber } from "../../src/model/outline.js";
import { closeMenu, popupMenu } from "./style-menu.js";
import { folioOf } from "./toc-editor.js";
import { openPreviewMenu, setPageMark } from "./page-menu.js";
import { getEditor } from "./editor.js";
import { $, S, emit, h, on, sectionName, settings, toast, unwrap, wao, esc, type View } from "./state.js";
import { tagsByPage } from "./note-tags.js";

let frames: HTMLIFrameElement[] = [];
let active = 0;
let token = 0;
let rendering = false;
let again = false;
let zoom = 1;
let page = 1;
let shownPages: number[] = [];
/** The page strip under the preview: open or closed, and its height. */
let stripOpen = localStorage.getItem("strip-open") !== "false";
let stripH = Number(localStorage.getItem("strip-h")) || 130;
const stripHeight = () => (stripOpen && mode() === "print" ? stripH : 0);
/** Where the caret is (section and block): kept in view, also after each new layout. */
/** Pages were turned by hand since an element was marked, so a new layout stays where it is. */
let turned = false;
let target: { id: string; block: number } | null = null;
/** Turn to a page. It stays on show, and is not left for the caret's page at the next layout. */
function turnTo(to: { page: number } | { delta: number }) {
  target = null;
  turned = true;
  post({ type: "wao-go", ...to });
}

const mode = () => (S.view === "ebook" ? "ebook" : "print");

function frame() {
  return frames[active];
}

/** Which words of the open section break at a line's end? The answer comes back as "wao-hyphens". */
function askHyphens() {
  if (mode() === "print" && S.current) post({ type: "wao-hyphens-of", id: S.current });
}

function post(msg: unknown) {
  frame()?.contentWindow?.postMessage(msg, "*");
}

export function initPreview() {
  frames = [$("preview-a") as HTMLIFrameElement, $("preview-b") as HTMLIFrameElement];
  on("select", () => setTimeout(() => { sectionStats(); askHyphens(); }));
  document.documentElement.style.setProperty("--paper", paper().color);
  // The paper colour: right-click the book or one of its page icons.
  const paperMenu = (e: MouseEvent) => {
    e.preventDefault();
    popupMenu(() => PAPERS.map((p) => ({
      label: p.name, note: p.note, checked: p.id === paper().id,
      lead: `<span class="paper-swatch" style="background:${p.color}"></span>`,
      run: () => { localStorage.setItem("paper", p.id); document.documentElement.style.setProperty("--paper", p.color); post({ type: "wao-paper", color: p.color }); },
    })), { x: e.clientX, y: e.clientY });
  };
  document.querySelectorAll<HTMLButtonElement>('#view-book, #view-pages button').forEach((b) => b.addEventListener("contextmenu", paperMenu));
  initScrub();
  on("content", () => stats());
  on("layout", sectionStats);
  document.querySelectorAll<HTMLButtonElement>("#view button[data-view]").forEach((b) => {
    b.onclick = () => setView(b.dataset.view as View);
  });
  $("view-book").onclick = () => { if (S.view === "ebook") setView("single"); };
  // Pointing only moves the brackets; the preview changes on a click, so brushing past does not lay out the book again.
  const point = (v: View | null) => { pointed = v; renderPointed(); };
  const pointBook = () => point(S.view === "ebook" ? "single" : null);
  $("view-book").addEventListener("mouseenter", pointBook);
  $("view-book").addEventListener("focus", () => { if ($("view-book").matches(":focus-visible")) pointBook(); });
  document.querySelectorAll<HTMLButtonElement>("#view-pages button").forEach((b) => ["mouseenter", "focus"].forEach((e) => b.addEventListener(e, () => point(b.dataset.view as View))));
  $("view-print").addEventListener("mouseleave", () => point(null));
  $("view-print").addEventListener("focusout", (e) => { if (!$("view-print").contains(e.relatedTarget as Node) && !$("view-print").matches(":hover")) point(null); });
  initPageInput();
  $("pg-prev-ch").onclick = () => goChapter(-1);
  $("pg-next-ch").onclick = () => goChapter(1);
  $("pg-prev").onclick = () => turnTo({ delta: -1 });
  $("pg-next").onclick = () => turnTo({ delta: 1 });
  $("zoom-in").onclick = () => setZoom(zoom * 1.15);
  $("zoom-out").onclick = () => setZoom(zoom / 1.15);
  $("zoom-fit").onclick = () => setZoom(1);
  initZoomInput();
  window.addEventListener("message", onMessage);
  $("strip-toggle").onclick = () => { stripOpen = !stripOpen; localStorage.setItem("strip-open", String(stripOpen)); applyStrip(); };
  initStripSplitter();
  renderViewButtons();
  applyStrip();
}

function applyStrip() {
  $("strip-toggle").setAttribute("aria-pressed", String(stripOpen));
  const h = stripHeight();
  $("strip-split").hidden = h === 0;
  $("strip-split").style.bottom = `${h}px`;
  post({ type: "wao-strip", height: h });
}

/** Drag the line above the page strip to make it taller or shorter. */
function initStripSplitter() {
  const el = $("strip-split");
  el.addEventListener("pointerdown", (e) => {
    el.setPointerCapture(e.pointerId);
    const y0 = e.clientY, h0 = stripH;
    document.body.classList.add("resizing-v");
    const move = (ev: PointerEvent) => {
      const max = Math.max(90, ($("stage").clientHeight * 0.6));
      stripH = Math.round(Math.min(max, Math.max(70, h0 + (y0 - ev.clientY))));
      applyStrip();
    };
    const up = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      document.body.classList.remove("resizing-v");
      localStorage.setItem("strip-h", String(stripH));
    };
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
  });
  el.addEventListener("dblclick", () => { stripOpen = false; localStorage.setItem("strip-open", "false"); applyStrip(); });
}

/**
 * The page box in the preview bar: type a page number and Enter to go there. In spread view
 * the box then shows that page's spread (2 becomes 2-3). Typing a spread such as 4-5 in page
 * view switches to spread view when the two pages face each other.
 */
function initPageInput() {
  const inp = $("pg-input") as HTMLInputElement;
  const revert = () => { inp.value = ($("pg-label").dataset.info ?? "").replace(/^\S+ /, "").replace(/\/.*/, ""); };
  inp.addEventListener("focus", () => inp.select());
  inp.addEventListener("input", () => { inp.style.width = `${Math.max(2, inp.value.length) + 1}ch`; });
  inp.addEventListener("blur", revert);
  inp.addEventListener("keydown", (e) => {
    e.stopPropagation(); // arrow keys edit the box rather than turn pages
    if (e.key === "Escape") { revert(); inp.blur(); return; }
    if (e.key !== "Enter") return;
    const total = S.pageTotal ?? 0;
    const m = inp.value.trim().match(/^(\d+)\s*(?:[-\u2013\u2014]\s*(\d+))?$/);
    if (!m) { revert(); return; }
    const a = Number(m[1]), b = m[2] ? Number(m[2]) : undefined;
    if (a < 1 || a > total) { revert(); toast(`This book has ${total} pages.`); return; }
    if (b !== undefined) {
      // Facing pages: an even left-hand page and the odd right-hand page after it.
      if (b !== a + 1 || a % 2 !== 0 || b > total) { revert(); toast(`Pages ${a} and ${b} don't face each other. A spread is an even page and the next one, like ${a % 2 ? a - 1 || 2 : a}-${a % 2 ? (a - 1 || 2) + 1 : a + 1}.`); return; }
      if (S.view !== "spread") setView("spread");
    }
    turnTo({ page: a });
    inp.blur();
  });
}

/** Opening pages of the chapters (or, in a book without chapters, of every section), in order. */
function chapterStarts(): number[] {
  const secs = S.book?.sections ?? [];
  const chapters = secs.filter((x) => x.kind === "chapter");
  return [...new Set((chapters.length ? chapters : secs).map((x) => S.sectionPages[x.id]?.page).filter((p): p is number => !!p))].sort((a, b) => a - b);
}

/** The previous or next chapter's opening page. */
function goChapter(dir: -1 | 1) {
  const starts = chapterStarts();
  const [first, last] = shownPages.length ? [shownPages[0], shownPages[shownPages.length - 1]] : [page, page];
  const to = dir > 0 ? starts.find((p) => p > last) : [...starts].reverse().find((p) => p < first);
  if (to) turnTo({ page: to });
}

/** One page or two, while the pointer is on the book's icons: the brackets go there before it is chosen. */
let pointed: View | null = null;

function renderPointed() {
  const at = pointed ?? S.view;
  document.querySelectorAll<HTMLButtonElement>("#view button[data-view]").forEach((b) => b.classList.toggle("at", b.dataset.view === at));
  $("view-pages").classList.toggle("off", at === "ebook");
}

export function setView(v: View) {
  const wasEbook = S.view === "ebook";
  S.view = v;
  localStorage.setItem("view", v);
  renderViewButtons();
  if ((v === "ebook") !== wasEbook) refresh();
  else post({ type: "wao-view", view: v });
}

function renderViewButtons() {
  document.querySelectorAll<HTMLButtonElement>("#view button[data-view]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.view === S.view)));
  $("view-book").setAttribute("aria-selected", String(S.view !== "ebook"));
  renderPointed();
  $("scrub").hidden = S.view === "ebook";
  $("pager").hidden = S.view === "ebook";
  $("strip-toggle").hidden = S.view === "ebook";
  applyStrip();
}

let lastScale = 1;
function showZoom(pct: number) {
  const el = $("zoom-label") as HTMLInputElement;
  if (document.activeElement !== el) el.value = String(pct);
}

/** The zoom box: type a percentage, Enter applies it; "fit" or empty goes back to fit. */
function initZoomInput() {
  const el = $("zoom-label") as HTMLInputElement;
  el.addEventListener("focus", () => el.select());
  el.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { el.blur(); return; }
    if (e.key !== "Enter") return;
    e.preventDefault();
    const t = el.value.trim().toLowerCase();
    const n = parseFloat(t);
    el.blur();
    if (!t || t === "fit" || !isFinite(n) || n <= 0) { setZoom(1); return; }
    // Print zoom is relative to fitting the panel; the ebook zoom is absolute.
    if (S.view === "ebook") setZoom(n / 100);
    else setZoom(zoom * (n / 100) / (lastScale || 1));
  });
}

function setZoom(z: number) {
  zoom = Math.min(4, Math.max(0.3, z));
  post({ type: "wao-zoom", zoom });
  if (S.view === "ebook") showZoom(Math.round(zoom * 100));
}

/** Ask for a fresh layout. While one is being built, at most one more is queued. */
// ------------------------------------------------------------------ the print preview, a section at a time

/** Laid-out pages of each section, by its key and whether it starts on a left-hand page. */
const partCache = new Map<string, { pages: string[]; css: string[] }>();
/** What the preview shows now: unchanged, there is nothing to lay out or put together. */
let lastSig = "";
/** Hidden frames that lay sections out, a few at a time. */
const layoutFrames: HTMLIFrameElement[] = [];
const freeFrames: HTMLIFrameElement[] = [];
const frameWaiters: ((f: HTMLIFrameElement) => void)[] = [];
const POOL = 3;
/** Layouts under way, so a section asked for twice is laid out once. */
const pending = new Map<string, Promise<{ pages: string[]; css: string[] }>>();

function takeFrame(): Promise<HTMLIFrameElement> {
  const f = freeFrames.pop();
  if (f) return Promise.resolve(f);
  if (layoutFrames.length < POOL) {
    // Paged.js needs real layout, so the frame is laid out but kept out of sight.
    const n = h("iframe", { class: "wao-layout-frame", "aria-hidden": "true", tabindex: "-1" }) as HTMLIFrameElement;
    document.body.append(n);
    layoutFrames.push(n);
    return Promise.resolve(n);
  }
  return new Promise((r) => frameWaiters.push(r));
}
function giveFrame(f: HTMLIFrameElement) {
  const w = frameWaiters.shift();
  if (w) w(f); else freeFrames.push(f);
}

function layoutPart(url: string, key: string, pad: boolean): Promise<{ pages: string[]; css: string[] }> {
  const ck = `${key}|${pad ? 1 : 0}`;
  const cached = partCache.get(ck);
  if (cached) return Promise.resolve(cached);
  const busy = pending.get(ck);
  if (busy) return busy;
  const job = takeFrame().then((f) => new Promise<{ pages: string[]; css: string[] }>((resolve, reject) => {
    const done = (e: MessageEvent) => {
      if (e.source !== f.contentWindow) return;
      const d = e.data ?? {};
      if (d.type === "wao-part-done" && d.key === key) { cleanup(); resolve({ pages: d.pages, css: d.css }); }
    };
    const timer = window.setTimeout(() => { cleanup(); reject(new Error("A section took too long to lay out.")); }, 60000);
    const cleanup = () => { window.clearTimeout(timer); window.removeEventListener("message", done); giveFrame(f); pending.delete(ck); };
    window.addEventListener("message", done);
    f.src = url + (pad ? "?pad=1" : "");
  })).then((got) => {
    partCache.set(ck, got);
    if (partCache.size > 800) partCache.delete(partCache.keys().next().value!);
    return got;
  });
  pending.set(ck, job);
  return job;
}

/**
 * Lay out only the sections that changed (each is cached by a hash of its content and the
 * book's styles), put the book together from their pages in the hidden frame, and swap it in.
 * The first page is a right-hand page; a section that must start on the other side gets a
 * blank page before it, as in print.
 */
async function refreshPrint(my: number) {
  const { shell, parts } = unwrap(await wao.previewParts());
  const pages: (string | null)[] = [];
  const css: string[] = [];
  const seen = new Set<string>();
  const sigParts: string[] = [];
  let work = false;
  // Start every section that is not cached at once; a section that starts on either side may
  // turn out to need the other padding, and is then laid out again below.
  for (const p of parts) {
    const pad = p.start === "left";
    if (!partCache.has(`${p.key}|${pad ? 1 : 0}`)) {
      if (!work) { work = true; $("preview-busy").hidden = false; }
      layoutPart(p.url, p.key, pad).catch(() => {});
    }
  }
  for (const p of parts) {
    const rightNow = pages.length % 2 === 0;
    if ((p.start === "right" && !rightNow) || (p.start === "left" && rightNow)) pages.push(null);
    const pad = pages.length % 2 === 1;
    const ck = `${p.key}|${pad ? 1 : 0}`;
    if (!partCache.has(ck) && !work) { work = true; $("preview-busy").hidden = false; }
    const got = await layoutPart(p.url, p.key, pad);
    if (my !== token) return; // a newer refresh has started
    pages.push(...got.pages);
    for (const r of got.css) if (!seen.has(r)) { seen.add(r); css.push(r); }
    sigParts.push(ck);
  }
  const sig = shell + "|" + sigParts.join(",");
  if (sig === lastSig) {
    // Nothing that prints has changed (a slice, say): keep the preview as it is, but redraw
    // the editor's warnings, which an undo may have dropped with the text they sat on.
    emit("flags");
    rendering = false;
    $("preview-busy").hidden = true;
    if (again) refresh();
    return;
  }
  lastSig = sig;
  $("preview-busy").hidden = false;
  const next = frames[1 - active];
  const q = `?view=${S.view}&page=${page}&zoom=${zoom}&strip=${stripHeight()}&paper=${encodeURIComponent(paper().color)}`;
  next.dataset.token = String(my);
  lastLayoutError = "";
  const ready = (e: MessageEvent) => {
    if (e.source !== next.contentWindow || e.data?.type !== "wao-shell-ready") return;
    window.removeEventListener("message", ready);
    next.contentWindow!.postMessage({ type: "wao-assemble", pages, css }, "*");
  };
  window.addEventListener("message", ready);
  next.src = shell + q;
  window.clearTimeout(watchdog);
  watchdog = window.setTimeout(() => { if (rendering && token === my) { window.removeEventListener("message", ready); layoutFailed("The preview took too long to put together."); } }, 60000);
}

let watchdog = 0;
let lastLayoutError = "";
function layoutFailed(msg: string) {
  window.clearTimeout(watchdog);
  lastSig = "";
  rendering = false;
  $("preview-busy").hidden = true;
  toast(`<strong>Preview failed</strong><br/>${esc(msg)}`);
  if (again) refresh();
}

export async function refresh() {
  if (!S.book) return;
  if (rendering) { again = true; return; }
  rendering = true;
  again = false;
  const my = ++token;
  // The print preview shows the spinner only when there is layout work to do.
  if (mode() !== "print") $("preview-busy").hidden = false;
  try {
    if (mode() === "print") { await refreshPrint(my); return; }
    lastSig = "";
    const url = unwrap(await wao.preview(mode()));
    const next = frames[1 - active];
    const q = mode() === "print" ? `?view=${S.view}&page=${page}&zoom=${zoom}&strip=${stripHeight()}&paper=${encodeURIComponent(paper().color)}` : "";
    next.dataset.token = String(my);
    lastLayoutError = "";
    next.src = url + q;
    // A layout that never finishes must not hold the preview: give up after a while and let the next one run.
    window.clearTimeout(watchdog);
    watchdog = window.setTimeout(() => { if (rendering && token === my) layoutFailed(lastLayoutError ? `The layout stopped: ${lastLayoutError}` : "The preview took too long to lay out."); }, 90000);
  } catch (e) {
    rendering = false;
    lastSig = "";
    $("preview-busy").hidden = true;
    toast(`<strong>Preview failed</strong><br/>${esc((e as Error).message)}`);
  }
}

function onMessage(e: MessageEvent) {
  const d = e.data ?? {};
  const fromNext = frames.findIndex((f) => f.contentWindow === e.source);
  if (fromNext < 0) return;
  if (d.type === "wao-layout-error") {
    // Kept for the watchdog's message: Paged.js often carries on after an error.
    if (fromNext !== active) lastLayoutError = String(d.message ?? "");
    console.warn("preview layout error:", d.message);
    return;
  }
  if (d.type === "wao-layout-done") {
    window.clearTimeout(watchdog);
    if (fromNext !== active) {
      // Swap the freshly built layout in.
      // The frame being built stays laid out (Paged.js needs real layout) but invisible.
      frames[active].classList.add("back");
      frames[fromNext].classList.remove("back");
      const old = frames[active];
      active = fromNext;
      // Free the old layout, unless the next one is already being built in that frame:
      // blanking it then would leave the preview waiting for a layout that never comes.
      const was = old.dataset.token;
      setTimeout(() => { if (old.dataset.token === was) old.src = "about:blank"; }, 50);
    }
    rendering = false;
    $("preview-busy").hidden = true;
    if (mode() === "ebook") { post({ type: "wao-zoom", zoom }); showZoom(Math.round(zoom * 100)); }
    else { S.pages = d.pages; post({ type: "wao-view", view: S.view }); } // reports the page shown
    if (target) post({ type: "wao-reveal", ...target });
    if (instance) post({ type: "wao-instance", ...instance, turn: !target && !turned });
    showTags();
    // Measured once the page is on screen, so it doesn't hold it up.
    setTimeout(askHyphens, 60);
    stats();
    if (again) refresh();
    return;
  }
  // Layout facts come from the newest frame, before it is swapped in.
  if (d.type === "wao-flags") {
    if (frames[fromNext].dataset.token !== String(token)) return;
    S.layoutFlags = d.flags; (window as unknown as { __waoFlags: unknown }).__waoFlags = d.flags; emit("flags");
    return;
  }
  if (d.type === "wao-breaks" || d.type === "wao-sections") {
    if (frames[fromNext].dataset.token !== String(token)) return;
    if (d.type === "wao-breaks") { S.pageBreaks = d.breaks; S.imagePages = d.images ?? []; showImagePages(); }
    else {
      // Rebuild the navigator only when a section's pages moved, so hover and menus stay put.
      const moved = JSON.stringify(d.sections) !== JSON.stringify(S.sectionPages);
      S.sectionPages = d.sections;
      if (moved) emit("layout");
      drawScrub();
    }
    return;
  }
  if (fromNext !== active) return;
  if (d.type === "wao-hyphens") { S.hyphens = { id: d.id, words: d.words }; emit("flags"); return; }
  if (d.type === "wao-page") {
    page = d.page;
    const side = d.side === "right" ? "Right page" : "Left page";
    const shown = d.view === "spread" ? d.shown.join("-") : String(d.page);
    $("pg-word").textContent = d.view === "spread" && d.shown.length > 1 ? "Pages" : "Page";
    const inp = $("pg-input") as HTMLInputElement;
    if (document.activeElement !== inp) inp.value = shown;
    inp.style.width = `${Math.max(2, shown.length) + 1}ch`;
    $("pg-total").textContent = `/${d.total}`;
    $("pg-label").dataset.info = `${$("pg-word").textContent} ${shown}/${d.total}`;
    S.pageTotal = d.total;
    shownPages = d.shown;
    drawScrub();
    $("pg-side").textContent = d.view === "spread" ? "Spread" : side;
    $("pg-side").dataset.side = d.view === "spread" ? "spread" : d.side;
    const starts = chapterStarts();
    ($("pg-prev-ch") as HTMLButtonElement).disabled = !starts.some((p) => p < d.shown[0]);
    ($("pg-next-ch") as HTMLButtonElement).disabled = !starts.some((p) => p > d.shown[d.shown.length - 1]);
    ($("pg-prev") as HTMLButtonElement).disabled = d.shown[0] <= 1;
    ($("pg-next") as HTMLButtonElement).disabled = d.shown[d.shown.length - 1] >= d.total;
  } else if (d.type === "wao-folio" || d.type === "wao-head") {
    // A page number or header hidden or shown again: kept with its section, by the page's place in it.
    setPageMark(d.section, d.type === "wao-folio" ? "folio" : "head", d.nth, d.hide);
  } else if (d.type === "wao-down") {
    closeMenu(); // a click in the preview is outside any open menu
    target = null; // and what is changed from here keeps its page on show
  } else if (d.type === "wao-menu") {
    const r = frame().getBoundingClientRect();
    openPreviewMenu({ ...d, x: r.left + d.x, y: r.top + d.y });
  } else if (d.type === "wao-scale") {
    lastScale = d.scale; showZoom(Math.round(d.scale * 100));
  } else if (d.type === "wao-pick") {
    if (d.id) { emit("select", d.id, d.block); if (d.block >= 0) flashEditorBlock(d.block); }
  }
}

/** Bring the preview to the caret (section and block). */
/** Turn to a widow, orphan or short last line in the preview and draw the eye to it. */
on("show-flag", (f) => {
  if (mode() === "ebook") return;
  post({ type: "wao-show-flag", id: f.id, block: f.block, kind: f.kind, page: f.page, text: f.text, at: f.at });
});

/** One element, marked in the preview until another one is or `null`; `turn` also brings its page up. */
let instance: Instance | null = null;
export function markInstance(it: Instance | null, turn = false) {
  if (!it && !instance) return;
  instance = it;
  // Its page is the one to keep in view, whatever the caret is in.
  if (turn && it) { target = null; turned = false; }
  post({ type: "wao-instance", ...it, turn });
}

export function reveal(id: string, block: number, force = false, flash = false) {
  target = { id, block };
  post({ type: "wao-reveal", id, block, force, flash });
}

/** The note tags on the pages of the strip: colours by page. Sent to the finished layout, so the layout itself knows nothing of them. */
function showTags() {
  if (mode() === "print") post({ type: "wao-tags", pages: tagsByPage() });
}
on("tags", showTags);

/** Bring one page of the print layout up. */
export function showPage(page: number) {
  if (mode() === "print") turnTo({ page });
}

/**
 * Status bar, in three parts: under the sidebar the whole book (words, pages); under the
 * editor the open section (words, pages, reading time); under the preview the trim size,
 * margins and the KDP gutter check.
 */
export function stats() {
  if (!S.book) return;
  const st = settings();
  const trim = TRIM_SIZES[st.trim];
  const words = S.book.sections.reduce((n, s) => n + (s.edition === "draft" ? 0 : wordsIn(s.blocks)), 0); // a draft is not in the book
  $("sb-book").textContent = `${fmt(words)} words${mode() === "print" && S.pages ? ` \u00B7 ${S.pages} pages` : ""}`;
  sectionStats();
  if (mode() === "ebook") { $("stats").textContent = "Ebook preview \u00B7 readers can change the type size"; emit("pages"); return; }
  const m = st.margins ?? trim.margins;
  const min = kdpMinGutter(S.pages);
  const ok = m.inside >= min;
  $("stats").innerHTML = `${trim.widthIn} \u00D7 ${trim.heightIn} in \u00B7 outside ${m.outside} in \u00B7 <span class="${ok ? "ok" : "warn"}" title="Amazon KDP asks for an inside margin (gutter) of at least ${min} in for a book of ${S.pages} pages">gutter ${m.inside} in ${ok ? "\u2713 KDP" : `\u2717 KDP needs ${min} in`}</span>`;
  emit("pages");
}

/** Words, printed pages and reading time of the section open in the editor. */
export function sectionStats() {
  const el = document.getElementById("sb-section");
  const sec = S.book?.sections.find((s) => s.id === S.current);
  if (!el) return;
  if (!sec) { el.textContent = ""; return; }
  const w = wordsIn(sec.blocks);
  const pg = S.sectionPages[sec.id]?.pages;
  const mins = Math.max(1, Math.round(w / 250));
  el.textContent = [`${fmt(w)} words`, mode() === "print" && pg ? `${pg} page${pg === 1 ? "" : "s"}` : "", w ? `${mins} min read` : ""].filter(Boolean).join(" \u00B7 ");
}

const fmt = (n: number) => n.toLocaleString("en-GB");

function wordsIn(blocks: Block[]): number {
  let n = 0;
  const count = (inl: Inline[] | undefined) => { for (const i of inl ?? []) if (i.type === "text") n += (i.text.match(/[\p{L}\p{N}][\p{L}\p{N}'\u2019-]*/gu) ?? []).length; };
  const walk = (bs: Block[]) => {
    for (const b of bs) {
      switch (b.type) {
        case "paragraph": case "heading": count(b.content); break;
        case "text-block": if (!b.hidden) walk(b.blocks); break;
        case "blockquote": walk(b.blocks); break;
        case "verse": b.lines.forEach(count); break;
        case "list": b.items.forEach(walk); break;
        case "table": b.rows.forEach((r) => r.forEach((c) => walk(c.blocks))); break;
        case "figure": count(b.caption); break;
      }
    }
  };
  walk(blocks);
  return n;
}

/** Preview paper tints (the PDF itself stays white: the printer's paper gives the colour). */
const PAPERS = [
  { id: "white", name: "White paper", note: "Non-fiction, pictures", color: "#ffffff" },
  { id: "cream", name: "Cream paper", note: "Novels", color: "#f7f0de" },
  { id: "groundwood", name: "Groundwood", note: "Mass-market paperback", color: "#ebe4d2" },
];
function paper() {
  return PAPERS.find((p) => p.id === localStorage.getItem("paper")) ?? PAPERS[0];
}

/** Briefly mark a block in the editor (after clicking it in the preview). */
function flashEditorBlock(block: number) {
  setTimeout(() => {
    const ed = getEditor();
    if (!ed || block >= ed.state.doc.childCount) return;
    let pos = 0;
    for (let i = 0; i < block; i++) pos += ed.state.doc.child(i).nodeSize;
    const el = ed.view.nodeDOM(pos) as HTMLElement | null;
    const sheet = document.querySelector<HTMLElement>("#editor-scroll .sheet:not(.ed-peek)");
    if (!el?.getBoundingClientRect || !sheet) return;
    // An overlay, so redrawing the paragraph (page markers, caret) can't cut the flash short.
    const r = el.getBoundingClientRect(), sr = sheet.getBoundingClientRect();
    const box = h("div", { class: "flash-box", style: `top:${r.top - sr.top - 2}px;left:${r.left - sr.left - 4}px;width:${r.width + 8}px;height:${r.height + 4}px` });
    sheet.append(box);
    setTimeout(() => box.remove(), 1300);
  }, 120);
}

// ------------------------------------------------------------------ the book scrubber

/**
 * A line the width of the preview standing for the whole book: a mark where each chapter or
 * section begins, and a thumb at the page shown. Drag along it to move through the book; near a
 * mark it snaps to that section's first page, though never over a page there is room to stop at.
 */
function scrubMarks() {
  const secs = S.book?.sections ?? [];
  const nums = S.book?.settings?.autoNumber !== false ? renumber(secs) : secs;
  let parts = 0;
  return secs.map((x, i) => {
    const label = isNumbered(nums[i]) ? nums[i].label ?? "" : "";
    const part = x.kind === "part";
    // Parts read I, II, III, whatever way the book itself writes them.
    if (part && label) parts = Number(label) || parts + 1;
    return { id: x.id, page: S.sectionPages[x.id]?.page, kind: x.kind, name: sectionName(x), num: !label ? "" : part ? roman(parts) : x.kind === "chapter" ? label : "" };
  }).filter((m): m is typeof m & { page: number } => !!m.page);
}

/** The position of the page printed as 1. */
function firstNumbered(total: number) {
  const body = S.book?.sections.find((x) => x.matter !== "front");
  const no = body ? Number(folioOf(body.id)) : 0, at = body && S.sectionPages[body.id]?.page;
  // A two-page part is numbered from its second page.
  return no && at ? at + (isTwoPage(body!) ? 1 : 0) : total + 1;
}

function drawScrub() {
  const total = S.pageTotal ?? 0;
  const ticks = $("scrub-ticks");
  if (!total) { ticks.replaceChildren(); return; }
  const at = (p: number) => (total > 1 ? ((p - 1) / (total - 1)) * 100 : 0);
  ticks.replaceChildren(...scrubMarks().map((m) => {
    const t = document.createElement("span");
    t.className = "scrub-tick" + (m.kind === "chapter" || m.kind === "part" ? ` ${m.kind}` : "");
    t.style.left = `${at(m.page)}%`;
    t.dataset.page = String(m.page);
    t.title = `${m.name} \u2014 page ${m.page}`;
    return t;
  }));
  // Part numbers above the line and chapter numbers below it, each a quick jump (crowded ones are left out).
  const row = (id: string, kind: string) => {
    const el = $(id);
    const w = $("scrub-ticks").getBoundingClientRect().width || 300;
    let lastX = -Infinity;
    const out: HTMLElement[] = [];
    for (const m of scrubMarks()) {
      if (m.kind !== kind || !m.num) continue;
      const x = (at(m.page) / 100) * w;
      if (x - lastX < Math.max(16, m.num.length * 7)) continue;
      lastX = x;
      out.push(h("button", { type: "button", class: "scrub-num" + (kind === "part" ? " roman" : ""), style: `left:${at(m.page)}%`, title: `${m.name} \u2014 page ${m.page}`,
        onclick: () => turnTo({ page: m.page }) }, m.num));
    }
    el.replaceChildren(...out);
    el.hidden = !out.length;
  };
  row("scrub-parts", "part");
  row("scrub-nums", "chapter");
  const shown = shownPages.length ? shownPages : [page];
  const th = $("scrub-thumb");
  th.style.left = `${at(shown[0])}%`;
  // A spread's thumb covers both its pages.
  th.style.width = shown.length > 1 && total > 1 ? `${(1 / (total - 1)) * 100}%` : "";
}

function initScrub() {
  new ResizeObserver(() => drawScrub()).observe($("scrub-ticks"));
  const track = document.querySelector<HTMLElement>("#scrub .scrub-track")!;
  const tip = $("scrub-tip");
  let last = 0, timer = 0;
  const pageAt = (x: number) => {
    const total = S.pageTotal ?? 0;
    if (!total) return 0;
    const r = track.getBoundingClientRect();
    const f = Math.max(0, Math.min(1, (x - r.left) / r.width));
    let p = Math.round(f * (total - 1)) + 1;
    // Snap to a section's first page near its mark: within half a page, or 2 px where pages are finer than that.
    const px = r.width / Math.max(1, total - 1), near = px > 4 ? Math.min(6, px / 2) : 2;
    for (const m of scrubMarks()) if (Math.abs((m.page - 1) * px - (x - r.left)) <= near) { p = m.page; break; }
    return p;
  };
  const label = (p: number, x: number) => {
    const marks = scrubMarks().filter((m) => m.page <= p);
    const sec = marks[marks.length - 1];
    const total = S.pageTotal ?? 0, no = p - firstNumbered(total) + 1;
    tip.replaceChildren(h("b", {}, no > 0 ? `Page ${no}` : "No number"), h("span", {}, `${sec ? `${sec.name} \u00B7 ` : ""}${p} of ${total}`));
    tip.hidden = false;
    // Over the pointer, within the panel.
    const r = track.getBoundingClientRect(), half = tip.offsetWidth / 2;
    tip.style.left = `${Math.max(half - 10, Math.min(r.width - half + 10, x - r.left))}px`;
  };
  const go = (p: number) => {
    if (!p || p === last) return;
    last = p;
    // Pages turn as the thumb moves, at most every 50 ms.
    window.clearTimeout(timer);
    timer = window.setTimeout(() => turnTo({ page: p }), 50);
  };
  track.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    track.setPointerCapture(e.pointerId);
    track.classList.add("dragging");
    last = 0;
    const p = pageAt(e.clientX); label(p, e.clientX); go(p);
    const move = (ev: PointerEvent) => { const q = pageAt(ev.clientX); label(q, ev.clientX); go(q); };
    const up = () => { track.classList.remove("dragging"); tip.hidden = true; track.removeEventListener("pointermove", move); track.removeEventListener("pointerup", up); };
    track.addEventListener("pointermove", move);
    track.addEventListener("pointerup", up);
  });
  track.addEventListener("pointermove", (e) => { if (!track.classList.contains("dragging")) label(pageAt(e.clientX), e.clientX); });
  track.addEventListener("pointerleave", () => { if (!track.classList.contains("dragging")) tip.hidden = true; });
}
