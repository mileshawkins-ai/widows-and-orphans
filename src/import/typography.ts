/**
 * Typographic clean-up applied on import: smart quotes, dashes, ellipses.
 * Runs over a whole paragraph's text at once so quotes that open in one run
 * (e.g. roman) and close in another (e.g. italic) are still paired correctly.
 */

const LEFT_D = "\u201C", RIGHT_D = "\u201D", LEFT_S = "\u2018", RIGHT_S = "\u2019";

export function smartenText(s: string): string {
  return s
    .replace(/\.\s?\.\s?\./g, "\u2026") // ... -> …
    .replace(/(\d)\s*--?\s*(\d)/g, "$1\u2013$2") // 1871--1903 -> en dash range
    .replace(/\s*---\s*/g, "\u2014") // --- -> —
    .replace(/(\S)\s*--\s*(\S)/g, "$1\u2014$2") // word--word / word -- word -> —
    .replace(/--/g, "\u2014");
}

/** Convert straight quotes; `prev` is the character before the string (for run boundaries). */
export function smartQuotes(s: string, prev = ""): string {
  let out = "";
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const before = i === 0 ? prev : s[i - 1];
    const opening = before === "" || /[\s(\[{\u2014\u2013\u201C\u2018-]/.test(before);
    if (c === '"') out += opening ? LEFT_D : RIGHT_D;
    else if (c === "'") {
      // Apostrophe inside a word (don't), or after a digit/letter -> right single.
      // Leading elision ('tis, '90s) is ambiguous; treat as apostrophe when followed by digits or known words.
      if (opening && !/^(tis|twas|em|cause|til|n|round)\b|^\d/i.test(s.slice(i + 1))) out += LEFT_S;
      else out += RIGHT_S;
    } else out += c;
  }
  return out;
}
