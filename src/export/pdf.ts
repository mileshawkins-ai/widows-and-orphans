/**
 * Print PDF exporter.
 *
 * Renders the book to one HTML document with CSS Paged Media rules (trim size,
 * mirrored margins, running heads, page numbers, chapter openers) and lays it out
 * with Paged.js inside headless Chrome/Chromium. In the desktop app this will run
 * in the app's own Chromium (Electron) instead of a separate browser.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import puppeteer from "puppeteer-core";
import { PDFDocument } from "pdf-lib";
import type { Book } from "../model/types.js";
import { esc, type RenderContext } from "../render/html.js";
import { prepareBook, renderSectionContent, runningTitle, sectionClasses } from "../render/sections.js";
import { baseCss } from "../themes/base.js";
import { packageDir } from "../util/pkg.js";
import { fontFaceCss, fontFileName, type Theme } from "../themes/theme.js";

const require = createRequire(import.meta.url);

export interface TrimSize {
  id: string;
  widthIn: number;
  heightIn: number;
  /** Margins in inches: top, bottom, inside (gutter), outside. */
  margins: { top: number; bottom: number; inside: number; outside: number };
}

export const TRIM_SIZES: Record<string, TrimSize> = {
  "5x8": { id: "5x8", widthIn: 5, heightIn: 8, margins: { top: 0.6, bottom: 0.7, inside: 0.75, outside: 0.55 } },
  "5.25x8": { id: "5.25x8", widthIn: 5.25, heightIn: 8, margins: { top: 0.6, bottom: 0.7, inside: 0.75, outside: 0.55 } },
  "5.5x8.5": { id: "5.5x8.5", widthIn: 5.5, heightIn: 8.5, margins: { top: 0.65, bottom: 0.75, inside: 0.8, outside: 0.6 } },
  "6x9": { id: "6x9", widthIn: 6, heightIn: 9, margins: { top: 0.7, bottom: 0.8, inside: 0.85, outside: 0.65 } },
};

export interface PdfOptions {
  theme: Theme;
  trim: TrimSize;
  /** Path to Chrome/Chromium/Edge. Defaults to a search of common install locations. */
  browserPath?: string;
  /** Keep the intermediate HTML (for debugging) in this directory. */
  keepHtmlDir?: string;
}

export interface PdfResult {
  pdf: Uint8Array;
  pageCount: number;
}

export async function exportPdf(input: Book, opts: PdfOptions): Promise<PdfResult> {
  const book = prepareBook(input);
  const { theme, trim } = opts;
  const dir = opts.keepHtmlDir ?? fs.mkdtempSync(path.join(os.tmpdir(), "widows-and-orphans-pdf-"));
  fs.mkdirSync(path.join(dir, "fonts"), { recursive: true });
  fs.mkdirSync(path.join(dir, "images"), { recursive: true });
  for (const f of theme.fonts) fs.copyFileSync(f.file, path.join(dir, "fonts", fontFileName(f)));
  for (const a of Object.values(book.assets)) fs.writeFileSync(path.join(dir, "images", a.fileName), a.data);
  fs.copyFileSync(path.join(packageDir("pagedjs"), "dist", "paged.polyfill.js"), path.join(dir, "paged.polyfill.js"));

  const hyphenate = await loadHyphenator(book.meta.language);
  const ctx: RenderContext = { book, theme, target: "print", hyphenate, notes: [] };

  let firstBody = true;
  const sectionsHtml = book.sections.map((s) => {
    const classes = [sectionClasses(s)];
    if (s.matter !== "front" && firstBody) { classes.push("lb-first-body"); firstBody = false; }
    const runhead = s.matter === "front" ? "" : `<span class="lb-runhead-src">${esc(runningTitle(s, ctx))}</span>`;
    return `<section id="${s.id}" class="${classes.join(" ")}">${runhead}\n${renderSectionContent(s, ctx)}\n</section>`;
  }).join("\n\n");

  const html = `<!DOCTYPE html>
<html lang="${esc(book.meta.language)}">
<head>
<meta charset="utf-8"/>
<title>${esc(book.meta.title)}</title>
<style>
${fontFaceCss(theme.fonts, (f) => `fonts/${fontFileName(f)}`)}
${baseCss("print")}
${theme.css("print")}
${pageCss(book, theme, trim)}
</style>
<script>
// Folios: Chrome ignores CSS page-counter resets, so number pages ourselves once layout is done.
// Body pages count from 1 at the first body section; front matter carries no folio.
window.PagedConfig = { auto: true, after: () => {
  const pages = Array.from(document.querySelectorAll(".pagedjs_page"));
  const start = Math.max(0, pages.findIndex((p) => p.querySelector(".lb-first-body")));
  pages.forEach((p, i) => p.style.setProperty("--lb-folio", i >= start ? '"' + (i - start + 1) + '"' : '""'));
  window.__lbDone = true;
} };
</script>
<script src="paged.polyfill.js"></script>
</head>
<body>
${sectionsHtml}
</body>
</html>`;
  const htmlPath = path.resolve(dir, "book.html");
  fs.writeFileSync(htmlPath, html);

  const browser = await puppeteer.launch({
    executablePath: opts.browserPath ?? findBrowser(),
    headless: true,
    args: ["--allow-file-access-from-files", "--no-sandbox", "--font-render-hinting=none"],
  });
  try {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(pathToFileURL(htmlPath).href, { waitUntil: "load" });
    await page.waitForFunction("window.__lbDone === true", { timeout: 180_000 }).catch(() => {
      throw new Error(`Page layout did not finish. ${errors.join("; ")}`);
    });
    const pageCount = await page.evaluate("document.querySelectorAll('.pagedjs_page').length") as number;
    const raw = await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true });
    const pdf = await setPdfMetadata(raw, book);
    return { pdf, pageCount };
  } finally {
    await browser.close();
    if (!opts.keepHtmlDir) fs.rmSync(dir, { recursive: true, force: true });
  }
}

function cssString(s: string) {
  return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** CSS Paged Media rules: page size, mirrored margins, running heads, folios, openers. */
function pageCss(book: Book, theme: Theme, trim: TrimSize): string {
  const m = trim.margins;
  const rh = theme.runningHeads;
  const headContent = (what: string) =>
    what === "author" ? cssString(book.meta.author) : what === "title" ? cssString(book.meta.title) : what === "chapter" ? "string(chapter)" : "none";
  const marginBox = `font-family: inherit; font-size: 8.5pt;`;
  const folioBottom = rh.folio === "bottom-center";

  return `
@page {
  size: ${trim.widthIn}in ${trim.heightIn}in;
  margin: ${m.top}in ${m.outside}in ${m.bottom}in ${m.inside}in;
  @top-center { ${marginBox} vertical-align: bottom; padding-bottom: 0.18in; }
  @bottom-center { ${marginBox} vertical-align: top; padding-top: 0.2in; }
}
@page :left {
  margin-left: ${m.outside}in; margin-right: ${m.inside}in;
  @top-center { content: ${headContent(rh.verso)}; }
  ${folioBottom ? "@bottom-center { content: var(--lb-folio); }" : "@top-left { content: var(--lb-folio); " + marginBox + " vertical-align: bottom; padding-bottom: 0.18in; }"}
}
@page :right {
  margin-left: ${m.inside}in; margin-right: ${m.outside}in;
  @top-center { content: ${headContent(rh.recto)}; }
  ${folioBottom ? "@bottom-center { content: var(--lb-folio); }" : "@top-right { content: var(--lb-folio); " + marginBox + " vertical-align: bottom; padding-bottom: 0.18in; text-align: right; }"}
}
/* Front matter: no running heads or page numbers. */
@page front { @top-center { content: none; } @bottom-center { content: none; } @top-left { content: none; } @top-right { content: none; } }
/* Chapter and part openers: no running head; folio only at the foot (or none). */
@page opener:first { @top-center { content: none; } @top-left { content: none; } @top-right { content: none; } @bottom-center { content: ${folioBottom ? "var(--lb-folio)" : "none"}; } }
@page part { @top-center { content: none; } @top-left { content: none; } @top-right { content: none; } @bottom-center { content: none; } }
@page :blank { @top-center { content: none; } @bottom-center { content: none; } @top-left { content: none; } @top-right { content: none; } }

.pagedjs_margin-top-center, .pagedjs_margin-top-left, .pagedjs_margin-top-right { }
.pagedjs_margin-top-center .pagedjs_margin-content { ${runheadCss(theme)} }

html { font-size: ${theme.bodySize(trim.widthIn)}pt; }
body { font-size: 1rem; }
section.lb-section { break-before: page; }
section.lb-front { page: front; }
section.lb-chapter, section.lb-generic.lb-body, section.lb-back { page: opener; ${theme.chaptersOnRecto ? "break-before: right;" : ""} }
section.lb-part { page: part; break-before: right; }
section.lb-toc, section.lb-title-page, section.lb-dedication, section.lb-epigraph { break-before: right; }
section.lb-first-body { counter-reset: page 1; break-before: right; }
.lb-runhead-src { string-set: chapter content(text); display: block; height: 0; overflow: hidden; font-size: 0; }

/* Footnotes (Paged.js): moved to the page foot, numbered automatically. */
.lb-footnote { float: footnote; font-size: 0.8rem; line-height: 1.3; text-align: left; text-indent: 0; hyphens: manual; }
.lb-footnote::footnote-call { content: counter(footnote); font-size: 0.65em; vertical-align: super; line-height: 0; }
.lb-footnote::footnote-marker { content: counter(footnote) ". "; }
@page { @footnote { border-top: 0.4pt solid; padding-top: 0.5em; margin-top: 0.8em; } }
`;
}

/** Paged.js copies margin-box styles from @page; theme run-head styling is applied to the content box. */
function runheadCss(theme: Theme): string {
  const m = theme.css("print").match(/\.lb-runhead\s*\{([^}]*)\}/);
  return m ? m[1] : "";
}

async function loadHyphenator(lang: string): Promise<((t: string) => string) | undefined> {
  const l = lang.toLowerCase();
  const mod = l.startsWith("en-us") || l === "en" ? "en-us" : l.startsWith("en") ? "en-gb" : l.split("-")[0];
  try {
    const h = require(`hyphen/${mod}`);
    // Only hyphenate longer words, and never leave fewer than 3 letters on a line.
    return (t: string) => h.hyphenateSync(t, { minWordLength: 7 }).replace(/\u00AD(?=[a-z]{0,2}(?![a-z\u00AD]))/gi, "").replace(/(^|[\s>])([a-z]{1,2})\u00AD/gi, "$1$2");
  } catch {
    return undefined;
  }
}

export function findBrowser(): string {
  const env = process.env.WIDOWS_ORPHANS_BROWSER;
  const candidates = [
    env,
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ].filter(Boolean) as string[];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error("No Chrome, Chromium or Edge found. Set WIDOWS_ORPHANS_BROWSER to its path.");
  return found;
}

async function setPdfMetadata(raw: Uint8Array, book: Book): Promise<Uint8Array> {
  const doc = await PDFDocument.load(raw);
  doc.setTitle(book.meta.title);
  doc.setAuthor(book.meta.author);
  if (book.meta.subtitle) doc.setSubject(book.meta.subtitle);
  doc.setCreator("Widows and Orphans");
  doc.setProducer("Widows and Orphans (Paged.js + Chromium)");
  doc.setLanguage(book.meta.language);
  return doc.save();
}
