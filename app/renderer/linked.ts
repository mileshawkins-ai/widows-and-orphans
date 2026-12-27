/**
 * Customisations: what the asterisk beside a block or an object opens, and the entry of the same
 * name in its right-click menu. Everything follows the book's style (the Styles tab) until
 * something is changed here; from then on it has a look of its own. That look can be copied to
 * another of its kind, or given to all of them, which makes it the book's style.
 */
import type { Editor } from "@tiptap/core";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import type { Node as PMNode } from "@tiptap/pm/model";
import type { Block, Section } from "../../src/model/types.js";
import { blockStyles, CALLOUT_KINDS, calloutKind, family, kindOf, OWN_NAME, ownFor, type BlockStyles, type OwnKind } from "../../src/themes/block-styles.js";
import type { HeadingComponent } from "../../src/themes/templates.js";
import { changeLook } from "../../src/themes/type-spec.js";
import { pmToBlock } from "./convert.js";
import { flushEditor } from "./editor.js";
import { setHeading } from "./section-look.js";
import { settingsAsterisk } from "../../src/util/asterisk.js";
import { ICONS } from "./icons.js";
import { valueIcon } from "./value-icons.js";
import { S, changed, emit, sectionName, toast, wao } from "./state.js";
import { currentTemplate, SEP, type Item } from "./style-menu.js";
import { allComponents } from "./project-styles.js";
import { editTemplate, keepHeading, openStyles, templateHeading } from "./styles-tab.js";

const ico = (d: string) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const LINK_ICON = ico(`<path d="M6.8 9.2 9.2 6.8" stroke="#4c9bff"/><path d="M7.4 4.9 9 3.3a2.6 2.6 0 0 1 3.7 3.7l-1.6 1.6M8.6 11.1 7 12.7A2.6 2.6 0 0 1 3.3 9l1.6-1.6"/>`);
const LOOK_ICON = ico(`<rect x="2.5" y="3" width="11" height="10" rx="1"/><path d="M5 6.5h6M5 9.5h4" stroke="#4c9bff"/>`);
/** The whole book: open, with the same look on every page. */
const ALL_ICON = ico(`<path d="M8 4.2C6.4 3 4.2 2.7 1.8 2.9v9.6c2.4-.2 4.6.1 6.2 1.3 1.6-1.2 3.8-1.5 6.2-1.3V2.9C11.8 2.7 9.6 3 8 4.2Zm0 0v9.6"/><path d="M4 6.2l1.9.3M4 9.2l1.9.3M12 6.2l-1.9.3M12 9.2l-1.9.3" stroke="#4c9bff"/>`);

type Choice = readonly [value: string, label: string, icon?: string | undefined];
/** The values of a setting with a picture of each. */
const drawn = (key: string, values: readonly Choice[]): readonly Choice[] => values.map(([v, label]) => [v, label, valueIcon(key, v)] as const);
/** A written note's shape, and what it is lettered in. */
export const NOTE_LOOKS: readonly Choice[] = [["note", "Note, centred"], ["letter", "Letter or email"], ["card", "Card with a border"]];
export const NOTE_LETTERING: readonly Choice[] = [["hand", "Handwriting"], ["flowing", "Flowing handwriting"], ["neat", "Neat handwriting"], ["type", "Typewriter"], ["italic", "Italic"], ["book", "The book\u2019s typeface"]];
const NOTE_CSS: Record<string, string> = { hand: "font-family: Caveat; font-size: 16px", flowing: "font-family: 'Dancing Script'; font-size: 14.5px", neat: "font-family: 'Patrick Hand'; font-size: 14px", type: "font-family: 'Courier Prime'", italic: "font-family: 'EB Garamond', serif; font-style: italic; font-size: 14px", book: "font-family: 'EB Garamond', serif; font-size: 14px" };
/** What a callout can be to start from, besides a title callout. */
export const CALLOUT_LOOKS: readonly Choice[] = [["shade", "Solid box"], ["box", "Hollow box"], ["bar", "Rule at the side"], ["rules", "Rules above and below"]];
const CHAT_LOOKS: readonly Choice[] = [["bubbles", "Bubbles"], ["outline", "Outlined bubbles"], ["plain", "Plain text"]];

type Callout = BlockStyles["callout"];
/** What can be set on a callout, whichever kind it started as. */
export const CALLOUT_SETTINGS: { key: keyof Callout; label: string; tip: string; icon: string; values: readonly Choice[] }[] = [
  { key: "corners", label: "Corners", tip: "The box\u2019s corners", icon: ico(`<path d="M13.5 13.5h-11v-7" opacity="0.5"/><path d="M2.5 6.5a4 4 0 0 1 4-4h7" stroke="#4c9bff"/>`), values: drawn("corners", [["square", "Square"], ["round", "Rounded"]]) },
  { key: "border", label: "Border", tip: "The line round the box. Without a border there is always a background, so that the box can be seen.", icon: ico(`<path d="M2 4h12" stroke="#4c9bff" stroke-width="0.8"/><path d="M2 7.5h12" stroke="#4c9bff" stroke-width="1.6"/><path d="M2 12h12" stroke="#4c9bff" stroke-width="2.6"/>`), values: drawn("border", [["none", "None"], ["thin", "Thin"], ["medium", "Medium"], ["thick", "Thick"]]) },
  { key: "pad", label: "Padding", tip: "The space between the box and its text", icon: ico(`<rect x="2" y="2" width="12" height="12" rx="0.6"/><path d="M5 5h6v6H5z" stroke="#4c9bff" stroke-dasharray="1.6 1.4"/>`), values: drawn("pad", [["small", "Small"], ["medium", "Medium"], ["large", "Large"]]) },
  { key: "fill", label: "Background", tip: "A light grey behind the text, or behind the title where that has a band of its own. Without a background there is always a border.", icon: ico(`<rect x="2" y="3" width="12" height="10" rx="0.6" fill="currentColor" fill-opacity="0.2" stroke="#4c9bff"/>`), values: drawn("fill", [["none", "None"], ["pale", "Pale grey"], ["light", "Light grey"], ["medium", "Medium grey"]]) },
  { key: "shadow", label: "Drop shadow", tip: "A shadow under the box. Some ebook readers leave it out.", icon: valueIcon("shadow", "solid")!, values: drawn("shadow", [["none", "None"], ["soft", "Soft"], ["strong", "Strong"], ["solid", "Solid, to the lower right"]]) },
  { key: "title", label: "Title field", tip: "A line of its own for a title. While it is empty, nothing is printed.", icon: valueIcon("title", "above")!, values: drawn("title", [["none", "No title"], ["above", "Above the text"], ["band", "In a band of its own"]]) },
];
/** One setting changed. A box with neither border nor background would vanish, so the other one steps in. */
export function changeCallout(c: Callout, key: keyof Callout, v: string): Callout {
  const n = { ...c, [key]: v } as Callout;
  if (n.border === "none" && (n.fill === "none" || n.kind === "bar" || n.kind === "rules")) { if (key === "border" && n.kind !== "bar" && n.kind !== "rules") n.fill = "light"; else n.border = "thin"; }
  return n;
}
const settingsFor = (c: Callout) => CALLOUT_SETTINGS.filter((x) => (x.key !== "corners" && x.key !== "shadow") || c.kind === "box");
const valuesFor = (c: Callout, s: (typeof CALLOUT_SETTINGS)[number]) => s.values.filter(([v]) => !(s.key === "border" && v === "none" && (c.kind === "bar" || c.kind === "rules")));
/** What can be set on such a callout, with the values that suit it. */
export const calloutChoices = (c: Callout) => settingsFor(c).map((s) => ({ ...s, values: valuesFor(c, s) }));
/** Its kind as a setting beside the others, which keeps them. */
export const calloutKindChoice = () => ({ key: "kind", label: "Style", icon: LOOK_ICON, values: CALLOUT_LOOKS.map(([v, label]): Choice => [v, label, CALLOUT_ICONS[v]]) });
export const calloutShape = (c: Callout): string => calloutKind({ ...c, title: "none" });
export function reshape(c: Callout, to: string): Callout {
  const { kind, border, fill } = CALLOUT_KINDS[to as keyof typeof CALLOUT_KINDS];
  return { ...c, kind, border, fill };
}
const calloutSettings = (now: () => BlockStyles, pick: (patch: Partial<BlockStyles>) => void): Item[] => settingsFor(now().callout).map((s) => ({
  label: s.label, tip: s.tip, lead: s.icon, note: s.values.find(([v]) => v === now().callout[s.key])?.[1],
  sub: () => valuesFor(now().callout, s).map(([v, label, icon]) => ({ label, lead: icon, checked: now().callout[s.key] === v, keepOpen: s.key !== "title", run: () => pick({ callout: changeCallout(now().callout, s.key, v) }) })),
}));
const CALLOUT_TIPS: Record<string, string> = { shade: "Solid light grey, with no border", box: "A thin border, with no background", title: "A box in two rows: a title above, the text below" };
const CALLOUT_ICONS: Record<string, string> = {
  shade: ico(`<rect x="2" y="3.5" width="12" height="9" rx="0.6" fill="currentColor" fill-opacity="0.22" stroke="none"/><path d="M4.5 6.7h7M4.5 9.3h5" stroke-width="1" opacity="0.7"/>`),
  box: ico(`<rect x="2" y="3.5" width="12" height="9" rx="0.6"/><path d="M4.5 6.7h7M4.5 9.3h5" stroke-width="1" opacity="0.7"/>`),
  title: ico(`<rect x="2" y="2.5" width="12" height="11" rx="0.6"/><path d="M2 6.3h12"/><path d="M4.5 4.4h4" stroke="#4c9bff"/><path d="M4.5 8.7h7M4.5 11h5" stroke-width="1" opacity="0.7"/>`),
  bar: ico(`<path d="M3 3.5v9" stroke-width="2"/><path d="M6 6h7.5M6 9.5h5.5" stroke-width="1" opacity="0.7"/>`),
  rules: ico(`<path d="M2 3.5h12M2 12.5h12"/><path d="M4 6.7h8M4 9.3h5" stroke-width="1" opacity="0.7"/>`),
};

const titled = (n: PMNode) => !!n.attrs.callout && bookStyles(ownFor("callout", n.attrs.own)).callout.title !== "none";
/**
 * Every callout of the open section has a row for its title when its style has titles, and no empty
 * one when not: called when a section opens and when the book's style changes. A title that was
 * written stays, and comes back with a style that has titles. Undo passes over it.
 */
export function fitTitles(editor: Editor) {
  const tr = editor.state.tr, P = editor.state.schema.nodes.paragraph;
  editor.state.doc.descendants((n, pos) => {
    if (n.type.name !== "textBlock" || !n.attrs.callout) return !n.isTextblock;
    const first = n.firstChild!, has = first.attrs.role === "callout-title", at = tr.mapping.map(pos) + 1;
    if (titled(n) && !has) tr.insert(at, P.create({ role: "callout-title" }));
    else if (!titled(n) && has && !first.content.size && n.childCount > 1) tr.delete(at, at + first.nodeSize);
    return false;
  });
  if (tr.docChanged) editor.view.dispatch(tr.setMeta("addToHistory", false));
}

/**
 * A title callout's first paragraph is its title. Give the block at `pos` a row for one when its
 * look asks for it, and turn the title back into plain text (or take it away, if empty) when not.
 */
export function fitTitle(editor: Editor, pos: number) {
  const n = editor.state.doc.nodeAt(pos);
  if (n?.type.name !== "textBlock") return;
  const wants = titled(n);
  const first = n.firstChild!, has = first.attrs.role === "callout-title";
  if (wants === has) return;
  const tr = editor.state.tr, P = editor.state.schema.nodes.paragraph;
  if (wants) {
    if (first.type.name === "heading") tr.replaceWith(pos + 1, pos + 1 + first.nodeSize, P.create({ role: "callout-title" }, first.content));
    else tr.insert(pos + 1, P.create({ role: "callout-title" }));
    tr.setSelection(TextSelection.create(tr.doc, pos + 2));
  } else if (!first.content.size && n.childCount > 1) tr.delete(pos + 1, pos + 1 + first.nodeSize);
  else tr.setNodeMarkup(pos + 1, undefined, { ...first.attrs, role: null });
  editor.view.dispatch(tr.scrollIntoView());
  if (wants) editor.commands.focus();
}

/** The looks one set-apart block can have; choosing one makes it the block's own. */
export function lookChoices(kind: "callout" | "note" | "chat", now: () => BlockStyles, pick: (patch: Partial<BlockStyles>) => void): Item[] {
  if (kind === "chat") return CHAT_LOOKS.map(([v, label]) => ({ label, checked: now().chat.look === v, keepOpen: true, run: () => pick({ chat: { ...now().chat, look: v as BlockStyles["chat"]["look"] } }) }));
  if (kind === "callout") return [
    ...[...CALLOUT_LOOKS.slice(0, 2), ["title", "Title callout"] as const, null, ...CALLOUT_LOOKS.slice(2)].map((x): Item => {
      if (!x) return SEP;
      const [v, label] = x as [keyof typeof CALLOUT_KINDS, string];
      return { label, tip: CALLOUT_TIPS[v], lead: CALLOUT_ICONS[v], checked: calloutKind(now().callout) === v, keepOpen: v !== "title", run: () => { pick({ callout: calloutKind(now().callout) === v ? now().callout : { ...CALLOUT_KINDS[v] } }); } };
    }),
    SEP, ...calloutSettings(now, pick),
  ];
  const row = (key: "look" | "font", list: readonly Choice[]) => list.map(([v, label]): Item => ({ label, css: key === "font" ? NOTE_CSS[v] : undefined, checked: now().note[key] === v, keepOpen: true, run: () => pick({ note: changeLook(now().note, key, v) }) }));
  return [...row("look", NOTE_LOOKS), SEP, ...row("font", NOTE_LETTERING)];
}

// ------------------------------------------------------------------ customisations

export const STAR = settingsAsterisk(15);
const COPY_ICON = ico(`<rect x="2" y="5.5" width="8" height="8.5" rx="0.8"/><path d="M5 5.5V2.8a.8.8 0 0 1 .8-.8h7.4a.8.8 0 0 1 .8.8v7.4a.8.8 0 0 1-.8.8H10" stroke="#4c9bff"/>`);
const PASTE_ICON = ico(`<rect x="2.5" y="2" width="9" height="4" rx="0.8" stroke="#4c9bff"/><path d="M11.5 4h2v4H7.5v2"/><path d="M6.7 10h1.6v4H6.7z"/>`);

export interface Setting { key: string; label: string; icon: string; tip?: string; values: readonly Choice[] }
export const TEXT_ICON = ico(`<path d="M3 13 7 3l4 10M4.4 9.6h5.2"/><path d="M13 3.5v9" stroke="#4c9bff"/>`);
export const SIZE_ICON = ico(`<path d="M2 12.5 5 5l3 7.5M3 10h4"/><path d="M9 12.5 11.7 3l2.8 9.5M10 9.5h3.6" stroke="#4c9bff"/>`);
export const SPACE_ICON = ico(`<path d="M3 2.5h10M3 13.5h10" opacity="0.5"/><path d="M8 4.8v6.4M6.2 6.4 8 4.8l1.8 1.6M6.2 9.6 8 11.2l1.8-1.6" stroke="#4c9bff"/>`);
export const SHADE_ICON = ico(`<circle cx="8" cy="8" r="5"/><path d="M8 3a5 5 0 0 1 0 10Z" fill="#4c9bff" stroke="#4c9bff"/>`);
export const PLACE_ICON = ico(`<path d="M2.5 2.5v11" opacity="0.5"/><path d="M6 5h7M6 8h5M6 11h7" stroke="#4c9bff"/>`);
export const MARK_ICON = ico(`<path d="M3 3v10" stroke="#4c9bff" stroke-width="1.8"/><path d="M6 5h7M6 8h7M6 11h4"/>`);
export const WEIGHT_ICON = ico(`<path d="M2 4h12" stroke-width="0.7"/><path d="M2 7.5h12" stroke="#4c9bff" stroke-width="1.5"/><path d="M2 12h12" stroke="#4c9bff" stroke-width="2.6"/>`);
export const COUNT_ICON = ico(`<path d="M4 4.2 5.5 3v6M9 4.3c.6-1.6 3.4-1.4 3.2.5C12 6.5 9 7 9 9h3.4" stroke="#4c9bff"/><path d="M3 12.5h10"/>`);
const TYPEFACE: Setting = { key: "face", label: "Typeface", icon: TEXT_ICON, values: [["book", "The book\u2019s typeface"], ["italic", "Italic"], ["sans", "Sans serif"]] };
const SIZES: readonly Choice[] = [["small", "Small"], ["normal", "Normal"], ["large", "Large"]];
const SIZE: Setting = { key: "size", label: "Size", icon: SIZE_ICON, values: SIZES };
const SPACE: Setting = { key: "space", label: "Space above and below", icon: SPACE_ICON, values: SIZES };
const ALIGN: Setting = { key: "align", label: "Alignment", icon: PLACE_ICON, values: [["left", "Left"], ["center", "Centred"], ["right", "Right"]] };
const SUBHEADING: Setting[] = [
  { key: "look", label: "Lettering", icon: TEXT_ICON, values: [["book", "The template\u2019s"], ["upright", "Upright"], ["italic", "Italic"], ["bold", "Bold"], ["small-caps", "Small capitals"], ["caps", "Spaced capitals"]] },
  { key: "size", label: "Size", icon: SIZE_ICON, values: [["book", "The template\u2019s"], ["small", "Small"], ["medium", "Medium"], ["large", "Large"]] },
  { key: "rule", label: "Rule", icon: WEIGHT_ICON, values: [["none", "None"], ["below", "Below"]] },
];
export const SETTINGS: Record<Exclude<OwnKind, "callout" | "list" | "chat">, Setting[]> = {
  text: [TYPEFACE, SIZE], inset: [TYPEFACE, SIZE], aligned: [TYPEFACE, SIZE], sub1: SUBHEADING, sub2: SUBHEADING, sub3: SUBHEADING,
  quote: [TYPEFACE, SIZE, { key: "margins", label: "Margins", icon: PLACE_ICON, tip: "How far it stands in from the text on both sides", values: [["narrow", "Narrow"], ["medium", "Medium"], ["wide", "Wide"]] }, { key: "mark", label: "Rule", icon: MARK_ICON, values: [["none", "None"], ["bar", "At the side"], ["rules", "Above and below"]] }],
  verse: [TYPEFACE, SIZE, { key: "place", label: "Position", icon: PLACE_ICON, tip: "Centred, the poem stands in the middle as a whole and its lines still begin together", values: [["left", "Indented"], ["deep", "Deeply indented"], ["center", "Centred"]] }],
  ornament: [SIZE, SPACE, { key: "shade", label: "Shade", icon: SHADE_ICON, values: [["black", "Black"], ["grey", "Grey"]] }],
  line: [{ key: "weight", label: "Thickness", icon: WEIGHT_ICON, tip: "A fine line can break up in print on demand: thin (0.75 pt) is the least that Amazon KDP advises.", values: [["fine", "Fine"], ["thin", "Thin"], ["medium", "Medium"], ["thick", "Thick"]] }, { key: "shade", label: "Shade", icon: SHADE_ICON, values: [["grey", "Grey"], ["black", "Black"]] }, { ...ALIGN, tip: "Where a line stands that is shorter than the text is wide" }, SPACE],
  number: [{ key: "look", label: "Look", icon: MARK_ICON, values: [["rules", "Between two rules"], ["plain", "The number alone"], ["dashes", "Between dashes"], ["box", "In a box"]] }, { key: "figures", label: "Numbers", icon: COUNT_ICON, values: [["arabic", "1, 2, 3"], ["roman", "I, II, III"], ["words", "One, Two, Three"]] }, SIZE, ALIGN],
  scene: [
    { key: "look", label: "Style", icon: LOOK_ICON, values: [["rules", "Lines above and below"], ["short", "Short lines above and below"], ["below", "Line below"], ["box", "In a box"], ["shade", "Shaded band"], ["dashes", "Between dashes"], ["none", "Words alone"]] },
    { key: "letter", label: "Lettering", icon: TEXT_ICON, values: [["small-caps", "Small capitals"], ["caps", "Spaced capitals"], ["bold", "Bold"], ["italic", "Italic"], ["book", "As the text"]] },
    SIZE, ALIGN, SPACE,
    { key: "figures", label: "Number", icon: COUNT_ICON, tip: "Counted from the start of each chapter", values: [["none", "None"], ["arabic", "1, 2, 3"], ["roman", "I, II, III"], ["words", "One, Two, Three"]] },
    { key: "numberAt", label: "Place of the number", icon: PLACE_ICON, values: [["above", "Above the words"], ["beside", "Before the words"]] },
  ],
  picture: [{ key: "border", label: "Border", icon: CALLOUT_SETTINGS[1].icon, values: drawn("border", [["none", "None"], ["hairline", "Thin line"], ["frame", "Line with a gap"]]) }, { key: "corners", label: "Corners", icon: CALLOUT_SETTINGS[0].icon, values: CALLOUT_SETTINGS[0].values }, { key: "caption", label: "Caption style", icon: TEXT_ICON, values: [["italic", "Italic, centred"], ["small-caps", "Small capitals"], ["plain-left", "Upright, at the left"]] }],
  table: [{ key: "look", label: "Lines", icon: ICONS.table ?? LOOK_ICON, values: [["lines", "Line under every row"], ["rules", "Rules above and below"], ["grid", "Grid"], ["stripes", "Shaded rows"]] }, { key: "width", label: "Width", icon: PLACE_ICON, values: [["auto", "As wide as its text"], ["full", "Full width"]] }],
  note: [{ key: "look", label: "Shape", icon: LOOK_ICON, values: NOTE_LOOKS }, { key: "font", label: "Lettering", icon: TEXT_ICON, values: NOTE_LETTERING }],
};
export const listSettings = (ordered: boolean): Setting[] => [
  ordered ? { key: "number", label: "Numbers", icon: COUNT_ICON, values: [["decimal", "1, 2, 3"], ["alpha", "a, b, c"], ["roman", "i, ii, iii"]] } : { key: "bullet", label: "Bullets", icon: ICONS.bullets, values: [["disc", "Dot"], ["circle", "Circle"], ["square", "Square"], ["dash", "Dash"]] },
  { key: "spacing", label: "Space between items", icon: SPACE_ICON, values: [["tight", "None"], ["open", "Half a line"]] },
];

/** What copies and applies to all as one kind: a title callout is not just another callout, and a spacer has a style too. */
type Kind = OwnKind | "title" | "spacer";
const NAMES: Record<"title" | "spacer", string> = { title: "title callouts", spacer: "spacers" };
const allOf = (k: Kind) => (k === "title" || k === "spacer" ? NAMES[k] : OWN_NAME[k].all);
/** The settings outside its look that belong to a kind's style, as they are when unset. */
const TEXT_BLOCK = { align: null, indent: 0, indentRight: 0, firstIndent: null, dropCap: null, smallCaps: null };
const FORMAT: Partial<Record<Kind, Record<string, unknown>>> = {
  ...Object.fromEntries(["text", "inset", "aligned", "callout", "title", "note", "chat", "scene"].map((k) => [k, TEXT_BLOCK])),
  ...Object.fromEntries(["sub1", "sub2", "sub3"].map((k) => [k, { align: null, indent: 0, indentRight: 0, textStyle: null }])),
  quote: { textStyle: null }, verse: { textStyle: null }, ornament: { ornament: null }, line: { look: "line", width: "full" },
  picture: { width: null, align: null, wrap: null, noCaption: false }, spacer: { size: 0.35, ebook: false },
};
function kindOfBlock(b: Block | null): Kind | null {
  if (!b) return null;
  if (b.type === "spacer") return "spacer";
  const kind = kindOf(b);
  return kind === "callout" && blockStyles((b as { own?: Partial<BlockStyles> }).own).callout.title !== "none" ? "title" : kind;
}
const kindOfNode = (n: PMNode | null): Kind | null => (n && n.type.name !== "paragraph" && !n.isText ? kindOfBlock(pmToBlock(n.toJSON())) : null);
export const kindAt = (editor: Editor, pos: number): Kind | null => kindOfNode(editor.state.doc.nodeAt(pos));
const ownable = (k: Kind): OwnKind | null => (k === "spacer" ? null : k === "title" ? "callout" : k);

/** The innermost block with customisations around the caret, or the object that is selected. */
export function objectAround(editor: Editor): number | null {
  const { $from } = editor.state.selection;
  for (let d = $from.depth; d > 0; d--) if (!["paragraph", "listItem", "verseLine"].includes($from.node(d).type.name) && kindOfNode($from.node(d))) return $from.before(d);
  return null;
}

/** The book's looks. A picture's border and caption are among the template's picture settings. */
export function bookStyles(own?: Partial<BlockStyles> | null): BlockStyles {
  const t = currentTemplate(), s = blockStyles(t?.blocks);
  return blockStyles({ ...t?.blocks, picture: { ...s.picture, border: t?.images?.border ?? "none", caption: t?.images?.caption ?? "italic" }, ...own });
}

const attrsAt = (editor: Editor, pos: number) => (editor.state.doc.nodeAt(pos)?.attrs ?? {}) as Record<string, any>;
function patch(editor: Editor, pos: number, attrs: Record<string, unknown>) {
  const n = editor.state.doc.nodeAt(pos);
  if (!n) return;
  const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...n.attrs, ...attrs });
  if (editor.state.selection instanceof NodeSelection && editor.state.selection.from === pos) tr.setSelection(NodeSelection.create(tr.doc, pos));
  editor.view.dispatch(tr);
  fitTitle(editor, pos);
}

/** The first part of the menu: whether it follows the book's style, and its look. */
export function customHead(editor: Editor, pos: number): Item[] {
  const k = kindAt(editor, pos), kind = k && ownable(k);
  if (!kind) return [];
  const own = () => ownFor(kind, attrsAt(editor, pos).own);
  const now = () => bookStyles(own());
  /** Any choice made here unlinks the block: it is this one's, not the book's. */
  const pick = (p: Partial<BlockStyles>) => patch(editor, pos, { own: p });
  const settings = kind === "callout" || kind === "chat" ? [] : kind === "list" ? listSettings(editor.state.doc.nodeAt(pos)?.type.name === "orderedList") : SETTINGS[kind];
  const value = (key: string) => (now()[kind] as unknown as Record<string, string>)[key];
  const { one } = OWN_NAME[kind], linked = !own();
  return [
    { label: "Linked to the book's style", lead: LINK_ICON, checked: linked, keepOpen: true, tip: `Linked, this ${one} changes with the Styles tab. Unlinked, it keeps the look it has.`, run: () => patch(editor, pos, { own: linked ? { [kind]: now()[kind] } : null }) },
    SEP,
    ...(kind === "chat" ? lookChoices("chat", now, pick) : kind === "callout" ? [
      { label: "Kind", lead: CALLOUT_ICONS[calloutKind(now().callout)], note: [...CALLOUT_LOOKS, ["title", "Title callout"] as Choice].find(([v]) => v === calloutKind(now().callout))?.[1], sub: () => { const all = lookChoices("callout", now, pick); return all.slice(0, all.length - calloutSettings(now, pick).length - 1); } } as Item,
      ...calloutSettings(now, pick),
    ] : settings.map((s): Item => ({ label: s.label, tip: s.tip, lead: s.icon, note: s.values.find(([v]) => v === value(s.key))?.[1], sub: () => s.values.map(([v, label, icon]) => ({ label, lead: icon, css: s.key === "font" ? NOTE_CSS[v] : undefined, checked: value(s.key) === v, keepOpen: true, run: () => pick({ [kind]: changeLook(now()[kind] as object, s.key, v) } as Partial<BlockStyles>) })) }))),
    SEP,
  ];
}

/** A style that was copied: its look (null = the book's) and the settings that go with it. */
type Clip = { kind: Kind; own: Partial<BlockStyles> | null; look: Partial<BlockStyles> | null; format: Record<string, unknown> } | { kind: "chapter"; look: HeadingComponent | null };
let clip: Clip | null = null, clips = 0;
function copyStyle(c: Clip) { clip = c; wao.styleClip(`${++clips}`); }
/** The style to paste: only while it is the last thing that was copied, in any program. */
const copied = () => (clip && wao.styleClip() === `${clips}` ? clip : null);
const alike = (a: Kind, b: Kind) => a === b || [a, b].every((k) => k === "callout" || k === "title") || (ownable(a) !== null && family(ownable(a)!).includes(ownable(b)!));

/** The last part of every one of these menus: the whole style, copied or given to all of its kind. */
export function customFoot(editor: Editor, pos: number): Item[] {
  const kind = kindAt(editor, pos);
  if (!kind) return [];
  const own = ownable(kind), attrs = attrsAt(editor, pos);
  const format = () => Object.fromEntries(Object.keys(FORMAT[kind] ?? {}).map((k) => [k, attrsAt(editor, pos)[k]]));
  const mine = own && ownFor(own, attrs.own);
  const c = copied();
  return [
    { label: "Copy style customisation settings", lead: COPY_ICON, tip: "Then choose Paste style customisation settings on another of the same kind", run: () => {
      copyStyle({ kind, own: mine, look: own && ({ [own]: bookStyles(mine)[own] } as Partial<BlockStyles>), format: format() });
      toast(`Style copied. The menus of other ${allOf(kind)} now have \u201CPaste style customisation settings\u201D, until something else is copied.`);
    } },
    ...(c && c.kind !== "chapter" && alike(c.kind, kind) ? [{ label: "Paste style customisation settings", lead: PASTE_ICON, run: () => {
      patch(editor, pos, { ...c.format, ...(own ? { own: c.kind === kind ? c.own : ownFor(own, c.look) } : {}) });
    } } as Item] : []),
    { label: `Apply custom style to all ${allOf(kind)}`, lead: ALL_ICON, tip: own && kind !== "title" ? "Every one in the book gets this look, also those with a look of their own, and it becomes the book\u2019s style. Spacers above and below stay as they are." : "Every one in the book gets this look.", run: () => applyToAll(editor, pos, kind, format()) },
  ];
}

/** Every block of the book, also inside others, the notes included. */
function eachBlock(blocks: Block[], fn: (b: Block) => void) {
  for (const b of blocks) {
    fn(b);
    if (b.type === "list") b.items.forEach((it) => eachBlock(it, fn));
    else if (b.type === "table") b.rows.forEach((r) => r.forEach((c) => eachBlock(c.blocks, fn)));
    else if (b.type === "blockquote" || b.type === "text-block") eachBlock(b.blocks, fn);
  }
}

function applyToAll(editor: Editor, pos: number, kind: Kind, format: Record<string, unknown>) {
  flushEditor();
  const book = S.book!, own = ownable(kind), here = S.current;
  const mine = own && ownFor(own, attrsAt(editor, pos).own);
  // Title callouts keep a look of their own, beside the book's callouts.
  const each = kind === "title" ? mine : null;
  const t0 = structuredClone(currentTemplate());
  const before = new Map(book.sections.map((s) => [s.id, structuredClone(s.blocks)])), notes = structuredClone(book.footnotes);
  const set: Record<string, unknown> = { ...format };
  const forBook = own && mine && kind !== "title";
  const ornament = kind === "ornament" ? (format.ornament as string | null) : null;
  if (ornament) set.ornament = null; // it becomes the template's
  if (forBook || ornament) editTemplate((t) => {
    if (forBook) t.blocks = { ...t.blocks, ...mine };
    if (forBook && mine!.picture) t.images = { width: 100, ...t.images, border: mine!.picture.border, caption: mine!.picture.caption };
    if (ornament) t.sceneBreak = ornament;
  });
  const skip = (b: Block) => kindOfBlock(b) !== kind || (b.type === "figure" && !!b.page);
  let count = 0;
  // The open section goes through the editor, the others straight into the book.
  const tr = editor.state.tr;
  editor.state.doc.descendants((n, p) => {
    if (n.isTextblock && n.type.name !== "heading") return false;
    const b = n.type.name === "listItem" || n.type.name === "tableRow" ? null : pmToBlock(n.toJSON());
    if (b && !skip(b)) { count++; tr.setNodeMarkup(p, undefined, { ...n.attrs, ...set, ...(own ? { own: each } : {}) }); }
    return true;
  });
  const plain = FORMAT[kind] ?? {};
  const change = (b: Block) => {
    if (skip(b)) return;
    count++;
    const x = b as unknown as Record<string, unknown>;
    for (const [k, v] of Object.entries(set)) if (v === plain[k] && k !== "size") delete x[k]; else x[k] = v;
    if (each) x.own = structuredClone(each); else delete x.own;
  };
  for (const s of book.sections) if (s.id !== here) eachBlock(s.blocks, change);
  for (const n of Object.values(book.footnotes)) eachBlock(n.blocks, change);
  if (tr.docChanged) editor.view.dispatch(tr);
  flushEditor();
  changed();
  const after = JSON.stringify(book.sections.map((s) => s.blocks));
  toastUndo(`${count === 1 ? "The only one in the book has" : `All ${count} ${allOf(kind)} in the book now have`} this style.`, () => {
    flushEditor();
    if (JSON.stringify(book.sections.map((s) => s.blocks)) !== after) { toast("Not undone, because the text has been changed since. Ctrl+Z undoes the changes in this chapter."); return; }
    if ((forBook || ornament) && t0) editTemplate((t) => { t.blocks = t0.blocks; t.images = t0.images; t.sceneBreak = t0.sceneBreak; });
    for (const s of book.sections) s.blocks = before.get(s.id) ?? s.blocks;
    book.footnotes = notes;
    emit("select", S.current, editor.state.selection.$from.index(0));
    changed();
  });
}

/** A message with a way back. */
function toastUndo(text: string, undo: () => void) {
  toast(`${text} <button class="link" id="toast-undo" type="button">Undo</button>`, 12000);
  document.getElementById("toast-undo")!.onclick = () => { document.getElementById("toast")!.hidden = true; undo(); };
}

// ------------------------------------------------------------------ chapter headings

export const HEADING_PARTS: { key: keyof HeadingComponent; name: string; values: readonly (readonly [string | number, string])[] }[] = [
  { key: "labelFormat", name: "Number", values: [["words", "One, two, three"], ["numerals", "1, 2, 3"], ["roman", "I, II, III"], ["none", "No number"]] },
  { key: "labelStyle", name: "Number style", values: [["small-caps", "Small capitals"], ["numeral-large", "Large"], ["caps-tracked", "Spaced capitals"], ["italic", "Italic"]] },
  { key: "titleStyle", name: "Title style", values: [["italic", "Italic"], ["regular", "Upright"], ["bold", "Bold"], ["large", "Large"], ["caps-tracked", "Spaced capitals"]] },
  { key: "align", name: "Alignment", values: [["center", "Centred"], ["left", "Left"], ["right", "Right"]] },
  { key: "rule", name: "Rule under the number", values: [["none", "None"], ["short", "Short"], ["long", "Full width"]] },
  { key: "sink", name: "Space above", values: [[0, "None"], [12, "Small"], [22, "Medium"], [34, "Large"], [50, "Half the page"]] },
];

function linkedHeadingItems(s: Section): Item[] {
  if (s.kind !== "chapter" || s.hideHeading) return [];
  const now = () => s.ownHeading ?? templateHeading();
  const done = () => { emit("outline"); changed(); };
  const set = (h: HeadingComponent | undefined) => { s.ownHeading = h && structuredClone(h); done(); };
  const own = !!s.ownHeading;
  const c = copied();
  return [
    { label: "Linked to the book's style", lead: LINK_ICON, checked: !own, keepOpen: true, tip: "Linked, this heading changes with the Styles tab. Unlinked, it keeps the look it has.", run: () => set(own ? undefined : now()) },
    SEP,
    { label: "Heading style", lead: LOOK_ICON, note: (allComponents().find((c) => c.id === now().id)?.name ?? "").replace("(* ", "(\u2217 "), sub: () =>
      allComponents().filter((c): c is HeadingComponent => c.kind === "heading").map((c) => ({ label: c.name, checked: now().id === c.id, keepOpen: true, run: () => set(c) })) },
    ...HEADING_PARTS.map((p) => ({ label: p.name, lead: "", note: p.values.find(([v]) => v === now()[p.key])?.[1] ?? "", sub: () => p.values.map(([v, label]) => ({ label, checked: now()[p.key] === v, keepOpen: true, run: () => setHeading(s, p.key, v) })) })),
    SEP,
    ...(s.ownHeading?.id === "own" ? [{ label: "Save as a heading style", lead: ICONS.heading, tip: "Adds it to the chapter headings in the Styles tab, where it can be renamed.", run: () => { const kept = keepHeading(s.ownHeading!, true); set({ ...s.ownHeading!, id: kept.id }); toast(`Saved under Chapter headings as \u201C${kept.name}\u201D.`); } } as Item] : []),
    { label: "All heading styles\u2026", lead: ICONS.heading, tip: "Opens the chapter headings in the Styles tab", run: openHeadingStyles },
    SEP,
    { label: "Copy style customisation settings", lead: COPY_ICON, run: () => { copyStyle({ kind: "chapter", look: s.ownHeading ? structuredClone(s.ownHeading) : null }); toast("Style copied. Another chapter heading\u2019s customisations now have \u201CPaste style customisation settings\u201D, until something else is copied."); } },
    ...(c?.kind === "chapter" ? [{ label: "Paste style customisation settings", lead: PASTE_ICON, run: () => set(c.look ?? undefined) } as Item] : []),
    { label: "Apply custom style to all chapter headings", lead: ALL_ICON, tip: "Every chapter heading gets this look, also those with a look of their own, and it becomes the book\u2019s style.", run: () => {
      const before = S.book!.sections.filter((x) => x.ownHeading).map((x) => [x, x.ownHeading!] as const), old = currentTemplate()?.heading;
      if (s.ownHeading) { const { id } = keepHeading(s.ownHeading); editTemplate((t) => { t.heading = id; }); }
      for (const [x] of before) x.ownHeading = undefined;
      done();
      toastUndo("All chapter headings now have this look.", () => { if (old) editTemplate((t) => { t.heading = old; }); for (const [x, h] of before) x.ownHeading = h; done(); });
    } },
  ];
}
export function openHeadingStyles() {
  openStyles("headings");
}
/** The heading's asterisk. */
export function headingCustomItems(s: Section): Item[] {
  return linkedHeadingItems(s);
}
