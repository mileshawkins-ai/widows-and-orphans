/**
 * Grammar hints, off unless the book asks for them: a blue underline, and what Harper
 * (app/grammar.ts) suggests on a right-click. Kept apart from spelling so it can be taken out:
 * remove this file, app/grammar.ts and the lines that mention them.
 */
import { Extension, type Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import type { GrammarHint } from "../shared.js";
import { FIX_ICON, plainText, replaceText, spellingLanguage } from "./spelling.js";
import { SEP, type Item } from "./style-menu.js";
import { S, changed, h, info, on, settings, toast, wao } from "./state.js";

const IGNORE_ICON = `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><path d="M1.8 8S4 4 8 4s6.2 4 6.2 4-2.2 4-6.2 4-6.2-4-6.2-4Z"/><path d="M3 13 13 3" stroke="#4c9bff"/></svg>`;
const OFF_ICON = `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><path d="M2 11q1.5-2 3 0t3 0 3 0 3 0"/><path d="m5 3 6 5M11 3 5 8" stroke="#4c9bff"/></svg>`;

const on_ = () => !!S.book && !!settings().grammar && !!spellingLanguage();
const key = new PluginKey<DecorationSet>("grammar");
const seen = new Map<string, GrammarHint[]>(); // "en-GB text of a paragraph" -> its hints
const ignoreKey = (rule: string, text: string) => `${rule}:${text.replace(/\u2019/g, "'").toLowerCase()}`;
let redraw: (() => void) | null = null;

export const Grammar = Extension.create({
  name: "grammarHints",
  addProseMirrorPlugins() {
    return [new Plugin<DecorationSet>({
      key,
      state: { init: () => DecorationSet.empty, apply: (tr, set) => (tr.getMeta(key) as DecorationSet | undefined) ?? set.map(tr.mapping, tr.doc) },
      props: { decorations: (state) => key.getState(state) },
      view: (view) => {
        let timer = 0, run = 0;
        const later = (ms: number) => { clearTimeout(timer); timer = window.setTimeout(() => void draw(view), ms); };
        const set = (v: EditorView, decos: Decoration[]) => {
          if (!decos.length && key.getState(v.state) === DecorationSet.empty) return;
          v.dispatch(v.state.tr.setMeta(key, decos.length ? DecorationSet.create(v.state.doc, decos) : DecorationSet.empty).setMeta("addToHistory", false));
        };
        const draw = async (v: EditorView) => {
          const mine = ++run;
          if (!on_()) { set(v, []); return; }
          const lang = spellingLanguage()!;
          const texts: { text: string; at: number }[] = [];
          v.state.doc.descendants((n, p) => { if (!n.isTextblock) return true; if (n.content.size) texts.push({ text: plainText(n), at: p + 1 }); return false; });
          const ask = [...new Set(texts.map((t) => t.text))].filter((t) => !seen.has(`${lang} ${t}`));
          // A few paragraphs at a time, so that the first hints show quickly.
          for (let i = 0; i < ask.length; i += 20) {
            const some = ask.slice(i, i + 20);
            const r = await wao.grammarHints(lang, some);
            if (!r.ok) { if (mine === run) toast("Grammar hints couldn\u2019t start. Spelling still works."); return; }
            some.forEach((t, k) => seen.set(`${lang} ${t}`, r.value[k]));
            if (mine !== run || v.isDestroyed) return;
          }
          if (seen.size > 20000) seen.clear();
          const ignored = new Set(settings().grammarIgnored ?? []);
          const decos: Decoration[] = [];
          for (const { text, at } of texts) for (const x of seen.get(`${lang} ${text}`) ?? [])
            if (!ignored.has(ignoreKey(x.rule, text.slice(x.from, x.to)))) decos.push(Decoration.inline(at + x.from, at + x.to, { class: "gr-hint", title: `${x.message} Right-click for choices.` }, { hint: x }));
          set(v, decos);
        };
        redraw = () => later(0);
        later(200);
        return {
          update: (v, before) => { if (on_() && !v.state.doc.eq(before.doc)) later(700); },
          destroy: () => { clearTimeout(timer); run++; },
        };
      },
    })];
  },
});

/** The choices for a hint under the pointer. */
export function grammarItems(editor: Editor, target: HTMLElement): Item[] {
  const el = target.closest<HTMLElement>(".gr-hint");
  if (!el) return [];
  const pos = editor.view.posAtDOM(el, 0);
  const d = key.getState(editor.state)?.find(pos, pos + 1).find((x) => x.from <= pos && x.to > pos);
  if (!d) return [];
  const x = (d.spec as { hint: GrammarHint }).hint, text = editor.state.doc.textBetween(d.from, d.to);
  const st = settings();
  return [
    { label: "", info: { tag: "Grammar", title: "", text: x.message, tone: "note" } },
    ...x.suggestions.map((s) => ({ label: s ? s : `Remove \u201C${text}\u201D`, css: "font-weight: 600", lead: FIX_ICON, run: () => replaceText(editor, d.from, d.to, s.replace(/'/g, "\u2019")) })),
    SEP,
    { label: "Ignore this hint", lead: IGNORE_ICON, tip: "Not shown again for these words in this book", run: () => { st.grammarIgnored = [...new Set([...(st.grammarIgnored ?? []), ignoreKey(x.rule, text)])]; changed(); redraw?.(); } },
    { label: "Turn grammar hints off", lead: OFF_ICON, tip: "The Book tab turns them on again", run: () => { st.grammar = undefined; changed(); redraw?.(); const c = document.getElementById("grammar-hints") as HTMLInputElement | null; if (c) c.checked = false; } },
    SEP,
  ];
}

/** The tick in the Book tab. */
export function grammarSetting(): Node[] {
  const st = settings();
  const c = h("input", { type: "checkbox", id: "grammar-hints", checked: !!st.grammar }) as HTMLInputElement;
  c.onchange = () => { st.grammar = c.checked || undefined; changed(); redraw?.(); };
  return [h("label", { class: "check" }, c, " Grammar hints", info("Blue underlines for slips such as its and it\u2019s, or could of. Checked on this computer. It finds about half of such mistakes and is sometimes wrong, so read each hint as a question. It doesn\u2019t replace a proofreader."))];
}

export function initGrammar() {
  on("book-opened", () => redraw?.());
  on("spelling", () => redraw?.());
}
