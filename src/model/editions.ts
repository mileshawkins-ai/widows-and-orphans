/** Which sections go into which edition: print, ebook, or (drafts) neither. */
import { sectionDepths } from "./outline.js";
import type { Book, Section } from "./types.js";

export const inEdition = (s: Pick<Section, "edition">, target: "print" | "ebook"): boolean => !s.edition || s.edition === target;

/**
 * The book as one edition has it. What was nested in a section that is left out moves up a
 * level, so it doesn't end up inside the part before. The same book when nothing is left out.
 */
export function editionOf<B extends Pick<Book, "sections">>(book: B, target: "print" | "ebook"): B {
  if (book.sections.every((s) => inEdition(s, target))) return book;
  const depths = sectionDepths(book.sections);
  const out: Section[] = [];
  /** Depths of the left-out sections that enclose the current one. */
  let gone: number[] = [], matter = "";
  book.sections.forEach((s, i) => {
    if (s.matter !== matter) { gone = []; matter = s.matter; }
    gone = gone.filter((d) => d < depths[i]);
    if (inEdition(s, target)) out.push({ ...s, depth: depths[i] - gone.length });
    else gone.push(depths[i]);
  });
  if (!out.length) throw new Error(`Nothing to show: every section is a draft or left out of the ${target === "print" ? "print book" : "ebook"}.`);
  return { ...book, sections: out };
}
