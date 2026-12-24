/**
 * Characters: the picker for special characters and emoji, the spaces and hyphens that can't be
 * seen, and the marks that show them in the editor.
 */
import { Extension, Mark, mergeAttributes, type Editor } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet, type EditorView } from "@tiptap/pm/view";
import { h, info } from "./state.js";
import type { Item } from "./style-menu.js";

// ------------------------------------------------------------------ spaces and hyphens

const sign = (t: string) => `<span class="lead-txt" style="font:12px Georgia,serif;color:#4c9bff">${t}</span>`;

const HIDDEN: { ch: string; name: string; note?: string; tip: string; key?: string; icon: string }[] = [
  { ch: "\u00A0", name: "Non-breaking space", note: "Ctrl+Shift+Space", key: "Mod-Shift-Space", icon: "\u00B0", tip: "Keeps two words on one line, such as Mr and Hale, or 10 and km." },
  { ch: "\u2011", name: "Non-breaking hyphen", note: "Ctrl+Shift+-", key: "Mod-Shift--", icon: "-", tip: "A hyphen the line never breaks after." },
  { ch: "\u00AD", name: "Soft hyphen", note: "Ctrl+Alt+-", key: "Mod-Alt--", icon: "\u00AC", tip: "Marks where a word may break. Nothing prints unless it does." },
  { ch: "\u2009", name: "Thin space", note: "Ctrl+Alt+Space", key: "Mod-Alt-Space", icon: "\u00A6", tip: "About a fifth of an em: between initials, or around a dash." },
  { ch: "\u200A", name: "Hair space", icon: "\u00A6", tip: "Thinner than a thin space." },
  { ch: "\u2002", name: "En space", icon: "\u2013", tip: "Half an em wide; it does not stretch in justified text." },
  { ch: "\u2003", name: "Em space", icon: "\u2014", tip: "As wide as the type is tall; it does not stretch in justified text." },
];

/** Insert > Space or hyphen. */
export function hiddenItems(editor: Editor): Item[] {
  return [...HIDDEN.map((x) => ({ label: x.name, note: x.note, lead: sign(x.icon), tip: x.tip, run: () => put(editor, x.ch) })),
    { label: "", sep: true } as Item,
    { label: "Show formatting marks", lead: sign("\u00B6"), note: "Ctrl+Shift+8", checked: marksShown(), run: () => showFormatting(editor, !marksShown()) }];
}

const put = (editor: Editor, ch: string) => editor.chain().focus().insertContent({ type: "text", text: ch, marks: editor.state.storedMarks?.map((m) => m.toJSON()) ?? editor.state.selection.$from.marks().map((m) => m.toJSON()) }).run();

/** Text blacked out in the book. The words stay in the project, never in an exported file. */
export const Redact = Mark.create({
  name: "redact",
  parseHTML: () => [{ tag: "span.redact" }],
  renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { class: "redact", title: "Redacted: a black bar in the book" }), 0],
});

// ------------------------------------------------------------------ formatting marks

const key = new PluginKey<DecorationSet>("formattingMarks");
export const marksShown = () => document.body.classList.contains("show-chars");

const CLASS: Record<string, string> = { "\u00A0": "nbsp", "\u202F": "nbsp", "\u2011": "nbh", "\u00AD": "shy", "\u2009": "thin", "\u200A": "thin", "\u2002": "wide", "\u2003": "wide", "\t": "tab", " ": "sp" };

/** Marks for the part of the text in view, with a screen's height above and below it. */
function draw(view: EditorView): DecorationSet {
  if (!marksShown()) return DecorationSet.empty;
  const doc = view.state.doc, box = document.getElementById("editor-scroll")!.getBoundingClientRect();
  const decos: Decoration[] = [];
  let seen = false;
  doc.forEach((node, pos) => {
    const el = view.nodeDOM(pos);
    const r = el instanceof HTMLElement ? el.getBoundingClientRect() : null;
    if (!r || r.bottom < box.top - box.height || r.top > box.bottom + box.height) { if (seen) return; return; }
    seen = true;
    node.descendants((n, p) => {
      const at = pos + 1 + p;
      if (n.type.name === "hardBreak") decos.push(Decoration.widget(at, () => h("span", { class: "fm fm-br", "aria-hidden": "true" }), { side: -1, key: "br" }));
      if (n.isText) for (const m of (n.text ?? "").matchAll(/ {2,}|[\u00A0\u202F\u2011\u00AD\u2009\u200A\u2002\u2003\t ]/g)) {
        const two = m[0].length > 1;
        for (let i = 0; i < m[0].length; i++) decos.push(Decoration.inline(at + m.index + i, at + m.index + i + 1, { class: `fm fm-${CLASS[m[0][i]]}${two ? " fm-two" : ""}` }));
      }
      return true;
    });
  });
  return DecorationSet.create(doc, decos);
}

let redraw: (() => void) | null = null;

export const FormattingMarks = Extension.create({
  name: "formattingMarks",
  addKeyboardShortcuts() {
    const keys: Record<string, () => boolean> = { "Mod-Shift-8": () => { showFormatting(this.editor, !marksShown()); return true; }, "Mod-*": () => { showFormatting(this.editor, !marksShown()); return true; }, "Mod-Shift-_": () => { put(this.editor, "\u2011"); return true; } };
    for (const x of HIDDEN) if (x.key) keys[x.key] = () => { put(this.editor, x.ch); return true; };
    return keys;
  },
  addProseMirrorPlugins() {
    return [new Plugin({
      key,
      state: { init: () => DecorationSet.empty, apply: (tr, set) => (tr.getMeta(key) as DecorationSet | undefined) ?? set.map(tr.mapping, tr.doc) },
      props: { decorations: (state) => key.getState(state) },
      view: (view) => {
        let timer = 0;
        const later = (ms: number) => { clearTimeout(timer); timer = window.setTimeout(() => { if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(key, draw(view)).setMeta("addToHistory", false)); }, ms); };
        redraw = () => later(0);
        const onScroll = () => { if (marksShown()) later(80); };
        document.getElementById("editor-scroll")!.addEventListener("scroll", onScroll, { passive: true });
        return {
          update: (_v, prev) => { if (marksShown() && !prev.doc.eq(view.state.doc)) later(60); },
          destroy: () => { clearTimeout(timer); document.getElementById("editor-scroll")?.removeEventListener("scroll", onScroll); },
        };
      },
    })];
  },
});

export function showFormatting(_editor: Editor, on: boolean) {
  document.body.classList.toggle("show-chars", on);
  document.getElementById("view-chars")?.setAttribute("aria-pressed", String(on));
  localStorage.setItem("wao-chars", on ? "1" : "0");
  redraw?.();
}

// ------------------------------------------------------------------ the picker

/** "x name" pairs, one per line; the name is searched and shown when the pointer rests on it. */
const list = (s: string) => s.trim().split(/\s*\|\s*/).map((e) => { const i = e.indexOf(" "); return [e.slice(0, i), e.slice(i + 1)] as [string, string]; });
const letters = (from: number, to: number, skip: number[] = []) => Array.from({ length: to - from + 1 }, (_, i) => from + i).filter((c) => !skip.includes(c)).map((c) => String.fromCodePoint(c));

const GROUPS: { name: string; chars: [string, string][] }[] = [
  { name: "Punctuation", chars: list("— em dash | – en dash | ‒ figure dash | ― horizontal bar | … ellipsis | “ opening double quote | ” closing double quote | ‘ opening single quote | ’ apostrophe, closing single quote | „ low double quote | ‚ low single quote | « opening guillemet | » closing guillemet | ‹ opening single guillemet | › closing single guillemet | ′ prime, feet, minutes | ″ double prime, inches, seconds | · middle dot | • bullet | § section | ¶ paragraph | † dagger | ‡ double dagger | ‽ interrobang | ¡ inverted exclamation mark | ¿ inverted question mark | © copyright | ® registered | ™ trade mark | ℠ service mark | № numero | ª feminine ordinal | º masculine ordinal | ℅ care of") },
  { name: "Accented letters", chars: [..."ÀÁÂÃÄÅĀĂĄÆÇĆČĎĐÈÉÊËĒĖĘĚĞÌÍÎÏĪĮİŁÑŃŇÒÓÔÕÖØŌŐŒŘŚŞŠȘŢŤȚÙÚÛÜŪŮŰŲÝŸŹŻŽÞßẞàáâãäåāăąæçćčďđèéêëēėęěğìíîïīįıłñńňòóôõöøōőœřśşšșţťțùúûüūůűųýÿźżžðþ"].map((c) => [c, accentName(c)]) },
  { name: "Currency", chars: list("€ euro | £ pound | $ dollar | ¥ yen, yuan | ¢ cent | ₹ Indian rupee | ₽ rouble | ₩ won | ₺ Turkish lira | ƒ florin") },
  { name: "Numbers and maths", chars: list("½ half | ⅓ third | ⅔ two thirds | ¼ quarter | ¾ three quarters | ⅛ eighth | ⅜ three eighths | ⅝ five eighths | ⅞ seven eighths | ¹ superscript one | ² squared, superscript two | ³ cubed, superscript three | ° degree | × multiply, by | ÷ divide | − minus | ± plus or minus | ≈ approximately | ≠ not equal | ≤ less than or equal | ≥ greater than or equal | ∞ infinity | √ square root | ∑ sum | ∫ integral | ∂ partial | π pi | µ micro | ∆ delta, change | ∅ empty set | ∈ element of | ∩ intersection | ∪ union") },
  { name: "Arrows", chars: list("← left arrow | → right arrow | ↑ up arrow | ↓ down arrow | ↔ left and right arrow | ↗ up right arrow | ↘ down right arrow | ⇐ double left arrow | ⇒ double right arrow | ⇔ double arrow both ways | ↩ return arrow | ↪ forward arrow") },
  { name: "Ornaments and signs", chars: list("⁂ asterism | ❦ floral heart | ❧ rotated floral heart | ☙ reversed floral heart | ✦ four-pointed star | ✧ open four-pointed star | ❖ four diamonds | ◆ diamond | ◇ open diamond | ● circle | ○ open circle | ■ square | □ open square | ▲ triangle | ▼ triangle down | ★ star | ☆ open star | ✓ tick, check | ✔ heavy tick | ✗ cross | ✘ heavy cross | ☐ empty box | ☑ ticked box | ☒ crossed box | ♠ spade | ♣ club | ♥ heart | ♦ diamond suit | ♪ note, music | ♫ notes, music | ♭ flat | ♯ sharp | ♀ female | ♂ male | ☎ telephone | ✉ envelope, letter | ✂ scissors | ✏ pencil | ☀ sun | ☁ cloud | ☂ umbrella | ☽ moon, first quarter | ☾ moon, last quarter | ⚓ anchor | ⚔ crossed swords | ⚖ scales, law | ⚙ gear | ⚛ atom | ⚜ fleur-de-lis | ⚠ warning | ⚡ lightning | ☠ skull and crossbones | ☢ radioactive | ☣ biohazard | ☮ peace | ☯ yin yang | ✡ star of David | ☪ star and crescent | ✠ Maltese cross | ☸ wheel of dharma | ⌘ command key | ⌥ option key | ⏎ return key | ⌛ hourglass | ♔ white king | ♕ white queen | ♖ white rook | ♗ white bishop | ♘ white knight | ♙ white pawn | ♚ black king | ♛ black queen | ♜ black rook | ♝ black bishop | ♞ black knight | ♟ black pawn") },
  { name: "Greek", chars: [...letters(0x391, 0x3a9, [0x3a2]), ...letters(0x3b1, 0x3c9), ...letters(0x3ac, 0x3af), "ό", "ύ", "ώ"].map((c) => [c, `Greek ${greekName(c)}`]) },
  { name: "Cyrillic", chars: [...letters(0x410, 0x44f), ..."ЁёЄєІіЇїЎўҐґЂђЈјЉљЊњЋћЏџ"].map((c) => [c, "Cyrillic letter"]) },
  { name: "Emoji", chars: list("😀 grinning face | 😂 tears of joy, laughing | 🙂 smile | 😉 wink | 😊 blush, happy | 😍 heart eyes, love | 😘 kiss | 😎 sunglasses, cool | 🤔 thinking | 😐 neutral | 🙄 rolling eyes | 😏 smirk | 😴 asleep | 😢 crying, sad | 😭 sobbing | 😡 angry | 😱 scream, fear | 😳 flushed, embarrassed | 😬 grimace | 🥳 party | 🤯 mind blown | 🤷 shrug | 🤦 facepalm | 🙈 see no evil monkey | 👍 thumbs up, yes | 👎 thumbs down, no | 👋 wave, hello | 👏 clapping | 🙏 thanks, please, praying | 💪 strong | 👀 eyes, looking | 👻 ghost | 💀 skull | 🤖 robot | 💔 broken heart | 💕 two hearts | 💋 lips | 💯 hundred | 🔥 fire | 🎉 party popper, celebrate | 🎂 birthday cake | 🎁 gift | 🎄 Christmas tree | 🎵 music | 🎧 headphones | 📷 camera | 📱 mobile phone | 💻 laptop, computer | 📚 books | 📖 open book | 📝 memo, write | 📌 pin | 📅 calendar | 📍 place, location | 🔑 key | 🔒 lock | 🔔 bell | 💡 idea, light bulb | 💰 money | 🚗 car | 🚂 train | 🚢 ship | 🚀 rocket | 🏠 house, home | 🏥 hospital | 🌍 globe, earth | 🌙 moon, night | 🌞 sun | 🌈 rainbow | 🌊 wave, sea | 🌲 tree | 🌹 rose | 🍀 clover, luck | 🍎 apple | 🍕 pizza | 🍷 wine | 🍺 beer | 🐶 dog | 🐱 cat | 🐴 horse | 🐦 bird | 🐍 snake | 🐉 dragon | 🦊 fox | 🦉 owl | 🦋 butterfly") },
];

function accentName(c: string): string {
  const d = c.normalize("NFD");
  const names: Record<string, string> = { "\u0300": "grave", "\u0301": "acute", "\u0302": "circumflex", "\u0303": "tilde", "\u0304": "macron", "\u0306": "breve", "\u0307": "dot above", "\u0308": "umlaut, diaeresis", "\u030A": "ring", "\u030B": "double acute", "\u030C": "caron", "\u0326": "comma below", "\u0327": "cedilla", "\u0328": "ogonek" };
  const special: Record<string, string> = { "Æ": "AE", "æ": "ae", "Œ": "OE", "œ": "oe", "Ø": "O with stroke", "ø": "o with stroke", "Đ": "D with stroke", "đ": "d with stroke", "Ł": "L with stroke", "ł": "l with stroke", "ß": "sharp s, eszett", "ẞ": "capital sharp s", "Þ": "Thorn", "þ": "thorn", "ð": "eth", "ı": "dotless i" };
  return d.length > 1 ? `${d[0]} ${names[d[1]] ?? ""}` : special[c] ?? c;
}
function greekName(c: string): string {
  const base = c.normalize("NFD")[0], n = ["alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta", "iota", "kappa", "lambda", "mu", "nu", "xi", "omicron", "pi", "rho", "final sigma", "sigma", "tau", "upsilon", "phi", "chi", "psi", "omega"];
  const low = base.toLowerCase(), i = low.codePointAt(0)! - 0x3b1;
  return `${base === low ? "" : "capital "}${n[i] ?? ""}${c === base ? "" : " with accent"}`;
}

const recent = (): string[] => { try { return JSON.parse(localStorage.getItem("wao-recent-chars") ?? "[]"); } catch { return []; } };
const NAMES = new Map(GROUPS.flatMap((g) => g.chars));

let panel: HTMLElement | null = null;

export function closeCharacters() { panel?.remove(); panel = null; }

/** A small window that stays open, so several characters can go in; drag it by its title. */
export function openCharacters(editor: Editor, at: { x: number; y: number }) {
  if (panel) return closeCharacters();
  const search = h("input", { type: "search", placeholder: "Search, such as dash or heart", "aria-label": "Search characters" }) as HTMLInputElement;
  const body = h("div", { class: "ch-body" });
  const name = h("div", { class: "ch-name" }, "\u00A0");
  const insert = (c: string) => {
    put(editor, c);
    localStorage.setItem("wao-recent-chars", JSON.stringify([c, ...recent().filter((x) => x !== c)].slice(0, 12)));
    drawRecent();
  };
  const cell = ([c, n]: [string, string]) => h("button", { type: "button", class: "ch", title: n, "aria-label": n, onmousedown: (e: Event) => e.preventDefault(), onclick: () => insert(c), onmouseenter: () => { name.textContent = n; } }, c);
  const group = (n: string, chars: [string, string][]) => h("section", { "data-group": n }, h("h4", {}, n), h("div", { class: "ch-grid" }, ...chars.map(cell)));
  const recents = h("div", {});
  const drawRecent = () => { const r = recent(); recents.replaceChildren(...(r.length && !search.value ? [group("Recent", r.map((c) => [c, NAMES.get(c) ?? c]))] : [])); };
  const drawAll = () => {
    const q = search.value.trim().toLowerCase();
    drawRecent();
    const found = GROUPS.map((g) => group(g.name, q ? g.chars.filter(([c, n]) => c === search.value.trim() || n.toLowerCase().includes(q) || g.name.toLowerCase() === q) : g.chars)).filter((s) => s.querySelector(".ch"));
    body.replaceChildren(recents, ...(found.length ? found : [h("p", { class: "ch-none" }, "No character of that name.")]));
  };
  search.oninput = drawAll;
  const jump = h("div", { class: "ch-tabs" }, ...GROUPS.map((g) => h("button", { type: "button", title: g.name, "aria-label": g.name, onclick: () => { if (search.value) { search.value = ""; drawAll(); } body.querySelector(`[data-group="${g.name}"]`)?.scrollIntoView({ block: "start" }); } }, { Punctuation: "—", "Accented letters": "é", Currency: "€", "Numbers and maths": "½", Arrows: "→", "Ornaments and signs": "❦", Greek: "α", Cyrillic: "Я", Emoji: "😀" }[g.name]!)));
  const title = h("div", { class: "ch-title" }, h("b", {}, "Special characters"), info("Click to insert at the caret; the window stays open for more. The typefaces for these characters come with the app and are added to the book when it uses them. Emoji print in black."),
    h("button", { class: "ch-close", type: "button", title: "Close (Esc)", "aria-label": "Close", html: "&times;", onclick: () => { closeCharacters(); editor.commands.focus(); } }));
  panel = h("div", { class: "char-panel", role: "dialog", "aria-label": "Special characters" }, title, search, jump, body, name);
  panel.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); closeCharacters(); editor.commands.focus(); } });
  document.body.append(panel);
  const place = (x: number, y: number) => { panel!.style.left = `${Math.max(8, Math.min(x, innerWidth - panel!.offsetWidth - 8))}px`; panel!.style.top = `${Math.max(8, Math.min(y, innerHeight - panel!.offsetHeight - 8))}px`; };
  drawAll();
  place(at.x, at.y);
  title.addEventListener("pointerdown", (e) => {
    if ((e.target as HTMLElement).closest("button")) return;
    const r = panel!.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
    title.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => place(ev.clientX - dx, ev.clientY - dy);
    title.addEventListener("pointermove", move);
    title.addEventListener("pointerup", () => title.removeEventListener("pointermove", move), { once: true });
  });
  search.focus();
}
