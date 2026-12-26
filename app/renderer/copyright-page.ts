/**
 * The copyright page's own settings, in the bar above the page: ready-made texts, book details to
 * insert, and the parts of the text to tick on and off. (Its layouts: section-look.ts.)
 *
 * The page is ordinary text. A part counts as ticked when a paragraph with its wording is on
 * the page, so typing, undo and the tick boxes never disagree.
 */
import { BOOK_FIELDS } from "../../src/model/title-blocks.js";
import { detailsChanged } from "./details.js";
import type { Editor } from "@tiptap/core";
import { closeHistory } from "@tiptap/pm/history";
import type { Node as PmNode } from "@tiptap/pm/model";
import {
  COPYRIGHT_PARTS, COPYRIGHT_PRESETS, FIELD_NAMES, fieldValue, isbnOf, type CopyrightPart,
} from "../../src/model/copyright.js";
import type { Block, FieldName, Inline } from "../../src/model/types.js";
import { ICONS } from "./icons.js";
import { LEAD } from "./text-block.js";
import { $, S, changed, h, info, toast } from "./state.js";

let deps: { editor: () => Editor; writeBack: () => void; setBlocks: (b: Block[]) => void };
const ed = () => deps.editor();
const page = () => S.book?.sections.find((x) => x.id === S.current && x.kind === "copyright");

export function initCopyrightPage(d: typeof deps) {
  deps = d;
  document.addEventListener("wao-meta", syncCopyrightBuilder);
}

// ------------------------------------------------------------------ ready-made texts and details

/**
 * Ready-made texts to start from, and book details to insert
 * (they always show the current value from the Book tab).
 */
export function copyrightBar(): HTMLElement {
  const texts = h("div", { class: "cr-row" }, h("span", { class: "lk-ico", html: LEAD.para }), h("span", { class: "cr-label" }, "Wording"),
    ...COPYRIGHT_PRESETS.map((p) => h("button", { class: "chip", type: "button", title: p.description, "data-preset": p.id, onclick: () => usePreset(p.id) }, p.name)));
  const fields = h("div", { class: "cr-row" }, h("span", { class: "lk-ico", html: ICONS.insert }), h("span", { class: "cr-label" }, "Insert"),
    ...(Object.keys(FIELD_NAMES) as FieldName[]).map((n) => {
      const b = h("button", { class: "chip field-chip", type: "button", title: `Insert the ${FIELD_NAMES[n].toLowerCase()} from the Book tab`, "data-field": n }, FIELD_NAMES[n]);
      b.addEventListener("mousedown", (e) => e.preventDefault());
      b.addEventListener("click", () => ed().chain().focus().insertContent({ type: "field", attrs: { name: n } }).run());
      return b;
    }),
    info("Grey words such as the ISBN come from the Book tab and change with it. A line whose detail is empty, such as the publisher, is left out of the book."));
  return h("div", { class: "cr-bar" }, texts, fields);
}

function usePreset(id: string) {
  const p = COPYRIGHT_PRESETS.find((x) => x.id === id);
  if (!p) return;
  deps.setBlocks(p.blocks()); // Ctrl+Z brings the old text back
  deps.writeBack();
  toast(`Copyright page: ${p.name} text. Ctrl+Z undoes it.`);
}

// ------------------------------------------------------------------ parts to tick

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
  const m = S.book!.meta as unknown as Record<string, string | undefined>, was = { ...S.book!.meta };
  m[key] = value.trim() ? value : undefined;
  const box = document.querySelector<HTMLInputElement>(`#book-tab [data-key="${key}"]`);
  if (box) box.value = value;
  if ((BOOK_FIELDS as string[]).includes(key)) { detailsChanged(was); return; }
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
    h("div", { class: "cb-head" }, h("span", { class: "lk-ico", html: ICONS.tick }), h("span", { class: "cr-label" }, "Build your own"),
      info("Tick a line to put it on the page, untick it to take it off. ISBNs and the publisher are the same as on the Book tab.")),
    h("div", { class: "cb-grid" }, ...rows));
  syncInto(el);
  return el;
}

/** The boxes follow the page. */
export function syncCopyrightBuilder() {
  const el = document.querySelector<HTMLElement>("#ed-above .cr-build");
  if (!el || !page()) return;
  syncInto(el);
}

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
