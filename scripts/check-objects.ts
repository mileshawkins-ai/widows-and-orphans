/**
 * Every setting of every plainer block and object (subheadings, quotations, verse, ornaments, lines,
 * internal numbers, pictures and text blocks), each on a block of its own, as a PDF and an EPUB.
 * Usage: npx tsx scripts/check-objects.ts <outDir>
 */
import fs from "node:fs";
import path from "node:path";
import type { Block, Book } from "../src/model/types.js";
import { exportEpub } from "../src/export/epub.js";
import { exportPdf } from "../src/export/pdf.js";
import { TRIM_SIZES } from "../src/export/trims.js";
import { themeFromTemplate } from "../src/themes/template-theme.js";
import { LIBRARY } from "../src/themes/templates.js";
import { OBJECT_DEFAULTS, type ObjectKind } from "../src/themes/object-styles.js";

const out = path.resolve(process.argv[2] ?? "out");
fs.mkdirSync(out, { recursive: true });
const p = (text: string): Block => ({ type: "paragraph", content: [{ type: "text", text }] });
const LINES = "The road ran out of the town and down to the flats, where the tide came in faster than a man could walk.";
const VALUES: Record<string, string[]> = { face: ["italic", "sans"], size: ["small", "large"], look: ["upright", "italic", "bold", "small-caps", "caps"], rule: ["below"], margins: ["narrow", "wide"], mark: ["bar", "rules"], place: ["deep", "center"], space: ["small", "large"], shade: ["black", "grey"], weight: ["thin", "medium", "thick"], align: ["left", "right"], figures: ["roman", "words"], border: ["hairline", "frame"], corners: ["round"], caption: ["small-caps", "plain-left"] };
const make: Record<ObjectKind, () => Block> = {
  text: () => ({ type: "text-block", blocks: [p(LINES), p(LINES)] }), inset: () => ({ type: "text-block", indent: 1, indentRight: 1, blocks: [p(LINES)] }), aligned: () => ({ type: "text-block", align: "center", blocks: [p("A line in the middle.")] }),
  sub1: () => ({ type: "heading", level: 2, content: [{ type: "text", text: "Of tides" }] }), sub2: () => ({ type: "heading", level: 3, content: [{ type: "text", text: "Of tides" }] }), sub3: () => ({ type: "heading", level: 4, content: [{ type: "text", text: "Of tides" }] }),
  quote: () => ({ type: "blockquote", blocks: [p(LINES)] }), verse: () => ({ type: "verse", lines: ["The salt road runs by night", "and only the bells", "know where it ends"].map((text) => [{ type: "text", text }]) }),
  ornament: () => ({ type: "scene-break" }), line: () => ({ type: "divider", look: "line", width: "half" }), number: () => ({ type: "internal-number" }),
  scene: () => ({ type: "text-block", look: "scene", blocks: [p("London"), p("1987")] }),
  picture: () => ({ type: "figure", assetId: "pic", alt: "A square", width: 30, caption: [{ type: "text", text: "A square" }] }),
};
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGOoqKgAIgYIBQAfFgSB8PLzOwAAAABJRU5ErkJggg==", "base64");
const pic = path.join(out, "pic.png");
fs.writeFileSync(pic, png);
const kinds = Object.keys(OBJECT_DEFAULTS) as ObjectKind[];
const section = (kind: ObjectKind, blocks: Block[]) => ({ id: kind, kind: "chapter" as const, matter: "body" as const, title: kind, label: "1", inToc: true, blocks });
const sections = kinds.map((kind) => {
  const d = OBJECT_DEFAULTS[kind] as unknown as Record<string, string>;
  const values = Object.keys(d).flatMap((k) => (kind === "number" && k === "look" ? ["plain", "dashes", "box"] : kind === "scene" && k === "look" ? ["none", "below", "short", "box", "shade", "dashes"] : kind === "scene" && k === "figures" ? ["arabic", "roman", "words"] : kind === "scene" && k === "numberAt" ? [] : k === "letter" ? ["book", "italic", "bold", "caps"] : kind.startsWith("sub") && k === "size" ? ["small", "medium", "large"] : VALUES[k]).filter((v) => v !== d[k]).map((v) => [k, v]));
  return section(kind, [make[kind](), p("As the book has it."), ...values.flatMap(([k, v]): Block[] => [{ ...make[kind](), own: { [kind]: { ...d, [k]: v } } } as Block, p(`${k}: ${v}.`)])]);
});
const book: Book = { meta: { title: "Objects", author: "Check", language: "en-GB", identifier: "urn:uuid:11111111-2222-4333-8444-555555555557" }, footnotes: {}, assets: { pic: { id: "pic", fileName: "pic.png", mediaType: "image/png", data: png } } as unknown as Book["assets"], sections };
const spec = { ...LIBRARY[0], id: "objects" };
const save = async (name: string, theme: ReturnType<typeof themeFromTemplate>) => {
  fs.writeFileSync(path.join(out, `${name}.epub`), await exportEpub(book, { theme }));
  fs.writeFileSync(path.join(out, `${name}.pdf`), (await exportPdf(book, { theme, trim: TRIM_SIZES["5.5x8.5"] })).pdf);
};
await save("own", themeFromTemplate(spec));
// The same choices as the book's own style.
await save("linked", themeFromTemplate({ ...spec, blocks: { text: { face: "sans", size: "small" }, quote: { face: "italic", size: "small", margins: "wide", mark: "bar" }, verse: { face: "italic", size: "normal", place: "center" }, ornament: { size: "large", space: "large", shade: "grey" }, line: { weight: "medium", shade: "black", align: "left", space: "large" }, number: { look: "dashes", figures: "words", size: "large", align: "center" }, sub1: { look: "caps", size: "small", rule: "below" }, picture: { border: "none", caption: "italic", corners: "round" } } }));
console.log(`${sections.length} kinds written to ${out}`);
