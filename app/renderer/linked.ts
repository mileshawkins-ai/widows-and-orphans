/**
 * Linked looks: a list, a table, a set-apart block or a chapter heading follows the book's style
 * (the Styles tab) until it is unlinked. Unlinked, it keeps a look of its own, which can then be
 * given to the whole book, or in a heading's case also saved under a name.
 */
import type { Editor } from "@tiptap/core";
import type { Section } from "../../src/model/types.js";
import { blockStyles, OWN_NAME, ownKind, type BlockStyles, type OwnKind } from "../../src/themes/block-styles.js";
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
const LOOKS: Record<"callout" | "note" | "letter" | "chat", readonly Choice[]> = {
  callout: [["shade", "Shaded"], ["box", "Box"], ["bar", "Rule at the side"], ["rules", "Rules above and below"]],
  note: [["hand", "Handwriting"], ["italic", "Italic"], ["card", "Card"]],
  letter: [["plain", "Plain"], ["italic", "Italic"], ["hand", "Handwriting"]],
  chat: [["bubbles", "Bubbles"], ["outline", "Outlined bubbles"], ["plain", "Plain text"]],
};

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
    return LOOKS[kind].map(([v, label]) => ({ label, checked: s[kind] === v, keepOpen: true, run: pick({ [kind]: v } as Partial<BlockStyles>) }));
  };
  const linked = !own();
  return [
    { label: "Linked to the book's style", lead: LINK_ICON, checked: linked, keepOpen: true, tip: `Linked, this ${one} changes with the Styles tab. Unlinked, it keeps the look it has.`, run: () => set(linked ? { [kind]: now()[kind] } as Partial<BlockStyles> : null) },
    { label: `Look of this ${one}`, lead: LOOK_ICON, sub: choices },
    ...(linked ? [] : [{ label: `Use this look for all ${all}`, lead: ALL_ICON, tip: `Changes the book's style, and links this ${one} to it again. Other unlinked ${all} stay as they are.`, run: () => {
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
