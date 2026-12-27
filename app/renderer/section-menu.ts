/**
 * What can be done with a section, in one place: the sidebar's right-click menu, its asterisk
 * menu and the bar above the page offer the same choices, with the same icons and words.
 */
import { changeKind, isAutomatic, KIND_GROUPS } from "../../src/model/change-kind.js";
import { bookStart, fixDepths, isNumbered, isTwoPage, openAsBook, renumber, subtreeRange } from "../../src/model/outline.js";
import type { Edition, Matter, Section, SectionKind, StartPage } from "../../src/model/types.js";
import { EYE_OFF } from "../../src/render/eye-icons.js";
import { flushEditor } from "./editor.js";
import { ICONS } from "./icons.js";
import { STAR } from "./linked.js";
import { kindIcon, pageDetail } from "./page-icons.js";
import { DRAFT, DRAFT_CSS, popupMenu, SEP, type Item } from "./style-menu.js";
import { KIND_NAMES, S, changed, emit, esc, h, sectionName, toast } from "./state.js";

const byId = (id: string) => S.book?.sections.find((x) => x.id === id);
const done = () => { emit("outline"); changed(); };

// ------------------------------------------------------------------ icons

const BLUE = "#4c9bff";
const ico = (d: string) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
/** The book from the side: its front, middle or back in blue. */
const third = (n: number) => ico(`<rect x="1.8" y="2.5" width="12.4" height="11" rx="1"/><path d="M5.2 2.5v11M10.8 2.5v11" opacity="0.6"/><rect x="${[1.8, 5.2, 10.8][n]}" y="2.5" width="${[3.4, 5.6, 3.4][n]}" height="11" rx="0.6" fill="${BLUE}" fill-opacity="0.45" stroke="${BLUE}"/>`);
export const MATTERS: { matter: Matter; name: string; icon: string }[] = [
  { matter: "front", name: "Front matter", icon: third(0) },
  { matter: "body", name: "Body", icon: third(1) },
  { matter: "back", name: "Back matter", icon: third(2) },
];
export const EDITIONS: { edition: Edition | undefined; name: string; icon: string; tip: string }[] = [
  { edition: undefined, name: "Print & ebook", icon: ico(`<path d="M1.2 3.6c1.5-.8 3-.8 4.3.2 1.3-1 2.8-1 4.3-.2v7.8c-1.5-.8-3-.8-4.3.2-1.3-1-2.8-1-4.3-.2Z"/><path d="M5.5 3.8v7.8"/><rect x="9.6" y="6" width="5" height="8.4" rx="1" fill="#fff" stroke="${BLUE}"/><path d="M11.5 12.8h1.2" stroke="${BLUE}"/>`), tip: "In the print book and the ebook" },
  { edition: "print", name: "Print only", icon: ICONS.book, tip: "In the print book, not in the ebook" },
  { edition: "ebook", name: "Ebook only", icon: ICONS.phone, tip: "In the ebook, not in the print book" },
  { edition: "draft", name: DRAFT, icon: EYE_OFF, tip: "Kept here, but left out of the book" },
];
export const editionOfSection = (s: Section) => EDITIONS.find((e) => e.edition === s.edition) ?? EDITIONS[0];

/** An open book: the page a section starts on is white with a hint of its text; the arrow shows on hover, where a click moves the start. */
export function sideSwitch(s: Section, side: "left" | "right", locked: boolean): string {
  const L = 1.5, R = 11, W = 9.5, T = 1.5, H = 13, st = side === "right" ? R : L, fc = side === "right" ? L : R;
  return `<svg viewBox="0 0 22 16" width="22" height="16" class="side-switch" aria-hidden="true"><rect x="${fc}" y="${T}" width="${W}" height="${H}" rx="0.8" fill="#e2dbcd" stroke="currentColor" stroke-width="0.8" stroke-opacity="0.35"/><g color="#6c6a64"><rect x="${st}" y="${T}" width="${W}" height="${H}" rx="0.8" fill="#fff" stroke="currentColor" stroke-width="0.8"/>${pageDetail(s.kind, st)}</g>${locked ? "" : swapArrow(side)}</svg>`;
}
/** The blue arrow in the facing page, towards where the start would move. For a drawing 22 wide. */
export function swapArrow(side: "left" | "right"): string {
  const ax = side === "right" ? 6.25 : 15.75, d = side === "right" ? -1 : 1;
  return `<path class="swap" d="M${ax - 2.6 * d} 8h${5.2 * d}M${ax + 0.6 * d} 5.9 ${ax + 2.6 * d} 8l${-2 * d} 2.1" stroke="${BLUE}" stroke-width="1.3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
}

// ------------------------------------------------------------------ changes

/** Which side a section starts on now, whether that can change, and the switch. */
export function startOf(s: Section): { side: "left" | "right"; locked: boolean } {
  const i = S.book!.sections.indexOf(s);
  const rule = i < 0 ? "right" : bookStart(S.book! as never, i);
  return { side: rule === "either" ? S.sectionPages[s.id]?.side ?? "right" : rule, locked: isTwoPage(s) || (s.kind === "full-page-image" && !!s.image?.spread) };
}
export function switchSide(s: Section) {
  const { side, locked } = startOf(s);
  if (locked) return;
  const book = S.book!, to: StartPage = side === "right" ? "left" : "right", i = book.sections.indexOf(s);
  const usual = bookStart({ ...book, sections: book.sections.map((x) => (x === s ? { ...x, start: undefined } : x)) } as never, i);
  s.start = usual === to ? undefined : to; // as the book has it: no choice of its own to keep
  done();
}
export const switchTip = (s: Section) => { const { side, locked } = startOf(s); return locked ? "Opens on two pages, so it always starts on a left-hand page" : `Switch to start on a ${side === "right" ? "left" : "right"}-hand page`; };

/** In print, ebook, both or neither: the section and everything in it. */
export function setEdition(id: string, edition: Edition | undefined) {
  const book = S.book!, i = book.sections.findIndex((x) => x.id === id);
  if (i < 0) return;
  const [a, b] = subtreeRange(book.sections, i);
  if (edition === "draft") hide(book.sections.slice(a, b));
  else for (const s of book.sections.slice(a, b)) { s.edition = edition; s.shownIn = undefined; }
  done();
}

/** Make drafts of a section and those in it, keeping where each was: one that was a draft already stays its own. */
function hide(secs: Section[]) {
  const shown = secs.filter((s) => s.edition !== "draft");
  if (!shown.length) return;
  secs[0].shownIn = { ...secs[0].shownIn, ...Object.fromEntries(shown.map((s) => [s.id, s.edition ?? null])) };
  for (const s of shown) s.edition = "draft";
}
/** Back in the book, each where it was. */
function unhide(secs: Section[]) {
  const top = secs[0], all = S.book!.sections;
  const was = top.shownIn ?? all.find((x) => x.shownIn && top.id in x.shownIn)?.shownIn;
  if (was) { for (const s of secs) if (s.edition === "draft" && s.id in was) s.edition = was[s.id] ?? undefined; }
  if (top.edition === "draft") for (const s of was ? [top] : secs) s.edition = undefined;
  top.shownIn = undefined;
}

/** What a click on an entry's number does next. Only chapters are numbered there; the others are shown or hidden. */
export function nextState(s: Section): "numbered" | "unnumbered" | "hidden" | "shown" {
  if (s.kind !== "chapter") return s.edition === "draft" ? "shown" : "hidden";
  return s.edition === "draft" ? "numbered" : isNumbered(s) ? "unnumbered" : "hidden";
}
/** Numbered, unnumbered, hidden, and round again, or straight to one of them; each step can be undone. */
export function cycleState(id: string, want?: ReturnType<typeof nextState>) {
  const book = S.book!, i = book.sections.findIndex((x) => x.id === id);
  if (i < 0) return;
  const [a, b] = subtreeRange(book.sections, i), secs = book.sections.slice(a, b), s = secs[0], to = want ?? nextState(s);
  const before = new Map(secs.map((x) => [x.id, { edition: x.edition, shownIn: x.shownIn, numbered: x.numbered, label: x.label }]));
  if (to === "hidden") hide(secs); else if (s.edition === "draft") unhide(secs);
  if (to === "numbered") s.numbered = true;
  if (to === "unnumbered") { s.numbered = false; s.label = undefined; }
  done();
  const inside = secs.length - 1, n = to === "numbered" && numberOf(s);
  const now = { numbered: n ? `is now ${KIND_NAMES[s.kind].toLowerCase()} ${esc(n)}` : "is numbered", unnumbered: "is now uncategorised, without a number", shown: "is back in the book", hidden: `${inside ? `and the ${count(inside, "item")} in it are` : "is"} now hidden: kept here, but left out of the book` }[to];
  toast(`<strong>${esc(sectionName(s))}</strong> ${now}. <button class="link" id="toast-undo" type="button">Undo</button>`, 8000);
  document.getElementById("toast-undo")!.onclick = () => {
    document.getElementById("toast")!.hidden = true;
    for (const x of S.book!.sections) if (before.has(x.id)) Object.assign(x, before.get(x.id));
    done();
  };
}

export function setNumbered(s: Section, on: boolean) {
  s.numbered = on;
  if (!on) s.label = undefined;
  done();
}

/** The number a section will print with, if it is counted. */
export function numberOf(s: Section): string | undefined {
  const book = S.book!;
  return (book.settings?.autoNumber !== false ? renumber(book.sections) : book.sections).find((x) => x.id === s.id && isNumbered(x))?.label;
}

/** Move a section (and what is in it) to another group, next to where the groups meet. */
export function moveToMatter(id: string, matter: Matter) {
  const book = S.book!;
  const secs = fixDepths(book.sections);
  const i = secs.findIndex((x) => x.id === id);
  if (i < 0 || secs[i].matter === matter) return;
  const [a, b] = subtreeRange(secs, i);
  const order: Matter[] = ["front", "body", "back"], to = order.indexOf(matter), later = to > order.indexOf(secs[i].matter);
  const top = secs[a].depth!;
  const block = secs.splice(a, b - a).map((x) => ({ ...x, matter, depth: x.depth! - top }));
  // Going later: the start of the new group. Going earlier: its end.
  const at = secs.findIndex((x) => (later ? order.indexOf(x.matter) >= to : order.indexOf(x.matter) > to));
  secs.splice(at < 0 ? secs.length : at, 0, ...block);
  book.sections = secs;
  done();
}

/** A message with a way back to how the sections stood. Text typed since then in other sections is kept. */
export function withUndo(html: string, before: Section[], touched: string[]) {
  toast(`${html} <button class="link" id="toast-undo" type="button">Undo</button>`, 12000);
  document.getElementById("toast-undo")!.onclick = () => {
    document.getElementById("toast")!.hidden = true;
    const book = S.book!;
    flushEditor();
    const now = new Map(book.sections.map((x) => [x.id, x]));
    const back = before.map((x) => { const cur = now.get(x.id); return touched.includes(x.id) || !cur ? x : { ...cur, matter: x.matter, depth: x.depth }; });
    // Sections added since stay after the one they followed.
    book.sections.forEach((x, i) => {
      if (before.some((y) => y.id === x.id)) return;
      const prev = book.sections[i - 1], at = prev ? back.findIndex((y) => y.id === prev.id) : -1;
      back.splice(at + 1, 0, x);
    });
    book.sections = fixDepths(back);
    done();
    emit("select", touched[0] && byId(touched[0]) ? touched[0] : S.current);
  };
}
const snapshot = () => structuredClone(S.book!.sections);

/** Change a section's type. Everything written in it stays; it moves to where the new type stands in a book. */
export function convertTo(id: string, kind: SectionKind, numbered?: boolean) {
  const book = S.book!;
  flushEditor();
  const s = byId(id);
  if (!s) return;
  if (s.kind === kind) { if (numbered !== undefined && numbered !== isNumbered(s)) setNumbered(s, numbered); return; }
  const before = snapshot(), name = sectionName(s), lines = s.blocks.length;
  const next = changeKind(book.sections, id, kind, book.meta);
  const n = next.findIndex((x) => x.id === id);
  if (kind === "part" || kind === "volume") next[n] = openAsBook(next[n], book.settings);
  if (kind === "chapter") next[n].numbered = numbered ?? true;
  if (kind === "part" || kind === "volume") next[n].numbered = true;
  const prev = next[n - 1], was = before.findIndex((x) => x.id === id);
  const moved = next[n].matter !== before[was].matter || before[was - 1]?.id !== prev?.id;
  book.sections = next;
  done();
  emit("select", id);
  const t = next[n], intoText = t.moved && t.blocks.length > lines;
  withUndo(`<strong>${esc(name)}</strong> is now: ${esc((KIND_NAMES[kind] ?? kind).toLowerCase())}.${moved ? ` It moved ${prev && prev.matter === t.matter ? `to after \u201C${esc(sectionName(prev))}\u201D` : `to the start of the ${t.matter === "body" ? "body" : `${t.matter} matter`}`}.` : ""}${intoText ? " Its title is now the first line of the text." : ""}`, before, [id]);
}

// ------------------------------------------------------------------ deleting

/** Words in a section's text. */
export const wordCount = (s: Section): number => {
  let n = 0;
  const walk = (x: unknown) => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === "object") { const o = x as Record<string, unknown>; if (o.type === "text" && typeof o.text === "string") n += o.text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length; else Object.values(o).forEach(walk); }
  };
  walk(s.blocks);
  return n;
};
const count = (n: number, one: string) => `${n.toLocaleString("en-GB")} ${one}${n === 1 ? "" : "s"}`;

/** Ask before something large goes. Resolves true for yes. */
export function confirmBox(title: string, text: string, yes: string): Promise<boolean> {
  return new Promise((resolve) => {
    const no = h("button", { type: "button", class: "small" }, "Cancel"), ok = h("button", { type: "button", class: "small danger", id: "confirm-yes" }, yes);
    const box = h("dialog", { class: "confirm", id: "confirm-box", "aria-label": title }, h("h2", {}, title), h("p", {}, text), h("div", { class: "pop-actions" }, h("span", { class: "spacer" }), no, ok));
    const end = (v: boolean) => { box.close(); box.remove(); resolve(v); };
    no.onclick = () => end(false);
    ok.onclick = () => end(true);
    box.addEventListener("cancel", (e) => { e.preventDefault(); end(false); });
    document.body.append(box);
    box.showModal();
    no.focus();
  });
}

/** Delete a section. Folded with others inside it, they all go, once the author has agreed; open, what is inside stays and moves up a level. */
export async function deleteSection(id: string, folded: boolean) {
  const book = S.book!;
  flushEditor();
  const i = book.sections.findIndex((x) => x.id === id);
  if (i < 0) return;
  const s = book.sections[i], name = sectionName(s);
  const [a, b] = subtreeRange(book.sections, i), all = folded && b > a + 1;
  if (all) {
    const inside = book.sections.slice(a, b), words = inside.reduce((n, x) => n + wordCount(x), 0);
    if (!(await confirmBox(`Delete \u201C${name}\u201D and everything in it?`, `This deletes ${count(inside.length, "item")} with ${count(words, "word")}.`, `Delete ${count(inside.length, "item")}`))) return;
  }
  if (book.sections.length <= (all ? b - a : 1)) { toast("A book needs at least one section."); return; }
  const before = snapshot();
  const gone = book.sections.slice(a, all ? b : a + 1).map((x) => x.id);
  const secs = fixDepths(book.sections);
  secs.splice(a, b - a, ...(all ? [] : secs.slice(a + 1, b).map((x) => ({ ...x, depth: Math.max(0, x.depth! - 1) }))));
  book.sections = fixDepths(secs);
  done();
  if (gone.includes(S.current)) emit("select", (secs[a]?.matter === s.matter ? secs[a] : secs[a - 1] ?? secs[0]).id);
  withUndo(`Deleted <strong>${esc(name)}</strong>${all ? ` and the ${count(gone.length - 1, "item")} in it` : ""}.`, before, gone);
}

// ------------------------------------------------------------------ the menus

const AUTOMATIC = "Made from the rest of the book, so it can\u2019t become another type";

/** Every type a section can become, in one list. */
export function kindItems(id: string): Item[] {
  const s = byId(id);
  if (!s) return [];
  if (isAutomatic(s.kind)) return [{ label: KIND_NAMES[s.kind], lead: kindIcon(s.kind), checked: true, disabled: true, tip: AUTOMATIC }];
  const one = (k: SectionKind): Item[] => {
    const run = (numbered?: boolean) => () => convertTo(id, k, numbered);
    if (k !== "chapter") return [{ label: KIND_NAMES[k], lead: kindIcon(k), checked: s.kind === k, run: run() }];
    const counted = s.kind === "chapter" && isNumbered(s);
    return [{ label: "Chapter", lead: kindIcon(k), checked: counted, run: run(true) }, { label: "Uncategorised chapter", lead: kindIcon(k), checked: s.kind === k && !counted, run: run(false) }];
  };
  const items = KIND_GROUPS.flatMap((g, i) => [...(i ? [SEP] : []), ...g.flatMap(one)]);
  return s.kind === "full-page-image" ? [{ label: KIND_NAMES[s.kind], lead: kindIcon(s.kind), checked: true }, SEP, ...items] : items;
}

const NEVER_LISTED: SectionKind[] = ["title-page", "toc"];
export const tocItem = (s: Section): Item | null => (NEVER_LISTED.includes(s.kind) ? null : { label: "Include in Table of Contents", lead: ICONS.list, checked: s.inToc, disabled: s.edition === "draft", keepOpen: true, run: () => { const x = byId(s.id)!; x.inToc = !x.inToc; done(); } });
export const numberedItem = (s: Section): Item | null => (["chapter", "part", "volume"].includes(s.kind) ? { label: "Numbered", lead: ICONS.numbers, checked: isNumbered(s), keepOpen: true, tip: "The ones after it renumber", run: () => { const x = byId(s.id)!; setNumbered(x, !isNumbered(x)); } } : null);
export const beginsItem = (s: Section): Item => {
  const { side, locked } = startOf(s);
  return { label: `Begins on a ${side} page`, lead: sideSwitch(s, side, locked), cls: "swaps", disabled: locked, tip: switchTip(s), keepOpen: true, run: () => switchSide(byId(s.id)!) };
};
const twoPageItem = (s: Section): Item | null => (s.kind === "part" ? { label: "Two-page opening", lead: ICONS.spread, checked: isTwoPage(s), keepOpen: true, tip: "A left-hand page faces the part\u2019s title, which stands on the right", run: () => { const x = byId(s.id)!; x.twoPage = !isTwoPage(x); done(); } } : null);
const settingsItem = (s: Section): Item => ({ label: "Settings", lead: STAR, tip: "This section\u2019s settings, above its page", run: () => { emit("select", s.id); emit("section-settings", s.id); } });
const deleteItem = (s: Section, folded: boolean): Item => ({ label: "Delete", lead: ICONS.trash, note: "Del", run: () => void deleteSection(s.id, folded) });
const only = (l: (Item | null)[]) => l.filter((x): x is Item => !!x);

/** Right-click on an entry in the sidebar. */
export function entryMenu(id: string, at: { x: number; y: number }, folded: () => boolean) {
  popupMenu(() => {
    const s = byId(id);
    if (!s) return [];
    const now = editionOfSection(s);
    return only([
      { label: "Convert to", lead: kindIcon(s.kind), disabled: isAutomatic(s.kind), tip: isAutomatic(s.kind) ? AUTOMATIC : undefined, sub: () => kindItems(id) },
      SEP,
      numberedItem(s), tocItem(s),
      { label: "Included in", lead: now.icon, note: s.edition === "draft" ? "Draft" : now.name, sub: () => EDITIONS.map((e) => ({ label: e.name, css: e.edition === "draft" ? DRAFT_CSS : undefined, lead: e.icon, tip: e.tip, checked: byId(id)!.edition === e.edition, keepOpen: true, run: () => setEdition(id, e.edition) })) },
      beginsItem(s), twoPageItem(s),
      SEP, settingsItem(s), deleteItem(s, folded()),
    ]);
  }, at);
}

/** An entry's asterisk: the same choices, closer together. */
export function starMenu(id: string, at: { x: number; y: number }, folded: () => boolean) {
  popupMenu(() => {
    const s = byId(id);
    if (!s) return [];
    return only([
      { label: s.kind === "chapter" && !isNumbered(s) ? "Uncategorised chapter" : KIND_NAMES[s.kind], lead: kindIcon(s.kind), disabled: isAutomatic(s.kind), tip: isAutomatic(s.kind) ? AUTOMATIC : "Change what this is", sub: () => kindItems(id) },
      { label: MATTERS.find((m) => m.matter === s.matter)!.name, icons: MATTERS.map((m) => ({ icon: m.icon, label: m.name, on: s.matter === m.matter, run: () => moveToMatter(id, m.matter) })) },
      { label: editionOfSection(s).name, css: s.edition === "draft" ? DRAFT_CSS : undefined, icons: EDITIONS.map((e) => ({ icon: e.icon, label: `${e.name}: ${e.tip.charAt(0).toLowerCase()}${e.tip.slice(1)}`, on: s.edition === e.edition, run: () => setEdition(id, e.edition) })) },
      tocItem(s), numberedItem(s), beginsItem(s), twoPageItem(s),
      SEP, settingsItem(s), deleteItem(s, folded()),
    ]);
  }, at, undefined, undefined, "compact");
}
