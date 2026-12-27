/**
 * A title callout never leaves its title alone at the foot of a page: sets one at every height
 * down a page and looks where the title and the first line of the text land.
 * Usage: npx tsx scripts/check-callouts.ts <outDir>   (needs pdftotext)
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Block, Book, Paragraph } from "../src/model/types.js";
import { exportEpub } from "../src/export/epub.js";
import { exportPdf } from "../src/export/pdf.js";
import { TRIM_SIZES } from "../src/export/trims.js";
import { themeFromTemplate } from "../src/themes/template-theme.js";
import { CALLOUT_KINDS } from "../src/themes/block-styles.js";
import { LIBRARY } from "../src/themes/templates.js";

const out = path.resolve(process.argv[2] ?? "out");
fs.mkdirSync(out, { recursive: true });
const p = (text: string, more: Partial<Paragraph> = {}): Block => ({ type: "paragraph", content: [{ type: "text", text }], ...more });
const N = 36;
const book: Book = { meta: { title: "Callouts", author: "Check", language: "en-GB", identifier: "urn:uuid:11111111-2222-4333-8444-555555555556" }, footnotes: {}, assets: {}, sections: Array.from({ length: N }, (_, i) => ({
  id: `s${i}`, kind: "chapter" as const, matter: "body" as const, title: `Lines ${i}`, label: String(i + 1), inToc: true,
  blocks: [...Array.from({ length: i }, (_x, k) => p(`Line ${k + 1} of the chapter.`)), { type: "text-block" as const, callout: true, own: { callout: { ...CALLOUT_KINDS.title, corners: i % 2 ? "round" as const : "square" as const } }, blocks: [p(`Title${i}x`, { role: "callout-title" }), p(`Text${i}x begins here. ${"The road ran out of the town and down to the flats, where the tide came in faster than a man could walk. ".repeat(5)}`)] }, p("After it.")],
})) };
const theme = themeFromTemplate({ ...LIBRARY[0], id: "callouts" });
fs.writeFileSync(path.join(out, "callouts.epub"), await exportEpub(book, { theme }));
const { pdf, pageCount } = await exportPdf(book, { theme, trim: TRIM_SIZES["5.5x8.5"] });
const file = path.join(out, "callouts.pdf");
fs.writeFileSync(file, pdf);
const pages = execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" }).split("\f");
const at = (s: string) => pages.findIndex((t) => t.includes(s));
let bad = 0;
for (let i = 0; i < N; i++) {
  const a = at(`Title${i}x`), b = at(`Text${i}x`);
  if (a < 0 || a !== b) { bad++; console.log(`callout ${i}: title on page ${a + 1}, text on page ${b + 1}`); }
}
console.log(`${pageCount} pages, ${N} title callouts, ${bad} parted from their text`);
process.exit(bad ? 1 : 0);
