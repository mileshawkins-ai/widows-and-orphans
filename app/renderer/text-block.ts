/**
 * Text blocks (Ctrl+T): paragraphs held together as one object with formatting of its own.
 *
 * In the editor a block shows faint square brackets on hover, blue ones while the caret
 * is inside, a label naming its style and an asterisk that opens its settings. The same
 * settings are in the editor's right-click menu, which also inserts breaks and splits a
 * chapter. A small toolbar floats above any text selection, text block toggle first.
 */
import { asterisk, ASTERISK_RED } from "../../src/util/asterisk.js";
import { customFoot, customHead, fitTitle, fitTitles, kindAt, lookChoices, objectAround, SETTINGS, STAR } from "./linked.js";
import { blockStyles, ownFor, ownKey, ownKind, type BlockStyles } from "../../src/themes/block-styles.js";
import { figureMenu, figureStyleItems } from "./figure.js";
import { COPY_KEY, makeBlockDraggable } from "./tool-drag.js";
import { EYE, EYE_OFF } from "../../src/render/eye-icons.js";
import { levelIcon, THIN, ICONS } from "./icons.js";
import { Editor, Extension, Node } from "@tiptap/core";
import { NodeRange, type Node as PMNode, type ResolvedPos } from "@tiptap/pm/model";
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { BOOK_FIELD_NAMES } from "../../src/model/title-blocks.js";
import type { BookField } from "../../src/model/types.js";
import { S, changed, h, toast } from "./state.js";
import { grammarItems } from "./grammar.js";
import { spellingItems } from "./spelling.js";
import { ACTION, alignIcon, bodyStyleItems, currentTemplate, DRAFT, DRAFT_CSS, indentIcon, popupMenu, SEP, setSceneMenu, showOwnCss, type Item } from "./style-menu.js";
import { activate, cutAt, firstGap, SliceSelection } from "./slices.js";
import { numberField } from "./number-field.js";
import { ICON_SCALPEL, loadScalpel, scalpelLoad, scalpelOn, setScalpel } from "./scalpel.js";
import { FIGURES } from "../../src/render/html.js";

const ico = (d: string) => `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
/** What a type of block is drawn with, 14 x 12 around (13, 9): inside brackets in the toolbar's second row, without them in menus. */
const CORE = {
  /** The T of the body text's serif (EB Garamond, regular), as in the toolbar above; drawn, so that it is never taken for text of the block. */
  text: `<path d="M11.01 14.1Q10.82 14.1 10.7 14.06Q10.58 14.03 10.58 13.94Q10.58 13.83 10.7 13.77Q10.82 13.71 11.07 13.67Q11.64 13.56 11.94 13.3Q12.23 13.04 12.23 12.51V6.74Q12.23 6.05 12.2 5.69Q12.17 5.32 12.11 5.17Q12.04 5.02 11.92 5.01Q11.71 4.96 11.48 4.96Q11.25 4.95 10.86 4.95H10.17Q9.81 4.95 9.46 5.09Q9.11 5.23 8.95 5.53Q8.9 5.6 8.8 5.75Q8.69 5.89 8.57 5.99Q8.45 6.1 8.34 6.1Q8.28 6.1 8.25 6.04Q8.23 5.98 8.23 5.9Q8.23 5.75 8.31 5.6Q8.51 5.17 8.61 4.84Q8.71 4.5 8.77 4.04Q8.8 3.79 8.88 3.74Q8.96 3.7 9.02 3.7Q9.08 3.7 9.21 3.88Q9.33 4.06 9.39 4.18Q9.48 4.32 9.8 4.4Q10.12 4.47 10.43 4.47H15.67Q16.19 4.47 16.52 4.41Q16.85 4.35 17.08 4.25Q17.26 4.16 17.37 4.06Q17.49 3.95 17.66 3.95Q17.71 3.95 17.74 4.06Q17.77 4.18 17.77 4.3Q17.77 4.37 17.75 4.5Q17.72 4.64 17.71 4.71Q17.66 4.98 17.63 5.1Q17.59 5.22 17.58 5.31Q17.56 5.4 17.56 5.59V5.77Q17.56 5.9 17.5 6.07Q17.44 6.24 17.32 6.24Q17.22 6.24 17.16 6.08Q17.1 5.92 17.04 5.63Q16.98 5.32 16.68 5.14Q16.38 4.95 15.67 4.95H14.17Q13.84 4.95 13.68 5.04Q13.51 5.13 13.47 5.49Q13.42 5.84 13.42 6.66V12.51Q13.42 13.04 13.74 13.3Q14.05 13.56 14.6 13.67Q14.85 13.71 14.97 13.77Q15.09 13.83 15.09 13.94Q15.09 14.03 14.97 14.06Q14.85 14.1 14.66 14.1Q14.26 14.1 14 14.08Q13.74 14.06 13.5 14.04Q13.26 14.03 12.92 14.03Q12.55 14.03 12.27 14.04Q12 14.06 11.71 14.08Q11.42 14.1 11.01 14.1Z" fill="currentColor" stroke="none"/>`,
  align: `<path d="M7.5 4h11M9.5 7.4h7M7.5 10.8h11M10.8 14.2h4.4"/>`,
  quote: `<path d="M12 4.6C9.2 5.6 7.6 7.6 7.6 10.6a2.2 2.2 0 1 0 2.2-2.2c.1-1.3.9-2.2 2.5-2.9ZM18.4 4.6C15.6 5.6 14 7.6 14 10.6a2.2 2.2 0 1 0 2.2-2.2c.1-1.3.9-2.2 2.5-2.9Z" fill="currentColor" stroke="none"/>`,
  inset: `<path d="M7 3.5v11" stroke="#b9bdc4"/><path d="M9.7 3.5v11" stroke="${ACTION}" stroke-width="1.4"/><path d="M12.5 4.5h7M12.5 7.5h7M12.5 10.5h7M12.5 13.5h3.5"/>`,
  heading: `<path d="M7.8 4h3v3.8h4.4V4h3v10h-3v-3.8h-4.4V14h-3Z" fill="currentColor" stroke="none"/>`,
  chat: `<path d="M6.5 3.5h9.5v4.5H9.8L7.6 9.9V8H6.5Z"/><path d="M9.8 10.3h9.7v4.2h-.9v1.5l-1.9-1.5H9.8Z" stroke="${ACTION}"/>`,
  /** A dark ink pot with blue ink in it, and a dark feather with a blue nib. */
  note: `<path d="M6.8 7.6h4.9M7.8 7.6v1.7L6.3 10.5v4h5.9v-4L10.7 9.3V7.6"/><path d="M6.9 11.4h4.7v2.5H6.9Z" fill="${ACTION}" stroke="none"/><path d="M15.7 12.2 17 6M15.7 12.2C14 9.3 14.9 5.2 18.4 2.8c1.6 3.5.6 7.5-2.7 9.4Z"/><path d="M15.1 15.3 15.6 12.9" stroke="${ACTION}" stroke-width="1.7"/>`,
};
const small = (core: string) => ico(`<g transform="translate(-5 -1)">${core}</g>`);
/** Square, as wide as high; when they show, and in which colour, is in the style sheet (.bk-br, .bk-type). */
const BRACKETS = `<path class="bk-br" d="M4 .5H.5v19H4M16 .5h3.5v19H16" ${THIN}/>`;
const boxed = (core: string, scale = 0.8) => `<svg viewBox="0 0 20 20" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${BRACKETS}<g transform="translate(10 10) scale(${scale}) translate(-13 -9)">${core}</g></svg>`;
/** The first icon of the row mirrors the [ ] button above it: the same brackets, at the same size. */
const FIRST = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" aria-hidden="true"><path class="bk-br" d="M4.5 1.5h-3v13h3M11.5 1.5h3v13h-3" ${THIN}/><g transform="translate(8 8) scale(0.72) translate(-13 -9)">${CORE.text}</g></svg>`;
export const LEAD = {
  callout: `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.2" aria-hidden="true"><rect x="2" y="3" width="12" height="10" rx="1.2" fill="currentColor" fill-opacity="0.18"/><path d="M4.5 6.5h7M4.5 9.5h5" stroke-width="1" opacity="0.7"/></svg>`,
  note: small(CORE.note),
  chat: small(CORE.chat),
  chatIn: ico(`<path d="M2 4h9v6H5.2L3 12v-2H2Z" stroke="${ACTION}"/>`),
  chatOut: ico(`<path d="M5 4h9v6h-1v2l-2.2-2H5Z" stroke="${ACTION}"/>`),
  chatName: ico(`<path d="M3 4.5h6" stroke="${ACTION}"/><path d="M2.5 7h9v5H5.5L3.5 13.6V12h-1Z"/>`),
  cut: ico(`<circle cx="4.5" cy="12" r="2"/><circle cx="11.5" cy="12" r="2"/><path d="M5.9 10.6 11 2.5M10.1 10.6 5 2.5"/>`),
  copy: ico(`<rect x="5.5" y="5.5" width="8" height="8.5" rx="1.2"/><path d="M10.5 5.5V3.2a1.2 1.2 0 0 0-1.2-1.2H3.7a1.2 1.2 0 0 0-1.2 1.2v6.1a1.2 1.2 0 0 0 1.2 1.2h1.8"/>`),
  paste: ico(`<rect x="3" y="3" width="10" height="11.5" rx="1.2"/><path d="M6 3V2h4v1"/><path d="M5.5 7.5h5M5.5 10h3.5"/>`),
  pageBreak: ico(`<path d="M4 1.5v3.5h8V1.5M4 14.5V11h8v3.5"/><path d="M1.5 8h2M5.5 8h2M9.5 8h2M13.5 8h1" stroke="${ACTION}"/>`),
  scene: ico(`<path d="M2 8h3.5M10.5 8H14"/><path d="M8 5.5 10.5 8 8 10.5 5.5 8Z"/>`),
  /** A scene header: a dark line of words between two blue rules, all of one width, over the text. */
  sceneHeader: ico(`<path d="M5 2.5h6M5 8h6" stroke="${ACTION}"/><path d="M5 5.25h6" stroke="#3a3f47" stroke-width="1.7"/><path d="M2.5 11h11M2.5 13.7h7" opacity="0.6"/>`),
  split: ico(`<path d="M3.5 1.5h9v4.5h-9zM3.5 10h9v4.5h-9z"/><path d="M1 8h14" stroke-dasharray="1.6 1.4" stroke="${ACTION}"/>`),
  begins: ico(`<path d="M2.5 3h4.5v5H2.5z"/><path d="M9 4h4.5M9 7h4.5M2.5 10.5h11M2.5 13.5h8"/>`),
  /** Space above / below: the block in its brackets, and the gap over or under it. */
  above: ico(`<path d="M3 1.5h10M8 3.2v3.4M6.4 4.7 8 3.2l1.6 1.5"/><path d="M4.5 8.5h-3v6h3M11.5 8.5h3v6h-3" stroke="${ACTION}" ${THIN}/><path d="M5.5 10.3h5M5.5 12.5h3" stroke-width="1" opacity="0.6"/>`),
  below: ico(`<path d="M3 14.5h10M8 12.8V9.4M6.4 11.3 8 12.8l1.6-1.5"/><path d="M4.5 1.5h-3v6h3M11.5 1.5h3v6h-3" stroke="${ACTION}" ${THIN}/><path d="M5.5 3.5h5M5.5 5.7h3" stroke-width="1" opacity="0.6"/>`),
  ebook: ico(`<rect x="3" y="1.2" width="10" height="13.6" rx="1.5"/><path d="M5.5 5h5M5.5 10h5" opacity="0.55"/><path d="M8 6.2v2.6" stroke="${ACTION}"/>`),
  divider: ico(`<path d="M2 8h12"/><path d="M4 4.5h8M4 11.5h5" opacity="0.45"/>`),
  slice: ico(`<path d="M1.5 8h13" stroke-dasharray="1.6 1.6" stroke="${ACTION}"/><path d="M1.5 5.5v5M14.5 5.5v5" opacity="0.5"/>`),
  /** Slice above / below: a blade, edge down, slanting to the right, trailing a thin blue cut line along the bottom. */
  sliceAbove: ico(`<path d="M2.5 4.5h11" stroke="${ACTION}" stroke-width="1"/><path d="M9.5 1.2 13.6 3.6 12.4 4.4Z" fill="currentColor" stroke-width="0.6"/><path d="M9.5 1.2 7.3 0" stroke-width="1.1"/><path d="M3 8.5h10M3 11h10M3 13.5h7"/>`),
  sliceBelow: ico(`<path d="M3 2.5h10M3 5h10M3 7.5h7"/><path d="M2.5 14.2h11" stroke="${ACTION}" stroke-width="1"/><path d="M9.5 10.9 13.6 13.3 12.4 14.1Z" fill="currentColor" stroke-width="0.6"/><path d="M9.5 10.9 7.3 9.7" stroke-width="1.1"/>`),
  dotted: ico(`<path d="M2 8h12" stroke-dasharray="0.1 2.2" stroke-width="1.6"/>`),
  element: ico(`<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M8 5.5v5M5.5 8h5"/>`),
  heading: ICONS.heading,
  para: ico(`<path d="M2.5 4h11M2.5 7h11M2.5 10h11M2.5 13h7"/>`),
  inum: ico(`<path d="M4 4.5h8M4 11.5h8" opacity="0.5"/><path d="M7.2 6.3 8.4 5.6v4.8"/>`),
  verse: ico(`<path d="M3 4h8M5 7h8M3 10h7M5 13h6"/>`),
  quote: small(CORE.quote),
  image: ico(`<rect x="2" y="3" width="12" height="10" rx="1.2"/><circle cx="5.5" cy="6.5" r="1.2"/><path d="m2.5 12 3.5-3.5 2.5 2.5 2-2 3 3"/>`),
  table: ico(`<rect x="2" y="3" width="12" height="10" rx="1"/><path d="M2 6.5h12M2 9.8h12M6.5 3v10M10 3v10"/>`),
  lineBreak: ico(`<path d="M3 3.5h10M3 12.5h10" opacity="0.6"/><path d="M8 5.5v5M6.5 7 8 5.5 9.5 7M6.5 9 8 10.5 9.5 9" stroke="${ACTION}"/>`),
  paraBreak: ico(`<path d="M3 2.5h10M3 4.5h7M5 11.5h8M3 13.5h10" opacity="0.6"/><path d="M8 6.2v3.6" stroke="${ACTION}"/>`),
  chapter: ico(`<path d="M4 2h6l2.5 2.5V14H4Z"/><path d="M6 7h4.5M6 9.5h4.5"/>`),
  firstIndent: ico(`<path d="M6.5 3.5h7M2.5 6.5h11M2.5 9.5h11M2.5 12.5h7"/><path d="M2.5 2v3" stroke="${ACTION}"/><path d="M2.5 3.5h2.4" stroke="${ACTION}"/>`),
  dropCap: `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><text x="1.6" y="9.6" font-family="Georgia,serif" font-size="10" fill="${ACTION}" stroke="none">A</text><path d="M9 3.5h4.5M9 6.5h4.5M9 9.5h4.5M2.5 12.5h11"/></svg>`,
  smallCaps: `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><text x="0.8" y="12" font-family="Georgia,serif" font-size="10" fill="currentColor">A</text><text x="7.6" y="12" font-family="Georgia,serif" font-size="7" fill="${ACTION}">A</text></svg>`,
  hide: `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><path d="M1.8 8s2.3-4 6.2-4 6.2 4 6.2 4-2.3 4-6.2 4-6.2-4-6.2-4z"/><circle cx="8" cy="8" r="1.8"/><path d="M2.5 13.5 13.5 2.5" stroke="${ACTION}"/></svg>`,
  show: `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><path d="M1.8 8s2.3-4 6.2-4 6.2 4 6.2 4-2.3 4-6.2 4-6.2-4-6.2-4z"/><circle cx="8" cy="8" r="1.8" stroke="${ACTION}"/></svg>`,
  trash: ico(`<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 9h5.8l.6-9"/>`),
  each: ico(`<path d="M2 2.5v4M14 2.5v4M2 9.5v4M14 9.5v4" stroke="${ACTION}"/><path d="M4.5 4.5h7M4.5 11.5h7"/>`),
};

const TB = "textBlock";
const HOLDS = ["paragraph", "heading"];

export const ICON_TEXT_BLOCK = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 2.5h-2v11h2M11.5 2.5h2v11h-2" stroke="${ACTION}" ${THIN}/><path d="M5.5 6h5M5.5 8.5h5M5.5 11h3" stroke-width="1" opacity="0.6"/></svg>`;
/** The toolbar's button: square blue brackets, for whatever the caret is in. */
export const ICON_BRACKETS = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="${ACTION}" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 1.5h-3v13h3M11.5 1.5h3v13h-3" ${THIN}/></svg>`;
/** The type of a block: a text block's brackets with the asterisk inside. */
export const ICON_BLOCK_TYPE = `<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M4.5 2.5h-2v11h2M11.5 2.5h2v11h-2" fill="none" stroke="${ACTION}" ${THIN}/><svg x="3.5" y="3.5" width="9" height="9" viewBox="0 0 16 16">${asterisk().replace(/^<svg[^>]*>|<\/svg>$/g, "").replace(/<path/g, `<path fill="${ASTERISK_RED}"`)}</svg></svg>`;

const SC_NAME: Record<string, string> = { false: "None", true: "First line", line: "First line", clause: "First clause", words: "First words" };
const ALIGN_NAME: Record<string, string> = { left: "left", center: "centred", right: "right", justify: "justified", "justify-center": "justified, last line centred", "justify-right": "justified, last line right" };
export const SPACES: { v: number; label: string }[] = [
  { v: 0, label: "None" }, { v: 0.35, label: "Slight break" }, { v: 1, label: "Line break" },
  { v: 1.5, label: "Paragraph break" }, { v: 2.5, label: "Scene break" }, { v: 4, label: "Large break" },
];

/** What a text block is for: each type is a starting set of the block's own settings. */
export type BlockType = "body" | "callout" | "inset" | "aligned" | "note" | "chat" | "scene";
/** Blocks that stand apart from the text, with space above and below. */
const SET_APART: BlockType[] = ["callout", "note", "chat"];
export const BLOCK_TYPES: { id: BlockType; name: string; tip: string; icon: string }[] = [
  { id: "body", name: "Text block", tip: "Set like the text around it, and held together as one block", icon: ico(`<path d="M4.5 2.5h-2v11h2M11.5 2.5h2v11h-2" stroke="${ACTION}" ${THIN}/><path d="M5.5 6h5M5.5 8.5h5M5.5 11h3" stroke-width="1" opacity="0.7"/>`) },
  { id: "callout", name: "Callout", tip: "Set apart from the text, in a grey box unless you choose another look", icon: LEAD.callout },
  { id: "inset", name: "Inset", tip: "Indented on both sides", icon: small(CORE.inset) },
  { id: "aligned", name: "Alignment block", tip: "Lines set left, centred, right or justified; a click centres them", icon: ico(`<path d="M4.5 2.5h-2v11h2M11.5 2.5h2v11h-2" stroke="${ACTION}" ${THIN}/><path d="M5 6h6M6.2 8.5h3.6M5.6 11h4.8" stroke-width="1" opacity="0.7"/>`) },
  { id: "note", name: "Written note", tip: "A note, letter or email, in handwriting or another lettering", icon: LEAD.note },
  { id: "chat", name: "Text conversation", tip: "Messages in bubbles, received on the left and sent on the right", icon: LEAD.chat },
  { id: "scene", name: "Scene", tip: "A place, a time or a few words that open a new scene within the chapter", icon: LEAD.sceneHeader },
];
export function blockTypeOf(a: Record<string, any>): BlockType {
  if (a.look) return a.look;
  if (a.callout) return "callout";
  if (a.indent >= 1 && a.indentRight >= 1) return "inset";
  if (a.align) return "aligned";
  return "body";
}
/** The block's settings for a type, from its current ones. */
function typeAttrs(a: Record<string, any>, t: BlockType): Record<string, unknown> {
  const base: Record<string, unknown> = { ...a, callout: false, look: null };
  if (blockTypeOf(a) === "inset") { base.indent = 0; base.indentRight = 0; }
  if (blockTypeOf(a) === "aligned") base.align = null;
  if (t === "callout") return { ...base, callout: true, firstIndent: false };
  if (t === "note" || t === "chat") return { ...base, look: t, firstIndent: false, dropCap: null };
  if (t === "scene") return { ...base, look: t, align: null, indent: 0, indentRight: 0, firstIndent: false, dropCap: null, smallCaps: null };
  if (t === "inset") return { ...base, indent: 1, indentRight: 1 };
  if (t === "aligned") return { ...base, align: a.align ?? "center", firstIndent: false };
  return base;
}

/** The spacer just above or below the top-level block at pos, if there is one. */
function spacerBeside(editor: Editor, pos: number, side: "above" | "below"): { pos: number; node: PMNode } | null {
  const doc = editor.state.doc;
  const n = doc.nodeAt(pos);
  if (!n) return null;
  if (side === "above") {
    const b = doc.resolve(pos).nodeBefore;
    return b?.type.name === "spacer" ? { pos: pos - b.nodeSize, node: b } : null;
  }
  const a = doc.nodeAt(pos + n.nodeSize);
  return a?.type.name === "spacer" ? { pos: pos + n.nodeSize, node: a } : null;
}
/** The space above or below a block: its spacer's height (or, in older books, the block's own space). */
export function spaceBeside(editor: Editor, pos: number, side: "above" | "below"): number {
  const sp = spacerBeside(editor, pos, side);
  if (sp) return Number(sp.node.attrs.size) || 0;
  return Number(editor.state.doc.nodeAt(pos)?.attrs[side === "above" ? "spaceAbove" : "spaceBelow"]) || 0;
}
/**
 * Set the space above or below a block. Space is always a Spacer: one full-width block of its
 * own, beside the text block, never inside it. 0 takes the spacer away.
 */
export function setSpaceBeside(editor: Editor, pos: number, side: "above" | "below", size: number) {
  const n = editor.state.doc.nodeAt(pos);
  if (!n) return;
  let tr = editor.state.tr;
  const k = side === "above" ? "spaceAbove" : "spaceBelow";
  // An older book's space inside the block becomes a spacer.
  if (n.type.name === TB && n.attrs[k]) tr = tr.setNodeMarkup(pos, undefined, { ...n.attrs, [k]: 0 });
  const sp = spacerBeside(editor, pos, side);
  const spacer = editor.state.schema.nodes.spacer;
  if (sp) tr = size > 0 ? tr.setNodeMarkup(sp.pos, undefined, { ...sp.node.attrs, size }) : tr.delete(sp.pos, sp.pos + sp.node.nodeSize);
  else if (size > 0) tr = tr.insert(side === "above" ? pos : pos + n.nodeSize, spacer.create({ size }));
  editor.view.dispatch(tr);
}

/** The label inside the bracket: what the block holds, then what it changes. */
function labelFor(n: PMNode): string {
  const a = n.attrs;
  const firstKind = n.firstChild?.type.name === "heading" ? `Subheading ${Number(n.firstChild.attrs.level) - 1}` : "Body";
  const bits = [a.hidden ? "Draft" : a.field ? BOOK_FIELD_NAMES[a.field as BookField] : a.look || a.callout ? BLOCK_TYPES.find((x) => x.id === blockTypeOf(a))!.name : firstKind];
  if (a.align) bits.push(ALIGN_NAME[a.align]);
  if (a.indent || a.indentRight) bits.push("indented");
  if (a.spaceAbove || a.spaceBelow) bits.push("spaced");
  if (a.dropCap === true) bits.push("drop cap");
  if (a.smallCaps && a.smallCaps !== false) bits.push("small caps");
  return bits.join(" \u00B7 ");
}

/** What is changed on the block, stacked in the left margin: one line for each, with a minus that takes it off. */
function marginLabel(n: PMNode): string {
  const a = n.attrs;
  const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const t = blockTypeOf(a);
  const MINUS = `<svg viewBox="0 0 10 10" width="9" height="9" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M2.5 5h5"/></svg>`;
  const fx = (key: string, html: string, name = html) => `<span class="tb-l tb-fx" data-fx="${key}"><button type="button" class="tb-fx-rm" data-rm="${key}" title="Remove ${esc(name.toLowerCase())}" aria-label="Remove ${esc(name.toLowerCase())}">${MINUS}</button><span>${html}</span></span>`;
  const lines: string[] = [];
  if (a.field) lines.push(`<span class="tb-l tb-field">${BOOK_FIELD_NAMES[a.field as BookField]}</span>`);
  if (a.hidden) lines.push(`<span class="tb-l tb-draft">Draft</span>`);
  if (a.align) lines.push(fx("align", `<span class="tb-l-ico" title="${ALIGN_NAME[a.align]}">${alignIcon(a.align)}</span>`, "alignment"));
  if ((a.indent || a.indentRight) && t !== "inset") lines.push(fx("indent", "Indent"));
  if (a.spaceAbove || a.spaceBelow) lines.push(fx("space", "Space"));
  { if (ownFor(textKind(a), a.own)) lines.push(fx("own", "Own look")); }
  if (a.firstIndent === true) lines.push(fx("firstIndent", "1st indent"));
  if (a.dropCap === true) lines.push(fx("dropCap", "Drop cap"));
  if (a.smallCaps && a.smallCaps !== false) lines.push(fx("smallCaps", "Sm caps"));
  return lines.join("");
}
/** What the minus beside an effect resets. */
const FX_RESET: Record<string, Record<string, unknown>> = {
  align: { align: null }, indent: { indent: 0, indentRight: 0 }, space: { spaceAbove: 0, spaceBelow: 0 },
  own: { own: null }, firstIndent: { firstIndent: null }, dropCap: { dropCap: null }, smallCaps: { smallCaps: null },
};

const textKind = (a: Record<string, any>) => ownKind(a as never);
const attr = (name: string, def: unknown = null) => ({ [name]: { default: def, rendered: false } });

export const TextBlockNode = Node.create({
  name: TB,
  group: "block",
  content: "(paragraph | heading)+",
  defining: true,
  addAttributes: () => ({
    ...attr("align"), ...attr("indent", 0), ...attr("indentRight", 0), ...attr("spaceAbove", 0), ...attr("spaceBelow", 0),
    ...attr("firstIndent"), ...attr("dropCap"), ...attr("smallCaps"), ...attr("hidden", false), ...attr("callout", false), ...attr("look"), ...attr("own"), ...attr("field"),
  }),
  parseHTML: () => [{ tag: "div.tblock" }],
  renderHTML: ({ node }) => ["div", { class: `tblock${node.attrs.hidden ? " tb-hidden" : ""}`, ...(node.attrs.field ? { "data-field": node.attrs.field } : {}) }, 0],
  addKeyboardShortcuts() {
    return {
      "Mod-t": () => { blockHere(this.editor); return true; },
      // Ctrl+A inside a block selects the block's text, not the chapter's.
      "Mod-a": () => {
        const { $from, $to } = this.editor.state.selection;
        const d = tbDepth($from);
        if (!d) return false;
        const from = $from.start(d), to = $from.end(d);
        if ($from.pos <= from + 1 && $to.pos >= to - 1) return false; // already all selected: select the chapter
        this.editor.view.dispatch(this.editor.state.tr.setSelection(TextSelection.between(this.editor.state.doc.resolve(from), this.editor.state.doc.resolve(to))));
        return true;
      },
    };
  },
  addNodeView() {
    return ({ node, getPos, editor }) => {
      const body = h("div", { class: "tb-body" });
      const label = h("span", { class: "tb-label", contenteditable: "false" });
      const star = h("button", { class: "tb-star", type: "button", contenteditable: "false", title: "Block customisations", "aria-label": "Block customisations", html: STAR });
      // Left of the block, level with its top: what type of block it is, and a click to change it.
      const type = h("button", { class: "tb-type", type: "button", contenteditable: "false", "aria-haspopup": "menu" });
      const eye = h("button", { class: "tb-eye", type: "button", contenteditable: "false" });
      // The space above and below, when set: light corner marks, and a grip to drag it taller or shorter.
      const spacer = (k: "spaceAbove" | "spaceBelow") => {
        const grip = h("span", { class: "tb-spacer-grip", title: `Drag to change the space ${k === "spaceAbove" ? "above" : "below"}`, html: `<svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><path d="M6 1.5v9M3.8 3.7 6 1.5l2.2 2.2M3.8 8.3 6 10.5l2.2-2.2"/></svg>` });
        const step = (dir: 1 | -1) => (e: MouseEvent) => {
          e.preventDefault(); e.stopPropagation();
          const p = pos();
          if (p === undefined) return;
          setBlockAttrs(editor, p, { [k]: stepSpace(Number(editor.state.doc.nodeAt(p)?.attrs[k]) || 0, dir) });
        };
        const minus = h("button", { class: "tb-step minus", type: "button", title: "Less space (one step)", "aria-label": "Less space", html: `<svg viewBox="0 0 10 10" width="10" height="10" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M2 5h6"/></svg>` });
        const plus = h("button", { class: "tb-step plus", type: "button", title: "More space (one step)", "aria-label": "More space", html: `<svg viewBox="0 0 10 10" width="10" height="10" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M2 5h6M5 2v6"/></svg>` });
        for (const b of [minus, plus]) b.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation(); });
        minus.addEventListener("click", step(-1)); plus.addEventListener("click", step(1));
        const el = h("div", { class: `tb-spacer ${k === "spaceAbove" ? "above" : "below"}`, contenteditable: "false" }, minus, grip, plus);
        grip.addEventListener("mousedown", (e) => {
          e.preventDefault(); e.stopPropagation();
          const p = pos();
          if (p === undefined) return;
          const em = parseFloat(getComputedStyle(dom).fontSize) || 16;
          const start = Number(editor.state.doc.nodeAt(p)?.attrs[k]) || 0;
          const y0 = e.clientY;
          let v = start;
          dom.classList.add("tb-resizing");
          const move = (ev: MouseEvent) => {
            const dy = (ev.clientY - y0) * (k === "spaceAbove" ? -1 : 1);
            v = Math.max(0, Math.min(8, Math.round((start + dy / em) * 20) / 20));
            if (k === "spaceAbove") { dom.style.marginTop = `${v}em`; el.style.top = `calc(anchor(--blk top) - ${v}em)`; el.style.height = `${v}em`; }
            else { dom.style.marginBottom = `${v}em`; el.style.bottom = `calc(anchor(--blk bottom) - ${v}em)`; el.style.height = `${v}em`; }
            grip.dataset.v = `${v} line${v === 1 ? "" : "s"}`;
          };
          const up = () => {
            window.removeEventListener("mousemove", move); window.removeEventListener("mouseup", up);
            dom.classList.remove("tb-resizing");
            delete grip.dataset.v;
            if (v !== start) setBlockAttrs(editor, p, { [k]: v });
          };
          window.addEventListener("mousemove", move); window.addEventListener("mouseup", up);
        });
        return el;
      };
      const above = spacer("spaceAbove"), below = spacer("spaceBelow");
      // On hover: a grey L coming off the bracket's top or bottom corner, the outline of the gap a
      // click would make, with a plus inside. The click adds a Spacer above or below the block.
      const adder = (k: "spaceAbove" | "spaceBelow") => {
        const side = k === "spaceAbove" ? "above" : "below";
        const b = h("button", { class: `tb-add ${side}`, type: "button", contenteditable: "false",
          title: `Add a spacer ${side} the block`, "aria-label": `Add a spacer ${side}`,
          html: `<svg viewBox="0 0 10 10" width="10" height="10" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M2 5h6M5 2v6"/></svg>` });
        b.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation(); });
        b.addEventListener("click", (e) => {
          e.stopPropagation();
          const p = pos();
          if (p !== undefined) setSpaceBeside(editor, p, side, Math.max(SPACER_SIZES[0].v, stepSpace(spaceBeside(editor, p, side), 1)));
        });
        return b;
      };
      const addAbove = adder("spaceAbove"), addBelow = adder("spaceBelow");
      const dom = h("div", { class: "tblock" }, label, type, star, eye, above, below, addAbove, addBelow, body);
      const pos = () => (typeof getPos === "function" ? getPos() : undefined);
      for (const b of [star, eye, type]) b.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation(); });
      // The label: a minus takes one effect off.
      label.addEventListener("mousedown", (e) => { if ((e.target as HTMLElement).closest("button")) { e.preventDefault(); e.stopPropagation(); } });
      label.addEventListener("click", (e) => {
        const t = e.target as HTMLElement;
        const p = pos();
        if (p === undefined) return;
        const rm = t.closest<HTMLElement>("[data-rm]");
        if (rm) { e.stopPropagation(); setBlockAttrs(editor, p, FX_RESET[rm.dataset.rm!] ?? {}); fitTitle(editor, p); return; }
      });
      type.addEventListener("click", (e) => {
        e.stopPropagation();
        const p = pos();
        if (p === undefined) return;
        const { $from } = editor.state.selection, d = tbDepth($from);
        if (!d || $from.before(d) !== p) editor.commands.setTextSelection(p + 2);
        const r = type.getBoundingClientRect();
        popupMenu(() => typeItems(editor, refAt(p)), { x: r.left, y: r.bottom + 4 });
      });
      star.addEventListener("click", (e) => {
        e.stopPropagation();
        const p = pos();
        if (p === undefined) return;
        const r = star.getBoundingClientRect();
        popupMenu(() => customItems(editor, p), { x: r.right + 4, y: r.top });
      });
      eye.addEventListener("click", (e) => {
        e.stopPropagation();
        const p = pos();
        if (p !== undefined) setBlockAttrs(editor, p, { hidden: !editor.state.doc.nodeAt(p)?.attrs.hidden });
      });
      const apply = (n: PMNode) => {
        const a = n.attrs;
        dom.dataset.align = a.align ?? "";
        if (a.indent) dom.dataset.indent = String(a.indent); else delete dom.dataset.indent;
        if (a.indentRight) dom.dataset.indentR = String(a.indentRight); else delete dom.dataset.indentR;
        dom.style.marginTop = a.spaceAbove ? `${a.spaceAbove}em` : "";
        dom.style.marginBottom = a.spaceBelow ? `${a.spaceBelow}em` : "";
        const p0 = pos();
        const doc = editor.state.doc;
        const sib = (d: number) => { try { return p0 === undefined ? null : d < 0 ? doc.resolve(p0).nodeBefore : doc.nodeAt(p0 + n.nodeSize); } catch { return null; } };
        addAbove.hidden = !!a.spaceAbove || sib(-1)?.type.name === "spacer";
        addBelow.hidden = !!a.spaceBelow || sib(1)?.type.name === "spacer";
        above.hidden = !a.spaceAbove; above.style.top = `calc(anchor(--blk top) - ${a.spaceAbove || 0}em)`; above.style.height = `${a.spaceAbove || 0}em`;
        below.hidden = !a.spaceBelow; below.style.bottom = `calc(anchor(--blk bottom) - ${a.spaceBelow || 0}em)`; below.style.height = `${a.spaceBelow || 0}em`;
        if (a.field) dom.dataset.field = a.field; else delete dom.dataset.field;
        dom.classList.toggle("tb-hidden", !!a.hidden);
        dom.classList.toggle("tb-callout", !!a.callout);
        for (const l of ["note", "chat", "scene"]) dom.classList.toggle(`tb-look-${l}`, a.look === l);
        const kind = textKind(a), own = ownFor(kind, a.own);
        dom.dataset.kind = kind;
        if (own) { dom.dataset.own = ownKey(kind, own); showOwnCss(kind, own); } else delete dom.dataset.own;
        dom.classList.toggle("tb-noindent", a.firstIndent === false);
        dom.classList.toggle("tb-indent", a.firstIndent === true);
        label.innerHTML = marginLabel(n);
        label.title = labelFor(n);
        const now = BLOCK_TYPES.find((x) => x.id === blockTypeOf(a))!;
        // Its brackets are drawn like the block's own (in the style sheet), so only what is inside them.
        type.innerHTML = now.id === "body" ? small(CORE.text) : now.id === "aligned" ? small(CORE.align) : now.icon; // As in the toolbar's row; it has its own brackets.
        type.dataset.type = now.id;
        type.title = `${now.name}: click to change the type of block`;
        type.setAttribute("aria-label", type.title);
        eye.innerHTML = a.hidden ? EYE_OFF : EYE;
        eye.title = a.hidden ? "Draft content (hidden): kept here, but left out of the book. Click to put it back." : "Turn this block into a draft: kept here, but left out of the book";
        eye.setAttribute("aria-label", eye.title);
      };
      apply(node);
      return {
        dom,
        contentDOM: body,
        update: (n: PMNode) => { if (n.type.name !== TB) return false; apply(n); return true; },
        stopEvent: (e: Event) => [star, eye, type, above, below, addAbove, addBelow].some((x) => x.contains(e.target as globalThis.Node)) || !!(e.target as HTMLElement).closest?.(".tb-label button"),
        ignoreMutation: (m: MutationRecord | { type: "selection"; target: globalThis.Node }) => m.type !== "selection" && !body.contains(m.target),
      };
    };
  },
  addProseMirrorPlugins() {
    // Blue brackets on the block that holds the caret.
    const key = new PluginKey("tbActive");
    return [new Plugin({
      key,
      props: {
        decorations: (state) => {
          const d = tbDepth(state.selection.$from);
          if (!d) return null;
          const p = state.selection.$from.before(d);
          return DecorationSet.create(state.doc, [Decoration.node(p, p + state.selection.$from.node(d).nodeSize, { class: "tb-active" })]);
        },
      },
    })];
  },
});

/** Depth of the text block around a position, or 0. */
/** Icons for the spacer sizes: a long square bracket, taller each time. */
const SIZE_ICON = (gap: number) => { const t = Math.floor(8 - gap / 2 - 1) + 0.5, u = 16 - t; return `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="${ACTION}" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12.5 ${t}h-9V${u}h9" ${THIN}/></svg>`; };
/** No space: the two lines touch. */
const SIZE_NONE = `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><path d="M3 6.5h10M3 9.5h10" opacity="0.55"/></svg>`;
export const SPACER_SIZES: { v: number; label: string; icon: string }[] = [
  { v: 0.35, label: "Slight space", icon: SIZE_ICON(1) }, { v: 1, label: "Line space", icon: SIZE_ICON(4) },
  { v: 1.5, label: "Paragraph space", icon: SIZE_ICON(7) }, { v: 2.5, label: "Scene space", icon: SIZE_ICON(9) },
  { v: 4, label: "Large space", icon: SIZE_ICON(12) },
];
/** A gap of one's own height: the spacer's icon with an arrow up and down. */
const GAP_CUSTOM = ico(`<path d="M2 1.8h12M2 14.2h12" opacity="0.5"/><path class="bk-br" d="M5.5 4.5h-3v7h3M10.5 4.5h3v7h-3" stroke="${ACTION}" ${THIN}/><path d="M8 4.7v6.6M6.4 6.2 8 4.6l1.6 1.6M6.4 9.8 8 11.4l1.6-1.6" stroke-width="1.1"/>`);
const GEAR = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.1" stroke-linejoin="round" aria-hidden="true"><path d="M6.9 1.5h2.2l.35 1.75a5 5 0 0 1 1.3.75l1.7-.57 1.1 1.9-1.35 1.18a5 5 0 0 1 0 1.5l1.35 1.18-1.1 1.9-1.7-.57a5 5 0 0 1-1.3.75l-.35 1.75H6.9l-.35-1.75a5 5 0 0 1-1.3-.75l-1.7.57-1.1-1.9 1.35-1.18a5 5 0 0 1 0-1.5L2.45 5.33l1.1-1.9 1.7.57a5 5 0 0 1 1.3-.75Z"/><circle cx="8" cy="8" r="2"/></svg>`;

/** A spacer: a block of empty space. Like a text block it has brackets and an asterisk;
 *  inside, icons switch between the main sizes, and the gear takes an exact height. */
export const SpacerNode = Node.create({
  name: "spacer",
  group: "block",
  atom: true,
  selectable: true,
  addAttributes: () => ({ size: { default: 0.35, rendered: false }, ebook: { default: false, rendered: false } }),
  parseHTML: () => [{ tag: "div.ed-spacer", getAttrs: (el) => ({ size: Number((el as HTMLElement).dataset.size) || 0.35, ebook: (el as HTMLElement).dataset.ebook === "1" }) }],
  renderHTML: ({ node }) => ["div", { class: "ed-spacer", "data-size": String(node.attrs.size), ...(node.attrs.ebook ? { "data-ebook": "1" } : {}) }],
  addNodeView() {
    return ({ node, getPos, editor }) => {
      const pos = () => (typeof getPos === "function" ? getPos() : undefined);
      const set = (size: number) => { const p = pos(); if (p !== undefined) editor.view.dispatch(editor.state.tr.setNodeMarkup(p, undefined, { ...node.attrs, size })); };
      const btns = SPACER_SIZES.map((sz) => {
        const b = h("button", { class: "sp-size", type: "button", title: `${sz.label} (${sz.v} line${sz.v === 1 ? "" : "s"})`, "aria-label": sz.label, html: sz.icon });
        b.addEventListener("click", (e) => { e.stopPropagation(); flash = true; set(sz.v); });
        return b;
      });
      const custom = h("input", { class: "sp-custom", type: "number", min: "0", max: "12", step: "0.05", title: "Exact height in lines; Enter to apply" }) as HTMLInputElement;
      custom.hidden = true;
      const gear = h("button", { class: "sp-size gear", type: "button", title: "Exact height\u2026", "aria-label": "Exact height", html: GAP_CUSTOM });
      gear.addEventListener("click", (e) => { e.stopPropagation(); custom.hidden = !custom.hidden; if (!custom.hidden) { custom.value = String(node.attrs.size); custom.focus(); custom.select(); } });
      custom.addEventListener("keydown", (e) => {
        e.stopPropagation();
        if (e.key === "Enter") { const v = parseFloat(custom.value); if (isFinite(v) && v >= 0) set(Math.min(12, Math.round(v * 100) / 100)); custom.hidden = true; editor.commands.focus(); }
        if (e.key === "Escape") { custom.hidden = true; editor.commands.focus(); }
      });
      const val = h("span", { class: "sp-val" });
      // On the right, minus and plus step through the standard sizes; the height flashes in blue.
      const stepBtn = (dir: 1 | -1) => {
        const b = h("button", { class: `sp-step ${dir > 0 ? "plus" : "minus"}`, type: "button", title: dir > 0 ? "More space (next size)" : "Less space (smaller size)", "aria-label": dir > 0 ? "More space" : "Less space",
          html: `<svg viewBox="0 0 10 10" width="10" height="10" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"><path d="M2 5h6${dir > 0 ? "M5 2v6" : ""}"/></svg>` });
        b.addEventListener("click", (e) => {
          e.stopPropagation();
          const v = Number(node.attrs.size) || 0;
          const next = Math.max(SPACER_SIZES[0].v, stepSpace(v, dir));
          flash = true;
          if (next !== v) set(next); else flash = false;
        });
        return b;
      };
      const minus = stepBtn(-1), plus = stepBtn(1);
      let flash = false;
      const star = h("button", { class: "sp-star", type: "button", title: "Block customisations", "aria-label": "Block customisations", html: STAR });
      star.addEventListener("click", (e) => {
        e.stopPropagation();
        const p = pos(); if (p === undefined) return;
        const r = star.getBoundingClientRect();
        popupMenu(() => customItems(editor, p), { x: r.right + 4, y: r.top });
      });
      const dom = h("div", { class: "ed-spacer", contenteditable: "false" }, h("span", { class: "sp-sizes" }, ...btns, gear, custom), h("span", { class: "sp-steps" }, minus, val, plus), star,
        ...["left", "right"].map((side) => h("span", { class: `sp-grip ${side}`, title: `Drag to move this spacer; hold ${COPY_KEY} while dropping to leave a copy` })));
      makeBlockDraggable(editor, dom, pos, () => SPACER_SIZES[1].icon);
      for (const b of [...btns, gear, star, minus, plus]) b.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation(); });
      const apply = (n: PMNode) => {
        node = n;
        const v = Number(n.attrs.size) || 0;
        dom.style.height = `max(26px, ${v}em)`;
        dom.dataset.size = String(v);
        btns.forEach((b, i) => b.classList.toggle("on", Math.abs(SPACER_SIZES[i].v - v) < 1e-6));
        gear.classList.toggle("on", !SPACER_SIZES.some((s) => Math.abs(s.v - v) < 1e-6));
        val.textContent = `${v} line${v === 1 ? "" : "s"}`;
        if (flash || btns.some((b) => b.matches(":focus"))) { val.classList.remove("flash"); void val.offsetWidth; val.classList.add("flash"); }
        flash = false;
      };
      apply(node);
      return {
        dom,
        update: (n: PMNode) => { if (n.type.name !== "spacer") return false; apply(n); return true; },
        stopEvent: (e: Event) => dom.contains(e.target as globalThis.Node) && (e.target as HTMLElement).closest("button, input") !== null,
        ignoreMutation: () => true,
      };
    };
  },
});

/** One step more or less space: none, slight, line, paragraph, scene break, then a line at a time. */
export function stepSpace(v: number, dir: 1 | -1): number {
  const steps = [0, ...SPACES.slice(1).map((s) => s.v)];
  const top = steps[steps.length - 1];
  if (dir > 0) return steps.find((s) => s > v + 1e-6) ?? Math.min(12, Math.floor(v - top + 1e-6) + top + 1);
  if (v > top + 1e-6) return Math.max(top, Math.ceil(v - top - 1e-6) + top - 1);
  return [...steps].reverse().find((s) => s < v - 1e-6) ?? 0;
}

function tbDepth($p: ResolvedPos): number {
  for (let d = $p.depth; d > 0; d--) if ($p.node(d).type.name === TB) return d;
  return 0;
}

export function inTextBlock(editor: Editor): boolean {
  return tbDepth(editor.state.selection.$from) > 0;
}

function setBlockAttrs(editor: Editor, pos: number, patch: Record<string, unknown>) {
  const n = editor.state.doc.nodeAt(pos);
  if (!n || n.type.name !== TB) return;
  editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...n.attrs, ...patch }));
}

/**
 * Ctrl+T. Inside a block: take the block away; its text goes back to plain body paragraphs. Otherwise: the caret's
 * paragraph, or every paragraph the selection touches, becomes one block; a selection
 * inside one paragraph is first split off into a paragraph of its own, in body style.
 * With `each`, every selected paragraph becomes a block of its own.
 */
export function toggleTextBlock(editor: Editor, each = false) {
  if (fieldHere(editor)) { toast("This block is one of the book\u2019s details. Delete it to take it off the page."); return; }
  const { state } = editor;
  const { $from, $to, from, to, empty } = state.selection;
  const d = tbDepth($from);
  if (d && !each) {
    // Toggling off returns the text to plain body paragraphs (inline marks stay).
    const pos = $from.before(d), node = $from.node(d);
    const para = state.schema.nodes.paragraph;
    const plain: PMNode[] = [];
    node.forEach((child) => plain.push(para.create({ role: null, align: null, indent: 0, indentRight: 0, textStyle: null }, child.content)));
    editor.view.dispatch(state.tr.replaceWith(pos, pos + node.nodeSize, plain));
    editor.commands.focus();
    return;
  }
  if ($from.depth < 1 || d) return;
  const tr = state.tr;
  let a = from, b = to;
  const p = $from.parent;
  if (!empty && $from.depth === 1 && $from.sameParent($to) && p.type.name === "paragraph" && (from > $from.start() || to < $from.end())) {
    if (to < $to.end()) tr.split(to);
    if (from > $from.start()) { tr.split(from); a = from + 2; b = to + 2; }
    const $a = tr.doc.resolve(a);
    tr.setNodeMarkup($a.before(1), undefined, { role: null, align: null, indent: 0, indentRight: 0, textStyle: null });
  }
  const $a = tr.doc.resolve(a), $b = tr.doc.resolve(b);
  const range = $a.blockRange($b, (n) => n.type.name === "doc");
  if (!range) return;
  for (let i = range.startIndex; i < range.endIndex; i++) {
    if (!HOLDS.includes(tr.doc.child(i).type.name)) { toast("A text block can hold paragraphs and subheadings, not lists, tables, breaks or other blocks."); return; }
  }
  const type = state.schema.nodes[TB];
  if (each) {
    const starts: number[] = [];
    let pos = 0;
    for (let i = 0; i < range.endIndex; i++) { if (i >= range.startIndex) starts.push(pos); pos += tr.doc.child(i).nodeSize; }
    for (const s of starts.reverse()) {
      const n = tr.doc.nodeAt(s)!;
      tr.wrap(new NodeRange(tr.doc.resolve(s + 1), tr.doc.resolve(s + n.nodeSize - 1), 0), [{ type }]);
    }
  } else tr.wrap(range, [{ type }]);
  editor.view.dispatch(tr.scrollIntoView());
  editor.commands.focus();
}

/** A detail of the book on its title page is one paragraph: Enter breaks its line. */
export const FieldKeys = Extension.create({
  name: "fieldKeys",
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      Enter: () => (fieldHere(this.editor) ? this.editor.commands.setHardBreak() : false),
      Backspace: () => atFieldEdge(this.editor, "start"),
      Delete: () => atFieldEdge(this.editor, "end"),
    };
  },
});

/** The caret is in one of the book's details (title, author...) on a title page: its block's depth, or 0. */
export function fieldHere(editor: Editor): number {
  const { $from } = editor.state.selection, d = tbDepth($from);
  return d && $from.node(d).attrs.field ? d : 0;
}
/** At the edge of such a block, Backspace and Delete don't run it into its neighbour; in an empty one they take it away. */
function atFieldEdge(editor: Editor, edge: "start" | "end"): boolean {
  const { state } = editor, { $from, empty } = state.selection, d = fieldHere(editor);
  if (!empty) return false;
  if (d) {
    const n = $from.node(d), at = $from.before(d);
    if (!n.textContent && state.doc.childCount > 1) { editor.view.dispatch(state.tr.delete(at, at + n.nodeSize)); return true; }
    return edge === "start" ? $from.pos === at + 2 : $from.pos === at + n.nodeSize - 2;
  }
  if ($from.depth !== 1 || !$from.parent.isTextblock) return false;
  const near = edge === "start" ? ($from.parentOffset === 0 ? state.doc.resolve($from.before(1)).nodeBefore : null) : $from.parentOffset === $from.parent.content.size ? state.doc.resolve($from.after(1)).nodeAfter : null;
  if (!near?.attrs.field) return false;
  if (!$from.parent.content.size) editor.view.dispatch(state.tr.delete($from.before(1), $from.after(1)));
  return true;
}

/** The empty line the caret is in: an empty paragraph (with any next to it), or a blank line inside a paragraph. */
function emptyLine(editor: Editor): { parent: PMNode; at: number; before: PMNode[]; after: PMNode[]; lines: number } | null {
  const { $from, empty } = editor.state.selection;
  const depth = $from.depth - 1, p = $from.parent;
  if (!empty || p.type.name !== "paragraph" || (depth > 0 && !(depth === 1 && $from.node(1).type.name === TB))) return null;
  const parent = $from.node(depth), kids: PMNode[] = [];
  parent.forEach((c) => kids.push(c));
  const blank = (n?: PMNode) => n?.type.name === "paragraph" && n.content.size === 0;
  let a = $from.index(depth), b = a + 1;
  const at = depth ? $from.before(depth) : 0;
  if (blank(p)) {
    while (blank(kids[a - 1])) a--;
    while (blank(kids[b])) b++;
    return { parent, at, before: kids.slice(0, a), after: kids.slice(b), lines: b - a };
  }
  // Shift+Enter twice: the line between two line breaks.
  const isBreak = (n: PMNode | null | undefined) => n?.type.name === "hardBreak";
  if (!isBreak($from.nodeBefore) || !isBreak($from.nodeAfter)) return null;
  const bits: PMNode[] = [];
  p.forEach((c) => bits.push(c));
  let i = $from.index(), j = i; // the breaks run from i to j, the caret between two of them
  while (isBreak(bits[i - 1])) i--;
  while (isBreak(bits[j])) j++;
  const part = (from: number, to: number) => (from < to ? [p.type.create(p.attrs, bits.slice(from, to))] : []);
  return { parent, at, before: [...kids.slice(0, a), ...part(0, i)], after: [...part(j, bits.length), ...kids.slice(b)], lines: j - i - 1 };
}

/** A block's settings for what is split off its end: what belongs to a beginning stays with the first part. */
export function restAttrs(a: Record<string, any>): Record<string, unknown> {
  const own = a.own?.callout ? { ...a.own, callout: { ...blockStyles(a.own).callout, title: "none" } } : a.own;
  return { ...a, own, spaceAbove: 0, firstIndent: null, dropCap: a.dropCap === true ? null : a.dropCap, smallCaps: a.smallCaps ? null : a.smallCaps };
}

/**
 * The [ ] button and Ctrl+T, for whatever the caret is in. An empty line becomes a spacer as high as it was
 * (inside a block, the block divides around it); text selected inside a block becomes a block of its
 * own; anything else becomes a text block, or stops being one.
 */
export function blockHere(editor: Editor) {
  if (fieldHere(editor)) { toggleTextBlock(editor); return; }
  // A slice becomes a gap, and so does a break, a line or an ornament.
  const brk = breakAt(editor);
  if (brk) { if (brk.node?.type.name !== "spacer") converter(editor, brk.node, brk.at, menuHooks).space(firstGap()); return; }
  // A quotation or verse is plain paragraphs again, like a text block.
  const set = blockAt(editor);
  if (set && (set.node.type.name === "blockquote" || set.node.type.name === "verse")) { editor.view.dispatch(swapBlock(editor, set, plainParts(editor, set.node))); editor.view.focus(); return; }
  const { state } = editor, sel = state.selection;
  const N = state.schema.nodes;
  const put = (at: number, to: number, nodes: PMNode[], select: number) => {
    const tr = state.tr.replaceWith(at, to, nodes);
    let pos = at;
    for (let i = 0; i < select; i++) pos += nodes[i].nodeSize;
    const n = nodes[select];
    tr.setSelection(n.type.name === "spacer" ? NodeSelection.create(tr.doc, pos) : TextSelection.create(tr.doc, pos + 2, pos + n.nodeSize - 2));
    editor.view.dispatch(tr.scrollIntoView());
    editor.view.focus();
  };
  const gap = emptyLine(editor);
  // An empty chapter is not a space between anything: there the button starts a text block.
  if (gap && (gap.before.length || gap.after.length)) {
    const spacer = N.spacer.create({ size: Math.min(12, gap.lines) });
    if (gap.parent.type.name !== TB) {
      const nodes = [...gap.before, spacer, ...gap.after];
      put(0, state.doc.content.size, nodes, gap.before.length);
      return;
    }
    const a = gap.parent.attrs;
    const nodes = [
      ...(gap.before.length ? [N[TB].create(gap.after.length ? { ...a, spaceBelow: 0 } : a, gap.before)] : []), spacer,
      ...(gap.after.length ? [N[TB].create(gap.before.length ? restAttrs(a) : a, gap.after)] : []),
    ];
    put(gap.at, gap.at + gap.parent.nodeSize, nodes, gap.before.length ? 1 : 0);
    return;
  }
  const { $from, $to } = sel, d = tbDepth($from);
  if (d && !sel.empty && $to.depth >= d && $to.before(d) === $from.before(d)) {
    const block = $from.node(d), at = $from.before(d), single = $from.sameParent($to);
    const all = $from.pos <= at + 2 && $to.pos >= at + block.nodeSize - 2;
    if (!all) {
      const kids: PMNode[] = [];
      block.forEach((c) => kids.push(c));
      const a = $from.index(d), b = $to.index(d), p = $from.parent;
      const cut = (from: number, to: number) => (single && to > from ? [p.copy(p.content.cut(from, to))] : []);
      const before = [...kids.slice(0, a), ...cut(0, $from.parentOffset)], after = [...cut($to.parentOffset, p.content.size), ...kids.slice(b + 1)];
      const mine = (single ? cut($from.parentOffset, $to.parentOffset) : kids.slice(a, b + 1)).map((n) => (n.type.name === "paragraph" ? n.type.create(null, n.content) : n));
      const nodes = [...(before.length ? [block.type.create(after.length ? { ...block.attrs, spaceBelow: 0 } : block.attrs, before)] : []), block.type.create(null, mine), ...(after.length ? [block.type.create(before.length ? restAttrs(block.attrs) : block.attrs, after)] : [])];
      put(at, at + block.nodeSize, nodes, before.length ? 1 : 0);
      return;
    }
  }
  toggleTextBlock(editor);
}

// ------------------------------------------------------------------ the toolbar's second row

/** A tool of the second row (block-bar.ts). Lit, or always with `menu`, a click opens its choices. */
export interface RowTool { id: string; title: string; icon: string; on: boolean; run: () => void; more?: () => Item[]; menu?: boolean;
  /** A click does its default and opens the other choices. */ opens?: boolean;
  /** What it opens is not a menu, but stands below it in the same way. */ below?: boolean;
  /** A switch: a click puts it on or off, and only its triangle opens the choices. */ split?: boolean;
  /** What the window beside its icon shows. */ window?: string;
  /** A type of block: brackets only when selected or under the pointer. */ type?: boolean;
  /** Not possible here. */ off?: boolean }

interface Found { node: PMNode; pos: number }
/** The text block, quotation, verse or subheading the caret is in. */
function blockAt(editor: Editor): Found | null {
  const { $from, $to } = editor.state.selection;
  if ($from.depth < 1 || $to.depth < 1 || $from.before(1) !== $to.before(1)) return null;
  const node = $from.node(1);
  return [TB, "blockquote", "verse", "heading"].includes(node.type.name) && !node.attrs.field ? { node, pos: $from.before(1) } : null;
}
/** The active slice, or the gap, break, line or ornament that is selected. */
function breakAt(editor: Editor): { node: PMNode | null; at: () => number } | null {
  const sel = editor.state.selection;
  if (sel instanceof SliceSelection) return { node: null, at: () => placeSlice(editor, sel.head) };
  if (sel instanceof NodeSelection && ["divider", "sceneBreak", "spacer", "pageBreak"].includes(sel.node.type.name)) return { node: sel.node, at: () => sel.from };
  return null;
}
/** What a block holds, as paragraphs (lists and the like in a quotation stay what they are). */
function plainParts(editor: Editor, n: PMNode): PMNode[] {
  const para = editor.state.schema.nodes.paragraph, out: PMNode[] = [];
  if (n.type.name === "heading") return [para.create(null, n.content)];
  n.forEach((c) => out.push(c.type.name === "verseLine" || c.type.name === "heading" ? para.create(null, c.content) : c));
  return out;
}
/** Put blocks in a block's place, with the caret at the same spot of the text. */
function swapBlock(editor: Editor, b: Found, nodes: PMNode[]) {
  const { doc, selection, tr } = editor.state;
  const before = doc.textBetween(b.pos, selection.from, "\n", "\n").length;
  tr.replaceWith(b.pos, b.pos + b.node.nodeSize, nodes);
  const end = b.pos + nodes.reduce((s, n) => s + n.nodeSize, 0);
  let at = b.pos + 1;
  while (at < end && tr.doc.textBetween(b.pos, at, "\n", "\n").length < before) at++;
  return tr.setSelection(Selection.near(tr.doc.resolve(at), 1)).scrollIntoView();
}
/** Turn the block at the caret into another kind; the words and their formatting stay. */
function convertBlock(editor: Editor, to: BlockType | "quote" | "verse" | 2 | 3 | 4, pick?: (type: Item) => void) {
  const b = blockAt(editor);
  if (!b) return;
  const N = editor.state.schema.nodes, parts = plainParts(editor, b.node);
  const holds = to === "quote" || parts.every((p) => p.type.name === "paragraph");
  if (!holds) { toast("This quotation holds a list or another block, which that type of block can\u2019t hold."); return; }
  if (typeof to === "number") editor.view.dispatch(swapBlock(editor, b, b.node.type.name === "heading" ? [N.heading.create({ ...b.node.attrs, level: to }, b.node.content)] : parts.map((p) => N.heading.create({ level: to }, p.content))));
  else if (to === "quote") editor.view.dispatch(swapBlock(editor, b, [N.blockquote.create(null, parts.map((p) => (p.type.name === "paragraph" ? N.paragraph.create({ ...p.attrs, align: null, indent: 0, indentRight: 0 }, p.content) : p)))]));
  else if (to === "verse") editor.view.dispatch(swapBlock(editor, b, [N.verse.create(null, parts.map((p) => N.verseLine.create(null, p.content)))]));
  else {
    if (b.node.type.name !== TB) editor.view.dispatch(swapBlock(editor, b, [N[TB].create(null, parts)]));
    const type = typeItems(editor, refSelection(editor))[BLOCK_TYPES.findIndex((t) => t.id === to)];
    if (pick) pick(type); else type.run?.();
  }
}

/** How the subheadings and a scene header of this book look, for their names in the menu; sizes are kept within what a menu row holds. */
function headingLooks(editor: Editor): string[] {
  const page = editor.view.dom, probe = page.cloneNode(false) as HTMLElement;
  probe.removeAttribute("contenteditable"); probe.setAttribute("aria-hidden", "true");
  probe.innerHTML = `<h2>H</h2><h3>H</h3><h4>H</h4><div class="tblock tb-look-scene" data-kind="scene"><div class="tb-body"><p>H</p></div></div>`;
  page.after(probe);
  const px = parseFloat(getComputedStyle(page).fontSize) || 18;
  const css = [...probe.querySelectorAll("h2, h3, h4, p")].map((e) => {
    const c = getComputedStyle(e);
    return `font-family: ${c.fontFamily.replace(/"/g, "'")}; font-size: ${Math.min(20, Math.max(12.5, (parseFloat(c.fontSize) / px) * 14.5)).toFixed(1)}px; font-weight: ${c.fontWeight}; font-style: ${c.fontStyle}; font-variant-caps: ${c.fontVariantCaps}; text-transform: ${c.textTransform}; letter-spacing: ${c.letterSpacing === "normal" ? "normal" : `${(parseFloat(c.letterSpacing) / parseFloat(c.fontSize)).toFixed(3)}em`}`;
  });
  probe.remove();
  return css;
}

/** "Scene" in a menu: small capitals between two lines. */
const sceneCss = (look: string) => `${look}; display: inline-block; font-variant-caps: all-small-caps; text-transform: none; letter-spacing: 0.08em; line-height: 1.15; padding: 0 6px 2px; border-block: 1px solid currentColor`;
/** The subheading or scene header the caret is in. */
export function headingHere(editor: Editor): Found | null {
  const { $from } = editor.state.selection;
  for (let d = $from.depth; d > 0; d--) { const n = $from.node(d); if (n.type.name === "heading" || (n.type.name === TB && n.attrs.look === "scene")) return { node: n, pos: $from.before(d) }; }
  return null;
}
/** The lit H switched off: the subheading or scene header is body text again. */
export function headingOff(editor: Editor) {
  if (headingHere(editor)?.node.type.name === TB) leaveScene(editor); else editor.chain().focus().setParagraph().run();
}
/** The menu under the triangle of the H: the kinds of heading within a chapter, as they look in this book. */
export function headingMenu(editor: Editor): Item[] {
  const here = headingHere(editor), scene = here?.node.type.name === TB, css = headingLooks(editor), whole = !here || editor.state.doc.resolve(here.pos).depth === 0;
  const level = (lv: 2 | 3 | 4) => () => { if (whole && blockAt(editor)) convertBlock(editor, lv); else editor.chain().focus().setHeading({ level: lv }).run(); };
  return [
    ...([2, 3, 4] as const).map((lv, i): Item => ({ label: `Subheading ${lv - 1}`, css: css[i], lead: levelIcon(lv - 1), checked: !!here && !scene && here.node.attrs.level === lv, run: level(lv) })),
    { label: "Scene", css: sceneCss(css[3]), lead: LEAD.sceneHeader, checked: scene, run: () => { if (!scene) { if (whole && blockAt(editor)) convertBlock(editor, "scene"); else sceneItem(editor).run!(); } } },
    ...(here ? [
      SEP,
      { label: "Custom", lead: STAR, tip: "This heading\u2019s own style", sub: () => { const now = headingHere(editor); return now ? [...customItems(editor, now.pos, true), SEP, ...customFoot(editor, now.pos)] : []; } },
    ] : []),
  ];
}

/** The types of block, each in its brackets: the text block, which is the default, then the others. */
function blockTools(editor: Editor, b: Found): (RowTool | "|")[] {
  const a = b.node.attrs, name = b.node.type.name;
  const cur = name === TB ? blockTypeOf(a) : name === "blockquote" ? "quote" : name;
  const index = (id: BlockType) => BLOCK_TYPES.findIndex((t) => t.id === id);
  /** The looks or alignments within a type. */
  const within = (id: BlockType) => () => typeItems(editor, refSelection(editor))[index(id)].sub?.() ?? [];
  const type = (id: BlockType, title: string, core: string, sub = false): RowTool => ({ id, title, icon: boxed(core, id === "note" ? 0.7 : undefined), on: cur === id, run: () => convertBlock(editor, id), more: sub ? within(id) : undefined });
  const inHeading = name === "heading" || cur === "scene";
  const extra = (label: string, id: BlockType | "verse", lead: string, tip?: string): Item => ({ label, lead, tip, checked: cur === id, run: () => convertBlock(editor, id),
    sub: id === "callout" ? () => typeItems(editor, () => undefined)[index(id)].sub!().map((x, i) => (x.sep ? x : { ...x, checked: cur === id ? x.checked : undefined, keepOpen: false, run: () => convertBlock(editor, id, (t) => t.sub!()[i].run?.()) })) : undefined });
  return [
    { ...type("body", "Text block", CORE.text), icon: FIRST },
    "|",
    { id: "heading", title: inHeading ? "Heading: on. Click for body text; the triangle opens the types." : "Heading: makes this a subheading; the triangle opens the types", icon: boxed(CORE.heading), on: inHeading, split: true, run: () => (inHeading ? headingOff(editor) : convertBlock(editor, 2)), more: () => headingMenu(editor) },
    type("aligned", "Alignment block", CORE.align, true),
    { id: "quote", title: "Quote block", icon: boxed(CORE.quote), on: cur === "quote", run: () => convertBlock(editor, "quote") },
    type("inset", "Inset block", CORE.inset),
    type("chat", "Conversation", CORE.chat, true),
    type("note", "Handwritten note", CORE.note, true),
    { id: "custom", title: "Custom: callout, verse, and this block\u2019s own style", on: cur === "callout" || cur === "verse", menu: true, run: () => {},
      icon: boxed(`<g class="bk-star" fill="currentColor" stroke="none"><svg x="6" y="2" width="14" height="14" viewBox="0 0 16 16">${asterisk().replace(/^<svg[^>]*>|<\/svg>$/g, "")}</svg></g>`),
      more: () => {
        const now = blockAt(editor);
        return [
          extra("Callout", "callout", LEAD.callout, BLOCK_TYPES[1].tip), extra("Verse", "verse", LEAD.verse, "Each paragraph becomes a line"), SEP,
          ...(now ? [...customItems(editor, now.pos, true), SEP, ...customFoot(editor, now.pos)] : []),
        ];
      } },
  ];
}

/** A gap switched off: an empty line of the text, or the one that stands beside it already. */
function gapToLine(editor: Editor, pos: number, size: number) {
  const { state } = editor, $p = state.doc.resolve(pos), after = state.doc.resolve(pos + size).nodeAfter, blank = (n: PMNode | null) => n?.type.name === "paragraph" && !n.content.size;
  const tr = blank($p.nodeBefore) || blank(after) ? state.tr.delete(pos, pos + size) : state.tr.replaceWith(pos, pos + size, state.schema.nodes.paragraph.create());
  tr.setSelection(TextSelection.create(tr.doc, blank($p.nodeBefore) ? pos - 1 : pos + 1));
  editor.view.dispatch(tr.scrollIntoView());
  editor.view.focus();
}

/** The exact height of a gap, in a field under its icon in the row; the gap follows as it changes. */
function heightField(editor: Editor, size: number, write: (v: number) => void) {
  // After the click has given the page its focus back and the row is drawn again.
  setTimeout(() => {
    document.querySelector(".tb-custom-size")?.remove();
    const r = document.getElementById("bk-gap-custom")?.getBoundingClientRect();
    if (!r) return;
    const field = numberField({ key: "gap-height", label: "Height of the gap, in lines", icon: GAP_CUSTOM, value: size, unit: "lines", step: 0.05, min: 0.05, max: 40, write });
    const box = h("div", { class: "tb-custom-size bk-height", role: "dialog", "aria-label": "Height of the gap", style: `left:${r.left - 4}px;top:${r.bottom + 4}px` }, field);
    const close = () => { box.remove(); document.removeEventListener("mousedown", outside, true); };
    const outside = (e: MouseEvent) => { if (!box.contains(e.target as HTMLElement)) close(); };
    box.addEventListener("keydown", (e) => { if (e.key !== "Enter" && e.key !== "Escape") return; e.preventDefault(); e.stopPropagation(); const el = field.querySelector("input")!; if (e.key === "Enter") el.dispatchEvent(new Event("change")); close(); editor.view.focus(); });
    document.addEventListener("mousedown", outside, true);
    document.body.append(box);
    field.querySelector("input")!.focus(); field.querySelector("input")!.select();
  });
}

/** A gap, break, line, ornament or scene header as an icon, with its own size, look and width. */
function breakIcon(n: PMNode): string {
  const a = n.attrs, kind = kindOf(n);
  if (kind === "spacer") return SPACER_SIZES.find((s) => Math.abs(s.v - Number(a.size)) < 1e-6)?.icon ?? GAP_CUSTOM;
  return kind === "divider" ? ((a.width ?? "full") === "full" && LINE_LOOKS.find(([l]) => l === a.look)?.[2]) || lineIcon(a.width, a.look) : kind === "ornament" ? ornamentIcon(a.ornament ?? "") : kind === "page" ? LEAD.pageBreak : kind === "header" ? LEAD.sceneHeader : LEAD.scene;
}

/**
 * All that a slice, gap, break, line or ornament can become, in groups: first the gap, a switch, and
 * its sizes. Then, alone at the far right, the scalpel with a window that shows what it holds, which each choice also loads (scalpel.ts). While that is on the row shows what it carries, and with the
 * caret in the text a choice only loads it.
 */
function breakTools(editor: Editor, here: { node: PMNode | null; at: () => number } | null): (RowTool | "|")[] {
  const carried = scalpelOn() ? scalpelLoad() : null, target = here?.node ?? null, n = carried ? editor.schema.nodeFromJSON(carried) : scalpelOn() ? null : target;
  const c = converter(editor, target, here?.at ?? (() => 0), menuHooks), a = n?.attrs ?? {}, kind = kindOf(n), size = Number(a.size);
  const put = (json: Json) => { if (here) c.replace(json); if (!here || json.type === TB) loadScalpel(json); };
  const space = (v: number) => (here ? c.space(v) : loadScalpel({ type: "spacer", attrs: { size: v } }));
  const line = (look: string, width: string) => put({ type: "divider", attrs: { look, width } }), ornament = (id: string) => put({ type: "sceneBreak", attrs: { plain: false, ornament: id || null } });
  const standard = SPACER_SIZES.some((s) => Math.abs(s.v - size) < 1e-6), look = LINE_LOOKS.find(([l]) => kind === "divider" && l === a.look) ?? LINE_LOOKS[0], orn = ORNAMENTS.find(([id]) => kind === "ornament" && id === (a.ornament ?? "")) ?? ORNAMENTS[0];
  const loaded = scalpelLoad(), held = scalpelOn() || !target ? loaded && editor.schema.nodeFromJSON(loaded) : target; // what the scalpel would apply
  return [
    { id: "spacer", title: target && kindOf(target) === "spacer" ? "Gap: on. Click to make it an empty line of the text again." : "Gap: turns this into a gap", icon: ICONS.spacer.replace('<path d="M5.5', '<path class="bk-br" d="M5.5'), on: kind === "spacer",
      run: () => (here && kindOf(target) === "spacer" ? gapToLine(editor, here.at(), target!.nodeSize) : space(firstGap())) },
    "|",
    ...SPACER_SIZES.map((s, i): RowTool => ({ id: `gap${i + 1}`, title: `${s.label} (${s.v} line${s.v === 1 ? "" : "s"})`, icon: s.icon, on: kind === "spacer" && Math.abs(size - s.v) < 1e-6, run: () => space(s.v) })),
    { id: "gap-custom", title: kind === "spacer" && !standard ? `Gap of ${size} lines: click to change its height` : "Gap of an exact height\u2026", icon: GAP_CUSTOM, on: kind === "spacer" && !standard, below: true, run: () => {
      if (here && kindOf(target) !== "spacer") c.space(firstGap());
      const now = editor.state.selection, first = now instanceof NodeSelection && now.node.type.name === "spacer" ? Number(now.node.attrs.size) : kind === "spacer" ? size : firstGap();
      heightField(editor, first, (v) => {
        const sel = editor.state.selection;
        if (sel instanceof NodeSelection && sel.node.type.name === "spacer") { const tr = editor.state.tr.setNodeMarkup(sel.from, undefined, { ...sel.node.attrs, size: v }); editor.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, sel.from))); }
        else loadScalpel({ type: "spacer", attrs: { size: v } });
      });
    } },
    "|",
    { id: "scene-break", title: "Scene break (blank space)", icon: LEAD.scene, on: kind === "plain", run: () => put({ type: "sceneBreak", attrs: { plain: true } }) },
    { id: "page-break", title: "Page break", icon: LEAD.pageBreak, on: kind === "page", run: () => put({ type: "pageBreak" }) },
    ...(menuHooks.canSplit() ? [{ id: "chapter-break", title: "Chapter break: starts a new chapter here", icon: LEAD.chapter, on: false, off: !here, run: c.chapter }] : []),
    "|",
    { id: "ornament", title: kind === "ornament" ? `Ornament (${orn[1]})` : "Ornament", icon: ornamentIcon(orn[0]), on: kind === "ornament", opens: true, run: () => ornament(ORNAMENTS[0][0]),
      more: () => ORNAMENTS.map(([id, label]) => ({ label, lead: ornamentIcon(id), checked: kind === "ornament" && orn[0] === id, run: () => ornament(id) })) },
    { id: "line", title: `Line across the page${kind === "divider" ? ` (${look[1].replace("Horizontal", "Solid").toLowerCase()})` : ""}`, icon: look[2], on: kind === "divider", opens: true, run: () => line("line", "full"),
      more: () => LINE_LOOKS.map(([lk, label, icon]): Item => ({ label: label.replace("Horizontal line", "Solid line"), lead: icon, checked: kind === "divider" && look[0] === lk, run: () => line(lk, a.width ?? "full"), sub: () =>
        LINE_WIDTHS.map(([w, wl]) => ({ label: wl, lead: lineIcon(w, lk), checked: kind === "divider" && look[0] === lk && (a.width ?? "full") === w, run: () => line(lk, w) })) })) },
    "|",
    { id: "scene-header", title: "Scene: a place, a time or a few words that open a new scene", icon: LEAD.sceneHeader, on: kind === "header", run: () => put(sceneJson()) },
    { id: "element", title: "Block: text, callout, subheading, quote, table, picture\u2026", icon: LEAD.element, on: false, off: !here, menu: true, run: () => {}, more: () => (here ? elementItems(editor, here.at, target?.nodeSize ?? 0, menuHooks) : []) },
    { id: "scalpel", icon: ICON_SCALPEL, window: held ? breakIcon(held) : "", on: scalpelOn(), run: () => setScalpel(editor, !scalpelOn()), title: scalpelOn() ? "Scalpel: each click between two paragraphs or blocks applies the lit choice. Click here or press Escape to stop." : "Scalpel: apply the last choice again and again, with a click between any two paragraphs or blocks" },
  ];
}
/** What the second row holds for the selection; nothing in plain text. */
export function rowTools(editor: Editor): (RowTool | "|")[] {
  const brk = breakAt(editor);
  if (brk || scalpelOn()) return breakTools(editor, brk);
  const b = blockAt(editor);
  return b ? blockTools(editor, b).map((t) => (t === "|" ? t : { ...t, type: true })) : [];
}

/** A getter for the text block being formatted (its position), and its attributes. */
type BlockRef = () => number | undefined;

function refAt(pos: number): BlockRef { return () => pos; }

/** The block around the selection, made first when the selection isn't in one yet. */
function refSelection(editor: Editor): BlockRef {
  return () => {
    let $p = editor.state.selection.$from;
    let d = tbDepth($p);
    if (!d) { toggleTextBlock(editor); $p = editor.state.selection.$from; d = tbDepth($p); }
    return d ? $p.before(d) : undefined;
  };
}

function groups(editor: Editor, ref: BlockRef) {
  const attrs = (): Record<string, any> => { const p = ref(); return (p !== undefined ? editor.state.doc.nodeAt(p)?.attrs : undefined) ?? {}; };
  const set = (patch: Record<string, unknown>) => { const p = ref(); if (p !== undefined) setBlockAttrs(editor, p, patch); };
  const toggle = (k: string) => ({ checked: attrs()[k] === true, run: () => set({ [k]: attrs()[k] === true ? false : true }), keepOpen: true });
  const begins = (): Item[] => [
    { label: "Indent first line", lead: LEAD.firstIndent, ...toggle("firstIndent") },
    { label: "Drop cap", lead: LEAD.dropCap, ...toggle("dropCap") },
    { label: "Small caps", lead: LEAD.smallCaps, note: SC_NAME[String(attrs().smallCaps)] ?? "", sub: () => ([[false, "None"], ["words", "First words"], ["clause", "First clause"], ["line", "First line"]] as [unknown, string][])
      .map(([v, label]) => ({ label, lead: LEAD.smallCaps, checked: (attrs().smallCaps === true ? "line" : attrs().smallCaps ?? false) === v, run: () => set({ smallCaps: v }), keepOpen: true })) },
  ];
  /** Left, centred or right, each ragged or justified (justified sets the last line's side). */
  const align = (): Item[] => {
    const cur = attrs().align as string | null;
    const just = !!cur && cur.startsWith("justify");
    const side = !cur ? null : cur === "justify" ? "left" : cur.startsWith("justify-") ? cur.slice(8) : cur;
    const val = (sd: string, j: boolean) => (j ? (sd === "left" ? "justify" : `justify-${sd}`) : sd);
    return [
      { label: "As preceding text", lead: alignIcon("left"), checked: !cur, run: () => set({ align: null }), keepOpen: true },
      SEP,
      ...(["left", "center", "right"] as const).map((v) => ({ label: v === "left" ? "Left" : v === "center" ? "Centred" : "Right", lead: alignIcon(val(v, just) as never), checked: side === v, run: () => set({ align: val(v, just) }), keepOpen: true })),
      SEP,
      { label: "Edge", segs: [
        { label: "Ragged", icon: alignIcon((side ?? "left") as never), on: !just, run: () => set({ align: side ?? "left" }) },
        { label: "Justified", icon: alignIcon(val(side ?? "left", true) as never), on: just, run: () => set({ align: val(side ?? "left", true) }) },
      ] },
    ];
  };
  const indent = (): Item[] => [
    { label: "Left indent", lead: indentIcon("left"), checked: attrs().indent === 1, run: () => set({ indent: attrs().indent === 1 ? 0 : 1 }), keepOpen: true },
    { label: "Left deep inset", lead: indentIcon("left", true), checked: attrs().indent >= 2, run: () => set({ indent: attrs().indent >= 2 ? 0 : 2 }), keepOpen: true },
    { label: "Right indent", lead: indentIcon("right"), checked: attrs().indentRight === 1, run: () => set({ indentRight: attrs().indentRight === 1 ? 0 : 1 }), keepOpen: true },
    { label: "Right deep inset", lead: indentIcon("right", true), checked: attrs().indentRight >= 2, run: () => set({ indentRight: attrs().indentRight >= 2 ? 0 : 2 }), keepOpen: true },
  ];
  const side = (k: "spaceAbove" | "spaceBelow") => (k === "spaceAbove" ? "above" : "below") as "above" | "below";
  const now = (k: "spaceAbove" | "spaceBelow") => { const p = ref(); return p === undefined ? 0 : spaceBeside(editor, p, side(k)); };
  const put = (k: "spaceAbove" | "spaceBelow", v: number) => { const p = ref(); if (p !== undefined) setSpaceBeside(editor, p, side(k), v); };
  /** None or one of the spacer sizes, each with its icon; Custom takes any height. */
  const space = (k: "spaceAbove" | "spaceBelow"): Item[] => [
    { label: "None", lead: SIZE_NONE, checked: now(k) === 0, run: () => put(k, 0), keepOpen: true },
    ...SPACER_SIZES.map((sp) => ({ label: sp.label, lead: sp.icon, checked: Math.abs(now(k) - sp.v) < 1e-6, run: () => put(k, sp.v), keepOpen: true })),
    SEP,
    { label: "Custom\u2026", lead: GAP_CUSTOM, checked: !!now(k) && !SPACER_SIZES.some((sp) => Math.abs(sp.v - now(k)) < 1e-6), note: !now(k) || SPACER_SIZES.some((sp) => Math.abs(sp.v - now(k)) < 1e-6) ? "" : `${now(k)} lines`, run: () => { const p = ref(); if (p !== undefined) customSpace(editor, p, k); } },
  ];
  /** A click on Space above or below: none becomes a slight space, and any space becomes none. */
  const cycle = (k: "spaceAbove" | "spaceBelow") => put(k, now(k) ? 0 : SPACER_SIZES[0].v);
  const spaceNote = (k: "spaceAbove" | "spaceBelow") => { const v = now(k); return v === 0 ? "None" : SPACER_SIZES.find((sp) => Math.abs(sp.v - v) < 1e-6)?.label ?? `${v} lines`; };
  return { attrs, set, begins, align, indent, space, cycle, spaceNote };
}

/** Character formatting, for the selection toolbar's Text menu. */
export function textItems(editor: Editor): Item[] {
  const L = (css: string, t: string) => `<span class="lead-txt" style="${css}">${t}</span>`;
  const mark = (label: string, name: string, cmd: () => void, css?: string, lead?: string): Item => ({ label, css, lead, checked: editor.isActive(name), run: () => { cmd(); }, keepOpen: true });
  const font = (f: "serif" | "sans" | "mono") => { const c = editor.chain().focus().unsetMark("fontSans").unsetMark("fontMono"); if (f === "sans") c.setMark("fontSans"); if (f === "mono") c.setMark("fontMono"); c.run(); };
  return [
    mark("Bold", "bold", () => editor.chain().focus().toggleBold().run(), "font-weight:700", L("font:700 13px Georgia,serif", "B")),
    mark("Italic", "italic", () => editor.chain().focus().toggleItalic().run(), "font-style:italic", L("font:italic 14px Georgia,serif", "I")),
    mark("Underline", "underline", () => editor.chain().focus().toggleUnderline().run(), "text-decoration:underline", L("font:13px Georgia,serif;text-decoration:underline;text-decoration-color:#4c9bff", "U")),
    mark("Strikethrough", "strike", () => editor.chain().focus().toggleStrike().run(), "text-decoration:line-through", L("font:13px Georgia,serif;text-decoration:line-through;text-decoration-color:#4c9bff", "S")),
    mark("Small caps", "smallCaps", () => editor.chain().focus().toggleMark("smallCaps").run(), "font-variant:small-caps", LEAD.smallCaps),
    mark("Superscript", "superscript", () => editor.chain().focus().toggleSuperscript().run(), undefined, L("font:12px Georgia,serif", `x<sup style="color:#4c9bff;font-size:8px">2</sup>`)),
    mark("Subscript", "subscript", () => editor.chain().focus().toggleSubscript().run(), undefined, L("font:12px Georgia,serif", `x<sub style="color:#4c9bff;font-size:8px">2</sub>`)),
    { ...mark("Redacted", "redact", () => editor.chain().focus().toggleMark("redact").run(), undefined, `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><rect x="1.5" y="5" width="13" height="6" fill="#4c9bff"/></svg>`), tip: "A black bar in the book. The words stay in your project but are never in the exported PDF or ebook." },
    SEP,
    { label: "Serif (the book's typeface)", lead: L("font:14px Georgia,serif", "Ag"), checked: !editor.isActive("fontSans") && !editor.isActive("fontMono"), run: () => font("serif"), keepOpen: true },
    { label: "Sans serif", lead: L("font:13px 'Source Sans 3','Segoe UI',sans-serif", "Ag"), css: "font-family:'Source Sans 3','Segoe UI',sans-serif", checked: editor.isActive("fontSans"), run: () => font("sans"), keepOpen: true },
    { label: "Monospaced", lead: L("font:12px 'IBM Plex Mono',Consolas,monospace", "Ag"), css: "font-family:'IBM Plex Mono',Consolas,monospace", checked: editor.isActive("fontMono"), run: () => font("mono"), keepOpen: true },
  ];
}

/** The text block types; picking one keeps the block's other settings. A callout gets a spacer above and below. */
/** The block types for the toolbar's [*] button: they make the selection a block of that type. */
/** Insert > Text block: a new, empty block of each type after the caret's block. */
function insertAfter(editor: Editor, json: Record<string, unknown>) {
  const at = placeAfter(editor);
  editor.chain().focus().insertContentAt(at, json).setTextSelection(at + 2).run();
}
/** Where a new block goes: after the caret's block, or at the active slice. */
function placeAfter(editor: Editor): number {
  const { $from, to } = editor.state.selection;
  return $from.depth >= 1 ? $from.after(1) : editor.state.selection instanceof SliceSelection || editor.state.selection instanceof NodeSelection ? to : editor.state.doc.content.size;
}
export function insertBlockItems(editor: Editor): Item[] {
  /** A new text block after the caret's, then what was chosen for it. */
  const make = (then?: (types: Item[]) => void) => {
    const { $from } = editor.state.selection;
    const at = placeAfter(editor);
    editor.chain().focus().insertContentAt(at, { type: "paragraph" }).setTextSelection(at + 1).run();
    toggleTextBlock(editor);
    then?.(typeItems(editor, refSelection(editor)));
  };
  const shown = typeItems(editor, () => undefined);
  return BLOCK_TYPES.map((t, i): Item => ({ label: t.name, tip: t.tip, lead: t.icon, run: () => make(t.id === "body" ? undefined : (types) => types[i].run?.()),
    sub: shown[i].sub && (() => shown[i].sub!().map((x, j) => (x.sep ? x : { ...x, checked: undefined, keepOpen: false, run: () => make((types) => types[i].sub!()[j].run?.()) }))),
  })).concat([SEP,
    { label: "Block quotation", lead: LEAD.quote, run: () => insertAfter(editor, { type: "blockquote", content: [{ type: "paragraph" }] }) },
    { label: "Verse", lead: LEAD.verse, run: () => insertAfter(editor, { type: "verse", content: [{ type: "verseLine" }] }) }]);
}
const ALIGNMENTS: [string, string][] = [["left", "Left"], ["center", "Centred"], ["right", "Right"], ["justify", "Justified"]];
function typeItems(editor: Editor, ref: BlockRef): Item[] {
  // Read the current block without making one: only choosing a type does that.
  const $f = editor.state.selection.$from, d0 = tbDepth($f);
  const p0 = d0 ? $f.before(d0) : undefined;
  const attrs = () => (p0 === undefined ? {} : editor.state.doc.nodeAt(p0)?.attrs ?? {}) as Record<string, any>;
  const cur = p0 === undefined ? "body" : blockTypeOf(attrs());
  /** Make the block this type (with these settings besides), and give a set-apart one its space. */
  const make = (id: BlockType, more: Record<string, unknown> = {}) => {
    const p = ref();
    const n = p === undefined ? null : editor.state.doc.nodeAt(p);
    if (p === undefined || !n || n.type.name !== TB) return;
    setBlockAttrs(editor, p, { ...(blockTypeOf(n.attrs) === id ? n.attrs : typeAttrs(n.attrs, id)), ...more });
    if (id === "scene") {
      // Its lines are plain ones: the style draws them, also where they were a subheading.
      const tr = editor.state.tr;
      n.forEach((c, o) => { if (c.type.name === "heading" || c.attrs.role || c.attrs.textStyle) tr.setNodeMarkup(p + 1 + o, editor.state.schema.nodes.paragraph, {}); });
      if (tr.docChanged) editor.view.dispatch(tr);
    }
    if (SET_APART.includes(id)) {
      if (!spaceBeside(editor, p, "below")) setSpaceBeside(editor, p, "below", 1);
      if (!spaceBeside(editor, p, "above")) setSpaceBeside(editor, p, "above", 1);
    }
    const at = ref();
    if (at !== undefined) fitTitle(editor, at);
  };
  /** What there is to choose within a type. */
  const within = (id: BlockType): (() => Item[]) | undefined => {
    if (id === "aligned") return () => ALIGNMENTS.map(([v, label]) => ({ label, lead: alignIcon(v as never), checked: cur === "aligned" && attrs().align === v, run: () => make("aligned", { align: v }) }));
    if (id === "scene") {
      const now = () => blockStyles({ ...currentTemplate()?.blocks, ...(cur === "scene" ? attrs().own : null) }).scene;
      return () => SETTINGS.scene[0].values.map(([v, label]) => ({ label, checked: now().look === v, keepOpen: true, run: () => make("scene", { own: { scene: { ...now(), look: v } } }) }));
    }
    if (id !== "callout" && id !== "note" && id !== "chat") return undefined;
    const now = () => {
      const a = attrs(), own = textKind(a) === id ? a.own : null;
      return blockStyles({ ...currentTemplate()?.blocks, ...own });
    };
    return () => lookChoices(id, now, (own) => make(id, { own }));
  };
  const types = BLOCK_TYPES.map((t): Item => ({ label: t.name, tip: t.tip, lead: t.icon, checked: inTextBlockAt(editor, p0) && cur === t.id, sub: within(t.id), run: () => make(t.id) }));
  /** Quotations and verse are kinds of their own: the block's paragraphs become one. */
  const become = (make: (kids: PMNode[]) => PMNode) => () => {
    const p = ref();
    const n = p === undefined ? null : editor.state.doc.nodeAt(p);
    if (p === undefined || !n || n.type.name !== TB) return;
    const kids: PMNode[] = [];
    n.forEach((c) => kids.push(c));
    editor.view.dispatch(editor.state.tr.replaceWith(p, p + n.nodeSize, make(kids)));
    editor.commands.setTextSelection(p + 2);
  };
  const N = editor.state.schema.nodes;
  return [...types, SEP,
    { label: "Block quotation", lead: LEAD.quote, run: become((kids) => N.blockquote.create(null, kids.map((c) => N.paragraph.create({ ...c.attrs, align: null, indent: 0, indentRight: 0 }, c.content)))) },
    { label: "Verse", tip: "Each paragraph becomes a line", lead: LEAD.verse, run: become((kids) => N.verse.create(null, kids.map((c) => N.verseLine.create(null, c.content)))) },
    { label: "Custom style", lead: GEAR, sub: () => {
      const p = ref();
      const n = p === undefined ? null : editor.state.doc.nodeAt(p);
      if (p !== undefined && n) editor.view.dispatch(editor.state.tr.setSelection(TextSelection.between(editor.state.doc.resolve(p + 1), editor.state.doc.resolve(p + n.nodeSize - 1))));
      return bodyStyleItems();
    } },
  ];
}
/** Who sent the message the caret is in, in a text conversation. */
function messageItems(editor: Editor): Item[] {
  const { $from } = editor.state.selection;
  const d = tbDepth($from);
  if (!d || $from.node(d).attrs.look !== "chat" || $from.parent.type.name !== "paragraph") return [];
  const set = (attrs: Record<string, unknown>) => () => { editor.chain().focus().updateAttributes("paragraph", attrs).run(); };
  const a = $from.parent.attrs, out = a.align === "right";
  return [
    { label: "Message received", note: "on the left", lead: LEAD.chatIn, checked: !out, run: set({ align: null }) },
    { label: "Message sent", note: "on the right \u00B7 Tab", lead: LEAD.chatOut, checked: out, run: set({ align: "right" }) },
    { label: "Name or time", note: "small, above a message", lead: LEAD.chatName, checked: a.role === "attribution", run: set({ role: a.role === "attribution" ? null : "attribution" }) },
    SEP,
  ];
}
/** Its own extension, so that these keys come before the general ones for indents and new paragraphs. */
export const ChatKeys = Extension.create({
  name: "chatKeys",
  priority: 300,
  addKeyboardShortcuts() {
    return {
      Tab: () => chatKey(this.editor, "Tab"),
      "Shift-Tab": () => chatKey(this.editor, "Tab"),
      Enter: () => chatKey(this.editor, "Enter"),
    };
  },
});
/** In a conversation Tab changes who sent the message, and Enter goes on to the other person's. */
function chatKey(editor: Editor, key: "Tab" | "Enter"): boolean {
  const { $from, empty } = editor.state.selection;
  const d = tbDepth($from);
  if (!d || $from.node(d).attrs.look !== "chat" || $from.parent.type.name !== "paragraph") return false;
  const a = $from.parent.attrs, out = a.align === "right";
  if (key === "Tab") return editor.chain().updateAttributes("paragraph", { align: out ? null : "right" }).run();
  if (!empty || !$from.parent.content.size || $from.parentOffset !== $from.parent.content.size) return false;
  const name = a.role === "attribution";
  return editor.chain().splitBlock({ keepMarks: false }).updateAttributes("paragraph", { role: null, align: out === name ? "right" : null }).run();
}
function inTextBlockAt(editor: Editor, pos: number | undefined) {
  return pos !== undefined && editor.state.doc.nodeAt(pos)?.type.name === TB;
}

/** The block's settings, for the asterisk and the right-click menu. */
function blockItems(editor: Editor, pos: number): Item[] {
  const g = groups(editor, refAt(pos));
  const a = g.attrs();
  return [
    ...(a.field ? [] : [{ label: "Unblock", lead: ICON_TEXT_BLOCK, note: "Ctrl+T", tip: "Turns it back into plain paragraphs", run: () => { editor.commands.setTextSelection(pos + 2); toggleTextBlock(editor); } },
    { label: "Block type", lead: ICON_BLOCK_TYPE, note: BLOCK_TYPES.find((t) => t.id === blockTypeOf(a))!.name, sub: () => typeItems(editor, refAt(pos)) }]),
    { label: DRAFT, css: DRAFT_CSS, lead: LEAD.hide, checked: !!a.hidden, tip: "Kept here, but left out of the printed book and the ebook", run: () => g.set({ hidden: !a.hidden }) },
    SEP,
    ...formatItems(g, a, a.look !== "scene"),
  ];
}

/** Paragraph begins, alignment, indent, and the space above and below. */
function formatItems(g: ReturnType<typeof groups>, a: Record<string, any>, blockOnly = true): Item[] {
  return [
    ...(blockOnly ? [
      { label: "Paragraph begins", lead: LEAD.begins, sub: g.begins },
      { label: "Alignment", lead: alignIcon((a.align ?? "left") as never), note: a.align ? ALIGN_NAME[a.align] : "as preceding", sub: g.align },
      { label: "Indent", lead: indentIcon(a.indentRight && !a.indent ? "right" : "left", (a.indent || a.indentRight) >= 2), sub: g.indent },
    ] : []),
    { label: "Space above", lead: LEAD.above, note: g.spaceNote("spaceAbove"), run: () => g.cycle("spaceAbove"), sub: () => g.space("spaceAbove") },
    { label: "Space below", lead: LEAD.below, note: g.spaceNote("spaceBelow"), run: () => g.cycle("spaceBelow"), sub: () => g.space("spaceBelow") },
  ];
}

/** Above or below the block (or paragraph) at the caret: all that a slice there can become. */
function sliceItems(editor: Editor, hooks: EditorMenuHooks): Item[] {
  const { $from } = editor.state.selection;
  if ($from.depth < 1) return [];
  const top = $from.before(1), end = $from.after(1);
  return (["above", "below"] as const).map((side): Item => {
    const hover = () => showSplit(editor, side);
    return {
      label: side === "above" ? "Insert above" : "Insert below", lead: side === "above" ? LEAD.sliceAbove : LEAD.sliceBelow, hover,
      sub: () => sliceChoices(editor, side === "above" ? top : end, hooks, "Insert").map((x) => (x.sep ? x : { ...x, hover })),
    };
  });
}

/** A small box for a space of any size, in lines (0 to 10, in steps of 0.05). */
function customSpace(editor: Editor, pos: number, k: "spaceAbove" | "spaceBelow") {
  document.querySelector(".tb-space-pop")?.remove();
  const dom = editor.view.nodeDOM(pos) as HTMLElement | null;
  const r = dom?.getBoundingClientRect();
  const cur = spaceBeside(editor, pos, k === "spaceAbove" ? "above" : "below");
  const input = h("input", { type: "number", min: "0", max: "10", step: "0.05", value: String(cur || 1), "aria-label": "Space in lines" }) as HTMLInputElement;
  const pop = h("div", { class: "tb-space-pop", role: "dialog", "aria-label": k === "spaceAbove" ? "Space above" : "Space below" },
    h("span", {}, k === "spaceAbove" ? "Space above" : "Space below"), input, h("span", { class: "muted" }, "lines"));
  const close = () => { pop.remove(); document.removeEventListener("mousedown", outside, true); };
  const outside = (e: MouseEvent) => { if (!pop.contains(e.target as globalThis.Node)) close(); };
  const apply = () => {
    const v = Math.max(0, Math.min(10, Math.round(Number(input.value) * 100) / 100));
    if (Number.isFinite(v)) setSpaceBeside(editor, pos, k === "spaceAbove" ? "above" : "below", v);
    close();
    editor.commands.focus();
  };
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); apply(); } if (e.key === "Escape") close(); });
  pop.style.left = `${Math.max(8, (r?.right ?? 300) + 30)}px`;
  pop.style.top = `${Math.max(8, (k === "spaceAbove" ? r?.top : r?.bottom) ?? 200)}px`;
  document.body.append(pop);
  document.addEventListener("mousedown", outside, true);
  input.focus(); input.select();
}

// ------------------------------------------------------------------ right-click menu

export interface EditorMenuHooks {
  splitSection: (atBlock?: number) => void;
  /** Whether this section can be divided: not a title page, which holds the book's details. */
  canSplit: () => boolean;
  insertPicture?: () => void;
  replacePicture?: (pos: number) => void;
}

let menuHooks: EditorMenuHooks = { splitSection: () => {}, canSplit: () => false };

/**
 * A light line where a choice in the menu would divide the text: across the page above or below
 * the caret's block, or, inside a paragraph, along the foot of the text that stays, up at the
 * caret, and on over the text that moves.
 */
function showSplit(editor: Editor, where: "above" | "below" | "caret") {
  clearSplit();
  const { $from } = editor.state.selection;
  const box = editor.view.dom.getBoundingClientRect();
  const line = (l: number, t: number, w: number, tall = 0) => document.body.append(h("div", { class: `split-line${tall ? " up" : ""}`, "aria-hidden": "true", style: `left:${l}px;top:${t}px;width:${w}px;height:${tall}px` }));
  if (where === "caret" && $from.parent.isTextblock && $from.parentOffset > 0 && $from.parentOffset < $from.parent.content.size) {
    const c = editor.view.coordsAtPos($from.pos);
    line(box.left, c.bottom, c.left - box.left);
    line(c.left, c.top, 0, c.bottom - c.top);
    line(c.left, c.top, box.right - c.left);
    return;
  }
  const side = where !== "caret" ? where : $from.parentOffset === 0 && $from.parent.content.size ? "above" : "below";
  const dom = $from.depth >= 1 ? editor.view.nodeDOM($from.before(1)) : null;
  if (!(dom instanceof HTMLElement)) return;
  const r = dom.getBoundingClientRect(), near = (side === "above" ? dom.previousElementSibling : dom.nextElementSibling)?.getBoundingClientRect();
  line(box.left, side === "above" ? (near ? (near.bottom + r.top) / 2 : r.top - 3) : near ? (r.bottom + near.top) / 2 : r.bottom + 3, box.width);
}
function clearSplit() { document.querySelectorAll(".split-line").forEach((x) => x.remove()); }

/** The word at a position in the text, if there is one. */
function wordAt(editor: Editor, pos: number): string {
  const $p = editor.state.doc.resolve(pos);
  if (!$p.parent.isTextblock) return "";
  const text = $p.parent.textBetween(0, $p.parent.content.size, "\n", "\n"), re = /[\p{L}\p{M}'\u2019]+/gu;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) if (m.index <= $p.parentOffset && m.index + m[0].length >= $p.parentOffset) return m[0].replace(/^['\u2019]+|['\u2019]+$/g, "");
  return "";
}

export const HYPHEN_ICON = `<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" aria-hidden="true"><path d="M2 4.5h7M6 11.5h8" opacity="0.6"/><path d="M11 4.5h3M2 11.5h1.5" stroke="${ACTION}"/></svg>`;
/** Whether a word may break at the end of a line in print, for the whole book. */
export function hyphenItem(word: string): Item | null {
  const st = S.book?.settings;
  const key = word.toLowerCase();
  if (!st || word.length < 7 || st.hyphenate === false) return null;
  const never = !!st.noHyphen?.includes(key);
  return { label: `Hyphenate \u201C${word}\u201D`, lead: HYPHEN_ICON, checked: !never, tip: "Whether this word may break at the end of a line in the printed book, wherever it appears", run: () => {
    const rest = (st.noHyphen ?? []).filter((w) => w !== key);
    const now = never ? rest : [...rest, key].sort();
    st.noHyphen = now.length ? now : undefined;
    changed();
  } };
}

/** An empty line: turned into a space of an exact height. */
function emptyLineItems(editor: Editor): Item[] {
  const { $from } = editor.state.selection;
  if ($from.depth !== 1 || $from.parent.type.name !== "paragraph" || $from.parent.content.size) return [];
  const pos = $from.before(1);
  const put = (size: number) => editor.view.dispatch(editor.state.tr.replaceWith(pos, pos + 2, editor.state.schema.nodes.spacer.create({ size })));
  return [{ label: "Space here", note: "one empty line", lead: ICONS.spacer, tip: "Set how much space this empty line leaves in the printed book", sub: () => [
    ...SPACER_SIZES.map((sp) => ({ label: sp.label, note: `${sp.v} line${sp.v === 1 ? "" : "s"}`, lead: sp.icon, run: () => put(sp.v) })),
    SEP,
    { label: "Custom\u2026", lead: GAP_CUSTOM, run: () => { put(1); (editor.view.nodeDOM(pos) as HTMLElement | null)?.querySelector<HTMLElement>(".sp-size.gear")?.click(); } },
  ] }, SEP];
}

export function initEditorMenus(editor: Editor, hooks: EditorMenuHooks) {
  menuHooks = hooks;
  setSceneMenu(() => sceneItem(editor), () => leaveScene(editor));
  editor.view.dom.addEventListener("contextmenu", async (e) => {
    e.preventDefault();
    // A right-click outside the selection moves the caret there first.
    // Several blocks selected (Shift+click): merge spacers or text blocks, or un-block them all.
    const multi = multiItems(editor);
    const at0 = editor.view.posAtCoords({ left: e.clientX, top: e.clientY });
    const sel = editor.state.selection;
    if (multi.length && at0 && at0.pos >= sel.from - 1 && at0.pos <= sel.to + 1) {
      popupMenu(() => [...multiItems(editor), SEP, ...contextItems(editor, hooks).filter((it) => !it.sep && ["Cut", "Copy", "Paste"].includes(it.label))], { x: e.clientX, y: e.clientY });
      return;
    }
    // On a picture: its own menu.
    const fig = (e.target as HTMLElement).closest?.("figure.fig");
    if (fig) {
      const p = editor.view.posAtDOM(fig, 0);
      if (editor.state.doc.nodeAt(p)?.type.name === "figure") {
        editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, p)));
        figureMenu(editor, p, { x: e.clientX, y: e.clientY }, hooks.replacePicture, () => customEntry(editor, p));
        return;
      }
    }
    // On a divider or a break: select it and offer what it can become.
    const brk = (e.target as HTMLElement).closest?.(".ed-divider, .scene-break, .ed-spacer, .page-break");
    if (brk) {
      const p = editor.view.posAtDOM(brk, 0);
      const n = editor.state.doc.nodeAt(p);
      if (n && ["divider", "sceneBreak", "spacer", "pageBreak"].includes(n.type.name)) {
        editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, p)));
        popupMenu(() => breakItems(editor, p, hooks), { x: e.clientX, y: e.clientY });
        return;
      }
    }
    const at = editor.view.posAtCoords({ left: e.clientX, top: e.clientY });
    const { from, to } = editor.state.selection;
    if (at && (at.pos < from || at.pos > to)) editor.commands.setTextSelection(at.pos);
    const word = at ? wordAt(editor, at.pos) : "";
    const target = e.target as HTMLElement;
    const fixes = [...await spellingItems(editor, target), ...grammarItems(editor, target)];
    popupMenu(() => [...fixes, ...contextItems(editor, hooks, word)], { x: e.clientX, y: e.clientY }, clearSplit, clearSplit);
  });
  initBubble(editor);
}

/**
 * The asterisk's menu for the block or object at `pos`: its look first, then what else can be set
 * on it, then the style as a whole, to copy or to give to all of its kind. As a part of the
 * right-click menu it leaves out what that menu has itself.
 */
export function customItems(editor: Editor, pos: number, part = false): Item[] {
  const n = editor.state.doc.nodeAt(pos);
  if (!n) return [];
  const set = (attrs: Record<string, unknown>) => { const now = editor.state.doc.nodeAt(pos); if (now) editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...now.attrs, ...attrs })); };
  const a = n.attrs;
  const more = part && (n.type.name === TB || n.type.name === "figure") ? [] : ((): Item[] => {
    switch (n.type.name) {
      case TB: return blockItems(editor, pos);
      case "figure": return figureStyleItems(editor, pos);
      case "spacer": return [
        ...SPACER_SIZES.map((sp) => ({ label: sp.label, lead: sp.icon, checked: Math.abs(Number(a.size) - sp.v) < 1e-6, keepOpen: true, run: () => set({ size: sp.v }) })), SEP,
        { ...EBOOK_SPACE, checked: !!a.ebook, keepOpen: true, run: () => set({ ebook: !a.ebook }) }, SEP,
        { label: "Convert to", lead: LEAD.divider, sub: () => breakItems(editor, pos, menuHooks).filter((x) => x.sep || /^Convert|^Block$/.test(x.label)) },
      ];
      case "divider": return [
        { label: "Line", lead: LEAD.divider, note: LINE_LOOKS.find(([l]) => l === a.look)?.[1].replace("Horizontal line", "Solid").replace(/ line$/, ""), sub: () => LINE_LOOKS.map(([l, label, icon]) => ({ label: label.replace("Horizontal line", "Solid line"), lead: icon, checked: a.look === l, keepOpen: true, run: () => set({ look: l }) })) },
        { label: "Width", lead: lineIcon(a.width ?? "full", a.look), note: LINE_WIDTHS.find(([w]) => w === (a.width ?? "full"))![1], sub: () => LINE_WIDTHS.map(([w, label]) => ({ label, lead: lineIcon(w, a.look), checked: (a.width ?? "full") === w, keepOpen: true, run: () => set({ width: w }) })) },
      ];
      case "sceneBreak": return [{ label: "Ornament", lead: ORNAMENT_LEAD, note: ORNAMENTS.find(([id]) => id === (a.ornament ?? ""))?.[1], sub: () => ORNAMENTS.map(([id, label]) => ({ label, lead: ornamentIcon(id), checked: (a.ornament ?? "") === id, keepOpen: true, run: () => set({ ornament: id || null }) })) }];
      case "heading": return [{ label: "Alignment", lead: alignIcon((a.align ?? "center") as never), note: ALIGNMENTS.find(([v]) => v === a.align)?.[1] ?? "", sub: () => ALIGNMENTS.slice(0, 3).map(([v, label]) => ({ label, lead: alignIcon(v as never), checked: a.align === v, keepOpen: true, run: () => set({ align: a.align === v ? null : v }) })) }];
      default: return [];
    }
  })();
  const head = customHead(editor, pos), rest = [...more, ...(more.length ? [SEP] : [])];
  // What sort of line it is comes before how it is drawn.
  const first = n.type.name === "divider" ? 2 : head.length;
  const all = [...head.slice(0, first), ...rest, ...head.slice(first)];
  return part ? all.slice(0, all.at(-1)?.sep ? -1 : undefined) : [...all, ...customFoot(editor, pos)];
}
/** The same in the right-click menu: the look as one entry, then the style as a whole. */
function customEntry(editor: Editor, pos = objectAround(editor)): Item[] {
  return pos === null || !kindAt(editor, pos) ? [] : [{ label: "Block style", lead: STAR, sub: () => customItems(editor, pos, true) }, SEP, ...customFoot(editor, pos), SEP];
}

function contextItems(editor: Editor, hooks: EditorMenuHooks, word = ""): Item[] {
  const { $from, $to, empty } = editor.state.selection;
  const d = tbDepth($from);
  const items: Item[] = [...emptyLineItems(editor)];
  const hyph = word ? hyphenItem(word) : null;
  if (d) {
    const own = blockItems(editor, $from.before(d));
    const [style, ...whole] = customEntry(editor);
    const cut = own.findIndex((x) => x.sep), draft = own[cut - 1];
    items.push(...messageItems(editor), ...own.slice(0, cut - 1), ...(style ? [style, draft, ...whole] : [draft, SEP]), ...own.slice(cut + 1));
  } else {
    items.push({ label: "Set as block", note: "Ctrl+T", lead: ICON_TEXT_BLOCK, checked: false, run: () => toggleTextBlock(editor) });
    if ($from.index(0) !== $to.index(0)) items.push({ label: "Set each paragraph as block", lead: LEAD.each, run: () => toggleTextBlock(editor, true) });
    if ($from.depth === 1 && HOLDS.includes($from.parent.type.name) && $from.parent.content.size) items.push({ label: DRAFT, css: DRAFT_CSS, lead: LEAD.hide, checked: false, tip: "Kept here, but left out of the printed book and the ebook", run: () => {
      toggleTextBlock(editor);
      const sel = editor.state.selection.$from, at = tbDepth(sel);
      if (at) setBlockAttrs(editor, sel.before(at), { hidden: true });
    } });
    items.push(...customEntry(editor));
    if ($from.depth >= 1) {
      const top = $from.before(1);
      const g = groups(editor, () => top);
      items.push(...(items.at(-1)?.sep ? [] : [SEP]), ...formatItems(g, {}, false));
    }
  }
  items.push(
    SEP,
    ...sliceItems(editor, hooks),
    SEP,
    { label: "Cut", lead: LEAD.cut, note: "Ctrl+X", disabled: empty, run: () => document.execCommand("cut") },
    { label: "Copy", lead: LEAD.copy, note: "Ctrl+C", disabled: empty, run: () => document.execCommand("copy") },
    { label: "Paste", lead: LEAD.paste, note: "Ctrl+V", run: () => { editor.commands.focus(); document.execCommand("paste"); } },
    ...(hyph ? [SEP, hyph] : []),
    ...(hooks.canSplit() ? [SEP, { label: "Split chapter here", note: "Ctrl+Enter", lead: LEAD.split, hover: () => showSplit(editor, "caret"), run: () => hooks.splitSection() }] : []),
  );
  return items;
}

/** The top-level blocks the selection touches, with their positions. */
function selectedTop(editor: Editor): { node: PMNode; pos: number }[] {
  const { from, to } = editor.state.selection;
  const out: { node: PMNode; pos: number }[] = [];
  editor.state.doc.forEach((node, pos) => { if (pos + node.nodeSize > from && pos < to) out.push({ node, pos }); });
  return out;
}

function multiItems(editor: Editor): Item[] {
  const top = selectedTop(editor);
  if (top.length < 2) return [];
  const spacers = top.filter((t) => t.node.type.name === "spacer");
  const blocks = top.filter((t) => t.node.type.name === TB);
  const items: Item[] = [];
  if (spacers.length >= 2) {
    const total = Math.round(spacers.reduce((s, t) => s + (Number(t.node.attrs.size) || 0), 0) * 100) / 100;
    items.push({ label: `Merge ${spacers.length} spacers into one`, note: `${total} lines`, lead: ICONS.spacer, run: () => {
      let tr = editor.state.tr;
      for (const t of [...spacers].reverse()) tr = tr.delete(tr.mapping.map(t.pos), tr.mapping.map(t.pos + t.node.nodeSize));
      tr = tr.insert(tr.mapping.map(spacers[0].pos, -1), editor.state.schema.nodes.spacer.create({ size: total }));
      editor.view.dispatch(tr);
    } });
  }
  if (blocks.length >= 2) {
    const first = blocks[0], last = blocks[blocks.length - 1];
    items.push({ label: `Merge ${blocks.length} text blocks into one`, lead: ICON_TEXT_BLOCK, run: () => {
      // Everything from the first block to the last becomes one block, with the first one's settings.
      const kids: PMNode[] = [];
      editor.state.doc.nodesBetween(first.pos, last.pos + last.node.nodeSize, (n, pos) => {
        if (pos < first.pos) return false;
        if (n.type.name === TB) { n.forEach((c) => kids.push(c)); return false; }
        if (n.type.name === "paragraph" || n.type.name === "heading") kids.push(n);
        return false;
      });
      const merged = editor.state.schema.nodes[TB].create(first.node.attrs, kids);
      editor.view.dispatch(editor.state.tr.replaceWith(first.pos, last.pos + last.node.nodeSize, merged));
    } });
    items.push({ label: `Unblock all ${blocks.length}`, lead: ICON_TEXT_BLOCK, run: () => {
      const para = editor.state.schema.nodes.paragraph;
      let tr = editor.state.tr;
      for (const t of [...blocks].reverse()) {
        const plain: PMNode[] = [];
        t.node.forEach((c) => plain.push(para.create({ role: null, align: null, indent: 0, indentRight: 0, textStyle: null }, c.content)));
        tr = tr.replaceWith(t.pos, t.pos + t.node.nodeSize, plain);
      }
      editor.view.dispatch(tr);
    } });
  }
  return items;
}

type Json = Record<string, unknown>;
/** Put blocks where others stand, or between two: a break is then selected, and the caret goes into anything with text. */
function putBlocks(editor: Editor, from: number, to: number, json: Json | Json[], into = 0) {
  const { schema, tr } = editor.state, nodes = [json].flat().map((j) => schema.nodeFromJSON(j));
  tr.replaceWith(from, to, nodes);
  const at = nodes.slice(0, into).reduce((p, n) => p + n.nodeSize, from);
  tr.setSelection(nodes[into].isAtom ? NodeSelection.create(tr.doc, at) : Selection.near(tr.doc.resolve(at + 1), 1));
  editor.view.dispatch(tr.scrollIntoView());
  editor.view.focus();
}

// ------------------------------------------------------------------ scene headers

const sceneJson = (lines: string[] = [""], own?: Partial<BlockStyles>): Json => ({ type: TB, attrs: { look: "scene", firstIndent: false, ...(own ? { own } : {}) }, content: lines.map((text) => ({ type: "paragraph", ...(text ? { content: [{ type: "text", text }] } : {}) })) });
const SCENE_WORDS = ["Before", "After", "Earlier", "Later", "The next day", "Ten years later"];
/** What a new scene header starts with. */
function sceneItems(put: (json: Json) => void): Item[] {
  const words = (text: string): Item => ({ label: text, lead: LEAD.sceneHeader, run: () => put(sceneJson([text])) });
  return [
    { label: "Place, time or words", tip: "London \u00B7 1987 \u00B7 London, 1987", lead: LEAD.sceneHeader, run: () => put(sceneJson()) },
    { label: "Place over time", tip: "Two lines, such as London over 1987", lead: ico(`<path d="M4.5 5h7" stroke-width="1.7"/><path d="M5.5 8.5h5" stroke="${ACTION}"/><path d="M2.5 12.5h11" opacity="0.6"/>`), run: () => put(sceneJson(["", ""])) },
    { label: "Number", tip: "Counted within the chapter; words can be added to it", lead: LEAD.inum, run: () => put(sceneJson([""], { scene: { ...blockStyles(currentTemplate()?.blocks).scene, figures: "arabic" } })) },
    SEP, ...SCENE_WORDS.map(words),
  ];
}
const inScene = (editor: Editor): number => { const { $from } = editor.state.selection, d = tbDepth($from); return d && $from.node(d).attrs.look === "scene" ? d : 0; };
/** Scene header among the subheadings: the caret's paragraph becomes one, or is plain text again. */
function sceneItem(editor: Editor): Item {
  return { label: "Scene", css: sceneCss(headingLooks(editor)[3]), lead: LEAD.sceneHeader, tip: BLOCK_TYPES.find((t) => t.id === "scene")!.tip, checked: !!inScene(editor), run: () => {
    if (inScene(editor)) { leaveScene(editor); return; }
    if (fieldHere(editor)) { toast("This block is one of the book\u2019s details."); return; }
    const { $from } = editor.state.selection, d = tbDepth($from);
    // Out of a longer block, only the caret's own paragraph.
    if (d && $from.node(d).childCount > 1 && $from.parent.content.size) { editor.commands.setTextSelection({ from: $from.start(), to: $from.end() }); blockHere(editor); }
    typeItems(editor, refSelection(editor)).find((x) => x.label === "Scene")!.run!();
  } };
}
/** A scene header is plain text again, before it becomes something else. */
export function leaveScene(editor: Editor) { if (inScene(editor)) toggleTextBlock(editor); }

/** The number each scene header shows, and what to write in an empty one: drawn on the page, not part of the text. */
function sceneMarks(doc: PMNode): DecorationSet {
  const all: Decoration[] = [];
  let no = 0;
  doc.forEach((n, pos) => {
    if (n.type.name !== TB || n.attrs.look !== "scene") return;
    const { figures } = blockStyles({ ...currentTemplate()?.blocks, ...n.attrs.own }).scene;
    if (figures !== "none" && !n.attrs.hidden) all.push(Decoration.node(pos, pos + n.nodeSize, { style: `--scene-no: "${FIGURES[figures](++no)}"` }));
    n.forEach((c, o, i) => { if (!c.content.size) all.push(Decoration.node(pos + 1 + o, pos + 1 + o + c.nodeSize, { "data-hint": i ? "Second line" : figures !== "none" ? "Words, if any" : n.childCount > 1 ? "Place" : "Place, time or words" })); });
  });
  return DecorationSet.create(doc, all);
}
export const SceneKeys = Extension.create({
  name: "sceneKeys",
  priority: 1050,
  addKeyboardShortcuts() {
    const ed = this.editor;
    return {
      // From the end of the header Enter goes on to the text of the scene; Shift+Enter adds a line.
      Enter: () => {
        const d = inScene(ed), { $from, empty } = ed.state.selection;
        if (!d || !empty || $from.parentOffset !== $from.parent.content.size || $from.index(d) !== $from.node(d).childCount - 1) return false;
        const at = $from.after(d), next = ed.state.doc.nodeAt(at), tr = ed.state.tr;
        if (!next?.isTextblock) tr.insert(at, ed.state.schema.nodes.paragraph.create());
        ed.view.dispatch(tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView());
        return true;
      },
      "Shift-Enter": () => !!inScene(ed) && ed.commands.splitBlock(),
      // An empty header goes, and leaves the slice it stood on.
      Backspace: () => {
        const d = inScene(ed), { $from } = ed.state.selection;
        if (!d || $from.node(d).textContent || $from.node(d).childCount > 1 || ed.state.doc.childCount < 2) return false;
        const at = $from.before(d);
        ed.view.dispatch(ed.state.tr.delete(at, $from.after(d)));
        activate(ed, at);
        return true;
      },
    };
  },
  addProseMirrorPlugins: () => [new Plugin({
    props: { decorations: (state) => sceneMarks(state.doc) },
    // A change of style can change the numbers.
    view: (view) => {
      const again = () => view.updateState(view.state);
      document.addEventListener("wo-styles", again);
      return { destroy: () => document.removeEventListener("wo-styles", again) };
    },
  })],
});

/** A short rule in a box, as long as the line it stands for. */
const DASH: Record<string, string> = { line: "", dotted: ` stroke-dasharray="0.1 2.2" stroke-width="1.6"`, dashed: ` stroke-dasharray="2.4 1.6"`, dashdot: ` stroke-dasharray="2.6 1.4 0.1 1.4"` };
const lineIcon = (w: "full" | "two-thirds" | "half", look = "line") => { const half = w === "full" ? 6 : w === "two-thirds" ? 4 : 3; return ico(`<path d="M${8 - half} 8h${half * 2}"${DASH[look] ?? ""}/><path d="M2 5v6M14 5v6" opacity="0.35"/>`); };
const LINE_LOOKS: [string, string, string][] = [
  ["line", "Horizontal line", ico(`<path d="M2 8h12"/>`)],
  ["dotted", "Dotted line", ico(`<path d="M2 8h12"${DASH.dotted}/>`)],
  ["dashed", "Dashed line", ico(`<path d="M2 8h12"${DASH.dashed}/>`)],
  ["dashdot", "Dash-dot line", ico(`<path d="M2 8h12"${DASH.dashdot}/>`)],
];

/** What a slice (or break) can be replaced by: a paragraph, subheading, block or picture. */
function elementItems(editor: Editor, at: () => number, size: number, hooks: EditorMenuHooks): Item[] {
  const put = (json: Record<string, unknown>) => { const pos = at(); putBlocks(editor, pos, pos + size, json); };
  /** An empty paragraph in the slice's place, with the caret in it, for tools that insert at the caret. */
  const atCaret = (fn: () => void) => { put({ type: "paragraph" }); fn(); };
  const para = (text?: string, role?: string) => ({ type: "paragraph", ...(role ? { attrs: { role } } : {}), ...(text ? { content: [{ type: "text", text }] } : {}) });
  return [
    // A click inserts a text block in the body style; the arrow offers it already aligned.
    { label: "Text block", tip: BLOCK_TYPES[0].tip, lead: ICON_TEXT_BLOCK, run: () => put({ type: TB, content: [para()] }), sub: () =>
      ALIGNMENTS.map(([a, label]) => ({ label, lead: alignIcon(a as never), run: () => put({ type: TB, attrs: { align: a }, content: [para()] }) })) },
    // A grey, full-width box for information set apart from the text, with space above and below.
    // A callout, a written note or a conversation, with space above and below; the arrow offers its looks.
    ...SET_APART.map((id): Item => {
      const i = BLOCK_TYPES.findIndex((t) => t.id === id), type = BLOCK_TYPES[i];
      const make = () => {
        const attrs = { ...(id === "callout" ? { callout: true } : { look: id }), firstIndent: false };
        const pos = at();
        putBlocks(editor, pos, pos + size, [{ type: "spacer", attrs: { size: 1 } }, { type: TB, attrs, content: [para()] }, { type: "spacer", attrs: { size: 1 } }], 1);
        if (id === "callout") fitTitles(editor);
      };
      const looks = typeItems(editor, () => undefined)[i].sub!;
      return { label: type.name, tip: type.tip, lead: type.icon, run: make, sub: () => looks().map((x, j) => (x.sep ? x : { ...x, checked: undefined, keepOpen: false, run: () => { make(); typeItems(editor, refSelection(editor))[i].sub!()[j].run?.(); } })) };
    }),
    { label: "Subheading", lead: LEAD.heading, run: () => put({ type: "heading", attrs: { level: 2 } }), sub: () => [...[2, 3, 4].map((lv, i): Item => ({ label: `Subheading ${i + 1}`, lead: LEAD.heading, run: () => put({ type: "heading", attrs: { level: lv } }) })), SEP, { label: "Scene", lead: LEAD.sceneHeader, run: () => put(sceneJson()) }] },
    { label: "Quote block", lead: LEAD.quote, run: () => put({ type: "blockquote", content: [para()] }), sub: () => [
      { label: "Quotation", run: () => put({ type: "blockquote", content: [para()] }) },
      { label: "Quotation with attribution", tip: "With a last line for the name", run: () => put({ type: "blockquote", content: [para(), para("\u2014 ", "attribution")] }) },
    ] },
    { label: "Verse block", lead: LEAD.verse, run: () => put({ type: "verse", content: [{ type: "verseLine" }] }) },
    { label: "Internal number", tip: "1, 2, 3\u2026 within the chapter", lead: LEAD.inum, run: () => put({ type: "internalNumber" }) },
    { label: "Table block", lead: LEAD.table, tip: "Pick its size in a grid", run: () => tableGrid(editor, (rows, cols) => atCaret(() => editor.chain().focus().insertTable({ rows, cols, withHeaderRow: false }).run())) },
    SEP,
    { label: "Picture\u2026", lead: LEAD.image, disabled: !hooks.insertPicture, run: () => atCaret(() => hooks.insertPicture?.()) },
  ];
}

/** The most columns and rows a table can sensibly have on this book's text block. */
let tableLimits: () => { cols: number; rows: number } = () => ({ cols: 6, rows: 16 });
export function setTableLimits(fn: () => { cols: number; rows: number }) { tableLimits = fn; }

/**
 * A grid that starts at 1 x 1 and grows outwards as the pointer moves right and down, up to
 * what fits the trim size; a click inserts a table of that size.
 */
function tableGrid(editor: Editor, insert: (rows: number, cols: number) => void) {
  document.querySelector(".table-grid")?.remove();
  const lim = tableLimits();
  const at = (window as unknown as { __lastMenuAt?: { x: number; y: number } }).__lastMenuAt ?? { x: innerWidth / 2 - 100, y: innerHeight / 2 - 100 };
  const box = h("div", { class: "table-grid", role: "dialog", "aria-label": "Table size" });
  const grid = h("div", { class: "tg-cells" });
  const label = h("div", { class: "tg-label" }, "1 \u00D7 1");
  box.append(grid, label);
  let shown = { r: 1, c: 1 }, pick = { r: 1, c: 1 };
  const draw = () => {
    grid.style.gridTemplateColumns = `repeat(${shown.c}, 16px)`;
    grid.replaceChildren(...Array.from({ length: shown.r * shown.c }, (_, i) => {
      const r = Math.floor(i / shown.c) + 1, c = (i % shown.c) + 1;
      const cell = h("span", { class: "tg-cell" + (r <= pick.r && c <= pick.c ? " on" : ""), "data-r": String(r), "data-c": String(c) });
      return cell;
    }));
    label.textContent = `${pick.r} \u00D7 ${pick.c}` + (pick.c >= lim.cols ? `  (widest for this trim)` : "");
  };
  grid.addEventListener("mousemove", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>(".tg-cell");
    if (!t) return;
    pick = { r: Number(t.dataset.r), c: Number(t.dataset.c) };
    // Grow one row and column beyond the pointer, up to the limits.
    shown = { r: Math.min(lim.rows, Math.max(shown.r, pick.r + 1)), c: Math.min(lim.cols, Math.max(shown.c, pick.c + 1)) };
    draw();
  });
  const close = () => { box.remove(); document.removeEventListener("mousedown", outside, true); document.removeEventListener("keydown", key, true); };
  const outside = (e: MouseEvent) => { if (!box.contains(e.target as HTMLElement)) close(); };
  const key = (e: KeyboardEvent) => { if (e.key === "Escape") close(); };
  grid.addEventListener("click", () => { close(); insert(pick.r, pick.c); });
  box.style.left = `${Math.min(at.x, innerWidth - 220)}px`; box.style.top = `${Math.min(at.y, innerHeight - 260)}px`;
  document.body.append(box);
  draw();
  setTimeout(() => { document.addEventListener("mousedown", outside, true); document.addEventListener("keydown", key, true); });
  void editor;
}

/** The first is the one a click makes. */
const ORNAMENTS: [string, string][] = [["asterisks", "Asterisks"], ["three-dots", "Three dots"], ["diamond-rule", "Diamond on a rule"], ["sprig", "Sprig"], ["short-rule", "Short rule"], ["", "The template's ornament"]];
/** Each ornament as it looks on the page; the template's own is three stars in outline. */
const ornamentIcon = (id: string) => {
  const three = (star: string) => [0, 1, 2].map((i) => star.replace("<svg ", `<svg x="${0.5 + i * 5.2}" y="5.7" `)).join("");
  return ico(id === "asterisks" ? `<g stroke="none">${three(asterisk(4.6))}</g>` : id === "three-dots" ? `<path d="M3 8h.01M8 8h.01M13 8h.01" stroke-width="2.2"/>` : id === "diamond-rule" ? `<path d="M1.5 8h3.2M11.3 8h3.2"/><path d="M8 5.2 10.4 8 8 10.8 5.6 8Z" fill="currentColor"/>`
    : id === "sprig" ? `<text x="8" y="12.2" text-anchor="middle" font-size="13" fill="currentColor" stroke="none">\u2767</text>` : id === "short-rule" ? `<path d="M5 8h6"/>` : `<g opacity="0.55" stroke="none">${three(asterisk(4.6))}</g><path d="M2 12.8h12" stroke="${ACTION}"/>`);
};
const ORNAMENT_LEAD = `<span style="font-size:13px;line-height:1">\u2767</span>`;
const LINE_WIDTHS = [["full", "Full width"], ["two-thirds", "Two thirds"], ["half", "Half width"]] as const;
const EBOOK_SPACE = { label: "Also in the ebook", lead: LEAD.ebook, tip: "Off: this space is in the printed book only. Readers choose their own type size, so exact space rarely suits a screen." };

/** A right-click on a slice, asleep or active. */
export function sliceMenu(editor: Editor, pos: number, at: { x: number; y: number }) {
  popupMenu(() => sliceChoices(editor, pos, menuHooks), at);
}
/** All that the place between two blocks can become. Inside a text block, the block is cut in two around it. */
function sliceChoices(editor: Editor, pos: number, hooks: EditorMenuHooks, verb = "Convert to"): Item[] {
  return convertItems(editor, null, () => placeSlice(editor, pos), hooks, verb);
}
/** Where a block goes that takes a slice's place. */
function placeSlice(editor: Editor, pos: number): number {
  const tr = editor.state.tr, at = cutAt(tr, pos);
  if (tr.docChanged) editor.view.dispatch(tr);
  return at;
}

const kindOf = (n: PMNode | null) => (!n ? "slice" : n.type.name === "divider" ? "divider" : n.type.name === "spacer" ? "spacer" : n.type.name === "pageBreak" ? "page" : n.type.name === TB ? "header" : n.attrs.plain ? "plain" : "ornament");

/** The conversions themselves, for the menus and for the toolbar's second row. */
function converter(editor: Editor, n: PMNode | null, at: () => number, hooks: EditorMenuHooks) {
  const a = n?.attrs ?? {}, look: string = a.look ?? "line", size = n?.nodeSize ?? 0;
  const kind = kindOf(n);
  const replace = (json: Json) => { const pos = at(); putBlocks(editor, pos, pos + size, json); };
  const space = (v: number) => replace({ type: "spacer", attrs: { ...(kind === "spacer" ? a : {}), size: v } });
  return {
    kind, look, size, replace, space,
    custom: () => { if (kind !== "spacer") space(firstGap()); (editor.view.nodeDOM(editor.state.selection.from) as HTMLElement | null)?.querySelector<HTMLElement>(".sp-size.gear")?.click(); },
    scene: () => replace({ type: "sceneBreak", attrs: { plain: true } }),
    page: () => replace({ type: "pageBreak" }),
    chapter: () => {
      const pos = at(), index = editor.state.doc.resolve(pos).index(0);
      if (n) editor.view.dispatch(editor.state.tr.delete(pos, pos + size));
      hooks.splitSection(index);
    },
    line: (lk: string, width: string) => replace({ type: "divider", attrs: { look: lk, width } }),
    ornament: (id: string) => replace({ type: "sceneBreak", attrs: { plain: false, ornament: id || null } }),
  };
}

/** What the break `n` (or, without one, a slice) can become: a gap, a break, a line or ornament, a scene header or a block. */
function convertItems(editor: Editor, n: PMNode | null, at: () => number, hooks: EditorMenuHooks, verb = "Convert to"): Item[] {
  const a = n?.attrs ?? {}, { kind, look, size, replace, space, line, ...c } = converter(editor, n, at, hooks);
  const name = (x: string) => (verb === "Insert" ? x[0].toUpperCase() + x.slice(1) : `${verb} ${x}`);
  return [
    // Each does its default on click; its arrow holds the other choices.
    { label: name("gap"), lead: ICONS.spacer, checked: n ? kind === "spacer" : undefined, run: () => space(firstGap()), sub: () => [
      ...SPACER_SIZES.map((sp) => ({ label: sp.label, note: `${sp.v} line${sp.v === 1 ? "" : "s"}`, lead: sp.icon, checked: n ? kind === "spacer" && Math.abs(Number(a.size) - sp.v) < 1e-6 : undefined, run: () => space(sp.v) })),
      SEP,
      { label: "Custom\u2026", lead: GAP_CUSTOM, run: c.custom },
    ] },
    ...(n && kind === "spacer" ? [{ ...EBOOK_SPACE, checked: !!a.ebook, run: () => { const pos = at(); editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...a, ebook: !a.ebook })); } }] : []),
    { label: name("break"), lead: LEAD.scene, checked: n ? kind === "plain" || kind === "page" : undefined, run: c.scene, sub: () => [
      { label: "Scene break", note: "blank space", lead: LEAD.scene, checked: n ? kind === "plain" : undefined, run: c.scene },
      { label: "Page break", lead: LEAD.pageBreak, checked: n ? kind === "page" : undefined, run: c.page },
      ...(hooks.canSplit() ? [{ label: "Chapter break", note: "starts a new chapter", lead: LEAD.chapter, run: c.chapter }] : []),
    ] },
    { label: name("line or ornament"), lead: LEAD.divider, checked: n ? kind === "divider" || kind === "ornament" : undefined, run: () => line("line", "full"), sub: () => [
      // A line is solid, dotted, dashed or dash-dot, each in three widths.
      ...LINE_LOOKS.map(([lk, label, icon]): Item => ({ label: label.replace("Horizontal line", "Solid line"), lead: icon, checked: n ? kind === "divider" && look === lk : undefined, run: () => line(lk, a.width ?? "full"), sub: () =>
        LINE_WIDTHS.map(([w, wl]) => ({ label: wl, lead: lineIcon(w, lk), checked: n ? kind === "divider" && look === lk && (a.width ?? "full") === w : undefined, run: () => line(lk, w) })) })),
      SEP,
      ...ORNAMENTS.map(([id, label]): Item => ({ label, lead: ornamentIcon(id), checked: n ? kind === "ornament" && (a.ornament ?? "") === id : undefined, run: () => c.ornament(id) })),
    ] },
    { label: name("scene"), lead: LEAD.sceneHeader, tip: BLOCK_TYPES.find((t) => t.id === "scene")!.tip, run: () => replace(sceneJson()), sub: () => sceneItems(replace) },
    SEP,
    { label: "Block", lead: LEAD.element, sub: () => elementItems(editor, at, size, hooks) },
  ];
}

/** The menu of a break, line, ornament or gap. */
function breakItems(editor: Editor, pos: number, hooks: EditorMenuHooks): Item[] {
  const n = editor.state.doc.nodeAt(pos)!;
  const del = () => { editor.view.dispatch(editor.state.tr.delete(pos, pos + n.nodeSize)); };
  return [
    // Without the break there is the slice again, as between any two blocks.
    { label: "Convert to slice", lead: LEAD.slice, note: "Del", tip: "Takes this away; the slice between the two blocks stays", run: () => { del(); activate(editor, pos); } },
    SEP,
    ...convertItems(editor, n, () => pos, hooks),
    SEP,
    ...customEntry(editor, pos),
    { label: "Copy", lead: LEAD.copy, note: "Ctrl+C", run: () => document.execCommand("copy") },
  ];
}

// ------------------------------------------------------------------ selection toolbar

let bubble: HTMLElement | undefined;


function initBubble(editor: Editor) {
  const ref = refSelection(editor);
  const g = groups(editor, ref);
  const tool = (title: string, html: string, run: (b: HTMLButtonElement) => void, active: () => boolean, menu = false) => {
    const b = h("button", { class: "bb" + (menu ? " bb-menu" : ""), type: "button", title, "aria-label": title, html, "aria-haspopup": menu ? "menu" : null }) as HTMLButtonElement;
    b.addEventListener("mousedown", (e) => e.preventDefault());
    b.addEventListener("click", () => { run(b); refresh(); });
    return { b, active };
  };
  const open = (build: () => Item[]) => (b: HTMLButtonElement) => { const r = b.getBoundingClientRect(); popupMenu(build, { x: r.left, y: r.bottom + 4 }, refresh); };
  /** A tool whose options open on hover, so a choice is one click: e.g. a text block of a given type. */
  const withFly = (t: { b: HTMLButtonElement }, opts: () => { label: string; icon: string; on: boolean; run: () => void }[]) => {
    const fly = h("div", { class: "bb-fly", role: "menu" });
    const group = h("span", { class: "bb-group" }, t.b, fly);
    group.addEventListener("mouseenter", () => {
      fly.replaceChildren(...opts().map((o) => {
        const x = h("button", { class: "bb-fly-item" + (o.on ? " on" : ""), type: "button", role: "menuitem", html: `<span class="bb-fly-ico">${o.icon}</span><span class="bb-fly-label">${o.label}</span><span class="smenu-check" aria-hidden="true">${o.on ? "\u2713" : ""}</span>` });
        x.addEventListener("mousedown", (e) => e.preventDefault());
        x.addEventListener("click", () => { o.run(); fly.replaceChildren(); refresh(); });
        return x;
      }));
    });
    group.addEventListener("mouseleave", () => fly.replaceChildren());
    return group;
  };
  const curType = () => (inTextBlock(editor) ? blockTypeOf(g.attrs()) : null);
  const setType = (id: BlockType) => { const it = typeItems(editor, ref).find((x) => x.label === BLOCK_TYPES.find((t) => t.id === id)!.name); it?.run?.(); };
  const level = () => (editor.isActive("heading") ? Number(editor.getAttributes("heading").level) : 0);
  const ALIGNS: [string, string][] = [["left", "Left"], ["center", "Centred"], ["right", "Right"], ["justify", "Justified"], ["justify-center", "Justified, last line centred"], ["justify-right", "Justified, last line right"]];
  const curAlign = () => (inTextBlock(editor) ? (g.attrs().align as string | null) : null);
  const tools = [
    tool("Toggle text block on/off (Ctrl+T)", ICON_BRACKETS, () => blockHere(editor), () => inTextBlock(editor)),
    tool("Subheading (click); hover for the subheading levels", LEAD.heading, () => { leaveScene(editor); editor.chain().focus().toggleHeading({ level: 2 }).run(); }, () => editor.isActive("heading")),
    tool("Bold (Ctrl+B)", `<span class="bb-b">B</span>`, () => editor.chain().focus().toggleBold().run(), () => editor.isActive("bold")),
    tool("Italic (Ctrl+I)", `<span class="bb-i">I</span>`, () => editor.chain().focus().toggleItalic().run(), () => editor.isActive("italic")),
    tool("Alignment (click for the next); hover for all six", alignIcon("left"), () => {
      // A click makes it a text block, then steps left, centred, right, justified.
      const cur = curAlign() ?? "";
      const order = ["left", "center", "right", "justify"];
      g.set({ align: order[(order.indexOf(cur) + 1) % order.length] });
    }, () => !!curAlign()),
  ];
  const bar = [
    withFly(tools[0], () => BLOCK_TYPES.map((t) => ({ label: t.name, icon: t.icon, on: curType() === t.id, run: () => { if (!inTextBlock(editor)) toggleTextBlock(editor); setType(t.id); } }))),
    h("span", { class: "bb-sep" }),
    withFly(tools[1], () => [
      { label: "Body text", icon: LEAD.para, on: !level() && curType() !== "scene", run: () => { leaveScene(editor); editor.chain().focus().setParagraph().run(); } },
      ...[2, 3, 4].map((lv) => ({ label: `Subheading ${lv - 1}`, icon: LEAD.heading, on: level() === lv, run: () => { leaveScene(editor); editor.chain().focus().setHeading({ level: lv as 2 | 3 | 4 }).run(); } })),
      { label: "Scene", icon: LEAD.sceneHeader, on: curType() === "scene", run: () => sceneItem(editor).run!() },
    ]),
    tools[2].b, tools[3].b,
    h("span", { class: "bb-sep" }),
    withFly(tools[4], () => ALIGNS.map(([v, label]) => ({ label, icon: alignIcon(v as never), on: curAlign() === v, run: () => g.set({ align: v }) }))),
  ];
  const label = h("span", { class: "bb-space" });
  bubble = h("div", { class: "bubble", role: "toolbar", "aria-label": "Selection" }, ...bar, label);
  bubble.hidden = true;
  document.body.append(bubble);
  const refresh = () => {
    const { empty, from, to } = editor.state.selection;
    if (empty || !editor.isFocused || !editor.isEditable || editor.state.selection instanceof NodeSelection) { bubble!.hidden = true; return; }
    for (const t of tools) t.b.classList.toggle("on", t.active());
    tools[4].b.innerHTML = alignIcon((curAlign() ?? "left") as never);
    const a = editor.view.coordsAtPos(from), b = editor.view.coordsAtPos(to);
    bubble!.hidden = false;
    const w = bubble!.offsetWidth;
    const x = Math.max(8, Math.min(window.innerWidth - w - 8, (Math.min(a.left, b.left) + Math.max(a.right, b.right)) / 2 - w / 2));
    // Clear the block's label when the selection is inside a text block.
    const y = Math.min(a.top, b.top) - bubble!.offsetHeight - (inTextBlock(editor) ? 22 : 8);
    bubble!.style.left = `${x}px`;
    bubble!.style.top = `${y < 60 ? Math.max(a.bottom, b.bottom) + 8 : y}px`;
  };
  editor.on("selectionUpdate", refresh);
  editor.on("transaction", refresh);
  editor.on("blur", () => setTimeout(() => { if (!editor.isFocused && !document.querySelector(".smenu")) bubble!.hidden = true; }, 120));
  document.getElementById("editor-scroll")?.addEventListener("scroll", () => { if (!bubble!.hidden) refresh(); });
}
