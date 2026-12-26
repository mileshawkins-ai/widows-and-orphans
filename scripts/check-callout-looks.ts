/**
 * Every shadow and title of a callout, linked and unlinked, in one PDF and one ebook; an empty title is not printed.
 * Usage: npx tsx scripts/check-callout-looks.ts <outDir>   (needs pdftotext)
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import type { Block, Book, Paragraph } from "../src/model/types.js";
import { exportEpub } from "../src/export/epub.js";
import { exportPdf } from "../src/export/pdf.js";
import { TRIM_SIZES } from "../src/export/trims.js";
import { themeFromTemplate } from "../src/themes/template-theme.js";
import { CALLOUT_KINDS, type BlockStyles } from "../src/themes/block-styles.js";
import { LIBRARY } from "../src/themes/templates.js";

const out = path.resolve(process.argv[2] ?? "out");
fs.mkdirSync(out, { recursive: true });
type Callout = BlockStyles["callout"];
const p = (text: string, more: Partial<Paragraph> = {}): Block => ({ type: "paragraph", content: text ? [{ type: "text", text }] : [], ...more });
const block = (title: string | null, text: string, own?: Partial<Callout>): Block => ({ type: "text-block", callout: true, ...(own ? { own: { callout: own as Callout } } : {}), blocks: [...(title === null ? [] : [p(title, { role: "callout-title" })]), p(text), p("And a second paragraph of the same callout, long enough to run on to another line of the page.")] });
const gap = { type: "spacer", size: 1 } as Block;
const looks: [string, Partial<Callout>][] = [];
for (const kind of ["shade", "box", "bar", "rules"] as const) for (const title of ["above", "band"] as const) looks.push([`${kind} ${title}`, { ...CALLOUT_KINDS[kind], title, corners: "round" }]);
for (const shadow of ["soft", "strong", "solid"] as const) looks.push([`${shadow} shadow`, { ...CALLOUT_KINDS.box, shadow, corners: shadow === "solid" ? "square" : "round" }]);
const blocks: Block[] = [
  p("The road ran out of the town."), block("LinkedTitle", "Linked, with the book\u2019s title band."), gap, block("", "LinkedEmpty: the title is empty."), gap, block(null, "LinkedNone: there is no title."), gap,
  block("OldTitle", "From an older book.", { ...CALLOUT_KINDS.title, kind: "title" } as never), gap,
  ...looks.flatMap(([name, own]) => [block(own.title === "none" ? null : `Title of ${name}`, `This is: ${name}.`, own), gap]), p("The end."),
];
const book: Book = { meta: { title: "Callouts", author: "Check", language: "en-GB", identifier: "urn:uuid:11111111-2222-4333-8444-555555555557" }, footnotes: {}, assets: {}, sections: [{ id: "s1", kind: "chapter", matter: "body", title: "Looks", label: "1", inToc: true, blocks }] };
const theme = themeFromTemplate({ ...LIBRARY[0], id: "looks", blocks: { callout: { ...CALLOUT_KINDS.shade, title: "band", shadow: "soft" } } });
fs.writeFileSync(path.join(out, "looks.epub"), await exportEpub(book, { theme }));
const { pdf, pageCount } = await exportPdf(book, { theme, trim: TRIM_SIZES["5.5x8.5"] });
const file = path.join(out, "looks.pdf");
fs.writeFileSync(file, pdf);
const text = execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" }).replaceAll("\u00AD", "");
const missing = ["LinkedTitle", "LinkedEmpty", "LinkedNone", "OldTitle", ...looks.map(([n]) => `This is: ${n}`)].filter((x) => !text.includes(x));
console.log(`${pageCount} pages; ${missing.length ? `missing: ${missing.join(", ")}` : "every look is there"}`);
process.exit(missing.length ? 1 : 0);
