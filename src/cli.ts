#!/usr/bin/env node
/**
 * Widows and Orphans command line (prototype).
 *
 *   npx tsx src/cli.ts <manuscript.docx> [--style harbour|meridian] [--trim 5x8|5.25x8|5.5x8.5|6x9]
 *                      [--out <dir>] [--pdf] [--epub] [--keep-html] [--isbn <isbn>] [--json]
 *
 * With neither --pdf nor --epub, both are produced.
 */
import fs from "node:fs";
import path from "node:path";
import { importDocx } from "./import/docx.js";
import { exportPdf, TRIM_SIZES } from "./export/pdf.js";
import { exportEpub } from "./export/epub.js";
import { getTheme, themes } from "./themes/index.js";

function arg(name: string, fallback?: string) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : fallback;
}
const flag = (name: string) => process.argv.includes(`--${name}`);

const input = process.argv[2];
if (!input || input.startsWith("--")) {
  console.log(`Usage: widows-and-orphans <manuscript.docx> [--style ${Object.keys(themes).join("|")}] [--trim ${Object.keys(TRIM_SIZES).join("|")}] [--out dir] [--pdf] [--epub]`);
  process.exit(1);
}

const theme = getTheme(arg("style", "harbour")!);
const trimId = arg("trim", "5.5x8.5")!;
const trim = TRIM_SIZES[trimId];
if (!trim) throw new Error(`Unknown trim size ${trimId}. Available: ${Object.keys(TRIM_SIZES).join(", ")}`);
const outDir = arg("out", "out")!;
const doPdf = flag("pdf") || !flag("epub");
const doEpub = flag("epub") || !flag("pdf");
const isbn = arg("isbn");

fs.mkdirSync(outDir, { recursive: true });
const base = path.basename(input, path.extname(input));
const { book, report } = await importDocx(fs.readFileSync(input), isbn ? { meta: { identifier: `urn:isbn:${isbn}` } } : {});

const d = report.detected;
console.log(`Imported "${book.meta.title}" by ${book.meta.author}: ${d.chapters} chapters, ${d.parts} parts, ${d.sceneBreaks} scene breaks, ${d.footnotes} footnotes, ${d.images} images, ${d.tables} tables.`);
for (const w of report.warnings) console.log(`  warning: ${w}`);

if (doPdf) {
  const t0 = Date.now();
  const { pdf, pageCount } = await exportPdf(book, { theme, trim, keepHtmlDir: flag("keep-html") ? path.join(outDir, `${base}-${theme.id}-${trim.id}-html`) : undefined });
  const file = path.join(outDir, `${base}-${theme.id}-${trim.id}.pdf`);
  fs.writeFileSync(file, pdf);
  console.log(`PDF: ${file} (${pageCount} pages, ${((Date.now() - t0) / 1000).toFixed(1)}s)`);
}
if (doEpub) {
  const epub = await exportEpub(book, { theme });
  const file = path.join(outDir, `${base}-${theme.id}.epub`);
  fs.writeFileSync(file, epub);
  console.log(`EPUB: ${file}`);
}
