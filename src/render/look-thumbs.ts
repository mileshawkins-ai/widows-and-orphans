/**
 * The gallery's small pages: a section's own text in each of its layouts, set with the
 * book's real print styles, so a thumbnail shows what the layout prints.
 */
import type { Block, Book, Section, SectionKind, SectionLook } from "../model/types.js";
import { layoutsOf } from "../model/looks.js";
import { baseCss } from "../themes/base.js";
import type { Theme } from "../themes/theme.js";
import type { TrimSize } from "../export/trims.js";
import { prepareBook, renderSectionContent, sectionClasses } from "./sections.js";
import type { RenderContext } from "./html.js";

export interface LookThumbs {
  /** For a shadow root whose page is `.wao-page`. */
  css: string;
  /** Page size and margins, in CSS pixels. */
  page: { width: number; height: number; top: number; right: number; bottom: number; left: number };
  items: { id: string; html: string }[];
}

/** A saved style to show beside the ready-made ones. */
export interface SavedLook { id: string; look: SectionLook }

const para = (text: string): Block => ({ type: "paragraph", content: [{ type: "text", text }] });
/** Shown in the thumbnails while the section is still empty. */
const SAMPLE: Partial<Record<SectionKind, Block[]>> = {
  dedication: [para("For everyone who waited")],
  epigraph: [para("Every road is a story told by those who walked it."), para("A traveller\u2019s saying")],
  testimonials: ["A book to read slowly.", "Vivid, exact and humane.", "I did not want it to end."].map((t): Block => ({ type: "blockquote", blocks: [para(t)] })),
};
const PROSE = [para("The text of this section will appear here, set in the layout you choose. It runs over a few lines, so that you can see how the paragraphs and the margins will look on the page."), para("A second paragraph follows the first.")];

const hasText = (blocks: Block[]) => /"text":"[^"]*\S/.test(JSON.stringify(blocks));

export function lookThumbs(input: Book, sectionId: string, theme: Theme, trim: TrimSize, saved: SavedLook[] = []): LookThumbs {
  const book = prepareBook(input);
  const s = book.sections.find((x) => x.id === sectionId);
  const m = book.settings?.margins ?? trim.margins;
  const px = (inches: number) => Math.round(inches * 96);
  const page = { width: px(trim.widthIn), height: px(trim.heightIn), top: px(m.top), right: px(m.outside), bottom: px(m.bottom), left: px(m.inside) };
  if (!s) return { css: "", page, items: [] };
  const ctx: RenderContext = { book, theme, target: "print", notes: [] };
  const generated: SectionKind[] = ["title-page", "half-title", "toc", "endnotes", "copyright", "part", "volume"];
  const blocks = generated.includes(s.kind) || hasText(s.blocks) ? s.blocks : SAMPLE[s.kind] ?? PROSE;
  const render = (id: string, look: Partial<Section>) => {
    const v: Section = { ...s, blocks, ...look };
    return { id, html: `<section class="${sectionClasses(v)}">${renderSectionContent(v, ctx)}</section>` };
  };
  const size = book.settings?.fontSize ?? theme.bodySize(trim.widthIn);
  // The styles' "body" and "html" rules go to the small page itself.
  const css = `${baseCss("print")}\n${theme.css("print")}`.replace(/(^|[\n}])\s*(?:body|html)\s*\{/g, "$1 .wao-page {");
  return {
    css: `${css}
.wao-page { font-size: ${size}pt; ${book.settings?.lineHeight ? `line-height: ${book.settings.lineHeight};` : ""} color: #1f1f1f; text-align: left; white-space: normal; }`,
    page,
    items: [
      ...layoutsOf(s.kind).map((l) => render(l.id, { layout: l.id })),
      ...saved.map((x) => render(x.id, { layout: "custom", look: x.look })),
    ],
  };
}
