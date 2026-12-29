/**
 * Changing what a section is: a chapter into a dedication, a preface into a title page...
 *
 * Nothing the author typed is lost. Where the new type has no place for a title or subtitle,
 * the words go to the top of the text; a picture page's picture becomes a figure there. The
 * section moves to where its new type stands in a book.
 */
import { retag } from "./note-tags.js";
import { fixDepths, isNumbered, subtreeRange } from "./outline.js";
import { fieldOf, fieldsFor, titleBlocks } from "./title-blocks.js";
import { plainText, type Block, type BookMeta, type HeadPart, type Matter, type Section, type SectionKind } from "./types.js";

/** The types offered, in groups. A plain section (a foreword, a glossary) is made in the Add menu, not by a change of type. Full-page images, the contents and the notes are pages of their own making. */
export const KIND_GROUPS: SectionKind[][] = [
  ["chapter"],
  ["part", "volume"],
  ["half-title", "title-page", "copyright", "dedication", "epigraph", "testimonials"],
  ["acknowledgements", "about-author", "also-by"],
];
/** Made by the app from the rest of the book: nothing in them to turn into something else. */
export const isAutomatic = (k: SectionKind) => k === "toc" || k === "endnotes";

export const NOT_IN_TOC: SectionKind[] = ["half-title", "title-page", "copyright", "toc", "full-page-image", "testimonials", "dedication", "epigraph"];
/** The names sections get by themselves: not the author's words. */
const GIVEN: Partial<Record<SectionKind, string[]>> = {
  "half-title": ["Half title", "Half Title"], "title-page": ["Title page", "Title Page"], copyright: ["Copyright"], dedication: ["Dedication"], epigraph: ["Epigraph"],
  testimonials: ["Testimonials"], uncategorized: ["New section"], "full-page-image": ["Full-page image"],
  part: ["Part"], volume: ["Volume"],
  acknowledgements: ["Acknowledgements"], "about-author": ["About the author", "About the Author"], "also-by": ["Also by"],
};
/** Titles that new sections of a type start with, where the title is printed. */
const START_TITLE: Partial<Record<SectionKind, string>> = { uncategorized: "New section", acknowledgements: "Acknowledgements", "about-author": "About the Author", "also-by": "Also by" };

/** Types whose title is printed on the page (or, for testimonials, stands above the quotations). */
/** Kinds that can't print a name above their text: the page is something else altogether. */
export const NAMELESS: SectionKind[] = ["half-title", "title-page", "full-page-image"];
/** Whether a section's name is printed on its page. */
export const headingShown = (s: Pick<Section, "kind" | "hideHeading">) => !NAMELESS.includes(s.kind) && (s.hideHeading === undefined ? showsTitle(s.kind) : !s.hideHeading);
/** Whether one part of a heading is left blank by itself. Only headings that have several parts can do that. */
export const partHidden = (s: Pick<Section, "kind" | "hide" | "emptyHeading">, part: HeadPart) => !!s.emptyHeading || (showsSubtitle(s.kind) && !!s.hide?.includes(part));
export const showsTitle = (k: SectionKind) => !["half-title", "title-page", "copyright", "dedication", "epigraph", "full-page-image"].includes(k);
/** Kinds with room under and over their title: for a subtitle, an author and an icon. */
export const showsSubtitle = (k: SectionKind) => ["chapter", "part", "volume", "uncategorized", "acknowledgements", "about-author", "also-by"].includes(k);

const line = (text: string): Block => ({ type: "paragraph", content: [{ type: "text", text }] });
const isLine = (b: Block | undefined, text: string) => b?.type === "paragraph" && plainText(b.content) === text;

/** The section as another type, in place. */
export function asKind(s: Section, kind: SectionKind, meta: BookMeta): Section {
  if (s.kind === kind) return s;
  const out: Section = { ...s, kind, inToc: !NOT_IN_TOC.includes(kind), start: undefined, lookId: undefined, layout: undefined, look: undefined, vAlign: undefined, hideHeading: undefined, emptyHeading: undefined };
  let blocks = [...s.blocks];
  // A title page's own blocks belong to the book's details, which stay where they are.
  if (fieldsFor(s.kind).length) blocks = blocks.filter((b) => !fieldOf(b));
  const given = (GIVEN[s.kind] ?? []).includes(s.title ?? "");
  let title = given ? undefined : s.title?.trim() || undefined;
  let subtitle = showsSubtitle(s.kind) ? s.subtitle?.trim() || undefined : undefined;
  // Words an earlier change put into the text go back to their place, if they are still there.
  const was = { ...s.moved };
  if (was.title && !title && showsTitle(kind) && isLine(blocks[0], was.title)) {
    title = was.title; blocks.shift(); was.title = undefined;
  }
  if (was.subtitle && !subtitle && !was.title && showsSubtitle(kind) && isLine(blocks[0], was.subtitle)) {
    subtitle = was.subtitle; blocks.shift(); was.subtitle = undefined;
  }
  let author = showsSubtitle(s.kind) ? s.author?.trim() || undefined : undefined;
  if (was.author && !author && !was.title && !was.subtitle && showsSubtitle(kind) && isLine(blocks[0], was.author)) {
    author = was.author; blocks.shift(); was.author = undefined;
  }
  const top: Block[] = [];
  if (title && !showsTitle(kind)) { top.push(line(title)); was.title = title; title = undefined; }
  if (subtitle && !showsSubtitle(kind)) { top.push(line(subtitle)); was.subtitle = subtitle; subtitle = undefined; }
  if (author && !showsSubtitle(kind)) { top.push(line(author)); was.author = author; author = undefined; }
  if (s.kind === "full-page-image" && s.image?.assetId) top.push({ type: "figure", assetId: s.image.assetId, alt: s.image.alt });
  out.blocks = [...(fieldsFor(kind).length ? titleBlocks(kind, meta) : []), ...top, ...blocks];
  out.tags = retag(s.tags, s.blocks, out.blocks);
  out.title = title ?? START_TITLE[kind] ?? (showsTitle(kind) ? undefined : GIVEN[kind]?.at(-1));
  out.subtitle = subtitle;
  out.author = author;
  out.moved = was.title || was.subtitle || was.author ? { title: was.title, subtitle: was.subtitle, author: was.author } : undefined;
  if (kind !== "full-page-image") out.image = undefined;
  // A chapter that was counted is counted again; "unnumbered" is a choice for chapters and parts only.
  if (!["chapter", "part", "volume"].includes(kind)) { out.hideLabel = undefined; if (isNumbered(s) && s.numbered === undefined) out.label = undefined; }
  return out;
}

const FRONT: SectionKind[] = ["half-title", "testimonials", "title-page", "copyright", "dedication", "epigraph", "toc"];
const BACK: SectionKind[] = ["endnotes", "acknowledgements", "about-author", "also-by"];
export function homeOf(k: SectionKind): Matter | undefined {
  return FRONT.includes(k) ? "front" : BACK.includes(k) ? "back" : ["chapter", "part", "volume"].includes(k) ? "body" : undefined;
}

/**
 * Change a section's type and put it where that type stands: a title page among the first
 * pages, a chapter from the front matter at the end of the body. A section already in the
 * right part of the book stays where it is, except in the front matter, which has an order.
 */
export function changeKind(sections: Section[], id: string, kind: SectionKind, meta: BookMeta): Section[] {
  let all = fixDepths(sections);
  let i = all.findIndex((x) => x.id === id);
  if (i < 0 || all[i].kind === kind) return sections;
  const from = all[i], next = asKind(from, kind, meta);
  const home = homeOf(kind);
  const [, end] = subtreeRange(all, i);
  const holds = kind === "part" || kind === "volume";
  const leaves = (home !== undefined && home !== from.matter) || home === "front";
  // What was inside a part that is one no longer moves up a level.
  if (!holds || leaves) all = all.map((x, k) => (k > i && k < end ? { ...x, depth: x.depth! - 1 } : x));
  if (!leaves) {
    // A part can't stand inside a part, nor a volume inside anything: it comes out, and what followed it there follows it now.
    let depth = from.depth!;
    if (holds) {
      for (let k = i - 1; k >= 0 && all[k].matter === from.matter; k--) {
        if (all[k].depth! < depth) { if (kind === "volume" || all[k].kind === "part") depth = all[k].depth!; else break; }
      }
    }
    all[i] = { ...next, depth };
    return fixDepths(all);
  }
  all.splice(i, 1);
  next.matter = home!;
  next.depth = 0;
  const rank = home === "front" ? FRONT : BACK;
  let at = -1;
  if (home === "body") {
    const last = all.map((x) => x.matter).lastIndexOf("body");
    at = last >= 0 ? last + 1 : all.filter((x) => x.matter === "front").length;
    // Beside the last chapter, or inside a part that has none yet.
    if (last >= 0 && kind === "chapter") next.depth = all[last].kind === "part" || all[last].kind === "volume" ? all[last].depth! + 1 : all[last].depth;
  } else {
    // After the last page that comes before it by custom; pages of other kinds keep their places.
    const mine = rank.indexOf(kind);
    all.forEach((x, k) => { if (x.matter === home && rank.includes(x.kind) && rank.indexOf(x.kind) <= mine) at = k + 1; });
    if (at < 0) at = all.findIndex((x) => x.matter === home);
    if (at < 0) { i = all.map((x) => x.matter).lastIndexOf("body"); at = home === "front" ? 0 : i < 0 ? all.length : i + 1; }
  }
  all.splice(at, 0, next);
  return fixDepths(all);
}
