/**
 * Widows and Orphans: the window. Three panels, as authors expect from a book
 * formatter: a sidebar (Book, Contents, Styles), the manuscript editor with its
 * formatting toolbar, and a live preview of the printed book or the ebook.
 * Talks to the main process through window.wao (see preload).
 */
import { asterisk, asteriskOutline } from "../../src/util/asterisk.js";
import type { OpenResult } from "../shared.js";
import { $, S, emit, esc, h, on, onSynced, showSaved, status, toast, unwrap, wao, type View } from "./state.js";
import { initEditor, openSection, flushEditor, onCaretMove, caretBlock, isContinuous, setContinuous, characterPicker, toggleFormatting } from "./editor.js";
import { initNavigator } from "./navigator.js";
import { initBookTab, onBookTabCommand, renderBookTab } from "./book-tab.js";
import { ICONS } from "./icons.js";
import { initSelectMenus, popupMenu } from "./style-menu.js";
import { initStylesTab } from "./styles-tab.js";
import { initPreview, refresh, reveal, setView } from "./preview.js";
import { initPageTurn } from "./page-turn.js";
import { initFind, openFind } from "./find.js";
import { initCover } from "./cover.js";
import { initTocEditor } from "./toc-editor.js";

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
    emit("tab", id);
  };
  tabs.forEach((t) => { t.onclick = () => show(t.dataset.tab!); });
  show(localStorage.getItem("tab") ?? "contents-tab");
}

/** The editor's view buttons stand centred over the editor panel, clear of the name and the actions beside them. */
function centreViewGroup() {
  const bar = document.querySelector<HTMLElement>(".topbar")!, group = $("view-group");
  const pane = document.querySelector<HTMLElement>(".editor-pane")!;
  const brand = bar.querySelector<HTMLElement>(".brand")!, actions = bar.querySelector<HTMLElement>(".actions")!;
  const place = () => {
    const r = pane.getBoundingClientRect(), w = group.offsetWidth, gap = 14;
    const min = brand.getBoundingClientRect().right + gap, max = actions.getBoundingClientRect().left - gap - w;
    const x = Math.max(min, Math.min(max, r.left + (r.width - w) / 2));
    bar.style.setProperty("--view-x", `${Math.round(x - bar.getBoundingClientRect().left)}px`);
  };
  const ro = new ResizeObserver(place);
  for (const el of [pane, bar, group, brand, actions]) ro.observe(el);
}

function initSplitters() {
  centreViewGroup();
  const root = document.documentElement;
  const saved = (k: string, d: number) => Number(localStorage.getItem(k)) || d;
  root.style.setProperty("--sidebar-w", `${saved("sidebar-w", 320)}px`);
  // Until it is dragged, the preview keeps its share of the window, whatever size that becomes.
  const share = () => root.style.setProperty("--preview-w", `${saved("preview-w", Math.round(window.innerWidth * 0.36))}px`);
  share();
  window.addEventListener("resize", share);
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
  showSaved();
  S.pages = 0;
  S.current = ""; // what is open in the editor belongs to the book before, whatever the new one calls its sections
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

/** The opening screen's list of projects, favourites first, each with its ebook cover when it has one. */
async function showRecent() {
  const all = unwrap(await wao.recent()), list = [...all.filter((r) => r.favourite), ...all.filter((r) => !r.favourite)];
  $("recent").hidden = !list.length;
  $("recent-list").replaceChildren(...list.slice(0, Math.max(6, list.filter((r) => r.favourite).length)).map((r) => {
    const file = r.path.split(/[\\/]/).pop()!;
    const cover = h("span", { class: `recent-cover${r.cover ? "" : " plain"}`, "aria-hidden": "true" }, r.cover ? h("img", { src: r.cover, alt: "" }) : h("span", {}, r.title));
    const mark = async () => {
      unwrap(await wao.favouriteRecent(r.path, !r.favourite));
      await showRecent();
      [...document.querySelectorAll<HTMLElement>(".recent-item")].find((x) => x.dataset.path === r.path)?.querySelector<HTMLElement>(".recent-fav")?.focus({ preventScroll: true });
    };
    return h("div", { class: "recent-item", "data-path": r.path },
      h("button", { type: "button", class: "recent-open", title: r.path, onclick: () => open("project", r.path) }, cover, h("span", { class: "recent-title" }, r.title || file), h("span", { class: "recent-by" }, ago(r.at))),
      h("button", { type: "button", class: "recent-fav", title: r.favourite ? "Favourite: kept at the top. Click to undo." : "Make a favourite and keep it at the top", "aria-label": `Favourite: ${r.title || file}`, "aria-pressed": String(!!r.favourite), html: r.favourite ? asterisk(15) : asteriskOutline(17), onclick: mark }),
      h("button", { type: "button", class: "recent-x", title: "Take off this list (the file stays where it is)", "aria-label": `Take ${r.title} off this list`, onclick: async () => { await wao.removeRecent(r.path); showRecent(); } }, "\u00D7"));
  }));
}
function ago(at: number) {
  const days = Math.floor((new Date().setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86_400_000);
  return days <= 0 ? "Today" : days === 1 ? "Yesterday" : days < 7 ? `${days} days ago` : new Date(at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

async function save(saveAs: boolean) {
  if (!S.book) return;
  flushEditor();
  await wao.setBook(S.book);
  try {
    const r = unwrap(await wao.saveProject(saveAs));
    if (r.saved && r.path) {
      S.dirty = false;
      showSaved();
      S.projectPath = r.path;
      status(`Saved ${r.path.split(/[\\/]/).pop()}.`);
      renderBookTab(); // refresh the File box
    }
  } catch (e) {
    toast(`<strong>Couldn't save</strong><br/>${esc((e as Error).message)}`);
  }
}

async function doExport(kind: "pdf" | "epub" | "all") {
  if (!S.book) return;
  flushEditor();
  await wao.setBook(S.book);
  $("preview-busy").hidden = false;
  $("busy-text").textContent = kind === "pdf" ? "Making print PDF\u2026" : kind === "epub" ? "Making EPUB\u2026" : "Making print PDF and EPUB\u2026";
  try {
    const results = kind === "all" ? unwrap(await wao.exportAll()) : [unwrap(kind === "pdf" ? await wao.exportPdf() : await wao.exportEpub())];
    const saved = results.filter((r) => r.saved && r.path);
    if (saved.length) {
      const p = saved[0].path!;
      toast(`<strong>Saved</strong> ${saved.map((r) => `${esc(r.path!.split(/[\\/]/).pop()!)}${r.detail ? ` (${esc(r.detail)})` : ""}`).join(" and ")} <button class="link" id="reveal">Show in folder</button>`, 9000);
      $("reveal").onclick = () => wao.showFile(p);
    }
  } catch (e) {
    toast(`<strong>Export failed</strong><br/>${esc((e as Error).message)}`);
  } finally {
    $("preview-busy").hidden = true;
    $("busy-text").textContent = "Updating preview\u2026";
  }
}

/** The small menu under Export's arrow. */
function exportMenu() {
  const btn = $("export-menu");
  const r = btn.getBoundingClientRect();
  popupMenu(() => [
    { label: "Export all", lead: ICONS.spread, note: "Ctrl+Shift+E", tip: "Print PDF and ebook, saved side by side", run: () => doExport("all") },
    { label: "Export print PDF", lead: ICONS.book, note: "Ctrl+P", tip: "Print-ready PDF at the chosen trim size", run: () => doExport("pdf") },
    { label: "Export ebook", lead: ICONS.phone, note: "Ctrl+E", tip: "EPUB 3 for Kindle, Apple Books, Kobo\u2026", run: () => doExport("epub") },
  ], { x: r.right - 240, y: r.bottom + 6 }, () => btn.setAttribute("aria-expanded", "false"));
  btn.setAttribute("aria-expanded", "true");
}

function command(cmd: string) {
  if (cmd === "open") open("docx");
  else if (cmd === "open-project") open("project");
  else if (cmd === "save") save(false);
  else if (cmd === "save-as") save(true);
  else if (cmd === "export-pdf") doExport("pdf");
  else if (cmd === "export-epub") doExport("epub");
  else if (cmd === "export-all") doExport("all");
  else if (cmd.startsWith("view-")) setView(cmd.slice(5) as View);
  else if (cmd === "find") openFind(false);
  else if (cmd === "replace") openFind(true);
  else if (cmd === "zen") toggleZen();
  else if (cmd === "characters") characterPicker();
  else if (cmd === "formatting") toggleFormatting();
}

// ------------------------------------------------------------------ wiring

async function init() {
  S.options = unwrap(await wao.options());
  S.library = unwrap(await wao.getLibrary());
  initTabs();
  initSplitters();
  initPageTurn();
  initEditor();
  initNavigator();
  initTocEditor();
  initBookTab();
  initStylesTab();
  initPreview();
  initFind();
  initCover();
  $("zen").onclick = () => toggleZen();
  // Editor view: blocks, slices and lines shown or not; one chapter or the whole book.
  const marks = (on: boolean) => { document.body.classList.toggle("show-marks", on); $("view-marks").setAttribute("aria-pressed", String(on)); $("view-marks").title = on ? "Hide blocks and lines" : "Show blocks and lines"; localStorage.setItem("wao-marks", on ? "1" : "0"); };
  marks(localStorage.getItem("wao-marks") === "1");
  if (localStorage.getItem("wao-chars") === "1") toggleFormatting();
  $("view-marks").onclick = () => marks(!document.body.classList.contains("show-marks"));
  const mode = (cont: boolean) => { $("view-chapter").setAttribute("aria-checked", String(!cont)); $("view-continuous").setAttribute("aria-checked", String(cont)); };
  mode(isContinuous());
  $("view-chapter").onclick = () => { mode(false); setContinuous(false); };
  $("view-continuous").onclick = () => { mode(true); setContinuous(true); };

  // The preview follows the section and caret; edits refresh it after a pause.
  on("select", (id, block) => { if (S.book) reveal(id, block ?? -1, true); });
  onCaretMove((block) => { if (S.book) reveal(S.current, block); });
  // Ctrl+click in the manuscript: show that spot in the preview, and flash it there.
  $("editor").addEventListener("click", (e) => { if ((e.ctrlKey || e.metaKey) && S.book && S.current) setTimeout(() => reveal(S.current!, caretBlock(), true, true), 30); });
  onSynced(() => refresh());

  $("open-big").onclick = () => open("docx");
  $("open-project-big").onclick = () => open("project");
  $("save").onclick = () => save(false);
  $("export-all").onclick = () => doExport("all");
  $("export-menu").onclick = () => exportMenu();
  onBookTabCommand(command);
  wao.onMenu(command);
  wao.onOpenPath((p) => open(/\.wao$/i.test(p) ? "project" : "docx", p));
  showRecent();
  const first = unwrap(await wao.ready());
  if (first) open(/\.wao$/i.test(first) ? "project" : "docx", first);

  initSelectMenus();
  // Close popovers when clicking elsewhere or pressing Escape.
  document.addEventListener("pointerdown", (e) => {
    const pop = $("popover");
    if (!pop.hidden && !pop.contains(e.target as Node) && !(e.target as HTMLElement).closest(".gear, .icon-btn, #toolbar, .smenu")) pop.hidden = true;
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { $("popover").hidden = true; if (document.body.classList.contains("zen") && $("find-bar").hidden) toggleZen(false); }
    if (e.key === "F9") { e.preventDefault(); toggleZen(); }
  });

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

/** Zen mode: only the manuscript; sidebar, preview and status bar step away (F9 or Esc to leave). */
function toggleZen(on = !document.body.classList.contains("zen")) {
  if (!S.book) return;
  document.body.classList.toggle("zen", on);
  $("zen").setAttribute("aria-pressed", String(on));
  $("zen").title = on ? "Leave Zen mode (F9 or Esc)" : "Zen mode: hide everything but the manuscript (F9)";
}
