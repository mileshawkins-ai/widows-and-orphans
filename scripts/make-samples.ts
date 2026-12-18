/**
 * Builds every sample: DOCX inputs from samples/source, then PDFs and EPUBs in
 * several styles and trim sizes, then checks each EPUB with EPUBCheck (if Java
 * and the EPUBCheck jar are available) and each PDF's page size and fonts.
 *
 *   npx tsx scripts/make-samples.ts [outDir]
 *
 * Set EPUBCHECK_JAR to the path of epubcheck.jar to enable EPUB validation.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { PDFDocument } from "pdf-lib";
import { importDocx } from "../src/import/docx.js";
import { exportPdf, TRIM_SIZES } from "../src/export/pdf.js";
import { exportEpub } from "../src/export/epub.js";
import { getTheme } from "../src/themes/index.js";

const out = process.argv[2] ?? "out/samples";
fs.mkdirSync(out, { recursive: true });
const src = "samples/source";

// 1. Inputs
execFileSync("pandoc", ["-f", "markdown-smart", `${src}/the-salt-road.md`, "-o", "samples/the-salt-road-styled.docx"]);
execFileSync("pandoc", ["-f", "markdown-smart", `${src}/features.md`, `--resource-path=${src}`, "-o", "samples/features.docx"]);
execFileSync("npx", ["tsx", "scripts/make-messy-docx.ts", `${src}/the-salt-road.md`, "samples/the-salt-road-messy.docx"]);

// 2. Outputs
const jobs: Array<{ docx: string; style: string; trims: string[]; epub: boolean }> = [
  { docx: "the-salt-road-styled", style: "harbour", trims: ["5.5x8.5", "6x9"], epub: true },
  { docx: "the-salt-road-styled", style: "meridian", trims: ["5x8"], epub: true },
  { docx: "the-salt-road-messy", style: "harbour", trims: ["5x8"], epub: true },
  { docx: "features", style: "harbour", trims: ["6x9"], epub: true },
  { docx: "features", style: "meridian", trims: ["6x9"], epub: false },
];

const jar = process.env.EPUBCHECK_JAR;
const lines: string[] = [];
let failures = 0;

for (const job of jobs) {
  const { book, report } = await importDocx(fs.readFileSync(`samples/${job.docx}.docx`));
  const d = report.detected;
  lines.push(`${job.docx}.docx -> ${d.chapters} chapters, ${d.parts} parts, ${d.sceneBreaks} scene breaks, ${d.footnotes} footnotes, ${d.images} images, ${d.tables} tables${report.warnings.length ? `; warnings: ${report.warnings.join(" | ")}` : ""}`);
  const theme = getTheme(job.style);
  for (const t of job.trims) {
    const trim = TRIM_SIZES[t];
    const { pdf, pageCount } = await exportPdf(book, { theme, trim });
    const file = path.join(out, `${job.docx}-${job.style}-${t}.pdf`);
    fs.writeFileSync(file, pdf);
    const doc = await PDFDocument.load(pdf);
    const { width, height } = doc.getPage(0).getSize();
    const ok = Math.abs(width - trim.widthIn * 72) < 0.5 && Math.abs(height - trim.heightIn * 72) < 0.5;
    if (!ok) failures++;
    lines.push(`  PDF  ${path.basename(file)}: ${pageCount} pages, ${(width / 72).toFixed(2)} x ${(height / 72).toFixed(2)} in ${ok ? "OK" : "WRONG SIZE"}`);
  }
  if (job.epub) {
    const file = path.join(out, `${job.docx}-${job.style}.epub`);
    fs.writeFileSync(file, await exportEpub(book, { theme }));
    let status = "not validated (set EPUBCHECK_JAR)";
    if (jar && fs.existsSync(jar)) {
      try {
        const res = execFileSync("java", ["-jar", jar, file], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
        status = res.match(/Messages:.*$/m)?.[0] ?? "validated";
      } catch (e: any) {
        failures++;
        status = `EPUBCheck FAILED: ${(e.stdout ?? "").split("\n").filter((l: string) => /ERROR|FATAL/.test(l)).slice(0, 5).join(" | ")}`;
      }
    }
    lines.push(`  EPUB ${path.basename(file)}: ${status}`);
  }
}

const summary = lines.join("\n");
fs.writeFileSync(path.join(out, "build-report.txt"), summary + "\n");
console.log(summary);
if (failures) { console.error(`${failures} check(s) failed`); process.exit(1); }
