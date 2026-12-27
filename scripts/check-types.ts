/**
 * Type details of every part that can be designed, as the book's style and on unlinked blocks, as a
 * PDF and an EPUB. Usage: npx tsx scripts/check-types.ts <outDir>
 */
import fs from "node:fs";
import path from "node:path";
import type { Block, Book } from "../src/model/types.js";
import { exportEpub } from "../src/export/epub.js";
import { exportPdf } from "../src/export/pdf.js";
import { TRIM_SIZES } from "../src/export/trims.js";
import { themeFromTemplate } from "../src/themes/template-theme.js";
import { BUILT_IN_COMPONENTS, LIBRARY, type HeadingComponent, type TemplateSpec } from "../src/themes/templates.js";
import { BLOCK_STYLE_DEFAULTS, bookParts, type BlockStyles, type OwnKind } from "../src/themes/block-styles.js";
import { SECTION_PARTS, type SectionType } from "../src/themes/section-styles.js";
import type { TypeFont, TypeSpec, TypeSpecs } from "../src/themes/type-spec.js";

const out = path.resolve(process.argv[2] ?? "out");
fs.mkdirSync(out, { recursive: true });
const p = (text: string, more = {}): Block => ({ type: "paragraph", content: [{ type: "text", text }], ...more }) as Block;
const LINES = "The first of the fishermen came down at 05.40 to the difficult part of the path, where the tide came in faster than a man could walk.";
const cell = (t: string) => ({ blocks: [p(t)] });
const tb = (more: object, ...blocks: Block[]) => ({ type: "text-block", blocks, ...more }) as Block;
const sub = (level: number) => ({ type: "heading", level, content: [{ type: "text", text: "Of tides" }] }) as Block;
const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGOoqKgAIgYIBQAfFgSB8PLzOwAAAABJRU5ErkJggg==", "base64");
const make: Record<OwnKind, Block[]> = {
  list: [{ type: "list", ordered: false, items: [[p(LINES)], [p("Bread")]] } as Block, { type: "list", ordered: true, items: [[p(LINES)], [p("Bread")]] } as Block],
  table: [{ type: "table", headerRows: 1, rows: [["Tide", "Time"], ["High", "05.40"], ["Low", "11.52"]].map((r) => r.map(cell)) } as Block],
  callout: [tb({ callout: true }, p(LINES), p(LINES))], note: [tb({ look: "note" }, p(LINES), p("T.", { role: "signature" }))], chat: [tb({ look: "chat" }, p("Tomas", { role: "attribution" }), p("Where are you?"), p("On the road", { align: "right" }))],
  text: [tb({}, p(LINES), p(LINES))], inset: [tb({ indent: 1, indentRight: 1 }, p(LINES))], aligned: [tb({ align: "center" }, p(LINES))], sub1: [sub(2)], sub2: [sub(3)], sub3: [sub(4)],
  quote: [{ type: "blockquote", blocks: [p(LINES), p(LINES), p("A sailor", { role: "attribution" })] } as Block], verse: [{ type: "verse", lines: [[{ type: "text", text: "Lend the tide a lantern" }], [{ type: "text", text: "lend the tide a line" }]] } as Block],
  scene: [tb({ look: "scene" }, p("London"), p("1987"))], ornament: [{ type: "scene-break" } as Block], line: [{ type: "divider" } as Block], number: [{ type: "internal-number" } as Block], picture: [{ type: "figure", assetId: "pic", alt: "A square", width: 30, caption: [{ type: "text", text: "A square" }] } as Block],
};
const FONTS: TypeFont[] = ["lora", "crimson-pro", "cormorant-garamond", "libre-baskerville", "source-sans-3", "mono", "type", "hand", "flowing", "neat"];
let turn = 0;
const spec = (): TypeSpec => ({ font: FONTS[turn++ % FONTS.length], size: 1.1, weight: 600, italic: turn % 2 === 0, caps: (["none", "small", "all"] as const)[turn % 3], tracking: 40, words: 130, leading: 1.5, shade: 60, kerning: false, ligatures: false, tabular: true, align: "left", first: 1, left: 2, right: 1, before: 1.5, after: 1.5, gap: 0.5, hyphens: false });
const specs = (parts: object): TypeSpecs => Object.fromEntries(Object.keys(parts).map((k) => [k, spec()]));
const kinds = Object.keys(BLOCK_STYLE_DEFAULTS) as OwnKind[];
const blocks = Object.fromEntries(kinds.map((k) => [k, { ...BLOCK_STYLE_DEFAULTS[k], type: specs(bookParts(k)) }])) as unknown as BlockStyles;
const heading: HeadingComponent = { ...(BUILT_IN_COMPONENTS[0] as HeadingComponent), id: "own", name: "Own", builtIn: false, type: { label: spec(), title: spec() } };
const chapter = (id: string, list: Block[], more = {}) => ({ id, kind: "chapter" as const, matter: "body" as const, title: id, label: "1", subtitle: "In which the tide turns", inToc: true, blocks: list, ...more });
const all = kinds.flatMap((k) => [...structuredClone(make[k]), p(`After ${k}.`)]);
const book: Book = { meta: { title: "Types", author: "Check", language: "en-GB", identifier: "urn:uuid:11111111-2222-4333-8444-555555555558" }, footnotes: {}, assets: { pic: { id: "pic", fileName: "pic.png", mediaType: "image/png", data: png } } as unknown as Book["assets"], sections: [
  { id: "part", kind: "part", matter: "body", title: "The Coast", label: "1", inToc: true, blocks: [] },
  chapter("linked", [p(LINES), ...all]),
  chapter("own", [p(LINES), ...all.map((b) => { const k = kinds.find((x) => make[x].some((m) => JSON.stringify(m) === JSON.stringify(b))); return k ? ({ ...b, own: { [k]: blocks[k] } } as Block) : b; })], { ownHeading: heading }),
  { id: "ack", kind: "acknowledgements", matter: "back", title: "Acknowledgements", inToc: true, blocks: [p(LINES)] },
] };
const save = async (name: string, s: TemplateSpec) => {
  const theme = themeFromTemplate(s, [heading, { kind: "scene-break", id: "stars", name: "Stars", glyph: "* * *", size: 1.2, type: { main: spec() } }]);
  fs.writeFileSync(path.join(out, `${name}.epub`), await exportEpub(book, { theme }));
  fs.writeFileSync(path.join(out, `${name}.pdf`), (await exportPdf(book, { theme, trim: TRIM_SIZES["5.5x8.5"] })).pdf);
};
await save("plain", { ...LIBRARY[0], id: "plain" });
const types = Object.fromEntries((Object.keys(SECTION_PARTS) as SectionType[]).map((k) => [k, k === "body" ? { main: { tracking: 5, words: 110, align: "left", first: 2 } as TypeSpec } : specs(SECTION_PARTS[k])]));
await save("designed", { ...LIBRARY[0], id: "designed", heading: "own", sceneBreak: "stars", blocks, sections: { types } });
console.log(`written to ${out}`);
process.exit(0);
