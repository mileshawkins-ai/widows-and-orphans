/**
 * Widows and Orphans desktop app: main process.
 * Holds the open book (with its images), saves and opens projects, builds the
 * live previews, and exports PDF (with Electron's own Chromium, so users need no
 * separate browser) and EPUB. The window edits the book and sends it back here.
 */
import { app, BrowserWindow, clipboard, ClipboardItem, dialog, ipcMain, nativeImage, shell, Menu, utilityProcess, type UtilityProcess } from "electron";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Asset, Book } from "../src/model/types.js";
import { fixDepths } from "../src/model/outline.js";
import { fieldsFor, titleBlocks } from "../src/model/title-blocks.js";
import { importDocx } from "../src/import/docx.js";
import { buildPreviewParts, buildPrintHtml, setPdfMetadata } from "../src/export/print-html.js";
import { TRIM_LIST, TRIM_SIZES, trimLabel } from "../src/export/trims.js";
import { buildEbookPreviewHtml } from "../src/export/ebook-preview.js";
import { exportEpub } from "../src/export/epub.js";
import { prepareBook } from "../src/render/sections.js";
import { lookThumbs, type SavedLook } from "../src/render/look-thumbs.js";
import { themeForSettings } from "../src/themes/index.js";
import { BUILT_IN_COMPONENTS, FONTS, LIBRARY } from "../src/themes/templates.js";
import type { Theme } from "../src/themes/theme.js";
import type { AssetRef, BookDoc, ExportResult, IconImport, OpenResult, LanguageRequest, PreviewMode, RecentProject, UserLibrary } from "./shared.js";
import { ICON_EXTENSIONS, IconStore } from "./icon-store.js";
import { dropSlices, upgradeLetters } from "../src/themes/block-styles.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "widows-and-orphans-"));
const libraryFile = () => path.join(app.getPath("userData"), "library.json");
const testMode = !!process.env.WAO_TEST_SAVE_DIR;

let book: Book | null = null;
let projectPath = "";
let sourcePath = "";
let dirty = false;
let previewCounter = 0;
let win: BrowserWindow | null = null;
let pendingFile: string | undefined;

// ------------------------------------------------------------------ book <-> window

function assetRef(a: Asset): AssetRef {
  return { id: a.id, mediaType: a.mediaType, fileName: a.fileName, url: `data:${a.mediaType};base64,${Buffer.from(a.data).toString("base64")}` };
}

function toDoc(b: Book): BookDoc {
  return { ...b, assets: Object.fromEntries(Object.values(b.assets).map((a) => [a.id, assetRef(a)])) };
}

function displayName() {
  return path.basename(projectPath || sourcePath || "Untitled");
}

function updateTitle() {
  if (!win) return;
  win.setTitle(book ? `${book.meta.title} \u2022 Widows and Orphans` : "Widows and Orphans");
  win.setDocumentEdited(dirty);
}

/** First time a book is opened in the app: add the generated pages, fix the outline and choose settings. */
function adopt(b: Book): Book {
  const prepared = b.prepared ? b : { ...prepareBook(b), prepared: true };
  const settings = prepared.settings ?? {
    style: "harbour",
    trim: "5.5x8.5",
    chapterStart: "right" as const,
    autoNumber: true,
  };
  if (!TRIM_SIZES[settings.trim]) settings.trim = "5.5x8.5";
  // Title pages are edited as blocks, one for each of the book's details.
  const sections = fixDepths(prepared.sections).map((s) => (fieldsFor(s.kind).length && !s.blocks.length ? { ...s, blocks: titleBlocks(s.kind, prepared.meta) } : s));
  return { ...prepared, sections, settings };
}

async function openDocx(file?: string): Promise<OpenResult | null> {
  if (!file) {
    const res = await dialog.showOpenDialog(win!, {
      title: "Import manuscript",
      filters: [{ name: "Word documents", extensions: ["docx"] }],
      properties: ["openFile"],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    file = res.filePaths[0];
  }
  if (!/\.docx$/i.test(file)) throw new Error("Please choose a Word .docx file. Older .doc files need to be saved as .docx first.");
  if (!(await confirmDiscard())) return null;
  const result = await importDocx(fs.readFileSync(file));
  book = adopt(result.book);
  sourcePath = file;
  projectPath = "";
  dirty = false;
  app.addRecentDocument(file);
  updateTitle();
  return { book: toDoc(book), fileName: displayName(), sourcePath, detected: result.report.detected, warnings: result.report.warnings };
}

// ------------------------------------------------------------------ project files (.wao)

interface ProjectFile {
  format: "widows-and-orphans";
  version: 1;
  savedBy: string;
  book: Omit<Book, "assets"> & { assets: Record<string, Omit<Asset, "data"> & { data: string }> };
}

async function openProject(file?: string): Promise<OpenResult | null> {
  if (!file) {
    const res = await dialog.showOpenDialog(win!, {
      title: "Open book project",
      filters: [{ name: "Widows and Orphans project", extensions: ["wao"] }],
      properties: ["openFile"],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    file = res.filePaths[0];
  }
  if (!(await confirmDiscard())) return null;
  const data = JSON.parse(fs.readFileSync(file, "utf8")) as ProjectFile;
  if (data.format !== "widows-and-orphans") throw new Error("This file is not a Widows and Orphans project.");
  const assets: Record<string, Asset> = {};
  for (const a of Object.values(data.book.assets)) assets[a.id] = { ...a, data: new Uint8Array(Buffer.from(a.data, "base64")) };
  const letters = (data.book.settings?.template as { spec?: { blocks?: { letter?: string } } } | undefined)?.spec?.blocks?.letter;
  for (const x of [...data.book.sections, ...Object.values(data.book.footnotes ?? {})]) { x.blocks = dropSlices(x.blocks); upgradeLetters(x.blocks, letters); }
  book = adopt({ ...data.book, assets });
  projectPath = file;
  sourcePath = "";
  dirty = false;
  app.addRecentDocument(file);
  rememberProject();
  updateTitle();
  return { book: toDoc(book), fileName: displayName(), projectPath, warnings: [] };
}

async function saveProject(saveAs: boolean): Promise<ExportResult> {
  if (!book) throw new Error("No book open.");
  let file = projectPath;
  if (!file || saveAs) {
    const dir = path.dirname(projectPath || sourcePath || path.join(app.getPath("documents"), "x"));
    const picked = await askSavePath({
      title: "Save book project",
      defaultPath: path.join(dir, `${safeName(book.meta.title)}.wao`),
      filters: [{ name: "Widows and Orphans project", extensions: ["wao"] }],
    });
    if (!picked) return { saved: false };
    file = picked;
  }
  const data: ProjectFile = {
    format: "widows-and-orphans",
    version: 1,
    savedBy: `Widows and Orphans ${app.getVersion()}`,
    book: { ...book, assets: Object.fromEntries(Object.values(book.assets).map((a) => [a.id, { ...a, data: Buffer.from(a.data).toString("base64") }])) },
  };
  fs.writeFileSync(file, JSON.stringify(data));
  projectPath = file;
  dirty = false;
  rememberProject();
  updateTitle();
  return { saved: true, path: file };
}

// ------------------------------------------------------------------ recent projects

const recentFile = () => path.join(app.getPath("userData"), "recent.json");

function readRecent(): RecentProject[] {
  try { return (JSON.parse(fs.readFileSync(recentFile(), "utf8")) as RecentProject[]).filter((r) => typeof r.path === "string"); } catch { return []; }
}
function writeRecent(list: RecentProject[]) {
  let others = 0;
  list = list.filter((r) => r.favourite || ++others <= 12);
  try {
    fs.mkdirSync(path.dirname(recentFile()), { recursive: true });
    fs.writeFileSync(recentFile(), JSON.stringify(list));
  } catch (err) { console.error("[recent]", err); } // a list that can't be kept never stops a save
}

/** A small picture of the ebook cover for the opening screen. */
function coverThumb(b: Book): string | undefined {
  const a = b.meta.cover ? b.assets[b.meta.cover] : undefined;
  if (!a) return undefined;
  const img = nativeImage.createFromBuffer(Buffer.from(a.data));
  if (!img.isEmpty()) return `data:image/jpeg;base64,${img.resize({ height: 300, quality: "good" }).toJPEG(82).toString("base64")}`;
  return a.data.length < 400_000 ? assetRef(a).url : undefined; // kinds Electron can't scale (SVG, WebP)
}

/** Put the open project first in the list, after the favourites unless it is one of them. */
function rememberProject() {
  if (!book || !projectPath) return;
  const before = readRecent(), favourite = before.find((r) => r.path === projectPath)?.favourite;
  const entry: RecentProject = { path: projectPath, title: book.meta.title, author: book.meta.author, at: Date.now(), cover: coverThumb(book), ...(favourite ? { favourite } : {}) };
  writeRecent([entry, ...before.filter((r) => r.path !== projectPath)]);
}

/** Before replacing an edited book: Save / Don't save / Cancel. */
async function confirmDiscard(): Promise<boolean> {
  if (!book || !dirty || testMode) return true;
  const r = await dialog.showMessageBox(win!, {
    type: "question",
    buttons: ["Save", "Don't save", "Cancel"],
    defaultId: 0,
    cancelId: 2,
    message: `Save changes to \u201C${book.meta.title}\u201D?`,
    detail: "Your changes will be lost if you don't save them.",
  });
  if (r.response === 2) return false;
  if (r.response === 0) return (await saveProject(false)).saved;
  return true;
}

// ------------------------------------------------------------------ user template library

function readLibrary(): UserLibrary {
  try {
    const lib = JSON.parse(fs.readFileSync(libraryFile(), "utf8")) as UserLibrary;
    return { ...lib, templates: lib.templates ?? [], components: lib.components ?? [], textStyles: lib.textStyles ?? [] };
  } catch {
    return { templates: [], components: [], textStyles: [] };
  }
}

function currentTheme(): Theme {
  return themeForSettings(book?.settings, readLibrary());
}

// ------------------------------------------------------------------ previews and exports

async function preview(mode: PreviewMode): Promise<string> {
  if (!book) throw new Error("No manuscript open.");
  const dir = path.join(workDir, `preview-${++previewCounter}`);
  const theme = currentTheme();
  const file = mode === "ebook"
    ? await buildEbookPreviewHtml(book, theme, dir)
    : await buildPrintHtml(book, { theme, trim: TRIM_SIZES[book.settings!.trim], dir, preview: true, sharedDir: path.join(workDir, "shared") });
  // Clean up older previews (keep the last three in case one is still loading).
  for (const d of fs.readdirSync(workDir)) {
    const n = Number(d.replace("preview-", ""));
    if (d.startsWith("preview-") && n < previewCounter - 2) fs.rmSync(path.join(workDir, d), { recursive: true, force: true });
  }
  return pathToFileURL(file).href;
}

/** Save dialog; automated tests set WAO_TEST_SAVE_DIR to skip it. */
async function askSavePath(opts: Electron.SaveDialogOptions): Promise<string | undefined> {
  const testDir = process.env.WAO_TEST_SAVE_DIR;
  if (testDir) return path.join(testDir, path.basename(opts.defaultPath ?? "out"));
  const res = await dialog.showSaveDialog(win!, opts);
  return res.canceled ? undefined : res.filePath;
}

function safeName(s: string) {
  return s.replace(/[\\/:*?"<>|]+/g, "").trim() || "book";
}

function outputDir() {
  return path.dirname(projectPath || sourcePath || path.join(app.getPath("documents"), "x"));
}

async function exportPdfFile(target?: string): Promise<ExportResult> {
  if (!book) throw new Error("No manuscript open.");
  const theme = currentTheme();
  const trim = TRIM_SIZES[book.settings!.trim];
  const filePath = target ?? await askSavePath({
    title: "Export print PDF",
    defaultPath: path.join(outputDir(), `${safeName(book.meta.title)} (${trim.id} ${safeName(theme.name.replace(/[*]\s?/g, ""))}).pdf`),
    filters: [{ name: "PDF", extensions: ["pdf"] }],
  });
  if (!filePath) return { saved: false };
  const dir = path.join(workDir, `export-${Date.now()}`);
  const htmlPath = await buildPrintHtml(book, { theme, trim, dir });
  const pdfWin = new BrowserWindow({ show: false, webPreferences: { offscreen: true } });
  try {
    await pdfWin.loadFile(htmlPath);
    const started = Date.now();
    while (!(await pdfWin.webContents.executeJavaScript("window.__lbDone === true"))) {
      if (Date.now() - started > 180_000) throw new Error("Page layout took too long.");
      await new Promise((r) => setTimeout(r, 150));
    }
    const pages = await pdfWin.webContents.executeJavaScript("document.querySelectorAll('.pagedjs_page').length");
    const raw = await pdfWin.webContents.printToPDF({ preferCSSPageSize: true, printBackground: true, generateTaggedPDF: true });
    fs.writeFileSync(filePath, await setPdfMetadata(new Uint8Array(raw), prepareBook(book)));
    return { saved: true, path: filePath, detail: `${pages} pages` };
  } finally {
    pdfWin.destroy();
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

async function exportEpubFile(target?: string): Promise<ExportResult> {
  if (!book) throw new Error("No manuscript open.");
  const filePath = target ?? await askSavePath({
    title: "Export ebook (EPUB)",
    defaultPath: path.join(outputDir(), `${safeName(book.meta.title)}.epub`),
    filters: [{ name: "EPUB ebook", extensions: ["epub"] }],
  });
  if (!filePath) return { saved: false };
  const forEpub = book.meta.ebookIsbn ? { ...book, meta: { ...book.meta, identifier: `urn:isbn:${book.meta.ebookIsbn.replace(/[-\s]/g, "")}` } } : book;
  fs.writeFileSync(filePath, await exportEpub(forEpub, { theme: currentTheme() }));
  return { saved: true, path: filePath };
}

/** Export all: choose where once; the PDF and the EPUB are saved side by side. */
async function exportAll(): Promise<ExportResult[]> {
  if (!book) throw new Error("No manuscript open.");
  const base = safeName(book.meta.title);
  const pdfPath = await askSavePath({
    title: "Export print PDF and ebook",
    defaultPath: path.join(outputDir(), `${base}.pdf`),
    buttonLabel: "Export both",
    filters: [{ name: "PDF (the EPUB is saved next to it)", extensions: ["pdf"] }],
  });
  if (!pdfPath) return [{ saved: false }];
  const epubPath = pdfPath.replace(/\.pdf$/i, "") + ".epub";
  return [await exportPdfFile(pdfPath), await exportEpubFile(epubPath)];
}

async function addImage(): Promise<AssetRef | null> {
  if (!book) throw new Error("No book open.");
  let file = process.env.WAO_TEST_IMAGE;
  if (!file) {
    const res = await dialog.showOpenDialog(win!, {
      title: "Choose a picture",
      filters: [{ name: "Pictures", extensions: ["png", "jpg", "jpeg", "gif", "svg", "webp"] }],
      properties: ["openFile"],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    file = res.filePaths[0];
  }
  const ext = path.extname(file).slice(1).toLowerCase();
  const mediaType = ({ jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", svg: "image/svg+xml", webp: "image/webp" } as Record<string, string>)[ext];
  if (!mediaType) throw new Error("Please choose a PNG, JPEG, GIF, SVG or WebP picture.");
  const id = `img-${randomUUID().slice(0, 8)}`;
  const asset: Asset = { id, mediaType, fileName: `${id}.${ext === "jpeg" ? "jpg" : ext}`, data: new Uint8Array(fs.readFileSync(file)) };
  book.assets[id] = asset;
  return assetRef(asset);
}

/** The author's own icons, beside the style library. */
let iconStore: IconStore | null = null;
const icons = () => (iconStore ??= new IconStore(path.join(app.getPath("userData"), "icons")));

async function importIcons(what: "files" | "folder"): Promise<IconImport | null> {
  const test = process.env.WAO_TEST_ICONS;
  if (test) return icons().add(what === "folder" ? [test] : fs.readdirSync(test).map((f) => path.join(test, f)).filter((f) => fs.statSync(f).isFile()));
  const res = await dialog.showOpenDialog(win!, what === "folder"
    ? { title: "Choose a folder of icons", buttonLabel: "Import folder", properties: ["openDirectory"] }
    : { title: "Choose icons", buttonLabel: "Import", filters: [{ name: "Pictures", extensions: ICON_EXTENSIONS }], properties: ["openFile", "multiSelections"] });
  return res.canceled || !res.filePaths.length ? null : icons().add(res.filePaths);
}

// ------------------------------------------------------------------ IPC

function handle<T extends unknown[], R>(channel: string, fn: (...args: T) => Promise<R> | R) {
  ipcMain.handle(channel, async (_e, ...args) => {
    try {
      return { ok: true, value: await fn(...(args as T)) };
    } catch (err) {
      console.error(`[${channel}]`, err);
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
}

/** Spelling and grammar answer from a process of their own (app/language.ts), started when first needed. */
let language: UtilityProcess | null = null;
let asked = 0;
const waiting = new Map<number, { ok: (v: unknown) => void; no: (e: Error) => void }>();
function askLanguage(request: LanguageRequest) {
  if (!language) {
    const p = (language = utilityProcess.fork(path.join(here, "language.mjs"), [], { serviceName: "Spelling" }));
    p.on("message", (m: { id: number; value?: unknown; error?: string }) => {
      const w = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error !== undefined) w?.no(new Error(m.error)); else w?.ok(m.value);
    });
    p.on("exit", () => {
      if (language === p) language = null;
      for (const w of waiting.values()) w.no(new Error("The spelling checker stopped."));
      waiting.clear();
    });
  }
  const id = ++asked;
  return new Promise<unknown>((ok, no) => { waiting.set(id, { ok, no }); language!.postMessage({ id, request }); });
}
handle("language", (r: LanguageRequest) => askLanguage(r));
handle("options", () => ({
  trims: TRIM_LIST.map((t) => ({ ...t, label: trimLabel(t) })),
  library: LIBRARY,
  builtInComponents: BUILT_IN_COMPONENTS,
  fonts: FONTS.map(({ id, family, note }) => ({ id, family, note })),
  version: app.getVersion(),
}));
handle("library-get", () => readLibrary());
handle("library-save", (lib: UserLibrary) => {
  fs.mkdirSync(path.dirname(libraryFile()), { recursive: true });
  fs.writeFileSync(libraryFile(), JSON.stringify(lib, null, 2));
});
handle("open-docx", (file?: string) => openDocx(file));
handle("open-project", (file?: string) => openProject(file));
handle("recent", () => readRecent().filter((r) => fs.existsSync(r.path)));
handle("recent-favourite", (p: string, on: boolean) => writeRecent(readRecent().map(({ favourite: _, ...r }) => ({ ...r, ...((r.path === p ? on : _) ? { favourite: true } : {}) }))));
handle("recent-remove", (p: string) => writeRecent(readRecent().filter((r) => r.path !== p)));
handle("save-project", (saveAs: boolean) => saveProject(saveAs));
const STYLE_FORMAT = 'electron application/osclipboard;format="application/x-widows-orphans-style"';
ipcMain.on("style-clip", async (e, put?: string) => {
  let mark = "";
  try {
    if (put) await clipboard.write([new ClipboardItem({ [STYLE_FORMAT]: new Blob([put]) })]);
    if (await clipboard.has(STYLE_FORMAT)) for (const it of await clipboard.read()) if (it.types.includes(STYLE_FORMAT)) mark = await (await it.getType(STYLE_FORMAT) as Blob).text();
  } catch (err) { console.error("[style-clip]", err); } // e.g. another program is holding the clipboard
  e.returnValue = mark;
});
handle("set-book", (doc: BookDoc) => {
  if (!book) throw new Error("No book open.");
  // Keep the bytes of every image the window still refers to.
  const assets: Record<string, Asset> = {};
  for (const id of Object.keys(doc.assets)) if (book.assets[id]) assets[id] = book.assets[id];
  book = { ...doc, assets };
  updateTitle();
});
handle("set-dirty", (d: boolean) => { dirty = d; updateTitle(); });
handle("add-image", () => addImage());
handle("icons-get", () => icons().all());
handle("icons-import", (what: "files" | "folder") => importIcons(what));
handle("icons-remove", (ids: string[], gone: boolean) => icons().remove(ids, gone));
handle("icons-use", (id: string) => {
  if (!book) throw new Error("No book open.");
  return assetRef((book.assets[id] ??= icons().asset(id)));
});
handle("preview", (mode: PreviewMode) => preview(mode));
handle("preview-parts", () => {
  if (!book) throw new Error("No manuscript open.");
  // One folder for the whole session: each section's document is written once per version.
  return buildPreviewParts(book, { theme: currentTheme(), trim: TRIM_SIZES[book.settings!.trim], dir: path.join(workDir, "parts"), sharedDir: path.join(workDir, "shared") });
});
handle("look-thumbs", (id: string, saved?: SavedLook[]) => {
  if (!book) throw new Error("No manuscript open.");
  return lookThumbs(book, id, currentTheme(), TRIM_SIZES[book.settings!.trim], saved);
});
handle("export-pdf", () => exportPdfFile());
handle("export-epub", () => exportEpubFile());
handle("export-all", () => exportAll());
handle("style-defaults", () => {
  if (!book) throw new Error("No book open.");
  const theme = currentTheme();
  const lh = theme.css("print").match(/body\s*\{[^}]*line-height:\s*([\d.]+)/);
  return { fontSize: theme.bodySize(TRIM_SIZES[book.settings!.trim].widthIn), lineHeight: lh ? Number(lh[1]) : 1.38 };
});
handle("ready", () => { const f = pendingFile; pendingFile = undefined; return f ?? null; });
handle("show-file", (p: string) => shell.showItemInFolder(p));
// Only the cover template tools are opened in the browser.
const EXTERNAL = [/^https:\/\/kdp\.amazon\.com\//, /^https:\/\/(myaccount\.|www\.)?ingramspark\.com\//, /^https:\/\/help\.ingramspark\.com\//];
handle("open-external", (url: string) => { if (!EXTERNAL.some((r) => r.test(url))) throw new Error("That address isn't allowed."); return shell.openExternal(url); });

// ------------------------------------------------------------------ window and menu

function createWindow() {
  win = new BrowserWindow({
    width: 1480,
    height: 920,
    minWidth: 1100,
    minHeight: 680,
    title: "Widows and Orphans",
    backgroundColor: "#f4f1ea",
    icon: path.join(here, "..", "..", "build", "icon.png"),
    webPreferences: {
      preload: path.join(here, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
      spellcheck: false, // Chromium's own checker downloads its lists; ours is in app/language.ts
    },
  });
  win.loadFile(path.join(here, "renderer", "index.html"));
  win.on("close", async (e) => {
    if (!dirty || testMode || !book) return;
    e.preventDefault();
    if (await confirmDiscard()) { dirty = false; win?.destroy(); }
  });
  win.on("closed", () => { win = null; });
}

const send = (cmd: string) => () => win?.webContents.send("menu", cmd);
Menu.setApplicationMenu(Menu.buildFromTemplate([
  ...(process.platform === "darwin" ? [{ role: "appMenu" as const }] : []),
  {
    label: "File",
    submenu: [
      { label: "Import Manuscript (.docx)\u2026", accelerator: "CmdOrCtrl+O", click: send("open") },
      { label: "Open Book Project\u2026", accelerator: "CmdOrCtrl+Shift+O", click: send("open-project") },
      { type: "separator" },
      { label: "Save", accelerator: "CmdOrCtrl+S", click: send("save") },
      { label: "Save As\u2026", accelerator: "CmdOrCtrl+Shift+S", click: send("save-as") },
      { type: "separator" },
      { label: "Export All (PDF and Ebook)\u2026", accelerator: "CmdOrCtrl+Shift+E", click: send("export-all") },
      { label: "Export Print PDF\u2026", accelerator: "CmdOrCtrl+P", click: send("export-pdf") },
      { label: "Export Ebook (EPUB)\u2026", accelerator: "CmdOrCtrl+E", click: send("export-epub") },
      { type: "separator" },
      { role: process.platform === "darwin" ? "close" : "quit" },
    ],
  },
  {
    label: "Edit",
    submenu: [
      { role: "undo" }, { role: "redo" }, { type: "separator" },
      { role: "cut" }, { role: "copy" }, { role: "paste" }, { role: "selectAll" }, { type: "separator" },
      { label: "Find\u2026", accelerator: "CmdOrCtrl+F", click: send("find") },
      { label: "Find and Replace\u2026", accelerator: "CmdOrCtrl+H", click: send("replace") },
      { type: "separator" },
      { label: "Special Character\u2026", click: send("characters") },
    ],
  },
  {
    label: "View",
    submenu: [
      { label: "Single Page", accelerator: "CmdOrCtrl+1", click: send("view-single") },
      { label: "Two-Page Spread", accelerator: "CmdOrCtrl+2", click: send("view-spread") },
      { label: "Ebook", accelerator: "CmdOrCtrl+3", click: send("view-ebook") },
      { type: "separator" },
      { label: "Formatting Marks", accelerator: "CmdOrCtrl+Shift+8", registerAccelerator: false, click: send("formatting") },
      { label: "Zen Mode", accelerator: "F9", click: send("zen") },
      { type: "separator" },
      { role: "reload" },
      { role: "toggleDevTools" },
      { type: "separator" },
      { role: "togglefullscreen" },
    ],
  },
]));

app.whenReady().then(() => {
  createWindow();
  // Opening a file with the app (e.g. "Open with" on Windows) passes it as an argument.
  // The window asks for it once it is ready (see "ready" below).
  pendingFile = process.argv.slice(1).find((a) => /\.(docx|wao)$/i.test(a) && fs.existsSync(a));
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("window-all-closed", () => {
  fs.rmSync(workDir, { recursive: true, force: true });
  if (process.platform !== "darwin") app.quit();
});
