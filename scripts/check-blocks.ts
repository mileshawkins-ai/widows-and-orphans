/**
 * Writes a book with every kind of list, table and set-apart block, once for each look they can
 * have, as EPUB (to be put through EPUBCheck) and one PDF.
 * Usage: npx tsx scripts/check-blocks.ts <outDir>
 */
import fs from "node:fs";
import path from "node:path";
import type { Block, Book, Inline, Paragraph } from "../src/model/types.js";
import { exportEpub } from "../src/export/epub.js";
import { exportPdf } from "../src/export/pdf.js";
import { TRIM_SIZES } from "../src/export/trims.js";
import { themeFromTemplate } from "../src/themes/template-theme.js";
import { LIBRARY } from "../src/themes/templates.js";
import { BLOCK_STYLE_DEFAULTS, type BlockStyles } from "../src/themes/block-styles.js";

const out = path.resolve(process.argv[2] ?? "out");
fs.mkdirSync(out, { recursive: true });
const t = (text: string): Inline[] => [{ type: "text", text }];
const p = (text: string, more: Partial<Paragraph> = {}): Block => ({ type: "paragraph", content: t(text), ...more });
const cell = (text: string) => ({ blocks: [p(text)] });
const FILL = "The road ran out of the town and down to the flats, where the tide came in faster than a man could walk. ".repeat(3).trim();
const blocks: Block[] = [
  p(FILL),
  { type: "list", ordered: false, items: ["A lantern", "Two days\u2019 bread", "The ledger"].map((x) => [p(x)]) },
  p(FILL),
  { type: "table", headerRows: 1, rows: [["Tide", "Time"], ["High", "05.40"], ["Low", "11.52"], ["High", "18.06"]].map((r) => r.map(cell)) },
  { type: "text-block", callout: true, blocks: [p("Never cross after the second bell."), p(FILL)] },
  p(FILL),
  { type: "text-block", look: "note", blocks: [p("Gone to the island. Don\u2019t wait up.")] },
  { type: "text-block", look: "letter", blocks: [p("Dear Mara,"), p(FILL), p("Elias", { role: "signature" })] },
  { type: "text-block", look: "chat", blocks: [p("Tomas", { role: "attribution" }), p("Where are you?"), p("On the road", { align: "right" }), p(FILL)] },
  { type: "list", ordered: true, items: Array.from({ length: 45 }, (_, i) => [p(`Item number ${i + 1}`)]) },
];
const book = (): Book => ({ meta: { title: "Blocks", author: "Check", language: "en-GB", identifier: "urn:uuid:11111111-2222-4333-8444-555555555555" }, footnotes: {}, assets: {}, sections: [{ id: "s1", kind: "chapter", matter: "body", title: "Blocks", label: "1", inToc: true, blocks: structuredClone(blocks) }] });
const looks: Partial<BlockStyles>[] = [
  {},
  { list: { bullet: "dash", number: "alpha", spacing: "open" }, table: { look: "rules", width: "full" }, callout: "box", note: "italic", letter: "italic", chat: "outline" },
  { list: { bullet: "circle", number: "roman", spacing: "tight" }, table: { look: "grid", width: "auto" }, callout: "bar", note: "card", letter: "hand", chat: "plain" },
  { list: { bullet: "square", number: "decimal", spacing: "tight" }, table: { look: "stripes", width: "auto" }, callout: "rules" },
];
for (const [i, b] of looks.entries()) {
  const theme = themeFromTemplate({ ...LIBRARY[0], id: `look-${i}`, blocks: b });
  fs.writeFileSync(path.join(out, `look-${i}.epub`), await exportEpub(book(), { theme }));
  const { pdf, pageCount } = await exportPdf(book(), { theme, trim: TRIM_SIZES["5.5x8.5"] });
  fs.writeFileSync(path.join(out, `look-${i}.pdf`), pdf);
  console.log(`look ${i}: ${pageCount} pages`);
}
// The same blocks unlinked from the book's style, beside linked ones, and a heading of its own.
const mixed = book();
mixed.sections[0].blocks = [...mixed.sections[0].blocks, ...structuredClone(blocks).map((b) => (b.type === "list" || b.type === "table" || b.type === "text-block" ? { ...b, own: { ...BLOCK_STYLE_DEFAULTS, ...looks[1] } } : b))];
mixed.sections[0].ownHeading = { kind: "heading", id: "own", name: "Own", labelFormat: "roman", labelPrefix: "", labelStyle: "numeral-large", titleStyle: "bold", align: "left", rule: "long", sink: 12 };
mixed.sections.push({ ...book().sections[0], id: "s2", title: "Linked", label: "2", blocks: [p(FILL)] });
const theme = themeFromTemplate({ ...LIBRARY[0], id: "mixed" });
fs.writeFileSync(path.join(out, "mixed.epub"), await exportEpub(mixed, { theme }));
const { pdf, pageCount } = await exportPdf(mixed, { theme, trim: TRIM_SIZES["5.5x8.5"] });
fs.writeFileSync(path.join(out, "mixed.pdf"), pdf);
console.log(`mixed: ${pageCount} pages`);
process.exit(0);
