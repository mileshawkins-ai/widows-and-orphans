/**
 * Widows and Orphans: the window. Three panels, as authors expect from a book
 * formatter: a sidebar (Book, Contents, Styles), the manuscript editor with its
 * formatting toolbar, and a live preview of the printed book or the ebook.
 * Talks to the main process through window.wao (see preload).
 */
import type { OpenResult } from "../shared.js";
import { $, S, emit, esc, on, onSynced, status, toast, unwrap, wao, type View } from "./state.js";
import { initEditor, openSection, flushEditor, onCaretMove } from "./editor.js";
import { initNavigator } from "./navigator.js";
import { initBookTab, onBookTabCommand, renderBookTab } from "./book-tab.js";
import { initStylesTab } from "./styles-tab.js";
import { initPreview, refresh, reveal, setView } from "./preview.js";

function plural(n: number, word: string) {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

// ------------------------------------------------------------------ tabs and splitters

function initTabs() {
  const tabs = document.querySelectorAll<HTMLButtonElement>("#tabs button");
  const show = (id: string) => {
    tabs.forEach((t) => t.setAttribute("aria-selected", String(t.dataset.tab === id)));
    document.querySelectorAll<HTMLElement>(".tab-panel").forEach((p) => { p.hidden = p.id !== id; });
    localStorage.setItem("tab", id);
  };
  tabs.forEach((t) => { t.onclick = () => show(t.dataset.tab!); });
  show(localStorage.getItem("tab") ?? "contents-tab");
}

function initSplitters() {
  const root = document.documentElement;
  const saved = (k: string, d: number) => Number(localStorage.getItem(k)) || d;
  root.style.setProperty("--sidebar-w", `${saved("sidebar-w", 320)}px`);
  root.style.setProperty("--preview-w", `${saved("preview-w", Math.round(window.innerWidth * 0.36))}px`);
  const drag = (id: string, prop: string, sign: 1 | -1, min: number, max: () => number) => {
    const el = $(id);
    el.addEventListener("pointerdown", (e) => {
      el.setPointerCapture(e.pointerId);
      const start = e.clientX;
      const w0 = parseFloat(getComputedStyle(root).getPropertyValue(prop));
      document.body.classList.add("resizing");
      const move = (ev: PointerEvent) => {
        const w = Math.min(max(), Math.max(min, w0 + sign * (ev.clientX - start)));
        root.style.setProperty(prop, `${w}px`);
      };
      const up = () => {
        el.removeEventListener("pointermove", move);
        el.removeEventListener("pointerup", up);
        document.body.classList.remove("resizing");
        localStorage.setItem(prop.slice(2), String(parseFloat(getComputedStyle(root).getPropertyValue(prop))));
      };
      el.addEventListener("pointermove", move);
      el.addEventListener("pointerup", up);
    });
  };
  drag("split-left", "--sidebar-w", 1, 250, () => 520);
  drag("split-right", "--preview-w", -1, 280, () => window.innerWidth - 700);
}

// ------------------------------------------------------------------ open, save, export

function loaded(r: OpenResult) {
  S.book = r.book;
  S.fileName = r.fileName;
  S.projectPath = r.projectPath ?? "";
  S.dirty = false;
  S.pages = 0;
  document.body.classList.add("has-book");
  $("welcome").hidden = true;
  emit("book-opened");
  const first = r.book.sections.find((s) => s.kind === "chapter") ?? r.book.sections[0];
  emit("select", first.id);
  refresh();
  if (r.detected) {
    const d = r.detected;
    const bits = [plural(d.chapters, "chapter")];
    if (d.parts) bits.push(plural(d.parts, "part"));
    if (d.sceneBreaks) bits.push(plural(d.sceneBreaks, "scene break"));
    if (d.footnotes) bits.push(plural(d.footnotes, "footnote"));
    if (d.images) bits.push(plural(d.images, "picture"));
    if (d.tables) bits.push(plural(d.tables, "table"));
    status(`${r.fileName}: found ${bits.join(", ")}.`);
  } else status(`Opened ${r.fileName}.`);
  if (r.warnings.length) toast(`<strong>Check your manuscript</strong><br/>${r.warnings.map(esc).join("<br/>")}`, 10000);
}

async function open(kind: "docx" | "project", path?: string) {
  flushEditor();
  try {
    $("preview-busy").hidden = false;
    const r = unwrap(kind === "docx" ? await wao.openDocx(path) : await wao.openProject(path));
    if (r) loaded(r);
  } catch (e) {
    toast(`<strong>Could not open that file</strong><br/>${esc((e as Error).message)}`);
  } finally {
    if (!S.book) $("preview-busy").hidden = true;
  }
}

async function save(saveAs: boolean) {
  if (!S.book) return;
  flushEditor();
  await wao.setBook(S.book);
  try {
    const r = unwrap(await wao.saveProject(saveAs));
    if (r.saved && r.path) {
      S.dirty = false;
      S.projectPath = r.path;
      status(`Saved ${r.path.split(/[\\/]/).pop()}.`);
      renderBookTab(); // refresh the File box
    }
  } catch (e) {
    toast(`<strong>Couldn't save</strong><br/>${esc((e as Error).message)}`);
  }
}

async function doExport(kind: "pdf" | "epub") {
  if (!S.book) return;
  flushEditor();
  await wao.setBook(S.book);
  $("preview-busy").hidden = false;
  $("busy-text").textContent = kind === "pdf" ? "Making print PDF\u2026" : "Making EPUB\u2026";
  try {
    const r = unwrap(kind === "pdf" ? await wao.exportPdf() : await wao.exportEpub());
    if (r.saved && r.path) {
      const p = r.path;
      toast(`<strong>Saved</strong> ${esc(p.split(/[\\/]/).pop()!)}${r.detail ? ` (${esc(r.detail)})` : ""} <button class="link" id="reveal">Show in folder</button>`, 9000);
      $("reveal").onclick = () => wao.showFile(p);
    }
  } catch (e) {
    toast(`<strong>Export failed</strong><br/>${esc((e as Error).message)}`);
  } finally {
    $("preview-busy").hidden = true;
    $("busy-text").textContent = "Updating preview\u2026";
  }
}

function command(cmd: string) {
  if (cmd === "open") open("docx");
  else if (cmd === "open-project") open("project");
  else if (cmd === "save") save(false);
  else if (cmd === "save-as") save(true);
  else if (cmd === "export-pdf") doExport("pdf");
  else if (cmd === "export-epub") doExport("epub");
  else if (cmd.startsWith("view-")) setView(cmd.slice(5) as View);
}

// ------------------------------------------------------------------ wiring

async function init() {
  S.options = unwrap(await wao.options());
  S.library = unwrap(await wao.getLibrary());
  initTabs();
  initSplitters();
  initEditor();
  initNavigator();
  initBookTab();
  initStylesTab();
  initPreview();

  // The preview follows the section and caret; edits refresh it after a pause.
  on("select", (id, block) => { if (S.book) reveal(id, block ?? -1, true); });
  onCaretMove((block) => { if (S.book) reveal(S.current, block); });
  onSynced(() => refresh());

  $("open").onclick = () => open("docx");
  $("open-big").onclick = () => open("docx");
  $("open-project-big").onclick = () => open("project");
  $("save").onclick = () => save(false);
  $("export-pdf").onclick = () => doExport("pdf");
  $("export-epub").onclick = () => doExport("epub");
  onBookTabCommand(command);
  wao.onMenu(command);
  wao.onOpenPath((p) => open(/\.wao$/i.test(p) ? "project" : "docx", p));
  const first = unwrap(await wao.ready());
  if (first) open(/\.wao$/i.test(first) ? "project" : "docx", first);

  // Close popovers when clicking elsewhere or pressing Escape.
  document.addEventListener("pointerdown", (e) => {
    const pop = $("popover");
    if (!pop.hidden && !pop.contains(e.target as Node) && !(e.target as HTMLElement).closest(".gear, .icon-btn, #toolbar")) pop.hidden = true;
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("popover").hidden = true; });

  // Drag and drop a manuscript or project anywhere in the window.
  document.body.addEventListener("dragover", (e) => { if (e.dataTransfer?.types.includes("Files")) { e.preventDefault(); document.body.classList.add("dragging"); } });
  document.body.addEventListener("dragleave", (e) => { if (!e.relatedTarget) document.body.classList.remove("dragging"); });
  document.body.addEventListener("drop", (e) => {
    const f = e.dataTransfer?.files[0];
    if (!f) return;
    e.preventDefault();
    document.body.classList.remove("dragging");
    const p = wao.pathForFile(f);
    open(/\.wao$/i.test(p) ? "project" : "docx", p);
  });
}

init();
