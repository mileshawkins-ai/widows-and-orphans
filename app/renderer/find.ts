/**
 * Find and replace (Ctrl+F, Ctrl+H). A bar above the manuscript; next to the magnifier
 * a chip says where it searches: the whole book (default) or only this section.
 * Matches in the open section are highlighted in the editor; in book scope, "next"
 * moves on to the next section that has a match. Replace all in book scope also
 * changes sections that are not open (text inside one formatting run; a match that
 * spans a change of formatting there is left alone).
 */
import { Extension } from "@tiptap/core";
import type { Node as PmNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Block, Inline } from "../../src/model/types.js";
import { getEditor } from "./editor.js";
import { ICONS } from "./icons.js";
import { readTitlePage } from "./details.js";
import { $, S, changed, emit, h, on } from "./state.js";

type Scope = "book" | "section";
const key = new PluginKey<DecorationSet>("findMatches");
let scope: Scope = (localStorage.getItem("find-scope") as Scope) || "book";
let matchCase = false;
let current = -1; // index into the open section's matches
let bar: HTMLElement;
let findIn: HTMLInputElement;
let replIn: HTMLInputElement;

/** Highlights for the current search, kept in step with typing. */
export const FindHighlight = Extension.create({
  name: "findHighlight",
  addProseMirrorPlugins() {
    return [new Plugin({
      key,
      state: {
        init: () => DecorationSet.empty,
        apply: (tr, old) => tr.getMeta(key) ?? old.map(tr.mapping, tr.doc),
      },
      props: { decorations: (state) => key.getState(state) },
    })];
  },
});

function needle(): RegExp | null {
  const q = findIn?.value ?? "";
  if (!q) return null;
  return new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), matchCase ? "g" : "gi");
}

/** Matches in the editor's document, as positions. Atoms (footnotes) break a match. */
function docMatches(doc: PmNode, re: RegExp): { from: number; to: number }[] {
  const out: { from: number; to: number }[] = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    let text = "";
    const map: number[] = [];
    node.forEach((child, offset) => {
      if (child.isText) for (let i = 0; i < child.text!.length; i++) { text += child.text![i]; map.push(pos + 1 + offset + i); }
      else { text += "\uFFFC"; map.push(pos + 1 + offset); }
    });
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      if (!m[0].length) { re.lastIndex++; continue; }
      out.push({ from: map[m.index], to: map[m.index + m[0].length - 1] + 1 });
    }
    return false;
  });
  return out;
}

/** Each run of inlines in a section (paragraphs, headings, quotes, verse, lists, tables, captions). */
export function inlineRuns(blocks: Block[], fn: (inl: Inline[]) => void) {
  for (const b of blocks) {
    switch (b.type) {
      case "paragraph": case "heading": fn(b.content); break;
      case "blockquote": case "text-block": inlineRuns(b.blocks, fn); break;
      case "verse": b.lines.forEach(fn); break;
      case "list": b.items.forEach((it) => inlineRuns(it, fn)); break;
      case "table": b.rows.forEach((r) => r.forEach((c) => inlineRuns(c.blocks, fn))); break;
      case "figure": if (b.caption) fn(b.caption); break;
    }
  }
}

function sectionCount(blocks: Block[], re: RegExp): number {
  let n = 0;
  inlineRuns(blocks, (inl) => {
    const text = inl.map((i) => (i.type === "text" ? i.text : "\uFFFC")).join("");
    n += (text.match(re) ?? []).filter((m) => m.length).length;
  });
  return n;
}

function highlight(focusCurrent = false) {
  const ed = getEditor();
  if (!ed) return;
  const re = needle();
  const ms = re ? docMatches(ed.state.doc, re) : [];
  if (current >= ms.length) current = ms.length - 1;
  const decos = ms.map((m, i) => Decoration.inline(m.from, m.to, { class: i === current ? "find-hit find-current" : "find-hit" }));
  ed.view.dispatch(ed.state.tr.setMeta(key, DecorationSet.create(ed.state.doc, decos)).setMeta("addToHistory", false));
  if (focusCurrent && current >= 0) {
    const m = ms[current];
    ed.view.dispatch(ed.state.tr.setSelection(TextSelection.create(ed.state.doc, m.from, m.to)).scrollIntoView());
    (ed.view.domAtPos(m.from).node as HTMLElement).parentElement?.scrollIntoView?.({ block: "center" });
  }
  counter(ms.length);
}

function counter(here: number) {
  const re = needle();
  const el = $("find-count");
  if (!re) { el.textContent = ""; return; }
  if (scope === "section") { el.textContent = here ? (current >= 0 ? `${current + 1} of ${here}` : `${here} found`) : "No matches"; return; }
  const total = (S.book?.sections ?? []).reduce((n, s) => n + (s.id === S.current ? here : sectionCount(s.blocks, re)), 0);
  el.textContent = total ? `${here ? (current >= 0 ? `${current + 1} of ${here} here, ` : `${here} here, `) : ""}${total} in the book` : "No matches";
}

/** Move to the next (or previous) match, crossing into other sections in book scope. */
function step(dir: 1 | -1) {
  const ed = getEditor();
  const re = needle();
  if (!ed || !re) return;
  const ms = docMatches(ed.state.doc, re);
  const next = current + dir;
  if (next >= 0 && next < ms.length) { current = next; highlight(true); return; }
  if (scope === "section" || !S.book) { if (ms.length) { current = dir > 0 ? 0 : ms.length - 1; highlight(true); } return; }
  const secs = S.book.sections;
  const at = secs.findIndex((s) => s.id === S.current);
  for (let k = 1; k <= secs.length; k++) {
    const s = secs[(at + dir * k + secs.length * 2) % secs.length];
    const n = s.id === S.current ? ms.length : sectionCount(s.blocks, re);
    if (!n) continue;
    if (s.id !== S.current) emit("select", s.id);
    const now = docMatches(ed.state.doc, re);
    current = dir > 0 ? 0 : now.length - 1;
    highlight(true);
    return;
  }
}

function replaceOne() {
  const ed = getEditor();
  const re = needle();
  if (!ed || !re) return;
  const ms = docMatches(ed.state.doc, re);
  if (current < 0 || current >= ms.length) { step(1); return; }
  const m = ms[current];
  ed.chain().focus().insertContentAt({ from: m.from, to: m.to }, replIn.value).run();
  current--;
  step(1);
}

function replaceAll() {
  const ed = getEditor();
  const re = needle();
  if (!ed || !re || !S.book) return;
  let n = 0;
  // The open section: one undoable change in the editor, last match first.
  const ms = docMatches(ed.state.doc, re);
  if (ms.length) {
    const tr = ed.state.tr;
    for (const m of [...ms].reverse()) tr.insertText(replIn.value, m.from, m.to);
    ed.view.dispatch(tr);
    n += ms.length;
  }
  if (scope === "book") {
    for (const s of S.book.sections) {
      if (s.id === S.current) continue;
      inlineRuns(s.blocks, (inl) => {
        for (const i of inl) if (i.type === "text") i.text = i.text.replace(re, () => { n++; return replIn.value; });
      });
      readTitlePage(s); // on a title page, the words are the book's details
    }
    changed();
  }
  current = -1;
  highlight();
  $("find-count").textContent = `Replaced ${n}`;
}

function setScope(s: Scope) {
  scope = s;
  localStorage.setItem("find-scope", s);
  const chip = $("find-scope");
  chip.textContent = s === "book" ? "Whole book" : "This section";
  chip.title = s === "book" ? "Searching the whole book. Click to search only this section." : "Searching only this section. Click to search the whole book.";
  highlight();
}

export function openFind(replace = false) {
  bar.hidden = false;
  bar.classList.toggle("with-replace", replace || bar.classList.contains("with-replace"));
  const sel = getEditor()?.state;
  if (sel && !sel.selection.empty) {
    const t = sel.doc.textBetween(sel.selection.from, sel.selection.to, " ");
    if (t.length < 80) findIn.value = t;
  }
  findIn.focus();
  findIn.select();
  current = -1;
  highlight();
}

/** Find a word, starting in the given section, and show the first place it stands. */
export function showInText(q: string, sectionId: string) {
  if (S.current !== sectionId) emit("select", sectionId);
  setTimeout(() => {
    bar.hidden = false;
    if (scope !== "book") setScope("book");
    findIn.value = q;
    current = -1;
    highlight();
    step(1);
  }, 60);
}

function closeFind() {
  bar.hidden = true;
  findIn.value = "";
  current = -1;
  highlight();
  getEditor()?.commands.focus();
}

export function initFind() {
  findIn = h("input", { id: "find-input", type: "search", placeholder: "Find", "aria-label": "Find" }) as HTMLInputElement;
  replIn = h("input", { id: "replace-input", placeholder: "Replace with", "aria-label": "Replace with" }) as HTMLInputElement;
  const caseBtn = h("button", { class: "tb find-case", title: "Match case", "aria-pressed": "false" }, "Aa");
  caseBtn.addEventListener("click", () => { matchCase = !matchCase; caseBtn.classList.toggle("on", matchCase); caseBtn.setAttribute("aria-pressed", String(matchCase)); current = -1; highlight(); });
  bar = h("div", { class: "find-bar", id: "find-bar", hidden: true, role: "search" },
    h("div", { class: "find-row" },
      h("span", { class: "find-ico", html: ICONS.search }),
      h("button", { class: "find-scope", id: "find-scope", onclick: () => setScope(scope === "book" ? "section" : "book") }),
      findIn, caseBtn,
      h("span", { class: "find-count", id: "find-count" }),
      h("button", { class: "tb", title: "Previous match (Shift+Enter)", onclick: () => step(-1), html: "&#8593;" }),
      h("button", { class: "tb", title: "Next match (Enter)", onclick: () => step(1), html: "&#8595;" }),
      h("button", { class: "tb find-toggle", title: "Show replace (Ctrl+H)", onclick: () => { bar.classList.toggle("with-replace"); replIn.focus(); }, html: "&#8644;" }),
      h("button", { class: "tb", title: "Close (Esc)", onclick: closeFind, html: "&times;" })),
    h("div", { class: "find-row find-replace" },
      h("span", { class: "find-ico" }),
      replIn,
      h("button", { class: "small", id: "replace-one", onclick: replaceOne }, "Replace"),
      h("button", { class: "small", id: "replace-all", onclick: replaceAll }, "Replace all")));
  $("toolbar-text").after(bar);
  setScope(scope);
  findIn.addEventListener("input", () => { current = -1; highlight(); });
  findIn.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); step(e.shiftKey ? -1 : 1); }
    if (e.key === "Escape") closeFind();
  });
  replIn.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); replaceOne(); }
    if (e.key === "Escape") closeFind();
  });
  document.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || !S.book) return;
    if (e.key.toLowerCase() === "f" && !e.shiftKey) { e.preventDefault(); openFind(false); }
    if (e.key.toLowerCase() === "h") { e.preventDefault(); openFind(true); }
  });
  // A new section in the editor: highlight its matches.
  on("select", () => setTimeout(() => { if (!bar.hidden) highlight(); }));
  on("content", () => { if (!bar.hidden) highlight(); });
}
