/**
 * Writes a small book with a volume, a part, chapters with subtitles and scene breaks, and front
 * and back matter, once for each set of section styles, as EPUB (for EPUBCheck) and PDF.
 * Usage: npx tsx scripts/check-sections.ts <outDir>
 */
import fs from "node:fs";
import path from "node:path";
import type { Block, Book, Section } from "../src/model/types.js";
import { exportEpub } from "../src/export/epub.js";
import { exportPdf } from "../src/export/pdf.js";
import { TRIM_SIZES } from "../src/export/trims.js";
import { themeFromTemplate } from "../src/themes/template-theme.js";
import { LIBRARY } from "../src/themes/templates.js";
import type { SectionStyles } from "../src/themes/section-styles.js";

const out = path.resolve(process.argv[2] ?? "out");
fs.mkdirSync(out, { recursive: true });
const FILL = "The road ran out of the town and down to the flats, where the tide came in faster than a man could walk. ".repeat(3).trim();
const p = (): Block => ({ type: "paragraph", content: [{ type: "text", text: FILL }] });
const text = (): Block[] => [p(), p(), { type: "scene-break" } as Block, p(), p()];
const sec = (id: string, kind: Section["kind"], matter: Section["matter"], more: Partial<Section>): Section => ({ id, kind, matter, inToc: true, blocks: text(), ...more });
const book = (): Book => ({
  meta: { title: "Sections", author: "Check", language: "en-GB", identifier: "urn:uuid:11111111-2222-4333-8444-555555555556" }, footnotes: {}, assets: {},
  sections: [
    sec("s1", "uncategorized", "front", { title: "Preface" }),
    sec("s2", "volume", "body", { title: "The North", label: "1", blocks: [] }),
    sec("s3", "part", "body", { title: "The Coast", label: "2", blocks: [] }),
    sec("s4", "part", "body", { label: "3", blocks: [] }),
    sec("s5", "chapter", "body", { title: "Aldwick", subtitle: "In which the tide turns", label: "1" }),
    sec("s6", "acknowledgements", "back", { title: "Acknowledgements" }),
  ],
});
const styles: (SectionStyles | undefined)[] = [
  undefined,
  { parts: { look: "numeral", number: "roman", place: "middle" }, subtitle: { style: "caps", size: "small" }, afterBreak: "drop-cap", matter: "capitals" },
  { parts: { look: "left", number: "numerals", place: "top" }, subtitle: { style: "small-caps", size: "large" }, afterBreak: "small-caps", matter: "left" },
  { parts: { look: "capitals", number: "words", place: "upper" }, subtitle: { style: "regular", size: "normal" }, afterBreak: "indent", matter: "italic" },
  { parts: { look: "title-only", number: "words", place: "upper" } },
];
for (const [i, sections] of styles.entries()) {
  const theme = themeFromTemplate({ ...LIBRARY[0], id: `sections-${i}`, sections });
  fs.writeFileSync(path.join(out, `sections-${i}.epub`), await exportEpub(book(), { theme }));
  const { pdf, pageCount } = await exportPdf(book(), { theme, trim: TRIM_SIZES["5.5x8.5"] });
  fs.writeFileSync(path.join(out, `sections-${i}.pdf`), pdf);
  console.log(`style ${i}: ${pageCount} pages`);
}
process.exit(0);
