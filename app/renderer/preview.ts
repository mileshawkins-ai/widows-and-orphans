/**
 * Live preview (right panel): the printed book one page at a time (default), as
 * two-page spreads, or as an ebook. A new layout is built after each pause in
 * typing, in a hidden frame, and swapped in when ready so the page never flickers.
 */
import { kdpMinGutter, TRIM_SIZES } from "../../src/export/trims.js";
import { $, S, emit, settings, toast, unwrap, wao, esc, type View } from "./state.js";

let frames: HTMLIFrameElement[] = [];
let active = 0;
let token = 0;
let rendering = false;
let again = false;
let zoom = 1;
let page = 1;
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
  document.querySelectorAll<HTMLButtonElement>("#view button").forEach((b) => {
    b.onclick = () => setView(b.dataset.view as View);
  });
  $("pg-prev").onclick = () => post({ type: "wao-go", delta: -1 });
  $("pg-next").onclick = () => post({ type: "wao-go", delta: 1 });
  $("zoom-in").onclick = () => setZoom(zoom * 1.15);
  $("zoom-out").onclick = () => setZoom(zoom / 1.15);
  $("zoom-fit").onclick = () => setZoom(1);
  window.addEventListener("message", onMessage);
  renderViewButtons();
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
  document.querySelectorAll<HTMLButtonElement>("#view button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.view === S.view)));
  $("pager").hidden = S.view === "ebook";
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
    const q = mode() === "print" ? `?view=${S.view}&page=${page}&zoom=${zoom}` : "";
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
    if (d.id) emit("select", d.id, d.block);
  }
}

/** Bring the preview to the caret (section and block). */
export function reveal(id: string, block: number, force = false) {
  target = { id, block };
  post({ type: "wao-reveal", id, block, force });
}

/** Page count, trim and KDP gutter check in the status bar. */
export function stats() {
  if (!S.book) return;
  const st = settings();
  const trim = TRIM_SIZES[st.trim];
  if (mode() === "ebook") { $("stats").textContent = "Ebook preview \u00B7 readers can change the type size"; return; }
  const inside = (st.margins ?? trim.margins).inside;
  const min = kdpMinGutter(S.pages);
  const ok = inside >= min;
  $("stats").innerHTML = `${S.pages} pages \u00B7 ${trim.widthIn} \u00D7 ${trim.heightIn} in \u00B7 <span class="${ok ? "ok" : "warn"}" title="Amazon KDP asks for an inside margin of at least ${min} in for a book of ${S.pages} pages">gutter ${inside} in ${ok ? "\u2713 KDP" : `\u2717 KDP needs ${min} in`}</span>`;
  emit("pages");
}
