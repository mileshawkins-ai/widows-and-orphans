/**
 * The author's own note tags: small markers on the right edge of the editor's page, each beside a line
 * of the text, with or without a note. They are kept with their section in the project file and are
 * never part of the book: neither the print PDF nor the ebook knows them.
 */
import type { Block, NoteTag, Section } from "./types.js";
import { isNumbered, renumber } from "./outline.js";

export const TAG_COLOURS = [
  { id: "sand", name: "Sand", fill: "#f4ead0", line: "#c3b083" },
  { id: "rose", name: "Rose", fill: "#f5dfd9", line: "#cda298" },
  { id: "sage", name: "Sage", fill: "#dfead8", line: "#9fb592" },
  { id: "sky", name: "Sky", fill: "#dce8f4", line: "#97b0ca" },
  { id: "lilac", name: "Lilac", fill: "#e8e1f1", line: "#b2a3c8" },
  { id: "stone", name: "Stone", fill: "#ebe8e1", line: "#b3ac9d" },
] as const;
export type TagColour = (typeof TAG_COLOURS)[number];
export const colourOf = (t: Pick<NoteTag, "colour">): TagColour => TAG_COLOURS.find((c) => c.id === t.colour) ?? TAG_COLOURS[0];

/** Down the page. */
export const inOrder = (tags: NoteTag[] | undefined): NoteTag[] => [...(tags ?? [])].sort((a, b) => a.block - b.block || a.at - b.at);

/** Tags after the blocks of their section were put together anew: each stays with its block. */
export function retag(tags: NoteTag[] | undefined, was: Block[], now: Block[]): NoteTag[] | undefined {
  return tags?.map((t) => {
    if (t.block < 0) return t;
    const i = now.indexOf(was[t.block]);
    return i >= 0 ? { ...t, block: i } : { ...t, block: Math.min(t.block, Math.max(0, now.length - 1)), at: 0 };
  });
}

/** a, b, c ... z, aa, ab ... */
export function letters(n: number): string {
  let s = "";
  for (let i = n + 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(97 + ((i - 1) % 26)) + s;
  return s;
}

const ROMAN: [number, string][] = [[100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
const roman = (n: number) => { let s = ""; for (const [v, r] of ROMAN) while (n >= v) { s += r; n -= v; } return s; };

/**
 * The code of every tag: the chapter's number and a letter that counts down the chapter (1a, 1b, 2a). A
 * part has its number in Roman figures (IIa); any other section the first letter of its name (Pa for a
 * prologue), with a figure when another one has that letter already (P2a).
 */
export function tagCodes(sections: Section[], autoNumber: boolean, nameOf: (s: Section) => string): Map<string, string> {
  const nums = autoNumber ? renumber(sections) : sections;
  const count: Record<string, number> = {}, used = new Set<string>(), lead = new Map<string, string>(), out = new Map<string, string>();
  sections.forEach((s, i) => {
    if (!isNumbered(nums[i]) || s.edition === "draft" || (s.kind !== "chapter" && s.kind !== "part")) return;
    const n = (count[s.kind] = Number(nums[i].label) || (count[s.kind] ?? 0) + 1);
    const code = s.kind === "part" ? roman(n) : String(n);
    // Numbers that start again (typed in by hand, in another volume) are told apart below.
    if (!used.has(code)) { used.add(code); lead.set(s.id, code); }
  });
  for (const s of sections) {
    if (!s.tags?.length) continue;
    let code = lead.get(s.id);
    if (!code) {
      const first = nameOf(s).match(/\p{L}/u)?.[0].toUpperCase() ?? "S";
      code = first;
      for (let n = 2; used.has(code); n++) code = `${first}${n}`;
      used.add(code);
    }
    inOrder(s.tags).forEach((t, n) => out.set(t.id, code + letters(n)));
  }
  return out;
}
