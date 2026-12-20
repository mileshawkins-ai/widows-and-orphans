/**
 * Print layout: builds the paged HTML document (CSS Paged Media + Paged.js) for a book.
 * Used both by the command line (headless Chrome via puppeteer) and the desktop app
 * (Electron's own Chromium), so print output is identical in both.
 */
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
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

export interface PrintHtmlOptions {
  theme: Theme;
  trim: TrimSize;
  /** Directory to write book.html, fonts and images into (created if missing). */
  dir: string;
  /** Add on-screen styling: grey desk, page shadows, facing-page spreads. */
  preview?: boolean;
}

/** Write the paged HTML for `input` into opts.dir; returns the path of book.html. */
export async function buildPrintHtml(input: Book, opts: PrintHtmlOptions): Promise<string> {
  const book = prepareBook(input);
  const { theme, trim } = opts;
  const dir = opts.dir;
  fs.mkdirSync(dir, { recursive: true });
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
${opts.preview ? `<template id="wao-preview-css">${PREVIEW_CSS}</template>` : ""}
<script>
// Folios: Chrome ignores CSS page-counter resets, so number pages ourselves once layout is done.
// Body pages count from 1 at the first body section; front matter carries no folio.
window.PagedConfig = { auto: true, after: () => {
  const pages = Array.from(document.querySelectorAll(".pagedjs_page"));
  const start = Math.max(0, pages.findIndex((p) => p.querySelector(".lb-first-body")));
  pages.forEach((p, i) => p.style.setProperty("--lb-folio", i >= start ? '"' + (i - start + 1) + '"' : '""'));
  // On-screen preview styling is added after layout so Paged.js leaves it alone.
  const previewCss = document.getElementById("wao-preview-css");
  if (previewCss) { const st = document.createElement("style"); st.textContent = previewCss.innerHTML; document.head.appendChild(st); }
  window.__lbDone = true;
  if (window.parent !== window) window.parent.postMessage({ type: "wao-layout-done", pages: pages.length }, "*");
} };
</script>
${opts.preview ? PREVIEW_SCRIPT : ""}
<script src="paged.polyfill.js"></script>
</head>
<body>
${sectionsHtml}
</body>
</html>`;
  const htmlPath = path.resolve(dir, "book.html");
  fs.writeFileSync(htmlPath, html);
  return htmlPath;
}

const PREVIEW_SCRIPT = `<script>
window.addEventListener("message", (e) => {
  if (e.data && e.data.type === "wao-zoom") { document.documentElement.style.zoom = String(e.data.zoom); return; }
  if (!e.data || e.data.type !== "wao-scroll") return;
  const el = document.getElementById(e.data.id) || document.querySelector('[data-id="' + e.data.id + '"]');
  (el && el.closest(".pagedjs_page") || el)?.scrollIntoView({ behavior: "smooth", block: "start" });
});
</script>`;

/** On-screen preview: pages on a grey desk, laid out as facing spreads (first page on the right). */
const PREVIEW_CSS = `
@media screen {
  html, body { background: #d9d6cf; }
  body { margin: 0; }
  .pagedjs_pages { display: flex; flex-wrap: wrap; justify-content: center; width: calc(var(--pagedjs-width) * 2 + 2px); margin: 24px auto; }
  .pagedjs_page { background: #fff; box-shadow: 0 1px 4px rgba(0,0,0,0.25); margin-bottom: 24px; }
  .pagedjs_first_page { margin-left: calc(var(--pagedjs-width) + 2px); }
  .pagedjs_left_page { margin-right: 2px; }
}`;

function cssString(s: string) {
  return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Standard print bleed (KDP, IngramSpark): 0.125 in on the top, bottom and outside edges. */
export const BLEED_IN = 0.125;

/** True when any full-page image bleeds; the whole PDF then carries bleed, as printers require. */
export function bookHasBleed(book: Book): boolean {
  return book.sections.some((s) => s.kind === "full-page-image" && s.image?.bleed);
}

/** CSS Paged Media rules: page size, mirrored margins, running heads, folios, openers, start pages, image pages. */
function pageCss(book: Book, theme: Theme, trim: TrimSize): string {
  const m = trim.margins;
  const rh = theme.runningHeads;
  const headContent = (what: string) =>
    what === "author" ? cssString(book.meta.author) : what === "title" ? cssString(book.meta.title) : what === "chapter" ? "string(chapter)" : "none";
  const marginBox = `font-family: inherit; font-size: 8.5pt;`;
  const folioBottom = rh.folio === "bottom-center";
  // With bleed the page box grows by the bleed on the outside, top and bottom; text margins grow to match,
  // so the text block stays exactly where it is on the trimmed page.
  const b = bookHasBleed(book) ? BLEED_IN : 0;
  const pageW = trim.widthIn + b, pageH = trim.heightIn + 2 * b;
  const top = m.top + b, bottom = m.bottom + b, outside = m.outside + b, inside = m.inside;
  const noBoxes = "@top-center { content: none; } @bottom-center { content: none; } @top-left { content: none; } @top-right { content: none; }";
  const textAreaH = trim.heightIn - m.top - m.bottom;

  return `
@page {
  size: ${pageW}in ${pageH}in;
  margin: ${top}in ${outside}in ${bottom}in ${inside}in;
  @top-center { ${marginBox} vertical-align: bottom; padding-bottom: 0.18in; }
  @bottom-center { ${marginBox} vertical-align: top; padding-top: 0.2in; }
}
@page :left {
  margin-left: ${outside}in; margin-right: ${inside}in;
  @top-center { content: ${headContent(rh.verso)}; }
  ${folioBottom ? "@bottom-center { content: var(--lb-folio); }" : "@top-left { content: var(--lb-folio); " + marginBox + " vertical-align: bottom; padding-bottom: 0.18in; }"}
}
@page :right {
  margin-left: ${inside}in; margin-right: ${outside}in;
  @top-center { content: ${headContent(rh.recto)}; }
  ${folioBottom ? "@bottom-center { content: var(--lb-folio); }" : "@top-right { content: var(--lb-folio); " + marginBox + " vertical-align: bottom; padding-bottom: 0.18in; text-align: right; }"}
}
/* Front matter: no running heads or page numbers. */
@page front { ${noBoxes} }
/* Chapter openers: no running head; folio only at the foot (or none). */
@page opener:first { @top-center { content: none; } @top-left { content: none; } @top-right { content: none; } @bottom-center { content: ${folioBottom ? "var(--lb-folio)" : "none"}; } }
@page part { ${noBoxes} }
@page :blank { ${noBoxes} }
/* Full-page images: within the margins, or edge to edge (bleed and spreads). */
@page image { ${noBoxes} }
@page edge { margin: 0; ${noBoxes} }
@page edge:left { margin: 0; }
@page edge:right { margin: 0; }

.pagedjs_margin-top-center .pagedjs_margin-content { ${runheadCss(theme)} }

html { font-size: ${theme.bodySize(trim.widthIn)}pt; }
body { font-size: 1rem; }
section.lb-front { page: front; }
section.lb-chapter, section.lb-uncategorized.lb-body, section.lb-back { page: opener; }
section.lb-part, section.lb-volume { page: part; }
section.lb-full-page-image { page: image; }
section.lb-full-page-image.lb-edge { page: edge; }

/* Where each section starts: right-hand (odd) page, left-hand (even) page, or the next page. */
section.lb-start-right { break-before: right; }
section.lb-start-left { break-before: left; }
section.lb-start-either { break-before: page; }
section.lb-first-body { counter-reset: page 1; } /* keeps contents page numbers in step with the folios */
.lb-runhead-src { string-set: chapter content(text); display: block; height: 0; overflow: hidden; font-size: 0; }

.lb-fullpage { height: ${(textAreaH - 0.02).toFixed(3)}in; display: flex; align-items: center; justify-content: center; overflow: hidden; }
.lb-fullpage img { max-width: 100%; max-height: 100%; object-fit: contain; }
.lb-fullpage.lb-bleed { height: ${(pageH - 0.01).toFixed(3)}in; }
.lb-fullpage.lb-bleed img { width: ${pageW}in; height: ${pageH}in; max-width: none; max-height: none; object-fit: cover; }
.lb-spread-half { width: ${pageW}in; height: ${(pageH - 0.01).toFixed(3)}in; overflow: hidden; position: relative; }
.lb-spread-half img { position: absolute; top: 0; width: ${2 * pageW}in; height: ${pageH}in; object-fit: cover; }
.lb-spread-left img { left: 0; }
.lb-spread-right img { left: -${pageW}in; }
.lb-spread-left { break-after: page; }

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

export async function setPdfMetadata(raw: Uint8Array, book: Book): Promise<Uint8Array> {
  const doc = await PDFDocument.load(raw);
  doc.setTitle(book.meta.title);
  doc.setAuthor(book.meta.author);
  if (book.meta.subtitle) doc.setSubject(book.meta.subtitle);
  doc.setCreator("Widows and Orphans");
  doc.setProducer("Widows and Orphans (Paged.js + Chromium)");
  doc.setLanguage(book.meta.language);
  return doc.save();
}
