/** Widows and Orphans: the window's UI. Talks to the main process through window.wao (see preload). */
import type { AppOptions, BookSummary, PreviewRequest, Result, WaoApi } from "../shared.js";

declare global {
  interface Window { wao: WaoApi }
}

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const wao = window.wao;

const state = {
  book: null as BookSummary | null,
  options: null as AppOptions | null,
  style: localStorage.getItem("style") || "harbour",
  trim: localStorage.getItem("trim") || "5.5x8.5",
  mode: "print" as PreviewRequest["mode"],
  zoom: 1,
  /** Until the user zooms by hand, fit a whole spread (or phone screen) to the window. */
  autoZoom: true,
  previewToken: 0,
  selected: null as string | null,
};

// ------------------------------------------------------------------ helpers

function unwrap<T>(r: Result<T>): T {
  if (!r.ok) throw new Error(r.error);
  return r.value;
}

function status(text: string) {
  $("status").textContent = text;
}

let toastTimer = 0;
function toast(html: string, ms = 6000) {
  const t = $("toast");
  t.innerHTML = html;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => { t.hidden = true; }, ms);
}

function busy(on: boolean, text = "Setting pages\u2026") {
  $("busy").hidden = !on;
  $("busy-text").textContent = text;
}

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
}

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

// ------------------------------------------------------------------ rendering the UI

function renderStyles() {
  const box = $("styles");
  box.innerHTML = "";
  for (const s of state.options?.styles ?? []) {
    const b = document.createElement("button");
    b.className = "style-card" + (s.id === state.style ? " selected" : "");
    b.setAttribute("aria-pressed", String(s.id === state.style));
    b.innerHTML = `<span class="style-swatch style-${esc(s.id)}" aria-hidden="true">Aa</span><span><strong>${esc(s.name)}</strong><small>${esc(s.description)}</small></span>`;
    b.onclick = () => { state.style = s.id; localStorage.setItem("style", s.id); renderStyles(); refreshPreview(); };
    box.appendChild(b);
  }
}

function renderBook() {
  const b = state.book;
  const loaded = !!b;
  $("sidebar").hidden = !loaded;
  $("controls").hidden = !loaded;
  $("welcome").hidden = loaded;
  $("preview").hidden = !loaded;
  ($("export-pdf") as HTMLButtonElement).disabled = !loaded;
  ($("export-epub") as HTMLButtonElement).disabled = !loaded;
  if (!b) return;

  ($("meta-title") as HTMLInputElement).value = b.meta.title;
  ($("meta-subtitle") as HTMLInputElement).value = b.meta.subtitle;
  ($("meta-author") as HTMLInputElement).value = b.meta.author;

  const list = $("sections");
  list.innerHTML = "";
  const kindName: Record<string, string> = {
    "half-title": "Half title", "full-page-image": "Full-page image", testimonials: "Testimonials", volume: "Volume", uncategorized: "Untitled section",
    "title-page": "Title page", copyright: "Copyright", dedication: "Dedication", epigraph: "Epigraph", toc: "Contents",
    acknowledgements: "Acknowledgements", "about-author": "About the author", "also-by": "Also by", part: "Part", chapter: "Chapter",
  };
  for (const s of b.sections) {
    const li = document.createElement("li");
    li.className = `sec sec-${s.matter} sec-${s.kind}`;
    const name = s.kind === "chapter"
      ? (s.title || `Chapter ${s.label}`)
      : s.kind === "part" || s.kind === "volume" ? `${s.kind === "part" ? "Part" : "Volume"} ${s.label}${s.title ? ": " + s.title : ""}`
      : s.title || kindName[s.kind] || s.kind;
    const typeName = state.options?.sectionKinds.find((k) => k.kind === s.kind)?.name ?? s.kind;
    const tag = s.kind === "chapter" && s.label ? s.label : s.kind === "chapter" ? "" : typeName.toLowerCase();
    li.innerHTML = `<button><span class="sec-name">${esc(name)}</span>${tag ? `<span class="sec-tag">${esc(tag)}</span>` : ""}</button>`;
    if (s.id === state.selected) li.classList.add("active");
    li.querySelector("button")!.onclick = () => {
      $<HTMLIFrameElement>("preview").contentWindow?.postMessage({ type: "wao-scroll", id: s.id }, "*");
      state.selected = s.id;
      list.querySelectorAll(".active").forEach((x) => x.classList.remove("active"));
      li.classList.add("active");
      renderSectionSettings();
    };
    list.appendChild(li);
  }

  renderSectionSettings();
  const d = b.detected;
  const bits = [plural(d.chapters, "chapter")];
  if (d.parts) bits.push(plural(d.parts, "part"));
  if (d.sceneBreaks) bits.push(plural(d.sceneBreaks, "scene break"));
  if (d.footnotes) bits.push(plural(d.footnotes, "footnote"));
  if (d.images) bits.push(plural(d.images, "picture"));
  if (d.tables) bits.push(plural(d.tables, "table"));
  status(`${b.fileName}: found ${bits.join(", ")}.`);
  if (b.warnings.length) toast(`<strong>Check your manuscript</strong><br/>${b.warnings.map(esc).join("<br/>")}`, 10000);
}

function renderSectionSettings() {
  const sec = state.book?.sections.find((s) => s.id === state.selected);
  $("section-settings").hidden = !sec;
  if (!sec) return;
  const kind = $("sec-kind") as HTMLSelectElement;
  kind.innerHTML = (state.options?.sectionKinds ?? []).map((k) => `<option value="${k.kind}">${esc(k.name)}</option>`).join("");
  kind.value = sec.kind;
  const start = $("sec-start") as HTMLSelectElement;
  start.value = sec.start;
  start.disabled = !!sec.image?.spread;
  $("sec-image").hidden = sec.kind !== "full-page-image";
  $("sec-pic-name").textContent = sec.image?.hasPicture ? "Picture chosen" : "No picture yet";
  ($("sec-bleed") as HTMLInputElement).checked = !!sec.image?.bleed;
  ($("sec-spread") as HTMLInputElement).checked = !!sec.image?.spread;
  $("sec-remove").hidden = !sec.removable;
}

async function sectionAction(fn: () => Promise<Result<BookSummary | null>>) {
  try {
    const b = unwrap(await fn());
    if (b) { state.book = { ...b, warnings: [] }; renderBook(); refreshPreview(); }
  } catch (e) {
    toast(`<strong>Couldn't change that section</strong><br/>${esc((e as Error).message)}`);
  }
}

function renderModes() {
  document.querySelectorAll<HTMLButtonElement>("#mode button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.mode === state.mode)));
  ($("trim") as HTMLSelectElement).disabled = state.mode === "ebook";
}

// ------------------------------------------------------------------ actions

async function openManuscript(path?: string) {
  try {
    busy(true, "Reading manuscript\u2026");
    const b = unwrap(await wao.openDocx(path));
    if (!b) return;
    state.book = b;
    renderBook();
    await refreshPreview();
  } catch (e) {
    toast(`<strong>Could not open that file</strong><br/>${esc((e as Error).message)}`);
  } finally {
    busy(false);
  }
}

async function refreshPreview() {
  if (!state.book) return;
  const token = ++state.previewToken;
  busy(true, state.mode === "print" ? "Setting pages\u2026" : "Flowing ebook\u2026");
  try {
    const url = unwrap(await wao.preview({ style: state.style, trim: state.trim, mode: state.mode }));
    if (token !== state.previewToken) return;
    $<HTMLIFrameElement>("preview").src = url;
  } catch (e) {
    busy(false);
    toast(`<strong>Preview failed</strong><br/>${esc((e as Error).message)}`);
  }
}

window.addEventListener("message", (e) => {
  const frame = $<HTMLIFrameElement>("preview");
  if (e.source !== frame.contentWindow || !e.data || e.data.type !== "wao-layout-done") return;
  busy(false);
  if (state.autoZoom) {
    const stageW = $("stage").clientWidth - 56;
    const contentW = state.mode === "print" ? 2 * Number(state.trim.split("x")[0]) * 96 : 420;
    setZoom(Math.min(1.2, stageW / contentW), false);
  } else {
    frame.contentWindow?.postMessage({ type: "wao-zoom", zoom: state.zoom }, "*");
  }
  $("stats").textContent = state.mode === "print"
    ? `${e.data.pages} pages \u00B7 ${state.trim.replace("x", " \u00D7 ")} in`
    : "Ebook preview \u00B7 readers can change the font size";
});

async function doExport(kind: "pdf" | "epub") {
  if (!state.book) return;
  busy(true, kind === "pdf" ? "Making print PDF\u2026" : "Making EPUB\u2026");
  try {
    const req = { style: state.style, trim: state.trim, mode: state.mode };
    const r = unwrap(kind === "pdf" ? await wao.exportPdf(req) : await wao.exportEpub(req));
    if (r.saved && r.path) {
      const p = r.path;
      toast(`<strong>Saved</strong> ${esc(p.split(/[\\/]/).pop()!)}${r.detail ? ` (${esc(r.detail)})` : ""} <button class="link" id="reveal">Show in folder</button>`, 9000);
      $("reveal").onclick = () => wao.showFile(p);
    }
  } catch (e) {
    toast(`<strong>Export failed</strong><br/>${esc((e as Error).message)}`);
  } finally {
    busy(false);
  }
}

let metaTimer = 0;
function onMetaInput() {
  clearTimeout(metaTimer);
  metaTimer = window.setTimeout(async () => {
    const meta = {
      title: ($("meta-title") as HTMLInputElement).value,
      subtitle: ($("meta-subtitle") as HTMLInputElement).value,
      author: ($("meta-author") as HTMLInputElement).value,
    };
    const b = unwrap(await wao.updateMeta(meta));
    if (b) state.book = { ...b, warnings: [] };
    refreshPreview();
  }, 700);
}

function setZoom(z: number, manual = true) {
  if (manual) state.autoZoom = false;
  state.zoom = Math.min(2, Math.max(0.4, manual ? Math.round(z * 10) / 10 : Math.floor(z * 100) / 100));
  $("zoom-label").textContent = `${Math.round(state.zoom * 100)}%`;
  $<HTMLIFrameElement>("preview").contentWindow?.postMessage({ type: "wao-zoom", zoom: state.zoom }, "*");
}

// ------------------------------------------------------------------ wiring

async function init() {
  state.options = unwrap(await wao.options());
  if (!state.options.styles.some((s) => s.id === state.style)) state.style = state.options.styles[0].id;
  if (!state.options.trims.includes(state.trim)) state.trim = state.options.trims[0];

  const trim = $("trim") as HTMLSelectElement;
  trim.innerHTML = state.options.trims.map((t) => `<option value="${t}">${t.replace("x", " \u00D7 ")} in</option>`).join("");
  trim.value = state.trim;
  trim.onchange = () => { state.trim = trim.value; localStorage.setItem("trim", trim.value); refreshPreview(); };

  document.querySelectorAll<HTMLButtonElement>("#mode button").forEach((b) => {
    b.onclick = () => { state.mode = b.dataset.mode as PreviewRequest["mode"]; renderModes(); refreshPreview(); };
  });
  $("open").onclick = () => openManuscript();
  $("open-big").onclick = () => openManuscript();
  $("export-pdf").onclick = () => doExport("pdf");
  $("export-epub").onclick = () => doExport("epub");
  $("zoom-in").onclick = () => setZoom(state.zoom + 0.1);
  $("zoom-out").onclick = () => setZoom(state.zoom - 0.1);
  for (const id of ["meta-title", "meta-subtitle", "meta-author"]) $(id).addEventListener("input", onMetaInput);

  const sel = () => state.selected!;
  $("sec-kind").onchange = () => sectionAction(() => wao.updateSection(sel(), { kind: ($("sec-kind") as HTMLSelectElement).value }));
  $("sec-start").onchange = () => sectionAction(() => wao.updateSection(sel(), { start: ($("sec-start") as HTMLSelectElement).value as "right" }));
  $("sec-bleed").onchange = () => sectionAction(() => wao.updateSection(sel(), { bleed: ($("sec-bleed") as HTMLInputElement).checked }));
  $("sec-spread").onchange = () => sectionAction(() => wao.updateSection(sel(), { spread: ($("sec-spread") as HTMLInputElement).checked }));
  $("sec-pick").onclick = () => sectionAction(() => wao.setSectionImage(sel()));
  $("sec-remove").onclick = () => { const id = sel(); state.selected = null; sectionAction(() => wao.removeSection(id)); };
  $("add-half-title").onclick = () => sectionAction(() => wao.addSection(null, "half-title"));
  $("add-image").onclick = () => sectionAction(() => wao.addSection(state.selected, "full-page-image"));

  // Drag and drop anywhere in the window.
  const stage = document.body;
  stage.addEventListener("dragover", (e) => { e.preventDefault(); document.body.classList.add("dragging"); });
  stage.addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("dragging"); });
  stage.addEventListener("drop", (e) => {
    e.preventDefault();
    document.body.classList.remove("dragging");
    const f = e.dataTransfer?.files[0];
    if (f) openManuscript(wao.pathForFile(f));
  });

  wao.onMenu((cmd) => {
    if (cmd === "open") openManuscript();
    if (cmd === "export-pdf") doExport("pdf");
    if (cmd === "export-epub") doExport("epub");
  });
  wao.onOpenPath((p) => openManuscript(p));

  renderStyles();
  renderModes();
  renderBook();
}

init();
