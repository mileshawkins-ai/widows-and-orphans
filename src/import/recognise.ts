/**
 * Works out a manuscript's structure from its paragraphs: chapters, parts, front and back
 * matter, contents lists to leave out, subheadings, numbers inside chapters, scene breaks.
 *
 * Authors mark chapters in many ways, so evidence is weighed over the whole manuscript
 * rather than line by line:
 *   1. contents lists are set aside first (their lines look just like headings);
 *   2. Word heading styles: which level holds the chapters is worked out from the headings;
 *   3. typed headings: "Chapter 3", "Part Two", "Epilogue";
 *   4. numbers alone on a line, if they count up;
 *   5. otherwise the look: short lines that share a distinctive look, or start new pages;
 *   6. otherwise long stretches between page breaks.
 */
import type { Matter, SectionKind } from "../model/types.js";
import type { Para } from "./paragraphs.js";
import { CONTENTS_RE, readHeading, type Heading } from "./headings.js";

export interface PlannedSection {
  /** Index of the paragraph it starts at. */
  start: number;
  kind: SectionKind;
  matter: Matter;
  label?: string;
  title?: string;
  subtitle?: string;
  numbered?: boolean;
  inToc?: boolean;
  /** Full-page picture: its paragraph. */
  picture?: number;
}

export type Role =
  | { as: "skip" } // heading text, title page, contents list: already used elsewhere
  | { as: "scene-break"; plain?: boolean } // plain: a blank line above the paragraph
  | { as: "internal-number" }
  | { as: "subheading"; level: 2 | 3 | 4; typed: boolean }
  | { as: "text" } // styled as a heading but isn't one
  | { as: "quote" };

export interface Plan {
  sections: PlannedSection[];
  roles: Map<number, Role>;
  title?: string;
  subtitle?: string;
  author?: string;
  /** Paragraph holding the cover picture. */
  cover?: number;
  warnings: string[];
}

interface Head {
  /** First and last line of the heading (positions in `lines`). */
  at: number; end: number;
  kind: SectionKind;
  read: Heading | null;
  label?: string; title?: string; subtitle?: string;
  source: "style" | "typed" | "look";
}

const SCENE_BREAK_RE = /^[\s*#~•·⁂§◆◇❦❧✦+=_–—-]+$/u;
const DATELINE_RE = /\b(1\d{3}|20\d\d)\b|^(mon|tues|wednes|thurs|fri|satur|sun)day\b|\b\d{1,2}[:.]\d\d\b|\b\d{1,2}(st|nd|rd|th)?\.? (of )?(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|mai|okt|dez)|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* \d{1,2}\b|\b(years?|months?|weeks?|days?|hours?) (later|earlier|before|ago)\b/i;
const COPYRIGHT_RE = /©|\(c\)\s*\d{4}|\bcopyright\b|all rights reserved|\bISBN\b/i;
const DEDICATION_RE = /^(for|to|in (loving )?memory of|dedicated to|für|pour|para)\s+\S/i;
const ATTRIBUTION_RE = /^[—–-]+\s*\S/;
const CONTACT_RE = /@|https?:|www\.|\d[\d,. ]*\s*words\b|word ?count|^\+?[\d\s()-]{7,}$|^\d+\s+\S+.*\b(street|st|road|rd|avenue|ave|lane|drive|way)\b/i;
const BAD_TITLE_RE = /^(document ?\d*|microsoft word.*|untitled.*|draft.*|.*\.docx?)$/i;
const BAD_AUTHOR_RE = /^(microsoft( office)? user|(windows )?user|admin.*|owner|author|un-?named|unknown.*|python-docx|apache poi|.*@.*)$/i;
const SMALL_WORDS = /^(a|an|and|as|at|but|by|for|from|in|into|nor|of|on|or|the|to|with)$/;

export const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const words = (s: string) => (s ? s.split(/\s+/).length : 0);
const norm = (s: string) => squash(s).toLowerCase().replace(/[’']/g, "'").replace(/^["“”]|[.:"“”]$/g, "");

/** THE LONG ROAD -> The Long Road; other text is left as typed. */
export function calmCaps(s: string): string {
  if (s !== s.toUpperCase() || s === s.toLowerCase()) return s;
  return s.toLowerCase().split(" ").map((w, i) => (i > 0 && SMALL_WORDS.test(w) ? w : w.replace(/\p{L}/u, (c) => c.toUpperCase()))).join(" ");
}

const tidyLabel = (l: string) => (/^\d+$/.test(l) ? l : /^[ivxlc]+$/i.test(l) ? l.toUpperCase() : l.toLowerCase().replace(/(^|[\s-])\p{L}/gu, (c) => c.toUpperCase()));

type StyleRole = "title" | "subtitle" | "author" | "chapter" | "chapter-number" | "part" | "section";
const STYLE_ROLES: [RegExp, StyleRole][] = [
  [/^(book[ -]?)?title$/, "title"],
  [/^author( name)?$/, "author"],
  [/subtitle/, "subtitle"],
  [/^(chapter|chap)[ -_]?(number|num|no\.?)$|^(cn|chapnum)$/, "chapter-number"],
  [/^(chapter|chap)([ -_]?(title|heading|head|name|opener|header))?s?$|^ct$/, "chapter"],
  [/^part([ -_]?(title|number|heading|head|name|opener))?s?$|^(pn|pt)$/, "part"],
  [/^(fm|bm|front[ -]?matter|back[ -]?matter)[ -_]?(title|heading|head)$/, "section"],
];
const styleRole = (p: Para): StyleRole | undefined => {
  for (const name of [p.style, ...p.basedOn]) for (const [re, role] of STYLE_ROLES) if (re.test(name)) return role;
  return undefined;
};

export function recognise(paras: Para[], core: { title?: string; author?: string } = {}): Plan {
  const roles = new Map<number, Role>();
  const warnings: string[] = [];
  const skip = (p: Para) => roles.set(p.index, { as: "skip" });
  const all = paras.filter((p) => !p.empty && !p.inTable);
  const coreTitle = core.title && !BAD_TITLE_RE.test(core.title) ? core.title : undefined;
  const coreAuthor = core.author && !BAD_AUTHOR_RE.test(core.author) ? core.author : undefined;

  // ---- body text size
  const sizes = new Map<number, number>();
  for (const p of all) sizes.set(p.size, (sizes.get(p.size) ?? 0) + p.text.length);
  const bodySize = [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 12;

  const isProse = (p: Para) => p.text.length > 140 || words(p.text) > 25;
  const isBig = (p: Para) => p.size >= bodySize + 1.5;
  const stands = (p: Para) => p.align === "center" || p.bold || p.caps || isBig(p);
  const isScene = (p: Para) => !!p.text && SCENE_BREAK_RE.test(p.text) && p.text.replace(/\s/g, "").length <= 12;

  // ---- 1. contents lists
  const tocKeys = new Set<string>();
  const PAGE_NUMBER = /(\s*\t\s*|\s*(\.\s?){3,}|\s*…[\s.…]*|\s*_{3,}\s*)(\d{1,3}|[ivxl]{1,6})$/;
  const entry = (s: string) => squash(s.replace(PAGE_NUMBER, ""));
  const key = (s: string) => {
    const h = readHeading(entry(s));
    return h?.n && h.type !== "number" ? `${h.type} ${h.n}` : norm(entry(s));
  };
  const hasPageNumber = (p: Para) => PAGE_NUMBER.test(p.text);
  const keys = all.map((p) => (p.text.length <= 160 ? key(p.text) : ""));
  const lastSeen = new Map(keys.map((k, i) => [k, i]));
  for (let i = 0; i < all.length; i++) {
    const p = all[i];
    if (p.toc) { skip(p); if (!/^toc [2-9]/.test(p.style) && !CONTENTS_RE.test(p.text)) tocKeys.add(keys[i]); continue; }
    if (hasPageNumber(p) && [1, 2].every((d) => (all[i + d] && hasPageNumber(all[i + d])) || (all[i - d] && hasPageNumber(all[i - d])))) { skip(p); tocKeys.add(keys[i]); continue; }
    if (!CONTENTS_RE.test(p.text)) continue;
    skip(p);
    if (all[i + 1]?.toc) continue;
    let j = i + 1;
    const seen = new Set<string>();
    while (j < all.length && !all[j].newPage && !isProse(all[j]) && all[j].text && !(seen.has(keys[j]) && !hasPageNumber(all[j])) && !(all[j].level && !all[i + 1].level)) seen.add(keys[j++]);
    // Lines at the end that never come back are the start of the text, not entries.
    if (all[j] && !all[j].newPage) while (j > i + 1 && !hasPageNumber(all[j - 1]) && lastSeen.get(keys[j - 1])! < j) j--;
    for (let k = i + 1; k < j; k++) { skip(all[k]); tocKeys.add(keys[k]); }
    i = j - 1;
  }

  // Everything below works on the remaining lines.
  const lines = all.filter((p) => !roles.has(p.index));
  for (const p of lines) if (isScene(p)) roles.set(p.index, { as: "scene-break" });
  const isLine = (p?: Para): p is Para => !!p && !!p.text && !roles.has(p.index);
  const isShort = (p: Para) => p.text.length <= 100;
  const read = lines.map((p) => (isLine(p) ? readHeading(p.text) : null));
  /** Words between line a and the next heading-like stop. */
  const wordsFrom = (a: number, b: number) => { let n = 0; for (let k = a; k < b; k++) n += words(lines[k].text); return n; };

  // ---- 2. styled headings
  // A style that is mostly used for running text says nothing, even if it is based on a heading.
  const usage = new Map<string, [number, number]>();
  for (const p of lines) if (p.level) { const u = usage.get(p.style) ?? [0, 0]; u[0]++; if (isProse(p)) u[1]++; usage.set(p.style, u); }
  const titles = lines.filter((p) => isLine(p) && styleRole(p) === "title");
  const titleIsChapter = titles.length >= 3 && titles.slice(1).every((t) => lines.indexOf(t) > 3);
  const styleLevel = (p: Para): number | undefined => {
    if (!isLine(p) || p.text.length > 160) return undefined;
    if (titleIsChapter && titles.includes(p)) return 0;
    const u = usage.get(p.style);
    return p.level && !(u && u[1] > u[0] * 0.4) ? p.level : undefined;
  };
  const levels = lines.map(styleLevel);
  const srole = lines.map((p) => (isLine(p) && isShort(p) ? styleRole(p) : undefined));
  const named = (i: number) => srole[i] === "chapter" || srole[i] === "chapter-number" || srole[i] === "part" || srole[i] === "section";
  const nextHeading = (i: number) => { for (let k = i + 1; k < lines.length; k++) if (levels[k] !== undefined || named(k)) return k; return lines.length; };

  // The book's title typed as the first heading, with no text under it.
  let bookTitle = -1;
  {
    const first = lines.findIndex((p, i) => levels[i] !== undefined);
    if (first >= 0 && first < 3 && (!read[first] || read[first]!.type === "numbered-title")) {
      const next = Math.min(nextHeading(first), read.findIndex((r, i) => i > first && (r?.type === "chapter" || r?.type === "part")) >>> 0);
      const alone = next < lines.length && next > first && !lines.slice(first + 1, next).some(isProse);
      const isTitle = coreTitle && norm(lines[first].text) === norm(coreTitle);
      const byline = lines.slice(first + 1, next).some((p) => /^by\b/i.test(p.text));
      const onlyOne = levels.filter((l) => l !== undefined && l <= levels[first]!).length === 1;
      if (alone && (isTitle || byline || onlyOne)) bookTitle = first;
    }
  }

  const count = (level: number, test: (i: number) => boolean) => levels.filter((l, i) => l === level && i !== bookTitle && test(i)).length;
  const used = [...new Set(levels.filter((l, i) => l !== undefined && i !== bookTitle))].sort() as number[];
  const typedChapters = read.filter((r, i) => r?.type === "chapter" && levels[i] === undefined).length;
  const isType = (...t: Heading["type"][]) => (i: number) => !!read[i] && t.includes(read[i]!.type);
  const isPlainTitle = (i: number) => !read[i] || read[i]!.type === "numbered-title";
  let chapterLevel: number | undefined;
  let numbersInside = false;
  {
    const explicit = used.map((l) => ({ l, n: count(l, isType("chapter")) })).filter((x) => x.n).sort((a, b) => b.n - a.n || a.l - b.l);
    if (explicit.length) chapterLevel = explicit[0].l;
    else if (typedChapters >= 2) chapterLevel = undefined; // styled headings are something else (titles, subheadings)
    else {
      for (const l of used) {
        const bare = count(l, isType("number")), plain = count(l, isPlainTitle);
        if (bare >= 2) { chapterLevel = l; break; }
        // "Part One" leading straight to a lower heading: the chapters are down there, whatever else shares the parts' level.
        const parts = levels.flatMap((x, i) => (x === l && isType("part", "book", "volume")(i) ? [i] : []));
        const under = parts.map((i) => levels[nextHeading(i)]).filter((x) => x !== undefined && x > l) as number[];
        if (under.length > parts.length / 2) { chapterLevel = Math.min(...under); continue; }
        if (!plain) continue;
        const below = used.find((x) => x > l && count(x, isPlainTitle) + count(x, isType("number")) >= 2);
        chapterLevel = l;
        if (below === undefined) break;
        const tops = levels.flatMap((x, i) => (x === l && isPlainTitle(i) && i !== bookTitle ? [i] : []));
        if (count(below, isType("number")) >= 2) {
          // Numbers that begin again under every title are sections of that chapter; otherwise the titles are parts.
          const restarts = tops.length === 1 || tops.slice(1).every((t) => { const k = nextHeading(t); return k >= lines.length || read[k]?.type !== "number" || read[k]!.n === 1; });
          if (!restarts || tops.length === 1) { chapterLevel = below; } else numbersInside = true;
          break;
        }
        // Titles that never have text of their own, over long sections, are parts.
        const bareTops = tops.every((t) => { const k = nextHeading(t); return k < lines.length && levels[k] === below && wordsFrom(t + 1, k) < 40; });
        const subs = levels.flatMap((x, i) => (x === below ? [i] : []));
        const typical = subs.map((i) => wordsFrom(i + 1, nextHeading(i))).sort((a, b) => a - b)[subs.length >> 1];
        const ownPages = subs.filter((i) => lines[i].newPage).length > subs.length / 2;
        if (bareTops && (ownPages || typical >= (tops.length === 1 ? 0 : 800))) { chapterLevel = below; continue; }
        break;
      }
      // Only "Introduction", "Epilogue" and the like are styled.
      if (chapterLevel === undefined && !typedChapters && used.length) chapterLevel = used[0];
    }
  }

  const heads = new Map<number, Head>();
  const add = (at: number, kind: SectionKind, source: Head["source"], h: Heading | null = read[at], extra: Partial<Head> = {}) => {
    const text = lines[at].text;
    const title = h?.type === "named" ? calmCaps(squash(h.title && h.kind !== "chapter" ? text.replace("\n", ": ") : h.title ? text.split(/[:\n–—]/)[0] : text.replace(/[:.]$/, "")))
      : h?.title ? squash(h.title) : h && h.type !== "numbered-title" ? undefined : squash(text);
    heads.set(at, { at, end: at, kind, read: h, source, label: h?.label && tidyLabel(h.label), title, subtitle: h?.type === "named" && h.kind === "chapter" && h.title ? squash(h.title) : undefined, ...extra });
  };
  const unitKind = (t: Heading["type"]): SectionKind | undefined =>
    t === "chapter" ? "chapter" : t === "part" ? "part" : t === "volume" ? "volume"
      : t === "book" ? (read.some((r, i) => r?.type === "part" && (levels[i] !== undefined || stands(lines[i]))) ? "volume" : "part") : undefined;

  // "1. Soil", "2. Rain": the numbers count only if they run in sequence.
  const inSequence = (at: number[], restartsAfter: (i: number) => boolean = () => false): number[] => {
    const ok: number[] = [];
    let prev = 0;
    for (const i of at) {
      const n = read[i]!.n!;
      if (n === prev + 1 || (prev && n === prev + 2) || (n === 1 && restartsAfter(i))) { ok.push(i); prev = n; }
    }
    return ok.length >= 2 && read[ok[0]]!.n === 1 ? ok : [];
  };
  const styledNumbered = new Set(inSequence(levels.flatMap((l, i) => (l === chapterLevel && read[i]?.type === "numbered-title" ? [i] : [])), () => true));

  lines.forEach((p, i) => {
    if (i === bookTitle || !isLine(p)) return;
    const h = read[i]?.type === "numbered-title" && !styledNumbered.has(i) ? null : read[i];
    const role = srole[i];
    if (role === "part") return add(i, unitKind(h?.type ?? "part") ?? "part", "style", h);
    if (role === "chapter" || role === "chapter-number") return add(i, h?.type === "named" ? h.kind! : h && unitKind(h.type) || "chapter", "style", h);
    if (role === "section") return add(i, h?.kind ?? "uncategorized", "style", h);
    const l = levels[i];
    if (l === undefined) return;
    const unit = h && unitKind(h.type);
    if (chapterLevel === undefined) {
      if (unit || h?.type === "named") add(i, unit ?? h!.kind!, "style", h);
      return;
    }
    // Next to "Part One", a title without chapters under it is a section of its own ("A Word on Names").
    const above = count(l, isType("part", "book", "volume")) > 0 && levels[nextHeading(i)] !== chapterLevel ? "uncategorized" : "part";
    if (l < chapterLevel) add(i, h?.type === "named" ? h.kind! : unit ?? above, "style", h);
    else if (l === chapterLevel) add(i, h?.type === "named" ? h.kind! : unit ?? "chapter", "style", h);
    else if (h?.type === "chapter" && count(chapterLevel, isType("chapter")) > 0) add(i, "chapter", "style", h);
    else if (h?.type === "named" && h.strong && (p.newPage || h.kind === "acknowledgements" || h.kind === "about-author") && h.kind !== "uncategorized") add(i, h.kind!, "style", h);
  });

  // ---- 3. typed headings
  const styledChapters = [...heads.values()].filter((h) => h.kind === "chapter" && h.read?.type !== "named").length;
  lines.forEach((p, i) => {
    const h = read[i];
    if (!h || !isLine(p) || heads.has(i) || levels[i] !== undefined || i === bookTitle || p.text.length > 120) return;
    const marked = stands(p) || p.newPage || i === 0;
    const inToc = tocKeys.has(key(p.text));
    if (h.type === "chapter") {
      if (/[,;]$/.test(p.text)) return;
      add(i, "chapter", "typed");
    } else if (h.type === "part" || h.type === "book" || h.type === "volume") {
      if (styledChapters >= 2 ? p.newPage || inToc : marked || inToc || !h.title || /^[^\s]+\s+[^\s:]+:/.test(p.text)) add(i, unitKind(h.type)!, "typed");
    } else if (h.type === "named") {
      if (/[.,;]$/.test(p.text)) return;
      const twins = lines.some((q, k) => k !== i && isLine(q) && norm(q.text) === norm(p.text));
      if (styledChapters >= 2 ? p.newPage || inToc : p.newPage || inToc || (!twins && (h.strong || stands(p) || p.blanksAbove >= 2))) add(i, h.kind!, "typed");
    }
  });
  // A typed contents list without its own heading: headings in a row that all come back later.
  for (const h of [...heads.values()]) {
    let k = h.at + 1;
    while (k < lines.length && !heads.has(k) && !isProse(lines[k])) k++;
    const again = lastSeen.get(key(lines[h.at].text));
    if (heads.has(k) && !lines[k].newPage && again !== undefined && all.indexOf(lines[h.at]) < again && read[h.at]?.type !== "number"
      && heads.has(lines.indexOf(all[again])) && lines.slice(k + 1).filter((p) => key(p.text) === key(lines[h.at].text)).length === 1
      && !lines.slice(0, h.at).some(isProse)) { skip(lines[h.at]); heads.delete(h.at); }
  }

  const chapterHeads = () => [...heads.values()].filter((h) => h.kind === "chapter" && h.read?.type !== "named").sort((a, b) => a.at - b.at);
  const afterPart = (i: number) => { for (let k = i - 1; k >= 0; k--) { const h = heads.get(k); if (h?.kind === "part" || h?.kind === "volume") return true; if (read[k]?.type === "number") return false; } return false; };

  // ---- 4. numbers alone on a line, then "1. The Letter"
  const bare = lines.flatMap((p, i) => (read[i]?.type === "number" && isLine(p) && !heads.has(i) && i !== bookTitle ? [i] : []));
  // "1" typed above a styled title belongs to that title.
  const above = inSequence(bare.filter((i) => { const h = heads.get(i + 1); return h?.kind === "chapter" && !h.read; }), () => true);
  for (const i of above) {
    const h = heads.get(i + 1)!;
    heads.delete(i + 1);
    heads.set(i, { ...h, at: i, read: read[i], label: tidyLabel(read[i]!.label!) });
    bare.splice(bare.indexOf(i), 1);
  }
  if (!chapterHeads().length) {
    const ok = inSequence(bare, afterPart);
    for (const i of ok) add(i, "chapter", "typed");
    if (!ok.length) {
      const numbered = lines.flatMap((p, i) => (read[i]?.type === "numbered-title" && isLine(p) && (stands(p) || p.newPage || tocKeys.has(key(p.text))) && !/[.,;]$/.test(p.text) ? [i] : []));
      for (const i of inSequence(numbered, afterPart)) add(i, "chapter", "typed");
    }
  } else if (bare.length) {
    // Numbers under chapter headings, each run starting at 1.
    let prev = 0, chapter: number | undefined;
    const starts = chapterHeads().map((h) => h.at);
    for (const i of bare) {
      const mine = starts.filter((s) => s < i).pop();
      if (mine !== chapter) { chapter = mine; prev = 0; }
      const n = read[i]!.n!;
      if (mine !== undefined && n === prev + 1 && (stands(lines[i]) || numbersInside || levels[i] !== undefined || lines[i].text.length < 6)) {
        // A lone "1" proves nothing: the next number has to follow.
        if (n > 1 || bare.some((k) => k > i && read[k]!.n === 2 && starts.filter((s) => s < k).pop() === mine)) { roles.set(lines[i].index, { as: "internal-number" }); prev = n; }
      }
    }
  }

  // ---- 5. the look of the line
  const looksOf = (p: Para) => [isBig(p) ? Math.round(p.size) : 0, p.bold, p.caps, p.align, p.style].join("|");
  /** Followed by running text on the same page, with at most two short lines (subtitle, date) between. */
  const leadsText = (i: number) => {
    for (let k = i + 1; k <= i + 3 && k < lines.length; k++) {
      if (lines[k].newPage || heads.has(k)) return false;
      if (isProse(lines[k]) || (k > i && words(lines[k].text) > 12)) return true;
    }
    return false;
  };
  const couldBeTitle = (i: number) => {
    const p = lines[i];
    return isLine(p) && !heads.has(i) && i !== bookTitle && p.text.length <= 80 && !p.list && !/[.,;]$/.test(p.text) && !/^[“"‘'—–-]/.test(p.text)
      && srole[i] !== "title" && srole[i] !== "subtitle" && !COPYRIGHT_RE.test(p.text) && !/^by\b/i.test(p.text);
  };
  const addTitle = (i: number, numbered?: boolean) => add(i, "chapter", "look", null, numbered === false ? { read: null } : {});
  if (!chapterHeads().length) {
    const fromToc = lines.flatMap((p, i) => (couldBeTitle(i) && tocKeys.has(key(p.text)) && leadsText(i) ? [i] : []));
    if (fromToc.length >= 2) for (const i of fromToc) addTitle(i);
    else {
      const groups = new Map<string, number[]>();
      lines.forEach((p, i) => {
        if (couldBeTitle(i) && (stands(p) || p.newPage) && leadsText(i)) groups.set(looksOf(p), [...(groups.get(looksOf(p)) ?? []), i]);
      });
      let best: number[] = [], bestScore = 0;
      for (const at of groups.values()) {
        if (at.length < 2) continue;
        const fresh = at.filter((i) => lines[i].newPage || lines[i].blanksAbove >= 4).length / at.length;
        const typical = at.map((i, k) => wordsFrom(i + 1, at[k + 1] ?? lines.length)).sort((a, b) => a - b)[at.length >> 1];
        const p = lines[at[0]];
        const big = Math.max(0, p.size - bodySize);
        if (fresh < 0.6 && big < 3 && !(typical >= 800 && stands(p))) continue;
        const score = fresh * 6 + big + (p.bold ? 1 : 0) + (p.align === "center" ? 1 : 0) + Math.min(at.length, 20) / 20;
        if (score > bestScore) { best = at; bestScore = score; }
      }
      for (const i of best) addTitle(i);
    }
  } else if (!styledChapters) {
    // Unnumbered chapters among typed ones: same look, on a new page.
    const looks = new Map<string, number>();
    for (const h of chapterHeads()) looks.set(looksOf(lines[h.at]), (looks.get(looksOf(lines[h.at])) ?? 0) + 1);
    lines.forEach((p, i) => { if (p.newPage && stands(p) && (looks.get(looksOf(p)) ?? 0) >= 2 && couldBeTitle(i) && leadsText(i)) addTitle(i); });
  }

  // ---- 6. nothing but page breaks
  const pageStarts = lines.flatMap((p, i) => (p.newPage ? [i] : []));
  const pageEnd = (i: number) => pageStarts.find((s) => s > i) ?? lines.length;
  if (!chapterHeads().length) {
    const long = pageStarts.filter((s) => { const e = pageEnd(s); return wordsFrom(s, e) >= 120 && ![...heads.keys()].some((h) => h >= s && h < e) && !COPYRIGHT_RE.test(lines[s].text); });
    if (long.length >= 2) for (const s of long) heads.set(s, { at: s, end: s - 1, kind: "chapter", read: null, source: "look" });
  }

  // ---- titles on the line below: "Chapter 1" / "The Harbour"
  const canTitle = (h: Head, i: number) => {
    const p = lines[i];
    if (!isLine(p) || p.newPage && levels[i] === undefined || !isShort(p) || i === bookTitle) return false;
    return !read[i] || read[i]!.type === "numbered-title" || (read[i]!.type === "named" && !read[i]!.strong);
  };
  const clean = (p: Para) => !DATELINE_RE.test(p.text) && !/[.,;:]$/.test(p.text.replace(/\.{3}$|…$/, "")) && !/^[“"‘'—–-]/.test(p.text);
  const untitled = [...heads.values()].filter((h) => !h.title && h.end >= h.at && (h.kind === "chapter" || h.kind === "part" || h.kind === "volume"));
  const absorb = (h: Head, i: number) => { h.title = squash(lines[i].text); h.end = i; heads.delete(i); };
  const plainFollow: Head[] = [];
  for (const h of untitled) {
    const i = h.at + 1, p = lines[i];
    if (!canTitle(h, i)) continue;
    const styledNext = levels[i] !== undefined || srole[i] === "chapter" || srole[i] === "subtitle" || srole[i] === "part";
    if (styledNext) {
      // "Part One" followed by an ordinary chapter title keeps both.
      const isChapter = heads.get(i)?.kind === "chapter" && h.kind !== "chapter";
      const next = heads.has(i + 1) || levels[i + 1] !== undefined;
      if (!isChapter || (next && !p.newPage)) absorb(h, i);
    } else if (heads.has(i)) continue;
    else if ((stands(p) || p.italic) && clean(p)) absorb(h, i);
    else if (p.text.length <= 60 && clean(p) && !/!$/.test(p.text) && lines[i + 1]) plainFollow.push(h);
  }
  const plainCandidates = untitled.filter((h) => !h.title && h.kind === "chapter");
  if (plainFollow.length >= 2 && plainFollow.length >= plainCandidates.length * 0.6) for (const h of plainFollow) absorb(h, h.at + 1);
  for (const h of heads.values()) {
    const i = h.end + 1;
    if (!h.subtitle && h.title && srole[i] === "subtitle" && isLine(lines[i])) { h.subtitle = squash(lines[i].text); h.end = i; }
  }

  // ---- order the headings and give each its place
  const ordered = [...heads.values()].sort((a, b) => a.at - b.at);
  for (const h of ordered) for (let k = h.at; k <= h.end; k++) skip(lines[k]);
  const numberedOnes = ordered.filter((h) => h.kind === "chapter" && h.read?.n !== undefined);
  const firstNumbered = numberedOnes[0]?.at ?? -1;
  // Chapters after the back matter that count from the start again are a sample of another book.
  const backStart = ordered.find((h) => ["about-author", "also-by"].includes(h.kind) && h.at > (numberedOnes[1]?.at ?? Infinity) || /^(an? )?(excerpt|extract|preview|sneak)/i.test(h.title ?? "") && h.kind === "uncategorized")?.at ?? Infinity;
  const isSample = (h: Head) => h.at > backStart && h.kind === "chapter" && h.read?.type !== "named" && (h.read?.n ?? 99) <= 3;
  const inBody = (h: Head) => (h.kind === "chapter" || h.kind === "part" || h.kind === "volume" || h.read?.place === "body") && !isSample(h);
  // Unnumbered titles before "Chapter 1" are front matter.
  for (const h of ordered) if (h.kind === "chapter" && !h.read && h.at < firstNumbered && h.source !== "look") h.kind = "uncategorized";
  const bodyAt = ordered.filter((h) => inBody(h)).map((h) => h.at);
  const firstBody = bodyAt[0] ?? Infinity, lastBody = bodyAt[bodyAt.length - 1] ?? -1;
  const matterAt = (at: number): Matter => (at < firstBody ? "front" : at > lastBody ? "back" : "body");

  const sections: PlannedSection[] = ordered.map((h) => {
    const s: PlannedSection = { start: lines[h.at].index, kind: h.kind, matter: inBody(h) ? "body" : matterAt(h.at), label: h.label, title: h.title, subtitle: h.subtitle };
    if (isSample(h)) return { ...s, kind: "uncategorized", matter: "back", label: undefined, title: h.title ?? `Chapter ${h.label}` };
    if (h.kind === "testimonials" || h.kind === "copyright" || h.kind === "dedication" || h.kind === "epigraph") s.inToc = false;
    if (h.kind === "copyright") s.matter = "front";
    if (h.kind === "chapter" && !h.read && numberedOnes.length >= 2) s.numbered = false;
    return s;
  });

  // ---- front matter without headings, page by page
  const plan: Plan = { sections, roles, warnings };
  const frontEnd = Math.min(firstBody, lines.length);
  const isFrontKind = (k?: SectionKind) => k === "testimonials" || k === "dedication" || k === "epigraph" || k === "copyright";
  const has = (k: SectionKind) => sections.some((s) => s.kind === k);
  const put = (at: number, kind: SectionKind, matter: Matter, title?: string, extra: Partial<PlannedSection> = {}) =>
    sections.push({ start: lines[at].index, kind, matter, title, inToc: false, ...extra });

  if (frontEnd > 0 && (ordered.length || lines.length < 40)) {
    /** Runs of lines under no heading, cut at page breaks. */
    const pages: { from: number; to: number; under?: Head }[] = [];
    for (let i = 0; i < frontEnd;) {
      const under = ordered.filter((h) => h.at <= i).pop();
      if (under && i <= under.end) { i = under.end + 1; if (i < frontEnd && lines[i].newPage) continue; while (i < frontEnd && !lines[i].newPage && !ordered.some((h) => h.at === i)) i++; continue; }
      let j = i + 1;
      while (j < frontEnd && !lines[j].newPage && !ordered.some((h) => h.at === j)) j++;
      pages.push({ from: i, to: j, under });
      i = j;
    }

    const kindOf = (p: Para, first: boolean): SectionKind | undefined => {
      if (/copyright|imprint/.test(p.style) || COPYRIGHT_RE.test(p.text)) return "copyright";
      if (/dedication/.test(p.style)) return "dedication";
      if (/epigraph|quot|block text/.test(p.style)) return "epigraph";
      if (first && DEDICATION_RE.test(p.text) && words(p.text) <= 60) return "dedication";
      if (first && /^[“"]/.test(p.text) && !isProse(p)) return "epigraph";
      return undefined;
    };

    // The title page: short lines with a title style, a byline or the book's title; else the first page.
    const titleLines = (from: number, to: number) => { let k = from; while (k < to && lines[k].text && !isProse(lines[k]) && !kindOf(lines[k], k === from || k >= from + 2) && k - from < 14) k++; return k; };
    let titlePage: { from: number; to: number } | undefined;
    for (const pg of pages) {
      const to = titleLines(pg.from, pg.to);
      const g = lines.slice(pg.from, to);
      if (!g.length) continue;
      const sure = g.some((p) => styleRole(p) === "title" || /^(written )?by(\s|$)/i.test(p.text) || lines.indexOf(p) === bookTitle) || (g.length > 1 && !!coreTitle && g.some((p) => norm(p.text) === norm(coreTitle)));
      const whole = to === pg.to || !!kindOf(lines[to], true);
      if (sure || (pg === pages[0] && whole && !titlePage && (g.length > 1 || stands(g[0])))) { titlePage = { from: pg.from, to }; if (sure) break; }
    }
    if (titlePage) {
      const g = lines.slice(titlePage.from, titlePage.to);
      const left = new Set(g);
      const byAt = g.findIndex((p) => /^(written )?by(\s|$)/i.test(p.text));
      const pool = g.filter((p, k) => !CONTACT_RE.test(p.text) && k !== byAt && (byAt < 0 || k < byAt));
      const score = (p: Para) => (styleRole(p) === "title" || lines.indexOf(p) === bookTitle ? 1000 : 0) + (coreTitle && norm(p.text) === norm(coreTitle) ? 500 : 0) + p.size * 4 + (stands(p) ? 5 : 0) + (p.bold ? 2 : 0)
        - (coreAuthor && norm(p.text) === norm(coreAuthor) ? 300 : 0);
      const t = pool.length ? pool.reduce((a, b) => (score(b) > score(a) ? b : a)) : undefined;
      if (t) {
        const text = squash(t.text);
        plan.title = coreTitle && norm(text) === norm(coreTitle) ? coreTitle : calmCaps(text);
        left.delete(t);
      }
      const isName = (p: Para) => /^(\p{Lu}[\p{L}.’'-]*\s+){1,3}\p{Lu}[\p{L}’'-]+$/u.test(p.text) && !/^(A|An|The)\s/i.test(p.text) && !CONTACT_RE.test(p.text);
      const rest = t ? [...g.slice(g.indexOf(t) + 1), ...g.slice(0, g.indexOf(t)).reverse()] : g;
      const a = g.find((p) => styleRole(p) === "author") ?? (byAt >= 0 ? (/^(written )?by$/i.test(g[byAt].text) ? g[byAt + 1] : g[byAt]) : undefined)
        ?? rest.find((p) => coreAuthor && norm(p.text) === norm(coreAuthor)) ?? rest.find(isName);
      if (a) { plan.author = calmCaps(squash(a.text.replace(/^(written )?by\s+/i, ""))); left.delete(a); if (byAt >= 0) left.delete(g[byAt]); }
      const st = g.find((p) => styleRole(p) === "subtitle") ?? (t && g[g.indexOf(t) + 1]);
      if (st && left.has(st) && !CONTACT_RE.test(st.text)) { plan.subtitle = calmCaps(squash(st.text)); left.delete(st); }
      if (plan.author) plan.author = plan.author.replace(/\s*\(\d{4}\)$/, "");
      // A last line with running text right below it is that text's heading, not part of the title page.
      const tail = g[g.length - 1], below = lines[titlePage.to];
      if (left.has(tail) && titlePage.to < frontEnd && !below.newPage && isProse(below)) {
        g.pop(); titlePage.to--; skip(tail);
        put(titlePage.to, "uncategorized", "front", calmCaps(squash(tail.text)), { inToc: undefined });
        titlePage.to++; left.delete(tail);
      }
      for (const p of g) { if (norm(p.text) === norm(plan.author ?? "\0") || norm(p.text) === norm(plan.title ?? "\0")) left.delete(p); skip(p); }
      if (left.size) warnings.push(`Not carried over from the title page: ${[...left].map((p) => `“${squash(p.text)}”`).join(", ")}`);
    }
    const title = plan.title ?? coreTitle;

    for (const pg of pages) {
      let from = pg.from;
      if (titlePage && from === titlePage.from) from = titlePage.to;
      if (from >= pg.to) continue;
      if (titlePage && from === titlePage.to && sections.some((x) => x.start === lines[from - 1].index)) continue; // its heading was found above
      const page = lines.slice(from, pg.to);
      if (page.length === 1 && title && norm(page[0].text) === norm(title)) {
        if (titlePage && from < titlePage.from) put(from, "half-title", "front", "Half Title");
        skip(page[0]);
        continue;
      }
      if (page.every((p) => !p.text)) { if (!pg.under) put(from, "uncategorized", "front"); continue; }
      const total = wordsFrom(from, pg.to);
      // Whole-page kinds first.
      const quotes = page.filter((p) => ATTRIBUTION_RE.test(p.text) || /[”"]\s*[—–-]+\s*\S/.test(p.text)).length;
      if (quotes >= 2 && !has("testimonials") && total < 1500) { put(from, "testimonials", "front"); continue; }
      let current: SectionKind | undefined;
      for (let i = from; i < pg.to; i++) {
        let k = kindOf(lines[i], i === from || current === "dedication");
        if (k === "copyright" && total > 900) k = undefined;
        if (!k && i === from && total <= 120 && (ATTRIBUTION_RE.test(page[page.length - 1].text) && page.length > 1 || (page.every((p) => p.italic) && has("dedication")))) k = "epigraph";
        if (!k && i === from && total <= 25 && page.length <= 3 && !has("dedication") && (page[0].align === "center" || page[0].italic || page[0].newPage) && !pg.under) k = "dedication";
        if (k && k !== current && !(current === "copyright" && k !== "copyright") ) {
          current = k;
          put(i, k, "front", { copyright: "Copyright", dedication: "Dedication", epigraph: "Epigraph" }[k as string]);
        } else if (i === from && !k && (!pg.under || isFrontKind(pg.under.kind))) {
          // Text before the first heading: the opening chapter when the first one found is number 2.
          if (total >= 300 && numberedOnes[0]?.read?.n === 2 && pg === pages[pages.length - 1]) { put(i, "chapter", "body", undefined, { label: "1", inToc: undefined }); warnings.push("The text before Chapter 2 was taken as Chapter 1; it has no heading of its own."); }
          else if (isLine(lines[i])) put(i, "uncategorized", "front");
          current = "uncategorized";
        }
      }
    }
  }

  // ---- the last pages without headings
  const author = plan.author ?? coreAuthor;
  for (const s of pageStarts) {
    if (s <= lastBody || heads.has(s) || !isLine(lines[s]) || s < frontEnd) continue;
    const e = pageEnd(s);
    const text = lines.slice(s, e).map((p) => p.text).join(" ");
    if (wordsFrom(s, e) <= 250 && !has("about-author") && /\b(lives (in|on|by|with|near)|is the author of|was born in|is an? (award|best|writer|novelist|author|journalist))/i.test(text)
      && (author ? norm(text).startsWith(norm(author)) : false)) put(s, "about-author", "back", "About the Author", { inToc: undefined });
    else if (/^[^.]{0,80}(©|copyright \d{4}|all rights reserved)/i.test(text) && !has("copyright")) put(s, "copyright", "front", "Copyright");
  }

  // ---- pages holding only a picture
  for (const s of pageStarts) {
    const p = lines[s];
    if (!p.picture || p.text || pageEnd(s) !== s + 1 || p.picture.height < 4.5) continue;
    if (s === 0 && p.picture.height > p.picture.width * 1.2 && lines.length > 1) {
      plan.cover = p.index; skip(p);
      const k = sections.findIndex((x) => x.start === p.index);
      if (k >= 0) sections.splice(k, 1);
      warnings.push("The picture on the first page is now the ebook cover (Cover page).");
    } else if (s + 1 >= lines.length || sections.some((x) => x.start === lines[s + 1].index)) {
      const here = sections.findIndex((x) => x.start === p.index);
      if (here >= 0) sections.splice(here, 1);
      sections.push({ start: p.index, kind: "full-page-image", matter: s < firstBody ? "front" : s > lastBody && lastBody >= 0 && ordered.some((h) => h.at < s && h.at > lastBody) ? "back" : "body", inToc: false, picture: p.index });
      skip(p);
    }
  }
  sections.sort((a, b) => a.start - b.start);

  // ---- subheadings
  const base = chapterLevel ?? 0;
  lines.forEach((p, i) => {
    if (roles.has(p.index) || i === bookTitle) return;
    if (levels[i] !== undefined) roles.set(p.index, { as: "subheading", typed: false, level: Math.min(4, Math.max(2, levels[i]! - base + 1)) as 2 | 3 | 4 });
    else if (p.level) roles.set(p.index, { as: "text" });
  });
  const typedSubs = lines.flatMap((p, i) => {
    const next = lines[i + 1];
    return isLine(p) && lastBody >= 0 && i > firstBody && p.align === "left" && (p.bold || isBig(p)) && p.text.length <= 90 && !p.list && !/[.,;:!”"]$/.test(p.text) && !/^[“"]/.test(p.text)
      && !DATELINE_RE.test(p.text) && next && !next.newPage && next.text && !next.bold ? [i] : [];
  });
  if (typedSubs.length >= 3 && typedSubs.some((i) => !heads.has(i - 1) && !roles.has(lines[i - 1].index))) {
    const tiers = [...new Set(typedSubs.map((i) => (isBig(lines[i]) ? Math.round(lines[i].size) : 0)))].sort((a, b) => b - a);
    for (const i of typedSubs) roles.set(lines[i].index, { as: "subheading", typed: true, level: Math.min(4, 2 + tiers.indexOf(isBig(lines[i]) ? Math.round(lines[i].size) : 0)) as 2 | 3 | 4 });
  }

  // ---- quotations indented on both sides
  const inset = lines.filter((p) => isLine(p) && p.inset >= 0.25 && !p.list);
  if (inset.length < lines.length * 0.2) for (const p of inset) roles.set(p.index, { as: "quote" });

  // ---- blank lines as scene breaks: only where they are the exception
  const starts = new Set(sections.map((s) => s.start));
  const joins = lines.flatMap((q, i) => {
    const p = lines[i - 1];
    const plain = (x?: Para) => isLine(x) && !x.list && x.align === "left";
    return plain(p) && plain(q) && !q.newPage && !starts.has(q.index) && q.index - p.index - 1 === q.blanksAbove ? [q] : [];
  });
  const usual = [0, 1, 2].map((b) => joins.filter((q) => q.blanksAbove === b).length);
  const normal = usual.indexOf(Math.max(...usual));
  const gaps = joins.filter((q) => q.blanksAbove > normal);
  if (gaps.length <= joins.length * 0.25) for (const q of gaps) if (!roles.has(q.index)) roles.set(q.index, { as: "scene-break", plain: true });

  // ---- missing numbers
  let prev: number | undefined;
  for (const h of ordered) {
    if (h.kind !== "chapter" || h.read?.n === undefined || isSample(h)) continue;
    const n = h.read.n;
    if (prev !== undefined && n > prev + 1 && n <= prev + 4) warnings.push(n === prev + 2 ? `Chapter ${prev + 1} was not found (Chapter ${prev} is followed by Chapter ${n}).` : `Chapters ${prev + 1} to ${n - 1} were not found.`);
    prev = n;
  }
  plan.title ??= coreTitle;
  plan.author ??= coreAuthor;
  return plan;
}
