/**
 * Reading heading lines: "Chapter Twenty-One: The Tide", "PART II", "7", "3. The Letter",
 * "Acknowledgments". Text only; whether a line really is a heading is decided in recognise.ts.
 */
import type { SectionKind } from "../model/types.js";
import { toRoman } from "./paragraphs.js";

export interface Heading {
  type: "chapter" | "part" | "book" | "volume" | "number" | "numbered-title" | "named";
  n?: number;
  /** The number as typed: "12", "XII", "Twelve". */
  label?: string;
  /** Title on the same line. */
  title?: string;
  // named sections only:
  kind?: SectionKind;
  /** Where it belongs: always in the body, or before / after it depending on where it stands. */
  place?: "body" | "ends";
  /** Clear enough to be a heading without any formatting. */
  strong?: boolean;
}

const ONES = "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(" ");
const TENS = "_ _ twenty thirty forty fifty sixty seventy eighty ninety".split(" ");
const ORDINALS = "_ first second third fourth fifth sixth seventh eighth ninth tenth eleventh twelfth thirteenth fourteenth fifteenth sixteenth seventeenth eighteenth nineteenth twentieth".split(" ");
const ELSEWHERE: string[][] = [
  "eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf".split(" "),
  "un deux trois quatre cinq six sept huit neuf dix onze douze".split(" "),
  "uno dos tres cuatro cinco seis siete ocho nueve diez once doce".split(" "),
];

/** Reads a number at the start of a line; returns it with the length used. */
export function leadingNumber(s: string): { n: number; length: number } | null {
  let m = s.match(/^\d{1,3}(?![\d\w])/);
  if (m) return { n: Number(m[0]), length: m[0].length };
  // Number words, longest reading first: "One Hundred and Twelve", "Twenty-One", "Two".
  const words = [...s.matchAll(/[\p{L}]+/gu)].slice(0, 5);
  let n = 0, length = 0, last = 1000;
  for (const w of words) {
    if (length && !/^[\s\u00a0-]+$/.test(s.slice(length, w.index))) break;
    const t = w[0].toLowerCase();
    const end = w.index! + w[0].length;
    if (w.index !== 0 && !length) break;
    const one = ONES.indexOf(t), ten = TENS.indexOf(t), ord = ORDINALS.indexOf(t);
    if (t === "hundred" && n < 10) { n = (n || 1) * 100; last = 100; length = end; }
    else if (t === "and" && last === 100) continue;
    else if (ten > 1 && last > 90) { n += ten * 10; last = 10; length = end; }
    else if (one > 0 && (last > 90 || (last === 10 && one < 10))) { n += one; last = 1; length = end; }
    else if (ord > 0 && (last > 90 || (last === 10 && ord < 10))) { n += ord; last = 1; length = end; }
    else break;
  }
  if (length) return { n, length };
  const first = s.match(/^\p{L}+/u)?.[0];
  if (!first) return null;
  for (const list of ELSEWHERE) { const k = list.indexOf(first.toLowerCase()); if (k >= 0) return { n: k + 1, length: first.length }; }
  if (/^[IVXLC]+$/i.test(first) && (first === first.toUpperCase() || first === first.toLowerCase())) {
    const v: Record<string, number> = { i: 1, v: 5, x: 10, l: 50, c: 100 };
    const d = [...first.toLowerCase()].map((c) => v[c]);
    const total = d.reduce((sum, x, i) => sum + (x < (d[i + 1] ?? 0) ? -x : x), 0);
    if (toRoman(total) === first.toUpperCase()) return { n: total, length: first.length };
  }
  return null;
}

const UNITS: [RegExp, Heading["type"]][] = [
  [/^(?:chapter|chap\.?|ch\.?|kapitel|chapitre|cap[ií]tulo|capitolo|hoofdstuk)(?=[\s\d#])/i, "chapter"],
  [/^(?:part|teil|partie|parte|deel)(?=\s)/i, "part"],
  [/^(?:book|buch|livre|libro)(?=\s)/i, "book"],
  [/^(?:volume|vol\.?|band)(?=\s)/i, "volume"],
];

// Title, kind, place, strong.
const NAMED: [RegExp, SectionKind, Heading["place"], boolean][] = [
  [/^(?:prologue|prolog|epilogue|epilog|interlude|intermezzo|zwischenspiel)$/i, "chapter", "body", true],
  [/^(?:conclusion|coda|fazit|schluss)$/i, "uncategorized", "body", false],
  [/^(?:introduction|preface|foreword|afterword|postscript|einleitung|vorwort|nachwort|avant-propos)$/i, "uncategorized", "ends", true],
  [/^(?:(?:an? )?(?:author|editor|translator|publisher|historical|writer)[’']?s?[’']? notes?|(?:a )?notes? (?:from|by|to|on) the .{3,30}|historical notes?|(?:how to use|about) this book|before (?:you|we) (?:begin|start)|anmerkung(?:en)?(?: des autors| der autorin)?)$/i, "uncategorized", "ends", true],
  [/^(?:appendix|appendices|anhang|annex)(?: [a-z0-9]{1,3})?$/i, "uncategorized", "ends", true],
  [/^(?:bibliography|glossary|glossar|literaturverzeichnis|endnotes|further reading|recommended reading|works cited|list of (?:illustrations|figures|tables|maps|characters|abbreviations)|(?:cast of )?characters|dramatis person(?:ae|æ)|(?:book club|discussion|reading group) (?:questions|guide)|questions for discussion|(?:an? )?(?:excerpt|extract|preview|sneak peek)(?: (?:from|of)\b.*)?|colophon)$/i, "uncategorized", "ends", true],
  [/^(?:notes|references|resources|sources|timeline|chronology|credits|(?:photo|image|picture) credits|permissions|abbreviations|maps?|illustrations|thank you|stay in touch|newsletter)$/i, "uncategorized", "ends", false],
  [/^(?:acknowledge?ments?|danksagung|remerciements|agradecimientos)$/i, "acknowledgements", "ends", true],
  [/^(?:about the (?:authors?|editors?|translator|contributors)|(?:the )?author (?:biography|bio)|über d(?:en autor|ie autorin))$/i, "about-author", "ends", true],
  [/^(?:also by|(?:other |more )?(?:books|titles|novels) by|by the same author)\b.*$/i, "also-by", "ends", true],
  [/^(?:index|register|stichwortverzeichnis)$/i, "index", "ends", false],
  [/^(?:(?:advance |early )?praise(?: for\b.*)?|testimonials|reviews|what (?:readers|people|critics|others) (?:are saying|say|said)\b.*)$/i, "testimonials", "ends", true],
  [/^(?:dedication|widmung)$/i, "dedication", "ends", true],
  [/^(?:epigraph|motto)$/i, "epigraph", "ends", true],
  [/^(?:copyright(?: page| notice| information)?|imprint|impressum)$/i, "copyright", "ends", true],
];

export const CONTENTS_RE = /^(?:(?:table of )?contents|inhalt(?:sverzeichnis)?|table des matières|índice|sommario)[:.]?$/i;

/** Reads a line as a section heading; null when it can't be one. */
export function readHeading(line: string): Heading | null {
  const s = line.replace(/[^\S\n]+/g, (x) => (x.includes("\t") ? "\t" : " ")).trim();
  if (!s || s.length > 160) return null;

  // "Chapter :: The Letter": an unnumbered chapter (Vellum's convention)
  let m = s.match(/^chapter\s*::\s*(\S.*)$/i);
  if (m) return { type: "chapter", title: m[1] };

  for (const [re, type] of UNITS) {
    if (!(m = s.match(re))) continue;
    const lead = m[0].length + s.slice(m[0].length).match(/^[\s#]*(?:the\s+)?/i)![0].length;
    let num = leadingNumber(s.slice(lead));
    if (!num && type !== "chapter") {
      const letter = s.slice(lead).match(/^[A-H](?=$|[\s:.–—-])/); // "Part A"
      if (letter && letter[0] !== "A" || letter && /^A(?:$|[:.–—-])/.test(s.slice(lead))) num = { n: letter![0].charCodeAt(0) - 64, length: 1 };
    }
    if (!num) continue;
    const title = afterNumber(s.slice(lead + num.length), true);
    if (title === null) continue;
    return { type, n: num.n, label: s.slice(lead, lead + num.length), title: title || undefined };
  }

  // "1. Kapitel", "First Chapter"
  if ((m = s.match(/^(\S+?)\.?\s+(chapter|kapitel|part|teil)(?=$|[\s:.–—-])/i))) {
    const num = leadingNumber(m[1]);
    const title = num && num.length === m[1].length ? afterNumber(s.slice(m[0].length), true) : null;
    if (num && title !== null) return { type: /^(part|teil)$/i.test(m[2]) ? "part" : "chapter", n: num.n, label: m[1], title: title || undefined };
  }

  // "Prologue", "Introduction: Why Tides Matter"
  const [, head, , tail] = s.match(/^([^:\n–—]+?)\s*(?:([:\n–—]|\s-\s)\s*([\s\S]*))?$/) ?? [];
  if (head) {
    for (const [re, kind, place, strong] of NAMED) {
      const whole = re.test(s.replace(/[:.]$/, ""));
      if (!whole && !re.test(head.replace(/\.$/, ""))) continue;
      return { type: "named", kind, place, strong, title: whole ? undefined : tail || undefined };
    }
  }

  // "7", "– 7 –", "VII.", "Seven"
  const bare = s.replace(/^[-–—~*.\s[(]+|[-–—~*.\s\])]+$/g, "");
  let num = leadingNumber(bare);
  if (num && num.n > 0 && num.length === bare.length) return { type: "number", n: num.n, label: bare };

  // "3. The Letter", "Three: The Letter"
  num = leadingNumber(s);
  if (num && num.n > 0) {
    const title = afterNumber(s.slice(num.length), /^\d/.test(s));
    if (title) return { type: "numbered-title", n: num.n, label: s.slice(0, num.length), title };
  }
  return null;
}

/** The title after a number: "" when there is none, null when the line is running text. */
function afterNumber(rest: string, spaceIsEnough: boolean): string | null {
  if (!rest.replace(/[\s.:)\]*~–—-]+/g, "")) return "";
  const m = rest.match(/^(\s*[:.)|–—-]+\s*|\s*[\t\n]\s*|\s+)([\s\S]+)$/);
  if (!m) return null;
  const title = m[2].trim();
  if (!/^\s+$/.test(m[1]) || /[\t\n]/.test(m[1])) return title.length <= 120 ? title : null;
  // Only a space: "Chapter 3 The Letter" is a heading, "Chapter three was hard." is not.
  if (!spaceIsEnough || title.length > 80 || /[.,;]$/.test(title) || !/^[\p{Lu}\d“"‘'(]/u.test(title)) return null;
  return title;
}
