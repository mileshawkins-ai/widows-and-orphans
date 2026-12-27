/**
 * Changing a section's type, drafts and one-edition sections, and title pages as blocks.
 * Run: npx tsx scripts/check-kinds.ts
 */
import { asKind, changeKind, KIND_GROUPS, showsTitle } from "../src/model/change-kind.js";
import { editionOf } from "../src/model/editions.js";
import { fixDepths, renumber } from "../src/model/outline.js";
import { addField, detailsFrom, fieldOf, followDetails, titleBlocks } from "../src/model/title-blocks.js";
import { tocEntries } from "../src/model/toc.js";
import type { Block, Book, BookMeta, Section, SectionKind } from "../src/model/types.js";
import { renderSectionContent } from "../src/render/sections.js";
import { themeForSettings } from "../src/themes/index.js";

let failed = 0;
const ok = (yes: unknown, what: string) => { console.log(`${yes ? "ok  " : "FAIL"} ${what}`); if (!yes) failed++; };
const p = (t: string): Block => ({ type: "paragraph", content: [{ type: "text", text: t }] });
const meta: BookMeta = { title: "The Salt Road", subtitle: "A Novel", author: "Ann Author", publisher: "Press", language: "en-GB" } as BookMeta;
const sec = (id: string, kind: SectionKind, matter: Section["matter"], more: Partial<Section> = {}): Section => ({ id, kind, matter, inToc: true, blocks: [], ...more });

// Every type into every other: nothing typed is lost, and back again it is as it was.
const kinds: SectionKind[] = [...KIND_GROUPS.flat(), "uncategorized"];
let lost = "", changed = "";
for (const from of [...kinds, "full-page-image" as const]) for (const to of kinds) {
  const words = ["My own title", "My own subtitle", "Body words", "My own author"];
  const hasSub = ["chapter", "part", "volume", "uncategorized", "acknowledgements", "about-author", "also-by"].includes(from);
  const s = sec("x", from, "body", { title: words[0], ...(hasSub ? { subtitle: words[1], author: words[3] } : {}), blocks: [p(words[2])], ...(from === "full-page-image" ? { image: { assetId: "pic", alt: "A picture", bleed: false, spread: false } } : {}) });
  const t = asKind(s, to, meta);
  const all = JSON.stringify([t.title, t.subtitle, t.author, t.blocks]);
  for (const w of [words[0], ...(hasSub ? [words[1], words[3]] : []), words[2], ...(from === "full-page-image" ? ["pic"] : [])]) if (!all.includes(w)) lost += ` ${from}>${to}:${w}`;
  const b = asKind(t, from, meta);
  if (showsTitle(from) && from !== to && (b.title !== s.title || b.subtitle !== s.subtitle || b.author !== s.author || JSON.stringify(b.blocks.filter((x) => !fieldOf(x))) !== JSON.stringify(s.blocks))) changed += ` ${from}>${to}`;
}
ok(!lost, `no words are lost in any change of type${lost}`);
ok(!changed, `changing back restores title, subtitle, author and text${changed}`);
ok(asKind(sec("d", "dedication", "front", { title: "Dedication", blocks: [p("For you")] }), "chapter", meta).title === undefined, "a name the app gave is not taken for the author's");

// Places
const book = fixDepths([
  sec("tp", "title-page", "front"), sec("cr", "copyright", "front"), sec("toc", "toc", "front"),
  sec("p1", "part", "body"), sec("c1", "chapter", "body", { depth: 1 }), sec("c2", "chapter", "body", { depth: 1 }),
  sec("ack", "acknowledgements", "back"),
]);
const ids = (x: Section[]) => x.map((s) => `${s.id}${s.depth ? `/${s.depth}` : ""}`).join(" ");
ok(ids(changeKind(book, "c2", "dedication", meta)) === "tp cr c2 toc p1 c1/1 ack", "a chapter turned dedication goes after the copyright page");
ok(ids(changeKind(book, "c1", "half-title", meta)) === "c1 tp cr toc p1 c2/1 ack", "a half title goes first");
ok(ids(changeKind(book, "ack", "chapter", meta)) === "tp cr toc p1 c1/1 c2/1 ack/1", "back matter turned chapter goes to the end of the body, beside the last chapter");
ok(ids(changeKind(book, "c1", "about-author", meta)) === "tp cr toc p1 c2/1 ack c1", "about the author goes after the acknowledgements");
ok(ids(changeKind(book, "p1", "chapter", meta)) === "tp cr toc p1 c1 c2 ack", "a part turned chapter lets its chapters out");
ok(ids(changeKind(book, "p1", "epigraph", meta)) === "tp cr p1 toc c1 c2 ack", "a part turned epigraph leaves its chapters in the body");
ok(ids(changeKind(book, "c2", "uncategorized", meta)) === "tp cr toc p1 c1/1 c2/1 ack", "a plain section stays where it was");
ok(ids(changeKind(book, "c2", "part", meta)) === "tp cr toc p1 c1/1 c2 ack", "a chapter turned part comes out of its part");

// Editions
const mixed: Section[] = book.map((s) => ({ ...s, edition: s.id === "p1" ? "ebook" as const : s.id === "c1" ? "draft" as const : undefined }));
ok(ids(editionOf({ sections: mixed }, "print").sections) === "tp cr toc c2 ack", "print leaves out drafts and ebook-only sections; what was inside moves up");
ok(ids(editionOf({ sections: mixed }, "ebook").sections) === "tp cr toc p1 c2/1 ack", "the ebook has its own sections, not the drafts");
const n = renumber(mixed.map((s) => (s.kind === "chapter" ? { ...s, label: "9", title: "T" } : s)));
ok(n.find((s) => s.id === "c1")!.label === undefined && n.find((s) => s.id === "c2")!.label === "1", "drafts are not counted");
ok(!tocEntries({ sections: mixed } as Book).some((e) => e.section.id === "c1"), "nor listed in the contents");
let said = "";
try { editionOf({ sections: [sec("a", "chapter", "body", { edition: "draft" })] }, "print"); } catch (e) { said = (e as Error).message; }
ok(/draft/.test(said), "a book of drafts only says so");

// Title pages
const theme = themeForSettings(undefined, { templates: [], components: [], textStyles: [] } as never);
const ctx = { book: { meta, sections: book, footnotes: {}, assets: {} } as unknown as Book, theme, target: "print" as const, notes: [] };
const plainPage = renderSectionContent(sec("tp", "title-page", "front"), ctx);
ok(plainPage === renderSectionContent(sec("tp", "title-page", "front", { blocks: titleBlocks("title-page", meta) }), ctx), "a title page prints the same with its blocks as before it had any");
ok(/<h1 class="lb-book-title [^"]*">The Salt Road<\/h1>/.test(plainPage) && /lb-book-publisher/.test(plainPage), "with title and publisher in place");
const own = titleBlocks("title-page", meta);
(own[0] as { blocks: Block[] }).blocks = [{ type: "paragraph", content: [{ type: "text", text: "The Salt" }, { type: "line-break" }, { type: "text", text: "Road" }] }];
Object.assign(own[0], { align: "left", spaceAbove: 2 });
const page = sec("tp", "title-page", "front", { blocks: own });
ok(/The Salt<br\s?\/>Road/.test(renderSectionContent(page, ctx)), "a line broken by hand prints so");
ok(!Object.keys(detailsFrom(page, meta)).length, "and doesn't change the book's title");
ok(followDetails(page, meta, meta) === null, "nor is it undone by the title");
const next = followDetails(page, meta, { ...meta, title: "Salt", subtitle: undefined })!;
ok(JSON.stringify(next).includes('"Salt"') && next.length === 3 && (next[0] as { align?: string }).align === "left", "a new title keeps the block's setting; a cleared subtitle goes");
ok(addField(next, "subtitle", "X").map(fieldOf).join() === "title,subtitle,author,publisher", "a subtitle set again returns to its place");
process.exit(failed ? 1 : 0);
