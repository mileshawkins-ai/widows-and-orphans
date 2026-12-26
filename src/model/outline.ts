/**
 * The book's outline: sections in reading order, each with a nesting depth.
 * A section at depth n belongs to the nearest earlier section at depth n-1
 * (a chapter inside a part, a part inside a volume). Pure functions, shared by
 * the exporters and the app's navigator.
 */
import { defaultStart, type Book, type Matter, type Section, type StartPage } from "./types.js";

/** Effective depth of every section, inferring it where the section has none. */
export function sectionDepths(sections: Section[]): number[] {
  const out: number[] = [];
  // Inference: chapters (and other body sections) after a part sit inside it;
  // parts after a volume sit inside it.
  let volumeOpen = false;
  let partOpen = false;
  let lastMatter: Matter | undefined;
  sections.forEach((s, i) => {
    if (s.matter !== lastMatter) { volumeOpen = partOpen = false; lastMatter = s.matter; }
    let d: number;
    if (s.depth !== undefined) {
      const prev = i > 0 && sections[i - 1].matter === s.matter ? out[i - 1] : -1;
      d = Math.max(0, Math.min(s.depth, prev + 1));
    } else if (s.kind === "volume") { d = 0; volumeOpen = true; partOpen = false; }
    else if (s.kind === "part") { d = volumeOpen ? 1 : 0; partOpen = true; }
    else if (s.matter === "body" && (partOpen || volumeOpen)) d = (volumeOpen ? 1 : 0) + (partOpen ? 1 : 0);
    else d = 0;
    out.push(d);
  });
  return out;
}

/** Write explicit depths onto every section (done once a book is opened in the app). */
export function fixDepths(sections: Section[]): Section[] {
  const d = sectionDepths(sections);
  return sections.map((s, i) => ({ ...s, depth: d[i] }));
}

/** Index range [start, end) of a section and everything nested under it. */
export function subtreeRange(sections: Section[], index: number): [number, number] {
  const d = sectionDepths(sections);
  let end = index + 1;
  while (end < sections.length && sections[end].matter === sections[index].matter && d[end] > d[index]) end++;
  return [index, end];
}

/** Move a section (with its children) above its previous sibling. Returns a new array, or null if it can't move. */
export function moveUp(sections: Section[], index: number): Section[] | null {
  const d = fixDepths(sections);
  const [s, e] = subtreeRange(d, index);
  // Previous sibling: nearest earlier section at the same depth, without passing the parent.
  let p = s - 1;
  while (p >= 0 && d[p].matter === d[s].matter && d[p].depth! > d[s].depth!) p--;
  if (p < 0 || d[p].matter !== d[s].matter || d[p].depth! < d[s].depth!) return null;
  const block = d.slice(s, e);
  const out = [...d.slice(0, p), ...block, ...d.slice(p, s), ...d.slice(e)];
  return out;
}

/** Move a section (with its children) below its next sibling. */
export function moveDown(sections: Section[], index: number): Section[] | null {
  const d = fixDepths(sections);
  const [s, e] = subtreeRange(d, index);
  if (e >= d.length || d[e].matter !== d[s].matter || d[e].depth! < d[s].depth!) return null;
  const [, ne] = subtreeRange(d, e);
  return [...d.slice(0, s), ...d.slice(e, ne), ...d.slice(s, e), ...d.slice(ne)];
}

/** Nest a section (with its children) inside the section above it. */
export function indent(sections: Section[], index: number): Section[] | null {
  const d = fixDepths(sections);
  if (index === 0 || d[index - 1].matter !== d[index].matter) return null;
  // Can only go one level deeper than the previous sibling-or-parent.
  if (d[index - 1].depth! < d[index].depth!) return null;
  const [s, e] = subtreeRange(d, index);
  return d.map((x, i) => (i >= s && i < e ? { ...x, depth: x.depth! + 1 } : x));
}

/** Move a section (with its children) one level out of its parent. */
export function outdent(sections: Section[], index: number): Section[] | null {
  const d = fixDepths(sections);
  if (d[index].depth === 0) return null;
  const [s, e] = subtreeRange(d, index);
  // Following siblings stay in the old parent: move this subtree after them.
  let after = e;
  while (after < d.length && d[after].matter === d[s].matter && d[after].depth! >= d[s].depth!) after++;
  const block = d.slice(s, e).map((x) => ({ ...x, depth: x.depth! - 1 }));
  return [...d.slice(0, s), ...d.slice(e, after), ...block, ...d.slice(after)];
}

/** Whether a section is counted when numbering chapters or parts. */
export function isNumbered(s: Section): boolean {
  if (s.kind !== "chapter" && s.kind !== "part" && s.kind !== "volume") return false;
  if (s.numbered !== undefined) return s.numbered;
  // Unlabelled prologue, epilogue and interlude chapters stay unnumbered.
  return !(s.kind === "chapter" && !s.label && /^(prologue|epilogue|interlude)\b/i.test(s.title ?? ""));
}

/** Renumber chapters, parts and volumes in reading order (labels "1", "2", ...). */
export function renumber(sections: Section[]): Section[] {
  const n: Record<string, number> = { chapter: 0, part: 0, volume: 0 };
  return sections.map((s) => {
    if (s.edition === "draft") return isNumbered(s) ? { ...s, numbered: true, label: undefined } : s; // not in the book, so not counted
    if (!isNumbered(s)) return s.kind === "chapter" || s.kind === "part" || s.kind === "volume" ? (s.numbered === false ? { ...s, label: undefined } : s) : s;
    return { ...s, label: String((n[s.kind] = s.numberFrom ?? n[s.kind] + 1)) };
  });
}


/**
 * Page a section opens on in print: its own choice, else the book's chapter rule
 * (for chapters), else the convention for its kind.
 */
/** A part opens on two pages by default: a left-hand page facing its title on the right. */
export function isTwoPage(s: Section): boolean {
  return s.kind === "part" && s.twoPage !== false;
}

/** Give a part or volume the opening chosen for all of them in the book. */
export function openAsBook(s: Section, settings: Book["settings"]): Section {
  if (s.kind === "part") {
    const v = settings?.partStart ?? "two-page";
    return { ...s, twoPage: v === "two-page" ? undefined : false, start: v === "two-page" ? undefined : v };
  }
  return s.kind === "volume" ? { ...s, start: settings?.volumeStart } : s;
}

export function bookStart(book: Book, index: number): StartPage {
  const s = book.sections[index];
  if (s.kind === "full-page-image" && s.image?.spread) return "left";
  if (isTwoPage(s)) return "left";
  if (s.start) return s.start;
  const rule = book.settings?.chapterStart;
  if (s.kind !== "chapter" || !rule) return defaultStart(s.kind);
  if (rule === "right" || rule === "left" || rule === "either") return rule;
  const chapters = book.sections.filter((x) => x.kind === "chapter");
  const n = chapters.indexOf(s);
  if (rule === "first-right") return n === 0 ? "right" : "either";
  return n % 2 === 0 ? "right" : "left"; // alternate
}

/**
 * Move a section (with its children) to just before another section, or to the end
 * of its group (before = null), at the given depth. Used by drag and drop.
 */
export function moveTo(sections: Section[], index: number, beforeId: string | null, depth: number): Section[] | null {
  const d = fixDepths(sections);
  const [s, e] = subtreeRange(d, index);
  const moving = d.slice(s, e);
  if (beforeId && moving.some((x) => x.id === beforeId)) return null; // into itself
  const shift = depth - d[s].depth!;
  const block = moving.map((x) => ({ ...x, depth: Math.max(0, x.depth! + shift) }));
  const rest = [...d.slice(0, s), ...d.slice(e)];
  let at: number;
  if (beforeId) at = rest.findIndex((x) => x.id === beforeId);
  else {
    at = -1;
    rest.forEach((x, i) => { if (x.matter === d[s].matter) at = i + 1; });
    if (at < 0) return null;
  }
  if (at < 0) return null;
  // Stay within the section's own group (front, body or back matter).
  const before = rest[at - 1], after = rest[at];
  if ((before?.matter ?? d[s].matter) !== d[s].matter && (after?.matter ?? d[s].matter) !== d[s].matter) return null;
  const out = [...rest.slice(0, at), ...block, ...rest.slice(at)];
  if (out.every((x, i) => x.id === d[i].id && x.depth === d[i].depth)) return null;
  return fixDepths(out);
}

/**
 * Move a section (with its children) to any group of the book: just before another
 * section, or (before = null) at the end of the group `matter`. The moved entries take
 * that group's matter. Used by drag and drop across front matter, body and back matter.
 */
export function moveAcross(sections: Section[], index: number, beforeId: string | null, depth: number, matter: Section["matter"]): Section[] | null {
  const d = fixDepths(sections);
  const [s, e] = subtreeRange(d, index);
  const moving = d.slice(s, e);
  if (beforeId && moving.some((x) => x.id === beforeId)) return null;
  const shift = depth - d[s].depth!;
  const block = moving.map((x) => ({ ...x, matter, depth: Math.max(0, x.depth! + shift) }));
  const rest = [...d.slice(0, s), ...d.slice(e)];
  const order = ["front", "body", "back"];
  let at: number;
  if (beforeId) at = rest.findIndex((x) => x.id === beforeId);
  else {
    // The end of that group, or where it would begin if it is empty.
    at = -1;
    rest.forEach((x, i) => { if (x.matter === matter) at = i + 1; });
    if (at < 0) { at = rest.findIndex((x) => order.indexOf(x.matter) > order.indexOf(matter)); if (at < 0) at = rest.length; }
  }
  if (at < 0) return null;
  const out = [...rest.slice(0, at), ...block, ...rest.slice(at)];
  if (out.every((x, i) => x.id === d[i].id && x.depth === d[i].depth && x.matter === d[i].matter)) return null;
  return fixDepths(out);
}

/**
 * Put a section (with its children) inside a part or volume, as its last entry; or,
 * with parentId null, take it out to the top level just after the part it was in.
 */
export function moveInto(sections: Section[], index: number, parentId: string | null): Section[] | null {
  const d = fixDepths(sections);
  const [s, e] = subtreeRange(d, index);
  const moving = d.slice(s, e);
  const rest = [...d.slice(0, s), ...d.slice(e)];
  let at: number, depth: number;
  if (parentId) {
    if (moving.some((x) => x.id === parentId)) return null; // into itself
    const p = rest.findIndex((x) => x.id === parentId);
    if (p < 0 || rest[p].matter !== d[s].matter) return null;
    const [, pe] = subtreeRange(rest, p);
    at = pe;
    depth = rest[p].depth! + 1;
  } else {
    if (d[s].depth === 0) return null;
    // After the top-level entry that contained it.
    let top = s - 1;
    while (top > 0 && d[top].depth! > 0) top--;
    const t = rest.findIndex((x) => x.id === d[top].id);
    at = subtreeRange(rest, t)[1];
    depth = 0;
  }
  const shift = depth - d[s].depth!;
  const out = [...rest.slice(0, at), ...moving.map((x) => ({ ...x, depth: x.depth! + shift })), ...rest.slice(at)];
  if (out.every((x, i) => x.id === d[i].id && x.depth === d[i].depth)) return null;
  return fixDepths(out);
}

/** The part or volume a section sits inside, if any. */
export function parentOf(sections: Section[], index: number): Section | undefined {
  const d = fixDepths(sections);
  for (let i = index - 1; i >= 0; i--) if (d[i].depth! < d[index].depth!) return sections[i];
  return undefined;
}
