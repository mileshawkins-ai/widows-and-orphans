/**
 * Regression sample for section types and start pages: imports the feature-test
 * manuscript, then adds a half title, a full-bleed picture, a double-page spread and
 * a "start on either page" chapter, and exports PDF + EPUB.
 *
 *   npx tsx scripts/test-sections.ts [outDir]
 */
import fs from "node:fs";
import path from "node:path";
import { importDocx } from "../src/import/docx.js";
import { exportPdf, TRIM_SIZES } from "../src/export/pdf.js";
import { exportEpub } from "../src/export/epub.js";
import { prepareBook } from "../src/render/sections.js";
import { addSection, setSectionImage, updateSection } from "../src/model/edit.js";
import { getTheme } from "../src/themes/index.js";

const out = process.argv[2] ?? "out/sections";
fs.mkdirSync(out, { recursive: true });
const src = "samples/source";

const { book: imported } = await importDocx(fs.readFileSync("samples/features.docx"));
const book = prepareBook(imported);

const half = addSection(book, null, "half-title");
const chapter1 = book.sections.find((s) => s.kind === "chapter")!;
const bleedPic = addSection(book, book.sections[book.sections.indexOf(chapter1) - 1].id, "full-page-image", "The light at dusk");
setSectionImage(book, bleedPic.id, fs.readFileSync(`${src}/lighthouse-bleed.jpg`), "lighthouse-bleed.jpg", { bleed: true });
const chapter2 = book.sections.filter((s) => s.kind === "chapter")[1];
const spread = addSection(book, chapter1.id, "full-page-image", "The sands at low water");
setSectionImage(book, spread.id, fs.readFileSync(`${src}/sands-spread.jpg`), "sands-spread.jpg", { spread: true, bleed: true });
updateSection(book, chapter2.id, { start: "either" });

console.log(book.sections.map((s) => `${s.kind}${s.start ? `(${s.start})` : ""}`).join(" > "), half.id ? "" : "");
for (const style of ["harbour", "meridian"]) {
  const { pdf, pageCount } = await exportPdf(book, { theme: getTheme(style), trim: TRIM_SIZES["6x9"] });
  fs.writeFileSync(path.join(out, `sections-${style}-6x9.pdf`), pdf);
  console.log(`PDF ${style}: ${pageCount} pages`);
}
fs.writeFileSync(path.join(out, "sections-harbour.epub"), await exportEpub(book, { theme: getTheme("harbour") }));
console.log("EPUB written");
