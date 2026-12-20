/**
 * Widows and Orphans desktop app: main process.
 * Holds the open book, builds previews, and exports PDF (with Electron's own
 * Chromium, so users need no separate browser) and EPUB.
 */
import { app, BrowserWindow, dialog, ipcMain, shell, Menu } from "electron";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import type { Book } from "../src/model/types.js";
import { importDocx, type ImportReport } from "../src/import/docx.js";
import { buildPrintHtml, setPdfMetadata, TRIM_SIZES } from "../src/export/print-html.js";
import { buildEbookPreviewHtml } from "../src/export/ebook-preview.js";
import { exportEpub } from "../src/export/epub.js";
import { effectiveStart, prepareBook } from "../src/render/sections.js";
import { addSection, removeSection, setSectionImage, updateSection, type SectionPatch } from "../src/model/edit.js";
import { SECTION_KINDS, type SectionKind } from "../src/model/types.js";
import { getTheme, themes } from "../src/themes/index.js";
import type { BookSummary, ExportResult, PreviewRequest } from "./shared.js";

const here = path.dirname(fileURLToPath(import.meta.url));
const workDir = fs.mkdtempSync(path.join(os.tmpdir(), "widows-and-orphans-"));
let book: Book | null = null;
let bookPath = "";
let report: ImportReport | null = null;
let previewCounter = 0;
let win: BrowserWindow | null = null;

function summary(): BookSummary | null {
  if (!book || !report) return null;
  const prepared = prepareBook(book);
  return {
    fileName: path.basename(bookPath),
    meta: { title: book.meta.title, subtitle: book.meta.subtitle ?? "", author: book.meta.author },
    sections: prepared.sections.map((s) => ({
      id: s.id, kind: s.kind, matter: s.matter, title: s.title ?? "", label: s.label ?? "",
      start: effectiveStart(s), startIsDefault: s.start === undefined,
      image: s.image ? {
        fileName: book!.assets[s.image.assetId]?.fileName ?? "", hasPicture: !!book!.assets[s.image.assetId],
        bleed: s.image.bleed, spread: s.image.spread, alt: s.image.alt,
      } : undefined,
      removable: s.blocks.length === 0,
    })),
    detected: report.detected,
    warnings: report.warnings,
  };
}

async function openDocx(file?: string): Promise<BookSummary | null> {
  if (!file) {
    const res = await dialog.showOpenDialog(win!, {
      title: "Open manuscript",
      filters: [{ name: "Word documents", extensions: ["docx"] }],
      properties: ["openFile"],
    });
    if (res.canceled || !res.filePaths[0]) return null;
    file = res.filePaths[0];
  }
  if (!/\.docx$/i.test(file)) throw new Error("Please choose a Word .docx file. Older .doc files need to be saved as .docx first.");
  const result = await importDocx(fs.readFileSync(file));
  book = prepareBook(result.book); // adds title page, copyright and contents once; the user can then change them
  report = result.report;
  bookPath = file;
  app.addRecentDocument(file);
  win?.setTitle(`${book.meta.title} \u2014 Widows and Orphans`);
  return summary();
}

async function preview(req: PreviewRequest): Promise<string> {
  if (!book) throw new Error("No manuscript open.");
  const dir = path.join(workDir, `preview-${++previewCounter}`);
  const theme = getTheme(req.style);
  const file = req.mode === "ebook"
    ? await buildEbookPreviewHtml(book, theme, dir)
    : await buildPrintHtml(book, { theme, trim: TRIM_SIZES[req.trim], dir, preview: true });
  // Clean up older previews (keep the last two in case one is still loading).
  for (const d of fs.readdirSync(workDir)) {
    const n = Number(d.replace("preview-", ""));
    if (d.startsWith("preview-") && n < previewCounter - 1) fs.rmSync(path.join(workDir, d), { recursive: true, force: true });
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

async function exportPdfFile(req: PreviewRequest): Promise<ExportResult> {
  if (!book) throw new Error("No manuscript open.");
  const filePath = await askSavePath({
    title: "Export print PDF",
    defaultPath: path.join(path.dirname(bookPath), `${safeName(book.meta.title)} (${req.trim} ${getTheme(req.style).name}).pdf`),
    filters: [{ name: "PDF", extensions: ["pdf"] }],
  });
  if (!filePath) return { saved: false };
  const dir = path.join(workDir, `export-${Date.now()}`);
  const htmlPath = await buildPrintHtml(book, { theme: getTheme(req.style), trim: TRIM_SIZES[req.trim], dir });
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

async function exportEpubFile(req: PreviewRequest): Promise<ExportResult> {
  if (!book) throw new Error("No manuscript open.");
  const filePath = await askSavePath({
    title: "Export ebook (EPUB)",
    defaultPath: path.join(path.dirname(bookPath), `${safeName(book.meta.title)}.epub`),
    filters: [{ name: "EPUB ebook", extensions: ["epub"] }],
  });
  if (!filePath) return { saved: false };
  fs.writeFileSync(filePath, await exportEpub(book, { theme: getTheme(req.style) }));
  return { saved: true, path: filePath };
}

function handle<T extends unknown[], R>(channel: string, fn: (...args: T) => Promise<R> | R) {
  ipcMain.handle(channel, async (_e, ...args) => {
    try {
      return { ok: true, value: await fn(...(args as T)) };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  });
}

handle("options", () => ({
  styles: Object.values(themes).map((t) => ({ id: t.id, name: t.name, description: t.description })),
  trims: Object.keys(TRIM_SIZES),
  sectionKinds: SECTION_KINDS,
}));
handle("open-docx", (file?: string) => openDocx(file));
handle("update-meta", (meta: { title: string; subtitle: string; author: string }) => {
  if (!book) return null;
  book.meta.title = meta.title.trim() || book.meta.title;
  book.meta.subtitle = meta.subtitle.trim() || undefined;
  book.meta.author = meta.author.trim() || book.meta.author;
  win?.setTitle(`${book.meta.title} \u2014 Widows and Orphans`);
  return summary();
});
handle("preview", (req: PreviewRequest) => preview(req));
handle("export-pdf", (req: PreviewRequest) => exportPdfFile(req));
handle("export-epub", (req: PreviewRequest) => exportEpubFile(req));
handle("show-file", (p: string) => shell.showItemInFolder(p));

// ---- section editing (type, start page, images); each returns the refreshed summary
function requireBook(): Book {
  if (!book) throw new Error("No manuscript open.");
  return book;
}
function asKind(k: string | undefined): SectionKind | undefined {
  if (k === undefined) return undefined;
  if (!SECTION_KINDS.some((x) => x.kind === k)) throw new Error(`Unknown section type ${k}`);
  return k as SectionKind;
}
async function choosePicture(id: string) {
  const res = await dialog.showOpenDialog(win!, {
    title: "Choose a picture",
    filters: [{ name: "Pictures", extensions: ["jpg", "jpeg", "png", "gif", "webp"] }],
    properties: ["openFile"],
  });
  if (res.canceled || !res.filePaths[0]) return false;
  setSectionImage(requireBook(), id, fs.readFileSync(res.filePaths[0]), res.filePaths[0]);
  return true;
}
handle("update-section", (id: string, patch: SectionPatch & { kind?: string }) => {
  updateSection(requireBook(), id, { ...patch, kind: asKind(patch.kind) });
  return summary();
});
handle("add-section", async (afterId: string | null, kind: string) => {
  const s = addSection(requireBook(), afterId, asKind(kind)!);
  if (s.kind === "full-page-image") await choosePicture(s.id);
  return summary();
});
handle("set-section-image", async (id: string) => {
  await choosePicture(id);
  return summary();
});
handle("remove-section", (id: string) => {
  removeSection(requireBook(), id);
  return summary();
});

function createWindow() {
  win = new BrowserWindow({
    width: 1360,
    height: 880,
    minWidth: 980,
    minHeight: 640,
    title: "Widows and Orphans",
    backgroundColor: "#f4f1ea",
    icon: path.join(here, "..", "..", "build", "icon.png"),
    webPreferences: {
      preload: path.join(here, "preload.cjs"),
      contextIsolation: true,
      sandbox: true,
    },
  });
  win.loadFile(path.join(here, "renderer", "index.html"));
  win.on("closed", () => { win = null; });
}

Menu.setApplicationMenu(Menu.buildFromTemplate([
  ...(process.platform === "darwin" ? [{ role: "appMenu" as const }] : []),
  {
    label: "File",
    submenu: [
      { label: "Open Manuscript\u2026", accelerator: "CmdOrCtrl+O", click: () => win?.webContents.send("menu", "open") },
      { type: "separator" },
      { label: "Export Print PDF\u2026", accelerator: "CmdOrCtrl+P", click: () => win?.webContents.send("menu", "export-pdf") },
      { label: "Export Ebook (EPUB)\u2026", accelerator: "CmdOrCtrl+E", click: () => win?.webContents.send("menu", "export-epub") },
      { type: "separator" },
      { role: process.platform === "darwin" ? "close" : "quit" },
    ],
  },
  { role: "editMenu" },
  { role: "viewMenu" },
]));

app.whenReady().then(() => {
  createWindow();
  // Opening a .docx with the app (e.g. "Open with" on Windows) passes it as an argument.
  const fileArg = process.argv.slice(1).find((a) => /\.docx$/i.test(a) && fs.existsSync(a));
  if (fileArg) win!.webContents.once("did-finish-load", () => win!.webContents.send("open-path", fileArg));
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("window-all-closed", () => {
  fs.rmSync(workDir, { recursive: true, force: true });
  if (process.platform !== "darwin") app.quit();
});
