/**
 * Live preview (right panel): the printed book one page at a time (default), as
 * two-page spreads, or as an ebook. A new layout is built after each pause in
 * typing, in a hidden frame, and swapped in when ready so the page never flickers.
 */
import { kdpMinGutter, TRIM_SIZES } from "../../src/export/trims.js";
import type { Block, Inline } from "../../src/model/types.js";
import { popupMenu } from "./style-menu.js";
import { getEditor } from "./editor.js";
import { $, S, emit, h, on, settings, toast, unwrap, wao, esc, type View } from "./state.js";

let frames: HTMLIFrameElement[] = [];
let active = 0;
let token = 0;
let rendering = false;
let again = false;
let zoom = 1;
let page = 1;
/** The page strip under the preview: open or closed, and its height. */
let stripOpen = localStorage.getItem("strip-open") !== "false";
let stripH = Number(localStorage.getItem("strip-h")) || 130;
const stripHeight = () => (stripOpen && mode() === "print" ? stripH : 0);
/** Where the caret is (section and block): kept in view, also after each new layout. */
let target: { id: string; block: number } | null = null;

const mode = () => (S.view === "ebook" ? "ebook" : "print");

function frame() {
  return frames[active];
}

function post(msg: unknown) {
  frame()?.contentWindow?.postMessage(msg, "*");
}

export function initPreview() {
  frames = [$("preview-a") as HTMLIFrameElement, $("preview-b") as HTMLIFrameElement];
  on("select", () => setTimeout(sectionStats));
  $("paper-swatch").style.background = paper().color;
  $("paper-btn").onclick = () => {
    const r = $("paper-btn").getBoundingClientRect();
    popupMenu(() => PAPERS.map((p) => ({
      label: p.name, note: p.note, checked: p.id === paper().id,
      icon: `<span class="paper-swatch" style="background:${p.color}"></span>`,
      run: () => { localStorage.setItem("paper", p.id); $("paper-swatch").style.background = p.color; post({ type: "wao-paper", color: p.color }); },
    })), { x: r.left - 120, y: r.bottom + 2 });
  };
  on("content", () => stats());
  on("layout", sectionStats);
  document.querySelectorAll<HTMLButtonElement>("#view button").forEach((b) => {
    b.onclick = () => setView(b.dataset.view === "print" ? lastPrint() : (b.dataset.view as View));
  });
  $("pg-prev").onclick = () => post({ type: "wao-go", delta: -1 });
  $("pg-next").onclick = () => post({ type: "wao-go", delta: 1 });
  $("zoom-in").onclick = () => setZoom(zoom * 1.15);
  $("zoom-out").onclick = () => setZoom(zoom / 1.15);
  $("zoom-fit").onclick = () => setZoom(1);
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

/** The print view (page or spread) to return to from the ebook. */
const lastPrint = (): View => (localStorage.getItem("print-view") === "spread" ? "spread" : "single");

export function setView(v: View) {
  if (v !== "ebook") localStorage.setItem("print-view", v);
  const wasEbook = S.view === "ebook";
  S.view = v;
  localStorage.setItem("view", v);
  renderViewButtons();
  if ((v === "ebook") !== wasEbook) refresh();
  else post({ type: "wao-view", view: v });
}

function renderViewButtons() {
  document.querySelectorAll<HTMLButtonElement>("#view button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.view === S.view || (b.dataset.view === "print" && S.view !== "ebook"))));
  $("print-pill").classList.toggle("active", S.view !== "ebook");
  $("pager").hidden = S.view === "ebook";
  $("strip-toggle").hidden = S.view === "ebook";
  applyStrip();
}

function setZoom(z: number) {
  zoom = Math.min(4, Math.max(0.3, z));
  post({ type: "wao-zoom", zoom });
  if (S.view === "ebook") $("zoom-label").textContent = `${Math.round(zoom * 100)}%`;
}

/** Ask for a fresh layout. While one is being built, at most one more is queued. */
export async function refresh() {
  if (!S.book) return;
  if (rendering) { again = true; return; }
  rendering = true;
  again = false;
  const my = ++token;
  $("preview-busy").hidden = false;
  try {
    const url = unwrap(await wao.preview(mode()));
    const next = frames[1 - active];
    const q = mode() === "print" ? `?view=${S.view}&page=${page}&zoom=${zoom}&strip=${stripHeight()}&paper=${encodeURIComponent(paper().color)}` : "";
    next.dataset.token = String(my);
    next.src = url + q;
  } catch (e) {
    rendering = false;
    $("preview-busy").hidden = true;
    toast(`<strong>Preview failed</strong><br/>${esc((e as Error).message)}`);
  }
}

function onMessage(e: MessageEvent) {
  const d = e.data ?? {};
  const fromNext = frames.findIndex((f) => f.contentWindow === e.source);
  if (fromNext < 0) return;
  if (d.type === "wao-layout-done") {
    if (fromNext !== active) {
      // Swap the freshly built layout in.
      // The frame being built stays laid out (Paged.js needs real layout) but invisible.
      frames[active].classList.add("back");
      frames[fromNext].classList.remove("back");
      const old = frames[active];
      active = fromNext;
      setTimeout(() => { old.src = "about:blank"; }, 50);
    }
    rendering = false;
    $("preview-busy").hidden = true;
    if (mode() === "ebook") { post({ type: "wao-zoom", zoom }); $("pg-label").textContent = ""; $("zoom-label").textContent = `${Math.round(zoom * 100)}%`; }
    else { S.pages = d.pages; post({ type: "wao-view", view: S.view }); } // reports the page shown
    if (target) post({ type: "wao-reveal", ...target });
    stats();
    if (again) refresh();
    return;
  }
  // Layout facts come from the newest frame, before it is swapped in.
  if (d.type === "wao-breaks" || d.type === "wao-sections") {
    if (frames[fromNext].dataset.token !== String(token)) return;
    if (d.type === "wao-breaks") S.pageBreaks = d.breaks;
    else { S.sectionPages = d.sections; emit("layout"); }
    return;
  }
  if (fromNext !== active) return;
  if (d.type === "wao-page") {
    page = d.page;
    const side = d.side === "right" ? "Right page" : "Left page";
    $("pg-label").textContent = d.view === "spread"
      ? `Pages ${d.shown.join("\u2013")} of ${d.total}`
      : `Page ${d.page} of ${d.total}`;
    $("pg-side").textContent = d.view === "spread" ? "Spread" : side;
    $("pg-side").dataset.side = d.view === "spread" ? "spread" : d.side;
    ($("pg-prev") as HTMLButtonElement).disabled = d.shown[0] <= 1;
    ($("pg-next") as HTMLButtonElement).disabled = d.shown[d.shown.length - 1] >= d.total;
  } else if (d.type === "wao-scale") {
    $("zoom-label").textContent = `${Math.round(d.scale * 100)}%`;
  } else if (d.type === "wao-pick") {
    if (d.id) { emit("select", d.id, d.block); if (d.block >= 0) flashEditorBlock(d.block); }
  }
}

/** Bring the preview to the caret (section and block). */
export function reveal(id: string, block: number, force = false, flash = false) {
  target = { id, block };
  post({ type: "wao-reveal", id, block, force, flash });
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
  const words = S.book.sections.reduce((n, s) => n + wordsIn(s.blocks), 0);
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
    const sheet = document.querySelector<HTMLElement>("#editor-scroll .sheet");
    if (!el?.getBoundingClientRect || !sheet) return;
    // An overlay, so redrawing the paragraph (page markers, caret) can't cut the flash short.
    const r = el.getBoundingClientRect(), sr = sheet.getBoundingClientRect();
    const box = h("div", { class: "flash-box", style: `top:${r.top - sr.top - 2}px;left:${r.left - sr.left - 4}px;width:${r.width + 8}px;height:${r.height + 4}px` });
    sheet.append(box);
    setTimeout(() => box.remove(), 1300);
  }, 120);
}
