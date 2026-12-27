/**
 * Spelling: words that aren't in the list are underlined in the editor; a right-click offers
 * corrections, or adds the word to the book's own words or to the writer's dictionary.
 * The Book tab chooses British or American spelling and lists every word to check in the book.
 * The word lists are read in a separate process (app/language.ts); nothing leaves the computer.
 */
import { Extension, type Editor } from "@tiptap/core";
import type { Node as PMNode } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import type { Inline } from "../../src/model/types.js";
import type { SpellingLanguage } from "../shared.js";
import { inlineRuns, showInText } from "./find.js";
import { grammarSetting } from "./grammar.js";
import { popupMenu, SEP, type Item } from "./style-menu.js";
import { S, changed, emit, h, info, on, section, sectionName, settings, wao } from "./state.js";

const svg = (d: string) => `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const BLUE = `stroke="#4c9bff"`;
export const FIX_ICON = svg(`<path d="M2.5 12.5h11" opacity="0.5"/><path d="m4 7 2.6 2.6L12 4" ${BLUE}/>`);
const BOOK_ICON = svg(`<path d="M3 13V3.5A1.5 1.5 0 0 1 4.5 2H13v9.5H4.5A1.5 1.5 0 0 0 3 13a1 1 0 0 0 1 1h9"/><path d="M8 4.6v4M6 6.6h4" ${BLUE}/>`);
const MINE_ICON = svg(`<circle cx="6" cy="5" r="2.4"/><path d="M1.8 13c.3-2.7 2-4 4.2-4s3.9 1.3 4.2 4"/><path d="M13 5v4M11 7h4" ${BLUE}/>`);
const FIND_ICON = svg(`<circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.3 3.3" ${BLUE}/>`);

// ------------------------------------------------------------------ language and own words

/** The spelling in force: the book's choice, or what its language asks for. Null when there is none. */
export function spellingLanguage(): SpellingLanguage | null {
  if (!S.book) return null;
  const own = settings().spelling;
  if (own) return own === "off" ? null : own;
  const l = S.book.meta.language ?? "";
  if (l === "en-US") return "en-US";
  if (l === "en-CA") return "en-GB-ize";
  return /^en\b/.test(l) ? "en-GB" : null;
}

let accepted: { all: Set<string>; lower: Set<string> } | null = null;
/** Words that count as right here: the book's, the writer's, and the names in the book's details. */
function own() {
  if (!accepted) {
    const m = S.book!.meta;
    const list = [...(settings().words ?? []), ...(S.library.words ?? []), ...words([m.title, m.subtitle, m.author, m.publisher].filter(Boolean).join(" \n ")).map((t) => t.word)];
    accepted = { all: new Set(list), lower: new Set(list.map((w) => w.toLowerCase())) };
  }
  return accepted;
}
function isOwn(w: string) {
  const o = own(), lower = w.toLowerCase();
  if (o.all.has(w)) return true;
  if (w === w.toUpperCase()) return o.lower.has(lower);
  return w[0] !== lower[0] && o.all.has(lower);
}

// ------------------------------------------------------------------ words

export interface Token { word: string; from: number; to: number; /** The same word twice running: from the end of the first. */ again?: boolean }

/** Short forms that begin with an apostrophe. */
const CLIPPED = new Set(["em", "tis", "twas", "twere", "twill", "cause", "bout", "til", "round", "gainst", "neath", "n", "cos", "ere"]);
/** Words that are often right twice running. */
const TWICE = new Set(["had", "that", "no", "very", "ha", "ho", "bye", "so", "now", "there", "yes", "night", "hush", "knock", "tut", "well", "is", "her", "you", "do", "never", "more", "on"]);

/** The words of a text that a spelling list can judge, with where they are. */
export function words(text: string): Token[] {
  const out: Token[] = [];
  const re = /\p{L}[\p{L}\p{M}\u00AD]*(?:['\u2019][\p{L}\p{M}\u00AD]+)*/gu;
  let before: { lower: string; to: number } | null = null;
  for (const m of text.matchAll(re)) {
    const from = m.index, to = from + m[0].length;
    const prev = text[from - 1] ?? " ", next = text[to] ?? " ";
    let word = m[0].replace(/\u00AD/g, "").replace(/\u2019/g, "'").normalize("NFC");
    const lower = word.toLowerCase();
    if (before && before.lower === lower && !TWICE.has(lower) && /^\s+$/.test(text.slice(before.to, from))) out.push({ word, from: before.to, to, again: true });
    before = { lower, to };
    if (word.length < 2 || !/^[\p{Script=Latin}\p{M}']+$/u.test(word)) continue;
    // Parts of an address, a file name or a number: 12th, www.example.com, name@place.
    if (/[\p{N}@_/\\]/u.test(prev + next) || (next === "." && /\p{L}/u.test(text[to + 1] ?? "")) || (prev === "." && /\p{L}/u.test(text[from - 2] ?? ""))) continue;
    if (/^[IVXLCDM]+$/.test(word)) continue;
    if ((prev === "-" || next === "-" || prev === "\u2011" || next === "\u2011") && word.length <= 3) continue;
    if (/['\u2018\u2019]/.test(prev) && CLIPPED.has(lower)) continue;
    let end = to;
    if (/'s$/i.test(word)) { word = word.slice(0, -2); end = from + m[0].length - 2; }
    if (/['\u2019]/.test(next) && /in$/i.test(word)) word += word === word.toUpperCase() ? "G" : "g"; // goin'
    if (word.length > 1) out.push({ word, from, to: end });
  }
  return out;
}

/** A text block's text, one character for each position, so that places in it are places in the document. */
export function plainText(node: PMNode): string {
  let s = "";
  node.forEach((c) => { s += c.isText ? (c.marks.some((m) => m.type.name === "redact") ? "\uFFFC".repeat(c.nodeSize) : c.text!) : "\uFFFC".repeat(c.nodeSize); });
  return s;
}
const tokenCache = new WeakMap<PMNode, Token[]>();
function tokensOf(node: PMNode) {
  let t = tokenCache.get(node);
  if (!t) tokenCache.set(node, (t = words(plainText(node))));
  return t;
}

// ------------------------------------------------------------------ verdicts

const verdicts = new Map<string, boolean>(); // "en-GB word" -> right or wrong
/** Look up the words not met before. */
async function learn(lang: SpellingLanguage, list: Iterable<string>) {
  const ask = [...new Set(list)].filter((w) => !verdicts.has(`${lang} ${w}`));
  if (!ask.length) return;
  const r = await wao.spellCheck(lang, ask);
  if (!r.ok) throw new Error(r.error);
  const wrong = new Set(r.value);
  for (const w of ask) verdicts.set(`${lang} ${w}`, !wrong.has(w));
}
const isWrong = (lang: SpellingLanguage, t: Token) => t.again || (verdicts.get(`${lang} ${t.word}`) === false && !isOwn(t.word));

// ------------------------------------------------------------------ underlines

const key = new PluginKey<DecorationSet>("spelling");
let redraw: (() => void) | null = null;
/** After a change of language or of the accepted words. */
export function respell() { accepted = null; redraw?.(); listLater(0); }

export const Spelling = Extension.create({
  name: "spelling",
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key,
      state: { init: () => DecorationSet.empty, apply: (tr, set) => (tr.getMeta(key) as DecorationSet | undefined) ?? set.map(tr.mapping, tr.doc) },
      props: { decorations: (state) => key.getState(state) },
      view: (view) => {
        let timer = 0, run = 0, typed = false, held = false;
        const later = (ms: number) => { clearTimeout(timer); timer = window.setTimeout(() => void draw(view), ms); };
        const draw = async (v: EditorView) => {
          const mine = ++run, lang = spellingLanguage();
          const found: { t: Token; at: number }[] = [];
          if (lang) v.state.doc.descendants((n, p) => { if (!n.isTextblock) return true; for (const t of tokensOf(n)) found.push({ t, at: p + 1 }); return false; });
          try { if (lang) await learn(lang, found.map((f) => f.t.word)); } catch (e) { console.warn("spelling", e); return; }
          if (mine !== run || v.isDestroyed) return;
          const sel = v.state.selection;
          held = false;
          const decos: Decoration[] = [];
          for (const { t, at } of found) {
            if (!isWrong(lang!, t)) continue;
            const from = at + t.from, to = at + t.to;
            // A word still being typed isn't wrong yet.
            if (typed && sel.empty && sel.from > from && sel.from <= to) { held = true; continue; }
            decos.push(Decoration.inline(from, to, { class: "sp-bad", ...(t.again ? { "data-again": "1", title: "The same word twice. Right-click to remove one." } : { "data-word": t.word, title: "Not in the word list. Right-click for suggestions." }) }));
          }
          const old = key.getState(v.state);
          if (!decos.length && old === DecorationSet.empty) return;
          v.dispatch(v.state.tr.setMeta(key, decos.length ? DecorationSet.create(v.state.doc, decos) : DecorationSet.empty).setMeta("addToHistory", false));
        };
        redraw = () => later(0);
        later(50);
        return {
          update: (v, before) => {
            if (!v.state.doc.eq(before.doc)) { typed = v.hasFocus(); later(300); }
            else if (held && !v.state.selection.eq(before.selection)) { typed = false; later(0); }
          },
          destroy: () => { clearTimeout(timer); run++; },
        };
      },
    })];
  },
});

// ------------------------------------------------------------------ right-click

const addTo = (list: string[] | undefined, w: string[]) => [...new Set([...(list ?? []), ...w])].sort((a, b) => a.localeCompare(b));
export function acceptInBook(...w: string[]) { settings().words = addTo(settings().words, w); changed(); respell(); }
function acceptAlways(w: string) { S.library.words = addTo(S.library.words, [w]); void wao.saveLibrary(S.library); respell(); }

const acceptItems = (word: string): Item[] => [
  { label: "Add to this book\u2019s words", lead: BOOK_ICON, tip: "For names and invented words: kept in the project, and right everywhere in this book", run: () => acceptInBook(word) },
  { label: "Add to my dictionary", lead: MINE_ICON, tip: "Right in every book you open on this computer", run: () => acceptAlways(word) },
];

/** Put `text` in place of a stretch of the document, keeping its formatting. */
export function replaceText(editor: Editor, from: number, to: number, text: string) {
  const tr = editor.state.tr;
  if (text) tr.replaceWith(from, to, editor.schema.text(text, editor.state.doc.resolve(from + 1).marks())); else tr.delete(from, to);
  editor.view.dispatch(tr);
  editor.commands.focus();
}

/** The choices for a misspelt word under the pointer; none when the word is fine. */
export async function spellingItems(editor: Editor, target: HTMLElement): Promise<Item[]> {
  const el = target.closest<HTMLElement>(".sp-bad");
  const lang = spellingLanguage();
  if (!el || !lang) return [];
  const pos = editor.view.posAtDOM(el, 0);
  const d = key.getState(editor.state)?.find(pos, pos + 1).find((x) => x.from <= pos && x.to > pos);
  if (!d) return [];
  if (el.dataset.again) return [{ label: "Remove the repeated word", lead: FIX_ICON, run: () => replaceText(editor, d.from, d.to, "") }, SEP];
  const word = el.dataset.word!;
  const r = await wao.spellSuggest(lang, word);
  const list = r.ok ? r.value : [];
  const curly = editor.state.doc.textBetween(d.from, d.to).includes("\u2019") || !editor.state.doc.textBetween(d.from, d.to).includes("'");
  return [
    ...(list.length ? list.map((s) => ({ label: s, css: "font-weight: 600", lead: FIX_ICON, run: () => replaceText(editor, d.from, d.to, curly ? s.replace(/'/g, "\u2019") : s) })) : [{ label: "No suggestions", disabled: true, lead: FIX_ICON }]),
    SEP, ...acceptItems(word), SEP,
  ];
}

// ------------------------------------------------------------------ the Book tab

interface Found { word: string; n: number; section: string; note?: string }
/** Every word to check in the whole book: the text, titles and notes. */
async function wholeBook(): Promise<Found[]> {
  const lang = spellingLanguage(), b = S.book;
  if (!lang || !b) return [];
  const seen: { t: Token; section: string; note?: string }[] = [];
  const where: Record<string, string> = {};
  const read = (inl: Inline[], id: string, note?: string) => {
    const text = inl.map((i) => (i.type === "text" ? (i.marks?.includes("redact") ? "\uFFFC" : i.text) : "\uFFFC")).join("");
    for (const i of inl) if (i.type === "footnote-ref") where[i.id] = id;
    for (const t of words(text)) if (!t.again) seen.push({ t, section: id, note });
  };
  for (const s of b.sections) {
    for (const t of words([s.title, s.subtitle].filter(Boolean).join(" \n "))) if (!t.again) seen.push({ t, section: s.id });
    inlineRuns(s.blocks, (inl) => read(inl, s.id));
  }
  for (const f of Object.values(b.footnotes)) if (where[f.id]) inlineRuns(f.blocks, (inl) => read(inl, where[f.id], f.id));
  await learn(lang, seen.map((x) => x.t.word));
  const out = new Map<string, Found>();
  for (const x of seen) if (isWrong(lang, x.t)) {
    const f = out.get(x.t.word);
    if (f) { f.n++; if (f.note && !x.note) { f.section = x.section; f.note = undefined; } } else out.set(x.t.word, { word: x.t.word, n: 1, section: x.section, note: x.note });
  }
  return [...out.values()].sort((a, b2) => a.word.localeCompare(b2.word));
}

function show(f: Found) {
  if (f.note) {
    if (S.current !== f.section) emit("select", f.section);
    setTimeout(() => { const el = document.querySelector<HTMLElement>(`#editor .fn-ref[data-fn="${CSS.escape(f.note!)}"]`); el?.scrollIntoView({ block: "center" }); el?.click(); }, 150);
    return;
  }
  const s = section(f.section);
  if (s && !inlineHas(s.blocks, f.word)) { if (S.current !== s.id) emit("select", s.id); return; } // only in the title
  showInText(f.word, f.section);
}
function inlineHas(blocks: Parameters<typeof inlineRuns>[0], word: string) {
  let yes = false;
  inlineRuns(blocks, (inl) => { if (inl.some((i) => i.type === "text" && i.text.replace(/\u2019/g, "'").includes(word))) yes = true; });
  return yes;
}

let listTimer = 0;
function listLater(ms = 900) { clearTimeout(listTimer); listTimer = window.setTimeout(() => void drawList(), ms); }

async function drawList() {
  const box = document.getElementById("sp-list");
  if (!box || !S.book || !box.isConnected || !(box.closest("details") as HTMLDetailsElement).open) return;
  const lang = spellingLanguage();
  let list: Found[];
  try { list = await wholeBook(); } catch { box.replaceChildren(h("span", { class: "muted" }, "Spelling couldn\u2019t start.")); return; }
  const mine = settings().words ?? [], always = S.library.words ?? [];
  const chip = (w: string, off: () => void) => h("span", { class: "sp-chip" }, w, h("button", { title: `Take \u201C${w}\u201D out`, "aria-label": `Take ${w} out`, onclick: off }, "\u00D7"));
  const keep = (id: string, title: string, tip: string, ws: string[], off: (w: string) => void) => {
    const open = !!document.querySelector(`#${id}[open]`);
    return ws.length ? h("details", { class: "sp-own", id, open }, h("summary", {}, `${title} (${ws.length})`, info(tip)), h("div", { class: "sp-chips" }, ...ws.map((w) => chip(w, () => off(w))))) : null;
  };
  const top = box.querySelector(".sp-words")?.scrollTop ?? 0;
  box.replaceChildren(...[
    lang && h("div", { class: "sp-head" }, h("span", { id: "sp-count" }, list.length ? `${list.length} word${list.length === 1 ? "" : "s"} to check` : "No words to check"),
      list.length > 1 ? h("button", { class: "link", id: "sp-all", title: "Add every word in this list to the book\u2019s words. Correct the real mistakes first.", onclick: () => acceptInBook(...list.map((f) => f.word)) }, "Accept all") : null),
    lang && list.length ? h("div", { class: "sp-words" }, ...list.map((f) => h("button", {
      class: "sp-word", title: `${f.n} time${f.n === 1 ? "" : "s"}, first in \u201C${sectionName(section(f.section)!)}\u201D${f.note ? " (a note)" : ""}`,
      onclick: () => show(f),
      oncontextmenu: (e: MouseEvent) => { e.preventDefault(); popupMenu(() => [{ label: "Show in the text", lead: FIND_ICON, run: () => show(f) }, SEP, ...acceptItems(f.word)], { x: e.clientX, y: e.clientY }); },
    }, h("span", {}, f.word), f.n > 1 ? h("small", {}, String(f.n)) : null,
      h("i", { class: "sp-add", role: "button", title: "Add to this book\u2019s words", html: BOOK_ICON, onclick: (e: MouseEvent) => { e.stopPropagation(); acceptInBook(f.word); } })))) : null,
    keep("sp-book", "This book\u2019s words", "Names and invented words accepted in this book. They are saved in the project.", mine, (w) => { const rest = mine.filter((x) => x !== w); settings().words = rest.length ? rest : undefined; changed(); respell(); }),
    keep("sp-mine", "My dictionary", "Words accepted in every book on this computer.", always, (w) => { S.library.words = always.filter((x) => x !== w); void wao.saveLibrary(S.library); respell(); }),
  ].filter(Boolean) as Node[]);
  const el = box.querySelector(".sp-words"); if (el) el.scrollTop = top;
}

const CHOICES: [string, string][] = [["", "As the book\u2019s language"], ["en-GB", "British English"], ["en-GB-ize", "British English, -ize allowed"], ["en-US", "American English"], ["off", "No spelling check"]];

/** The contents of the "Spelling and grammar" group in the Book tab. */
export function spellingSettings(): Node[] {
  const st = settings();
  const sel = h("select", { id: "spelling-language" }, ...CHOICES.map(([v, n]) => h("option", { value: v, selected: v === (st.spelling ?? "") }, n))) as HTMLSelectElement;
  sel.onchange = () => { st.spelling = (sel.value || undefined) as typeof st.spelling; changed(); respell(); emit("spelling"); };
  listLater(60);
  return [
    h("label", { class: "pf" }, h("span", {}, "Spelling", info("British and American English are checked on this computer; nothing is sent anywhere. Other languages have no word list yet.")), sel),
    ...grammarSetting(),
    h("div", { id: "sp-list" }),
  ];
}

export function initSpelling() {
  on("book-opened", respell);
  on("content", () => listLater());
  on("outline", () => listLater());
  document.addEventListener("wao-meta", () => { accepted = null; listLater(); });
  document.addEventListener("toggle", (e) => { if ((e.target as HTMLElement).querySelector?.("#sp-list")) listLater(0); }, true);
}
