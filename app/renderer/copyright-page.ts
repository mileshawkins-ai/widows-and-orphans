/**
 * The copyright page's own controls: above the page its layouts, ready-made texts, position
 * and book details; below it, the parts of the text to tick on and off.
 *
 * The page is ordinary text. A part counts as ticked when a paragraph with its wording is on
 * the page, so typing, undo and the tick boxes never disagree.
 */
import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as PmNode } from "@tiptap/pm/model";
import {
  COPYRIGHT_LAYOUTS, COPYRIGHT_PARTS, COPYRIGHT_PRESETS, FIELD_NAMES, copyrightLayoutCss, fieldValue, isbnOf, withoutEmptyFields,
  type CopyrightLayout, type CopyrightPart,
} from "../../src/model/copyright.js";
import type { Block, FieldName, Inline, Section } from "../../src/model/types.js";
import { $, S, changed, h, info, toast } from "./state.js";

let deps: { editor: () => Editor; writeBack: () => void; setBlocks: (b: Block[]) => void };
const ed = () => deps.editor();
const page = () => S.book?.sections.find((x) => x.id === S.current && x.kind === "copyright");

export function initCopyrightPage(d: typeof deps) {
  deps = d;
  document.head.append(h("style", {}, copyrightLayoutCss((id) => `:is(.editor-scroll[data-kind="copyright"][data-cr="${id}"] .manuscript, .cr-thumb[data-cr="${id}"] .cr-in)`)));
  document.addEventListener("wao-meta", syncCopyrightBuilder);
}

// ------------------------------------------------------------------ above the page

function applyLayout() {
  $("editor-scroll").dataset.cr = page()?.crLayout ?? "classic";
}

/** "Template": the current layout's name; a click opens a gallery of small pages. */
function templateRow(): HTMLElement {
  const name = h("span", {});
  const btn = h("button", { class: "chip cr-template", type: "button", "aria-expanded": "false", title: "Choose how the copyright page is laid out" }, name, h("span", { class: "tb-caret" }, "\u25BE"));
  const gallery = h("div", { class: "cr-gallery", hidden: true });
  const label = () => { name.textContent = COPYRIGHT_LAYOUTS.find((l) => l.id === (page()?.crLayout ?? "classic"))!.name; };
  label();
  btn.addEventListener("click", () => {
    gallery.hidden = !gallery.hidden;
    btn.setAttribute("aria-expanded", String(!gallery.hidden));
    drawGallery();
  });
  gallery.addEventListener("click", (e) => {
    const id = (e.target as HTMLElement).closest<HTMLElement>(".cr-thumb")?.dataset.cr as CopyrightLayout | undefined;
    const s = page();
    if (!id || !s) return;
    s.crLayout = id === "classic" ? undefined : id;
    applyLayout();
    label();
    drawGallery();
    changed();
  });
  return h("div", { class: "cr-tpl" }, h("div", { class: "cr-row" }, h("span", { class: "cr-label" }, "Template"), btn), gallery);
}

/** Small pages showing this book's own text in each layout. */
function drawGallery() {
  const g = document.querySelector<HTMLElement>(".cr-gallery"), s = page(), book = S.book;
  if (!g || g.hidden || !s || !book) return;
  const words = (inl: Inline[]) => inl.map((i) => (i.type === "text" ? i.text : i.type === "field" ? fieldValue(book, i.name) : i.type === "line-break" ? "\n" : "")).join("");
  const paras = (blocks: Block[]): HTMLElement[] => blocks.flatMap((b) => (b.type === "paragraph" || b.type === "heading" ? [h("p", {}, words(b.content))] : b.type === "text-block" ? paras(b.blocks) : []));
  const now = s.crLayout ?? "classic";
  g.replaceChildren(...COPYRIGHT_LAYOUTS.map((l) => h("button", { class: "cr-thumb" + (l.id === now ? " on" : ""), type: "button", "data-cr": l.id, title: l.description, "aria-pressed": String(l.id === now) },
    h("span", { class: "cr-paper", "data-v": s.vAlign ?? "bottom", "aria-hidden": "true" }, h("span", { class: "cr-in" }, ...paras(withoutEmptyFields(book, s.blocks)))),
    h("span", { class: "cr-name" }, l.name))));
}

/**
 * Above the copyright page: ready-made texts to start from, and book details to insert
 * (they always show the current value from the Book tab).
 */
export function copyrightBar(): HTMLElement {
  const texts = h("div", { class: "cr-row" }, h("span", { class: "cr-label" }, "Text"),
    ...COPYRIGHT_PRESETS.map((p) => h("button", { class: "chip", type: "button", title: p.description, "data-preset": p.id, onclick: () => usePreset(p.id) }, p.name)));
  const fields = h("div", { class: "cr-row" }, h("span", { class: "cr-label" }, "Insert"),
    ...(Object.keys(FIELD_NAMES) as FieldName[]).map((n) => {
      const b = h("button", { class: "chip field-chip", type: "button", title: `Insert the ${FIELD_NAMES[n].toLowerCase()} from the Book tab`, "data-field": n }, FIELD_NAMES[n]);
      b.addEventListener("mousedown", (e) => e.preventDefault());
      b.addEventListener("click", () => ed().chain().focus().insertContent({ type: "field", attrs: { name: n } }).run());
      return b;
    }),
    info("Grey words such as the ISBN come from the Book tab and change with it. A line whose detail is empty, such as the publisher, is left out of the book."));
  const s = page();
  const V: [NonNullable<Section["vAlign"]>, string, string][] = [
    ["top", "Top", `<path d="M3 2.5h10"/><path d="M5 5h6M5 7h6M5 9h4" opacity="0.7"/>`],
    ["middle", "Centred", `<path d="M5 6h6M5 8h6M5 10h4" opacity="0.7"/><path d="M3 2.5h10M3 13.5h10" stroke-dasharray="1.4 1.2" opacity="0.5"/>`],
    ["bottom", "Bottom", `<path d="M5 7h6M5 9h6M5 11h4" opacity="0.7"/><path d="M3 13.5h10"/>`],
  ];
  const pos = h("div", { class: "cr-row" }, h("span", { class: "cr-label" }, "Position"),
    ...V.map(([v, label, d]) => {
      const on = (s?.vAlign ?? "bottom") === v;
      const b = h("button", { class: "chip v-chip" + (on ? " on" : ""), type: "button", "data-valign": v, title: `Text at the ${label.toLowerCase()} of the page`,
        html: `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><rect x="2" y="1" width="12" height="14" rx="1" opacity="0.45"/>${d}</svg><span>${label}</span>` });
      b.addEventListener("click", () => {
        if (!s) return;
        s.vAlign = v === "bottom" ? undefined : v;
        changed();
        drawGallery();
        b.parentElement!.querySelectorAll(".v-chip").forEach((x) => x.classList.toggle("on", x === b));
      });
      return b;
    }));
    applyLayout();
  return h("div", { class: "cr-bar" }, templateRow(), texts, pos, fields);
}

function usePreset(id: string) {
  const p = COPYRIGHT_PRESETS.find((x) => x.id === id);
  if (!p) return;
  deps.setBlocks(p.blocks()); // Ctrl+Z brings the old text back
  deps.writeBack();
  toast(`Copyright page: ${p.name} text. Ctrl+Z undoes it.`);
}

// ------------------------------------------------------------------ below the page

/** A paragraph's text, with fields as "{isbn}". */
function wording(node: PmNode): string {
  let t = "";
  node.forEach((c) => { t += c.type.name === "field" ? `{${c.attrs.name}}` : c.text ?? " "; });
  return t.trim();
}

/** Lines typed in the boxes, exactly as they stand: an address half typed doesn't look like one yet. */
const own = new Map<string, string>();

/** Where each part stands on the page now. */
function findParts(): Map<string, { pos: number; node: PmNode; text: string }> {
  const found = new Map<string, { pos: number; node: PmNode; text: string }>();
  ed().state.doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    const text = wording(node);
    const part = COPYRIGHT_PARTS.find((x) => !found.has(x.id) && text !== "" && own.get(x.id) === text)
      ?? COPYRIGHT_PARTS.find((x) => !found.has(x.id) && x.match.test(text));
    if (part) found.set(part.id, { pos, node, text });
    return false;
  });
  return found;
}

/** The author's words in a line such as "Cover design by Jane Doe". */
const typed = (part: CopyrightPart, text: string) => text.replace(part.match, "");

function paragraph(block: Block): PmNode {
  const schema = ed().schema;
  const content = (block as { content: Inline[] }).content.map((i) => (i.type === "field" ? schema.nodes.field.create({ name: i.name }) : schema.text((i as { text: string }).text)));
  return schema.nodes.paragraph.create(null, content);
}

/** Put a part on the page, after the parts that come before it. */
function addPart(part: CopyrightPart, value = "") {
  const found = findParts(), order = COPYRIGHT_PARTS.indexOf(part);
  const before = COPYRIGHT_PARTS.slice(0, order).reverse().map((x) => found.get(x.id)).find(Boolean);
  const after = COPYRIGHT_PARTS.slice(order + 1).map((x) => found.get(x.id)).find(Boolean);
  const { doc, tr } = ed().state;
  const node = paragraph(part.make(value));
  if (part.input) own.set(part.id, wording(node));
  const at = before ? before.pos + before.node.nodeSize : after ? after.pos : doc.content.size;
  ed().view.dispatch(closeHistory(tr.insert(at, node))); // each tick is its own undo step
}

function removePart(part: CopyrightPart) {
  const f = findParts().get(part.id);
  if (!f) return;
  // The page always keeps one paragraph, if only an empty one.
  const { doc, tr } = ed().state;
  const only = doc.childCount === 1 && doc.firstChild === f.node;
  ed().view.dispatch(closeHistory(only ? tr.delete(f.pos + 1, f.pos + f.node.nodeSize - 1) : tr.delete(f.pos, f.pos + f.node.nodeSize)));
}

/** The author typed in a part's box: change only those words on the page. */
function setTyped(part: CopyrightPart, value: string) {
  const f = findParts().get(part.id);
  if (!f) { if (value) addPart(part, value); return; }
  if (!value) { removePart(part); return; }
  const lead = f.node.textContent.match(part.match)?.[0] ?? "";
  const words = lead ? lead.replace(/\s*$/, " ") + value : value;
  own.set(part.id, words.trim());
  ed().view.dispatch(ed().state.tr.replaceWith(f.pos + 1, f.pos + f.node.nodeSize - 1, ed().schema.text(words)));
}

function metaValue(key: NonNullable<CopyrightPart["meta"]>["key"]): string {
  const m = S.book!.meta;
  return key === "identifier" ? isbnOf(m.identifier) : m[key] ?? "";
}

/** A detail such as the ISBN: kept with the book, so the Book tab, cover and ebook use it too. */
function setMeta(key: NonNullable<CopyrightPart["meta"]>["key"], value: string) {
  const m = S.book!.meta as unknown as Record<string, string | undefined>;
  m[key] = value.trim() ? value : undefined;
  const box = document.querySelector<HTMLInputElement>(`#book-tab [data-key="${key}"]`);
  if (box) box.value = value;
  changed();
  document.dispatchEvent(new Event("wao-meta"));
}

export function copyrightBuilder(): HTMLElement {
  own.clear();
  const rows = COPYRIGHT_PARTS.map((part) => {
    const tick = h("input", { type: "checkbox" });
    const box = part.input || part.meta
      ? h("input", { type: "text", class: "cb-value", placeholder: (part.input ?? part.meta)!.placeholder, "aria-label": part.label, spellcheck: "false" })
      : null;
    tick.addEventListener("change", () => {
      if (!tick.checked) { removePart(part); return; }
      if (part.input) {
        // A line with no name yet would print as "Cover design by": it appears once something is typed.
        const first = (box!.value || part.input.initial || "").replace("{year}", fieldValue(S.book!, "year"));
        if (first) addPart(part, first);
      } else addPart(part);
      box?.focus();
    });
    box?.addEventListener("input", () => {
      if (part.input) setTyped(part, box.value.trimStart());
      else {
        setMeta(part.meta!.key, box.value);
        if (box.value.trim() && !findParts().has(part.id)) addPart(part);
      }
    });
    box?.addEventListener("blur", syncCopyrightBuilder);
    return h("div", { class: "cb-row" + (part.nested ? " nested" : ""), "data-part": part.id },
      h("label", { class: "cb-tick" }, tick, h("span", {}, part.label)), part.hint ? info(part.hint) : null, box);
  });
  const el = h("div", { class: "cr-build" },
    h("div", { class: "cb-head" }, h("span", { class: "cr-label" }, "Build your own"),
      info("Tick a line to put it on the page, untick it to take it off. ISBNs and the publisher are the same as on the Book tab.")),
    h("div", { class: "cb-grid" }, ...rows));
  syncInto(el);
  return el;
}

/** The boxes follow the page. */
export function syncCopyrightBuilder() {
  const el = document.querySelector<HTMLElement>("#ed-below .cr-build");
  if (!el || !page()) return;
  syncInto(el);
  clearTimeout(galleryTimer);
  galleryTimer = window.setTimeout(drawGallery, 300); // after the text is written back
}
let galleryTimer = 0;

function syncInto(el: HTMLElement) {
  const found = findParts();
  for (const part of COPYRIGHT_PARTS) {
    const row = el.querySelector<HTMLElement>(`[data-part="${part.id}"]`)!;
    const tick = row.querySelector<HTMLInputElement>("input[type=checkbox]")!;
    const box = row.querySelector<HTMLInputElement>(".cb-value");
    const f = found.get(part.id);
    const typing = box !== null && box === document.activeElement;
    // While its box is in use and still empty, a tick waits for the name.
    if (f || !typing) tick.checked = !!f;
    if (box && !typing) box.value = part.meta ? metaValue(part.meta.key) : f ? (["edition", "website"].includes(part.id) ? f.text : typed(part, f.text)) : "";
  }
}
