/**
 * Writes a book with accents, Greek, Cyrillic, symbols, emoji, hidden spaces and hyphens and
 * redacted words, in three body typefaces, as EPUB (for EPUBCheck) and PDF, and lists every
 * character of the picker that no bundled typeface has.
 * Usage: npx tsx scripts/check-characters.ts <outDir>; then pdffonts should list bundled fonts only.
 */
import fs from "node:fs";
import path from "node:path";
import type { Block, Book, Mark } from "../src/model/types.js";
import { exportEpub } from "../src/export/epub.js";
import { exportPdf } from "../src/export/pdf.js";
import { TRIM_SIZES } from "../src/export/trims.js";
import { hasGlyph, specialChars } from "../src/themes/book-fonts.js";
import { themeFromTemplate } from "../src/themes/template-theme.js";
import { LIBRARY } from "../src/themes/templates.js";

const out = path.resolve(process.argv[2] ?? "out");
fs.mkdirSync(out, { recursive: true });
const picker = fs.readFileSync("app/renderer/characters.ts", "utf8").split("const GROUPS")[1].split("function accentName")[0];
const missing = specialChars(picker).filter((c) => !hasGlyph(c));
console.log(missing.length ? `NOT IN ANY TYPEFACE: ${String.fromCodePoint(...missing)}` : "every character in the picker has a typeface");

const p = (text: string, ...marks: Mark[]): Block => ({ type: "paragraph", content: [{ type: "text", text, marks }] });
const symbols = String.fromCodePoint(...specialChars(picker)).replace(/(.{12})/gu, "$1 ");
const blocks: Block[] = [
  p("Dvo\u0159\u00E1k, \u0141\u00F3d\u017A, \u0130zmir, \u0218tefan and Nguy\u1EC5n went to Reykjav\u00EDk."),
  p("\u1F18\u03BD \u1F00\u03C1\u03C7\u1FC7 \u1F26\u03BD \u1F41 \u03BB\u03CC\u03B3\u03BF\u03C2. \u041C\u043E\u0441\u043A\u0432\u0430, \u041A\u0438\u0457\u0432, \u0411\u0435\u043E\u0433\u0440\u0430\u0434."),
  p("Dvo\u0159\u00E1k \u03BB\u03CC\u03B3\u03BF\u03C2 \u041C\u043E\u0441\u043A\u0432\u0430 \u2021", "italic"), p("Dvo\u0159\u00E1k \u03BB\u03CC\u03B3\u03BF\u03C2 \u041C\u043E\u0441\u043A\u0432\u0430 \u2021", "bold"),
  p("Dvo\u0159\u00E1k \u03BB\u03CC\u03B3\u03BF\u03C2 \u041C\u043E\u0441\u043A\u0432\u0430", "sans"), p("Dvo\u0159\u00E1k \u03BB\u03CC\u03B3\u03BF\u03C2 \u041C\u043E\u0441\u043A\u0432\u0430", "mono"),
  p(symbols),
  p("10\u00A0km, J.\u2009R.\u2009Hale, a\u200Ab, c\u2002d\u2003e, twenty\u2011one, extra\u00ADordinary, \u2764\uFE0F"),
  { type: "paragraph", content: [{ type: "text", text: "The agent, " }, { type: "text", text: "Mara Wren", marks: ["redact"] }, { type: "text", text: ", left at dawn." }] },
];
const book = (): Book => ({ meta: { title: "Characters", author: "Check", language: "en-GB", identifier: "urn:uuid:11111111-2222-4333-8444-555555555557" }, footnotes: {}, assets: {}, sections: [{ id: "s1", kind: "chapter", matter: "body", title: "Characters", label: "1", inToc: true, blocks }] });
for (const bodyFont of ["eb-garamond", "crimson-pro", "libre-baskerville"] as const) {
  const theme = themeFromTemplate({ ...LIBRARY[0], id: bodyFont, bodyFont, headingFont: bodyFont });
  const epub = await exportEpub(book(), { theme });
  fs.writeFileSync(path.join(out, `${bodyFont}.epub`), epub);
  const { pdf, pageCount } = await exportPdf(book(), { theme, trim: TRIM_SIZES["5.5x8.5"] });
  fs.writeFileSync(path.join(out, `${bodyFont}.pdf`), pdf);
  console.log(`${bodyFont}: ${pageCount} pages, EPUB ${Math.round(epub.length / 1024)} KB`);
}
process.exit(0);
