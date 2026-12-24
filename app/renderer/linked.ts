/**
 * Linked looks: a list, a table, a set-apart block or a chapter heading follows the book's style
 * (the Styles tab) until it is unlinked. Unlinked, it keeps a look of its own, which can then be
 * given to the whole book, or in a heading's case also saved under a name.
 */
import type { Editor } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";
import type { Section } from "../../src/model/types.js";
import { blockStyles, CALLOUT_KINDS, calloutKind, OWN_NAME, ownKind, type BlockStyles, type OwnKind } from "../../src/themes/block-styles.js";
import type { HeadingComponent } from "../../src/themes/templates.js";
import { ICONS } from "./icons.js";
import { S, changed, emit, sectionName, toast } from "./state.js";
import { currentTemplate, SEP, type Item } from "./style-menu.js";
import { editTemplate, keepHeading, templateHeading } from "./styles-tab.js";

const ico = (d: string) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const LINK_ICON = ico(`<path d="M6.8 9.2 9.2 6.8" stroke="#4c9bff"/><path d="M7.4 4.9 9 3.3a2.6 2.6 0 0 1 3.7 3.7l-1.6 1.6M8.6 11.1 7 12.7A2.6 2.6 0 0 1 3.3 9l1.6-1.6"/>`);
const LOOK_ICON = ico(`<rect x="2.5" y="3" width="11" height="10" rx="1"/><path d="M5 6.5h6M5 9.5h4" stroke="#4c9bff"/>`);
const ALL_ICON = ico(`<rect x="2" y="5.5" width="8" height="8.5" rx="0.8"/><path d="M5 5.5V2.8a.8.8 0 0 1 .8-.8h7.4a.8.8 0 0 1 .8.8v7.4a.8.8 0 0 1-.8.8H10" stroke="#4c9bff"/>`);

type Choice = readonly [value: string, label: string];
/** A written note's shape, and what it is lettered in. */
export const NOTE_LOOKS: readonly Choice[] = [["note", "Note, centred"], ["letter", "Letter or email"], ["card", "Card with a border"]];
export const NOTE_LETTERING: readonly Choice[] = [["hand", "Handwriting"], ["flowing", "Flowing handwriting"], ["neat", "Neat handwriting"], ["type", "Typewriter"], ["italic", "Italic"], ["book", "The book\u2019s typeface"]];
const NOTE_CSS: Record<string, string> = { hand: "font-family: Caveat; font-size: 16px", flowing: "font-family: 'Dancing Script'; font-size: 14.5px", neat: "font-family: 'Patrick Hand'; font-size: 14px", type: "font-family: 'Courier Prime'", italic: "font-family: 'EB Garamond', serif; font-style: italic; font-size: 14px", book: "font-family: 'EB Garamond', serif; font-size: 14px" };
/** How the book's callouts can look; a title callout is a choice for a single block, since it needs a title. */
export const CALLOUT_LOOKS: readonly Choice[] = [["shade", "Solid box"], ["box", "Hollow box"], ["bar", "Rule at the side"], ["rules", "Rules above and below"]];
const CHAT_LOOKS: readonly Choice[] = [["bubbles", "Bubbles"], ["outline", "Outlined bubbles"], ["plain", "Plain text"]];

/** The innermost list, table or set-apart block around the caret. */
function around(editor: Editor): { pos: number; kind: OwnKind; ordered: boolean } | null {
  const { $from } = editor.state.selection;
  for (let d = $from.depth; d > 0; d--) {
    const n = $from.node(d), t = n.type.name;
    if (t === "bulletList" || t === "orderedList") return { pos: $from.before(d), kind: "list", ordered: t === "orderedList" };
    if (t === "table") return { pos: $from.before(d), kind: "table", ordered: false };
    if (t === "textBlock") { const kind = ownKind({ callout: !!n.attrs.callout, look: n.attrs.look }); return kind ? { pos: $from.before(d), kind, ordered: false } : null; }
  }
  return null;
}

type Callout = BlockStyles["callout"];
/** What can be set on a callout, whichever kind it started as. */
export const CALLOUT_SETTINGS: { key: keyof Callout; label: string; tip: string; icon: string; values: readonly Choice[] }[] = [
  { key: "corners", label: "Corners", tip: "The box\u2019s corners", icon: ico(`<path d="M13.5 13.5h-11v-7" opacity="0.5"/><path d="M2.5 6.5a4 4 0 0 1 4-4h7" stroke="#4c9bff"/>`), values: [["square", "Square"], ["round", "Rounded"]] },
  { key: "border", label: "Border", tip: "The line round the box. Without a border there is always a background, so that the box can be seen.", icon: ico(`<path d="M2 4h12" stroke="#4c9bff" stroke-width="0.8"/><path d="M2 7.5h12" stroke="#4c9bff" stroke-width="1.6"/><path d="M2 12h12" stroke="#4c9bff" stroke-width="2.6"/>`), values: [["none", "None"], ["thin", "Thin"], ["medium", "Medium"], ["thick", "Thick"]] },
  { key: "pad", label: "Padding", tip: "The space between the box and its text", icon: ico(`<rect x="2" y="2" width="12" height="12" rx="0.6"/><path d="M5 5h6v6H5z" stroke="#4c9bff" stroke-dasharray="1.6 1.4"/>`), values: [["small", "Small"], ["medium", "Medium"], ["large", "Large"]] },
  { key: "fill", label: "Background", tip: "A light grey behind the text, or behind the title of a title callout. Without a background there is always a border.", icon: ico(`<rect x="2" y="3" width="12" height="10" rx="0.6" fill="currentColor" fill-opacity="0.2" stroke="#4c9bff"/>`), values: [["none", "None"], ["pale", "Pale grey"], ["light", "Light grey"], ["medium", "Medium grey"]] },
];
/** One setting changed. A box with neither border nor background would vanish, so the other one steps in. */
export function changeCallout(c: Callout, key: keyof Callout, v: string): Callout {
  const n = { ...c, [key]: v } as Callout;
  if (n.border === "none" && (n.fill === "none" || n.kind === "bar" || n.kind === "rules")) { if (key === "border" && n.kind !== "bar" && n.kind !== "rules") n.fill = "light"; else n.border = "thin"; }
  return n;
}
const settingsFor = (c: Callout) => CALLOUT_SETTINGS.filter((x) => x.key !== "corners" || c.kind === "box" || c.kind === "title");
const valuesFor = (c: Callout, s: (typeof CALLOUT_SETTINGS)[number]) => s.values.filter(([v]) => !(s.key === "border" && v === "none" && (c.kind === "bar" || c.kind === "rules")));
const calloutSettings = (now: () => BlockStyles, pick: (patch: Partial<BlockStyles>) => void): Item[] => settingsFor(now().callout).map((s) => ({
  label: s.label, tip: s.tip, lead: s.icon, note: s.values.find(([v]) => v === now().callout[s.key])?.[1],
  sub: () => valuesFor(now().callout, s).map(([v, label]) => ({ label, checked: now().callout[s.key] === v, keepOpen: true, run: () => pick({ callout: changeCallout(now().callout, s.key, v) }) })),
}));
/** The settings of the callout at `pos`, for its own menu; none for other blocks. */
export function calloutItems(editor: Editor, pos: number): Item[] {
  const attrs = () => editor.state.doc.nodeAt(pos)?.attrs ?? {};
  if (!attrs().callout) return [];
  return [...calloutSettings(() => blockStyles({ ...currentTemplate()?.blocks, ...attrs().own }), (own) => editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...attrs(), own }))), SEP];
}

const CALLOUT_TIPS: Record<string, string> = { shade: "Solid light grey, with no border", box: "A thin border, with no background", title: "A box in two rows: a title above, the text below" };
const CALLOUT_ICONS: Record<string, string> = {
  shade: ico(`<rect x="2" y="3.5" width="12" height="9" rx="0.6" fill="currentColor" fill-opacity="0.22" stroke="none"/><path d="M4.5 6.7h7M4.5 9.3h5" stroke-width="1" opacity="0.7"/>`),
  box: ico(`<rect x="2" y="3.5" width="12" height="9" rx="0.6"/><path d="M4.5 6.7h7M4.5 9.3h5" stroke-width="1" opacity="0.7"/>`),
  title: ico(`<rect x="2" y="2.5" width="12" height="11" rx="0.6"/><path d="M2 6.3h12"/><path d="M4.5 4.4h4" stroke="#4c9bff"/><path d="M4.5 8.7h7M4.5 11h5" stroke-width="1" opacity="0.7"/>`),
  bar: ico(`<path d="M3 3.5v9" stroke-width="2"/><path d="M6 6h7.5M6 9.5h5.5" stroke-width="1" opacity="0.7"/>`),
  rules: ico(`<path d="M2 3.5h12M2 12.5h12"/><path d="M4 6.7h8M4 9.3h5" stroke-width="1" opacity="0.7"/>`),
};

/**
 * A title callout's first paragraph is its title. Give the block at `pos` a row for one when its
 * look asks for it, and turn the title back into plain text (or take it away, if empty) when not.
 */
export function fitTitle(editor: Editor, pos: number) {
  const n = editor.state.doc.nodeAt(pos);
  if (n?.type.name !== "textBlock") return;
  const wants = !!n.attrs.callout && blockStyles(n.attrs.own ?? {}).callout.kind === "title";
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
  if (kind === "chat") return CHAT_LOOKS.map(([v, label]) => ({ label, checked: now().chat === v, keepOpen: true, run: () => pick({ chat: v as BlockStyles["chat"] }) }));
  if (kind === "callout") return [
    ...[...CALLOUT_LOOKS.slice(0, 2), ["title", "Title callout"] as const, null, ...CALLOUT_LOOKS.slice(2)].map((x): Item => {
      if (!x) return SEP;
      const [v, label] = x as [keyof typeof CALLOUT_KINDS, string];
      return { label, tip: CALLOUT_TIPS[v], lead: CALLOUT_ICONS[v], checked: calloutKind(now().callout) === v, keepOpen: v !== "title", run: () => { pick({ callout: calloutKind(now().callout) === v ? now().callout : { ...CALLOUT_KINDS[v] } }); } };
    }),
    SEP, ...calloutSettings(now, pick),
  ];
  const row = (key: "look" | "font", list: readonly Choice[]) => list.map(([v, label]): Item => ({ label, css: key === "font" ? NOTE_CSS[v] : undefined, checked: now().note[key] === v, keepOpen: true, run: () => pick({ note: { ...now().note, [key]: v } as BlockStyles["note"] }) }));
  return [...row("look", NOTE_LOOKS), SEP, ...row("font", NOTE_LETTERING)];
}

/** Right-click choices for the list, table or set-apart block the caret is in. */
export function linkedItems(editor: Editor): Item[] {
  const at = around(editor);
  if (!at) return [];
  const { pos, kind } = at;
  const { one, all } = OWN_NAME[kind];
  const own = () => (editor.state.doc.nodeAt(pos)?.attrs.own ?? null) as Partial<BlockStyles> | null;
  const set = (v: Partial<BlockStyles> | null) => {
    const n = editor.state.doc.nodeAt(pos);
    if (n) editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...n.attrs, own: v }));
    fitTitle(editor, pos);
  };
  const now = () => blockStyles({ ...currentTemplate()?.blocks, ...own() });
  /** Any choice made here unlinks the block: it is this one's, not the book's. */
  const pick = (patch: Partial<BlockStyles>) => () => set(patch);
  const choices = (): Item[] => {
    const s = now();
    if (kind === "list") {
      const row = (key: "bullet" | "number" | "spacing", list: readonly Choice[]) => list.map(([v, label]) => ({ label, checked: s.list[key] === v, keepOpen: true, run: pick({ list: { ...now().list, [key]: v } as BlockStyles["list"] }) }));
      return [...(at.ordered ? row("number", [["decimal", "1, 2, 3"], ["alpha", "a, b, c"], ["roman", "i, ii, iii"]]) : row("bullet", [["disc", "Dot"], ["circle", "Circle"], ["square", "Square"], ["dash", "Dash"]])), SEP, ...row("spacing", [["tight", "No space between items"], ["open", "Half a line between items"]])];
    }
    if (kind === "table") {
      const row = (key: "look" | "width", list: readonly Choice[]) => list.map(([v, label]) => ({ label, checked: s.table[key] === v, keepOpen: true, run: pick({ table: { ...now().table, [key]: v } as BlockStyles["table"] }) }));
      return [...row("look", [["lines", "Line under every row"], ["rules", "Rules above and below"], ["grid", "Grid"], ["stripes", "Shaded rows"]]), SEP, ...row("width", [["auto", "As wide as its text"], ["full", "Full width"]])];
    }
    return lookChoices(kind, now, (patch) => set(patch));
  };
  const linked = !own();
  return [
    { label: "Linked to the book's style", lead: LINK_ICON, checked: linked, keepOpen: true, tip: `Linked, this ${one} changes with the Styles tab. Unlinked, it keeps the look it has.`, run: () => set(linked ? { [kind]: now()[kind] } as Partial<BlockStyles> : null) },
    { label: `Look of this ${one}`, lead: LOOK_ICON, sub: choices },
    ...(linked || (kind === "callout" && now().callout.kind === "title") ? [] : [{ label: `Use this look for all ${all}`, lead: ALL_ICON, tip: `Changes the book's style, and links this ${one} to it again. Other unlinked ${all} stay as they are.`, run: () => {
      const v = own();
      if (!v) return;
      editTemplate((t) => { t.blocks = { ...t.blocks, ...v }; });
      set(null);
      toast(`All linked ${all} now look like this one.`);
    } } as Item]),
    SEP,
  ];
}

// ------------------------------------------------------------------ chapter headings

const PARTS: { key: keyof HeadingComponent; name: string; values: readonly (readonly [string | number, string])[] }[] = [
  { key: "labelFormat", name: "Number", values: [["words", "One, two, three"], ["numerals", "1, 2, 3"], ["roman", "I, II, III"], ["none", "No number"]] },
  { key: "labelStyle", name: "Number style", values: [["small-caps", "Small capitals"], ["numeral-large", "Large"], ["caps-tracked", "Spaced capitals"], ["italic", "Italic"]] },
  { key: "titleStyle", name: "Title style", values: [["italic", "Italic"], ["regular", "Upright"], ["bold", "Bold"], ["large", "Large"], ["caps-tracked", "Spaced capitals"]] },
  { key: "align", name: "Alignment", values: [["center", "Centred"], ["left", "Left"], ["right", "Right"]] },
  { key: "rule", name: "Rule under the number", values: [["none", "None"], ["short", "Short"], ["long", "Full width"]] },
  { key: "sink", name: "Space above", values: [[0, "None"], [12, "Small"], [22, "Medium"], [34, "Large"], [50, "Half the page"]] },
];

/** Right-click choices for one chapter's heading. */
export function linkedHeadingItems(s: Section): Item[] {
  if (s.kind !== "chapter" || s.hideHeading) return [];
  const now = () => s.ownHeading ?? templateHeading();
  const done = () => { emit("outline"); changed(); };
  const set = (h: HeadingComponent | undefined) => { s.ownHeading = h && structuredClone(h); done(); };
  const own = !!s.ownHeading;
  const name = `Heading of \u201C${sectionName(s)}\u201D`;
  return [
    { label: "Linked to the book's style", lead: LINK_ICON, checked: !own, keepOpen: true, tip: "Linked, this heading changes with the Styles tab. Unlinked, it keeps the look it has.", run: () => set(own ? undefined : now()) },
    { label: "Look of this heading", lead: LOOK_ICON, sub: () => [
      ...[...S.library.components, ...S.options.builtInComponents].filter((c): c is HeadingComponent => c.kind === "heading").map((c) => ({ label: c.name, checked: now().id === c.id, keepOpen: true, run: () => set(c) })),
      SEP,
      ...PARTS.map((p) => ({ label: p.name, note: p.values.find(([v]) => v === now()[p.key])?.[1] ?? "", sub: () => p.values.map(([v, label]) => ({ label, checked: now()[p.key] === v, keepOpen: true, run: () => set({ ...now(), id: "own", name, builtIn: false, [p.key]: v } as HeadingComponent) })) })),
    ] },
    ...(own ? [
      { label: "Use this look for all chapters", lead: ALL_ICON, tip: "Changes the book's style, and links this heading to it again. Other unlinked headings stay as they are.", run: () => { const id = keepHeading(s.ownHeading!, name); editTemplate((t) => { t.heading = id; }); set(undefined); toast("All linked chapters now have this heading."); } },
      { label: "Save as a heading style", lead: ICONS.heading, tip: "Adds it to the chapter headings in the Styles tab, where it can be renamed.", run: () => { const id = keepHeading(s.ownHeading!, name); set({ ...s.ownHeading!, id }); toast(`Saved under Chapter headings as \u201C${name}\u201D.`); } },
    ] as Item[] : []),
    SEP,
  ];
}
