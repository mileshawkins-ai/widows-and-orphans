/**
 * Where each kind of element is used in the book, in reading order: for the counts in the Styles
 * tab and for stepping through them in the preview.
 */
import { kindOf, ownFor, type BlockStyles, type OwnKind } from "../themes/block-styles.js";
import type { Block, Section } from "./types.js";

/** Kinds of element: those that have a look of their own, lists told apart, and the parts of a section's opening. */
export type ElementKind = Exclude<OwnKind, "list"> | "bullets" | "numbers" | "heading" | "subtitle" | "opening" | "part" | "matter";

export interface Instance {
  /** The section, and the top-level block in it; -1 for something in the section's opening. */
  id: string;
  block: number;
  /** What to look for there in the book's pages, and which of those it is. */
  sel: string;
  nth: number;
  /** It has a look of its own, so the book's style doesn't change it. */
  own: boolean;
}

const SELECTOR: Record<Exclude<ElementKind, "heading" | "subtitle" | "opening" | "part" | "matter">, string> = {
  text: ".lb-tblock", inset: ".lb-tblock", aligned: ".lb-tblock", callout: ".lb-tblock", note: ".lb-tblock", chat: ".lb-tblock", scene: ".lb-tblock",
  sub1: "h2", sub2: "h3", sub3: "h4", quote: "blockquote", verse: ".lb-verse", table: "table", bullets: "ul", numbers: "ol",
  ornament: ".lb-scene-break:not(.lb-scene-plain)", line: "hr", number: ".lb-inum", picture: "figure",
};
/** Pages before and after the story that open with a heading. */
const HEADED: Section["kind"][] = ["uncategorized", "acknowledgements", "about-author", "also-by", "testimonials"];

export function instances(sections: Section[]): Partial<Record<ElementKind, Instance[]>> {
  const out: Partial<Record<ElementKind, Instance[]>> = {};
  const add = (kind: ElementKind, at: Omit<Instance, "own">, own = false) => (out[kind] ??= []).push({ ...at, own });
  for (const s of sections) {
    const open = (kind: ElementKind, sel: string, own = false) => add(kind, { id: s.id, block: -1, sel, nth: 0 }, own);
    if ((s.kind === "part" || s.kind === "volume") && !s.hideHeading) open("part", ".lb-part-head");
    if (s.kind === "chapter") {
      if (!s.hideHeading) open("heading", ".lb-chapter-head", !!s.ownHeading);
      if (s.blocks.some((b) => (b.type === "paragraph" && !b.role) || (b.type === "text-block" && !b.look && !b.hidden))) open("opening", ".lb-opening");
    } else if (HEADED.includes(s.kind) && s.title && !s.hideHeading) open("matter", ".lb-chapter-head, .lb-section-title");
    if (s.subtitle && !s.hideHeading) open("subtitle", ".lb-subtitle");
    s.blocks.forEach((top, block) => {
      const seen: Record<string, number> = {};
      const walk = (b: Block) => {
        // A hidden block isn't in the book.
        if (b.type === "text-block" && b.hidden) return;
        const kind = kindOf(b);
        if (kind) {
          const k = (kind === "list" ? ((b as { ordered?: boolean }).ordered ? "numbers" : "bullets") : kind) as keyof typeof SELECTOR;
          const sel = SELECTOR[k], nth = seen[sel] ?? 0;
          seen[sel] = nth + 1;
          add(k, { id: s.id, block, sel, nth }, !!ownFor(kind, (b as { own?: Partial<BlockStyles> }).own));
        }
        if (b.type === "list") b.items.forEach((it) => it.forEach(walk));
        else if (b.type === "table") b.rows.forEach((r) => r.forEach((c) => c.blocks.forEach(walk)));
        else if (b.type === "blockquote" || b.type === "text-block") b.blocks.forEach(walk);
      };
      walk(top);
    });
  }
  return out;
}
