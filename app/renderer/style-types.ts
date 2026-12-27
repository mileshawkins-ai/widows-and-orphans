/**
 * The kinds of element a book's design is made of, in the groups the Styles tab lists them in.
 * Each has what its page there needs: the values it stands for in a template, a gallery of
 * ready-made combinations of them, the settings one by one, and a sample to draw it with.
 */
import type { TemplateSpec, FontId, SceneBreakComponent, HeadingComponent } from "../../src/themes/templates.js";
import { BLOCK_STYLE_DEFAULTS, blockStyles, bookParts, CALLOUT_KINDS, type BlockStyles, type OwnKind } from "../../src/themes/block-styles.js";
import { PART_DEFAULT, SECTION_PARTS, type SectionStyles, type SectionType } from "../../src/themes/section-styles.js";
import type { TypeSpec, TypeSpecs } from "../../src/themes/type-spec.js";
import { tidySpecs } from "../../src/themes/type-spec.js";
import type { ElementKind } from "../../src/model/instances.js";
import type { Block, Inline, Section, TextBlock } from "../../src/model/types.js";
import { calloutChoices, changeCallout, listSettings, SETTINGS } from "./linked.js";
import { S, changed, settings } from "./state.js";
import { inUse, mineOf } from "./style-design.js";
import { allComponents, project } from "./project-styles.js";
import { textDefaults } from "./book-tab.js";

/** The values of a type, by the key of each setting; its type details beside them. */
export interface Value { type?: TypeSpecs; [key: string]: any }
export interface Preset { name: string; value: Value; tip?: string }
export interface Choice {
  key: string; label: string; tip?: string; icon?: string; values: readonly (readonly [string | number | boolean, string, icon?: string])[];
  /** Instead of values: a number on a slider, or words to type. */
  range?: { min: number; max: number; step: number; unit: string };
  text?: { placeholder: string; picks?: string[] };
}
/** A part of an element whose type can be designed; `sel` finds it in the sample. */
export interface Part { id: string; name: string; sel: string; para?: string; pseudo?: string; without?: (keyof TypeSpec)[] }
/** What a sample shows: blocks set in the text, a whole opening on its page, or a spread with its headers. */
export type Sample = { blocks: Block[] } | { page: Section } | { spread: true; one?: boolean };

export interface StyleType {
  id: string;
  group: string;
  name: string;
  /** For the (i) beside its name. */
  note: string;
  /** What to count in the manuscript and step through. */
  kind?: ElementKind;
  get(t: TemplateSpec): Value;
  set(t: TemplateSpec, v: Value): void;
  galleries(): { title: string; presets: Preset[] }[];
  settings(v: Value): Choice[];
  /** One value changed, where others have to follow. */
  change?(v: Value, key: string, to: string): Value;
  sample: Sample;
  /** A shorter one for the tiles of its gallery. */
  tile?: Sample;
  /** Kept in the book's own settings instead of its template. */
  put?(v: Value): void;
  /** How the sample's text is set, for the types that change that. */
  text?(v: Value): { size?: number; line?: number };
  /** The parts whose type can be designed; none = only its settings. */
  parts?: Part[];
  /** The type on whose page it stands, below that one's own styles; it has no line of its own in the list. */
  inside?: string;
}

export const GROUPS: { id: string; name: string }[] = [
  // A line of its own, without a list under it: the page the Styles tab opens with.
  { id: "home", name: "Templates" },
  { id: "book", name: "Content" },
  { id: "sections", name: "Navigation" },
  { id: "tblocks", name: "Blocks" },
  { id: "breaks", name: "Breaks and pictures" },
];

// ------------------------------------------------------------------ samples

const t = (text: string, ...marks: ("italic" | "bold")[]): Inline => ({ type: "text", text, ...(marks.length ? { marks } : {}) }) as Inline;
const p = (text: string, more: object = {}): Block => ({ type: "paragraph", content: [t(text)], ...more }) as Block;
const LEAD = p("The road ran out of the town and down to the flats.");
const GAP = { type: "spacer", size: 0.5 } as Block;
const MORE = "Nobody walked it after dark, and nobody said why. The tide came in faster than a man could run, and it made no sound at all.";
const tblock = (more: Partial<TextBlock>, ...blocks: Block[]): Block => ({ type: "text-block", blocks, ...more }) as Block;
const items = (ordered: boolean): Block => ({ type: "list", ordered, items: ["A lantern", "Two days\u2019 bread", "The ledger"].map((x) => [p(x)]) }) as Block;
const cell = (text: string) => ({ blocks: [p(text)] });
const TABLE = { type: "table", headerRows: 1, rows: [["Tide", "Time"], ["High", "05.40"], ["Low", "11.52"], ["High", "18.06"]].map((r) => r.map(cell)) } as Block;
const section = (kind: Section["kind"], matter: Section["matter"], title: string, more: Partial<Section> = {}): Section => ({ id: "sample", kind, matter, title, inToc: true, blocks: [], ...more });
const OPENING = [p("The road ran out of the town and down to the flats, where the tide came in faster than a man could walk. Mara had crossed it twice, both times with her grandfather."), p(MORE), p("She set the lantern on the wall and waited for the bell.")];
const TEXT: Sample = { blocks: [p(MORE), p("She set the lantern on the wall and waited for the bell.")] };
const CHAPTER = section("chapter", "body", "The Salt Road", { label: "7", blocks: OPENING });

// ------------------------------------------------------------------ the kinds

const face = (name: string, value: object, tip?: string): Preset => ({ name, value: value as Value, tip });
type LookKind = Exclude<OwnKind, "chat">;

/** A kind that has a look in the block styles: ready-made ones differ from the defaults by what is named. */
function look(kind: LookKind, id: string, group: string, name: string, note: string, sample: Block[], presets: [string, object, string?][], more: Partial<StyleType> = {}): StyleType {
  const base = BLOCK_STYLE_DEFAULTS[kind] as unknown as Value;
  return {
    id, group, name, note, kind: kind as ElementKind, sample: { blocks: sample },
    get: (s) => ({ ...(blockStyles(s.blocks)[kind] as unknown as Value) }),
    set: (s, v) => { s.blocks = { ...s.blocks, [kind]: v } as Partial<BlockStyles>; },
    galleries: () => [{ title: "Styles", presets: presets.map(([n, v, tip]) => face(n, { ...base, ...v }, tip)) }],
    settings: () => (kind === "callout" || kind === "list" ? [] : SETTINGS[kind]) as Choice[],
    parts: partsOf(kind),
    ...more,
  };
}

const PART_NAMES: Record<string, string> = { main: "Text", title: "Title", head: "Heading row", signature: "Signature", name: "Name", by: "Attribution", caption: "Caption", bullets: "Items", numbers: "Items", second: "Second line", count: "Number" };
const NO_BLOCK: (keyof TypeSpec)[] = ["left", "right", "before", "after", "gap"];
/** What makes no sense for a part, or is another setting's. */
const WITHOUT: Record<string, (keyof TypeSpec)[]> = {
  "table.main": [...NO_BLOCK, "first"], "table.head": [...NO_BLOCK, "first"], "list.bullets": ["first", "gap"], "list.numbers": ["first", "gap"], "chat.main": ["align", "shade", "first", "left", "right", "gap", "before"], "chat.name": ["align", "first", "gap"], "aligned.main": ["align"],
  "callout.main": ["left", "right"], "callout.title": [...NO_BLOCK, "first"], "note.signature": ["first", "gap"], "quote.by": ["first", "gap"], "verse.main": ["align", "first", "gap", "hyphens"], "picture.caption": ["first", "gap"], "scene.main": [...NO_BLOCK, "first"], "scene.second": [...NO_BLOCK, "first"], "scene.count": [...NO_BLOCK, "first"], "number.main": ["first", "gap", "hyphens", "left", "right"], "sub1.main": ["gap", "first"], "sub2.main": ["gap", "first"], "sub3.main": ["gap", "first"],
};
const partsOf = (kind: OwnKind): Part[] => Object.entries(bookParts(kind)).map(([id, p]) => ({ id, name: /^sub|number/.test(kind) ? "Heading" : kind === "chat" && id === "main" ? "Messages" : kind === "table" && id === "main" ? "Cells" : PART_NAMES[id], ...p, without: WITHOUT[`${kind}.${id}`] }));
const sectionPart = (k: SectionType, id: string, name: string, without: (keyof TypeSpec)[] = ["gap", "first"], pseudo?: string): Part => ({ id, name, ...SECTION_PARTS[k][id], without, pseudo, ...(pseudo ? { sel: SECTION_PARTS[k][id].sel.replace(pseudo, "") } : {}) });
/** The same type with its details, which stand beside the settings of sections. */
const typed = (k: SectionType, parts: Part[], x: StyleType): StyleType => ({
  ...x, parts, get: (s) => ({ ...x.get(s), type: s.sections?.types?.[k] }),
  set: (s, { type, ...v }) => { x.set(s, v); secs(s, { types: { ...s.sections?.types, [k]: tidySpecs(type as TypeSpecs) } }); },
});
const CHAR_ONLY: (keyof TypeSpec)[] = [...NO_BLOCK, "align", "first", "hyphens", "leading"];

const LETTERED: [string, object][] = [["The book\u2019s text", {}], ["Italic", { face: "italic" }], ["Sans serif", { face: "sans" }], ["Small", { size: "small" }], ["Small sans serif", { face: "sans", size: "small" }], ["Large", { size: "large" }]];
const SUBS: [string, object, string?][] = [["The template\u2019s", {}], ["Upright", { look: "upright" }], ["Italic", { look: "italic" }], ["Bold", { look: "bold" }], ["Small capitals", { look: "small-caps" }], ["Spaced capitals", { look: "caps", size: "small" }], ["Large and bold", { look: "bold", size: "large" }], ["Bold with a rule", { look: "bold", rule: "below" }]];
const HEADS = [["author", "Author"], ["title", "Book title"], ["chapter", "Chapter title"], ["none", "Nothing"]] as const;
const fonts = (key: string): Preset[] => S.options.fonts.map((f) => face(f.family, { [key]: f.id }, f.note));
const own = (kind: string) => allComponents().filter((c): c is HeadingComponent | SceneBreakComponent => c.kind === kind);
const named = (kind: string, key: string): Preset[] => own(kind).filter((c) => c.builtIn).map((c) => face(c.name, { [key]: c.id }));
const secs = (s: TemplateSpec, part: Partial<SectionStyles>) => { s.sections = { ...s.sections, ...part }; };
const sub = (s: TemplateSpec) => s.sections?.subtitle ?? { style: "italic", size: "normal" };
const images = (s: TemplateSpec) => s.images ?? { border: "none", caption: "italic", width: 100 };

/** The running text as a whole, its paragraphs included. */
export const BODY: StyleType = {
  id: "body", group: "book", name: "Body text", note: "The running text of the book: its typeface, size, line spacing and paragraphs, and what runs along the top and foot of its pages. Everything else is measured by its size, so headings and notes grow with it.",
  parts: [{ id: "main", name: "Text", sel: ".lb-body > p", para: ".lb-body > p + p", without: ["caps", "shade", "left", "right", "before", "after", "italic"] }],
  get: (s) => ({ font: s.bodyFont, size: settings().fontSize ?? textDefaults().fontSize, line: settings().lineHeight ?? textDefaults().lineHeight, paragraphs: s.paragraphs, type: s.sections?.types?.body }),
  set: (s, v) => { s.bodyFont = v.font as FontId; s.paragraphs = v.paragraphs as TemplateSpec["paragraphs"]; secs(s, { types: { ...s.sections?.types, body: tidySpecs(v.type as TypeSpecs) } }); },
  put: (v) => { settings().fontSize = v.size === textDefaults().fontSize ? undefined : Number(v.size); settings().lineHeight = v.line === textDefaults().lineHeight ? undefined : Number(v.line); },
  text: (v) => ({ size: Number(v.size), line: Number(v.line) }),
  galleries: () => [{ title: "Styles", presets: S.options.fonts.map((f) => face(f.family, { font: f.id }, f.note)) },
    { title: "Paragraphs", presets: [face("Indented", { paragraphs: "indented" }, "The first line steps in, usual in fiction"), face("Spaced", { paragraphs: "spaced" }, "A gap between paragraphs and no indent, usual in non-fiction")] }], settings: () => [], tile: TEXT,
  sample: { blocks: [p("The road ran out of the town and down to the flats, where the tide came in faster than a man could walk. Mara had crossed it twice, both times with her grandfather."), p(MORE), p("She set the lantern on the wall and waited for the bell. It never came."), p("At 05.40 the office lamp went out, and the first of the fishermen came down to the difficult part of the path.")] },
};
/** Headers and page numbers: one style, kept as two parts of the template. */
const RUNNING: (keyof TypeSpec)[] = [...NO_BLOCK, "align", "first", "hyphens", "leading"];
const HEADERS: StyleType = {
  id: "headers", group: "book", inside: "body", name: "Headers & footers", note: "What runs along the top of left and right pages, and where the page number goes. The number of a single page can be hidden by right-clicking the page in the preview.",
  parts: [sectionPart("headers", "main", "Header", RUNNING), { ...sectionPart("folios", "main", "Page number", [...RUNNING, "words"]), id: "folio" }],
  get: (s) => ({ ...s.runningHeads, type: tidySpecs({ main: s.sections?.types?.headers?.main ?? {}, folio: s.sections?.types?.folios?.main ?? {} }) }),
  set: (s, { type, ...v }) => {
    s.runningHeads = { ...s.runningHeads, ...v } as TemplateSpec["runningHeads"];
    secs(s, { types: { ...s.sections?.types, headers: tidySpecs({ main: type?.main ?? {} }), folios: tidySpecs({ main: type?.folio ?? {} }) } });
  },
  galleries: () => [{ title: "Styles", presets: ([["Author, title", "author", "title"], ["Author, chapter", "author", "chapter"], ["Title, chapter", "title", "chapter"], ["Chapter on both", "chapter", "chapter"], ["Chapter on the right", "none", "chapter"], ["None", "none", "none"]] as const).map(([n, verso, recto]) => face(n, { verso, recto })) }],
  settings: () => [{ key: "verso", label: "Header, left page", values: HEADS }, { key: "recto", label: "Header, right page", values: HEADS }, { key: "folio", label: "Page numbers", values: [["bottom-center", "Bottom centre"], ["top-outside", "Top, outside"]] }],
  sample: { spread: true },
};

export const TYPES: StyleType[] = [
  // ---- the whole book
  { id: "template", group: "home", name: "Templates", note: "A starting point for the whole design; every part of it can then be changed in the list on the left. What you change belongs to this project, until you save it to the style library. Point at a picture and use its arrows to see other parts of a book in that template.",
    get: () => ({}), set: () => {}, galleries: () => [], settings: () => [], sample: { page: CHAPTER } },
  BODY,
  HEADERS,

  // ---- chapters and sections
  { id: "headings", group: "sections", name: "Chapter headings", kind: "heading", note: "The design of each chapter\u2019s opening.",
    get: (s) => ({ heading: s.heading }), set: (s, v) => { s.heading = String(v.heading); },
    galleries: () => [{ title: "Styles", presets: named("heading", "heading") }],
    settings: () => [], sample: { page: CHAPTER } },
  typed("subtitle", [sectionPart("subtitle", "main", "Subtitle")], { id: "subtitles", group: "sections", inside: "headings", name: "Chapter subtitles", kind: "subtitle", note: "The line under a chapter\u2019s title, where it has one.",
    get: (s) => ({ ...sub(s) }), set: (s, v) => secs(s, { subtitle: v as unknown as SectionStyles["subtitle"] }),
    galleries: () => [{ title: "Styles", presets: [face("Italic", { style: "italic", size: "normal" }), face("Upright", { style: "regular", size: "normal" }), face("Small capitals", { style: "small-caps", size: "normal" }), face("Spaced capitals", { style: "caps", size: "normal" }), face("Large italic", { style: "italic", size: "large" }), face("Small spaced capitals", { style: "caps", size: "small" })] }],
    settings: () => [{ key: "style", label: "Lettering", values: [["italic", "Italic"], ["regular", "Upright"], ["small-caps", "Small capitals"], ["caps", "Spaced capitals"]] }, { key: "size", label: "Size", values: [["small", "Small"], ["normal", "Text size"], ["large", "Large"]] }],
    sample: { page: section("chapter", "body", "The Salt Road", { label: "7", subtitle: "In which the tide turns", blocks: OPENING }) } }),
  typed("opening", [sectionPart("opening", "cap", "First letter", [...CHAR_ONLY, "size", "tracking", "words", "kerning", "ligatures", "caps", "tabular"], "::first-letter"), sectionPart("opening", "line", "First line", [...CHAR_ONLY, "size"], "::first-line")], { id: "opening", group: "sections", inside: "headings", name: "First paragraphs", kind: "opening", note: "How each chapter\u2019s first paragraph begins, and the first one after a scene break.",
    get: (s) => ({ dropCap: s.dropCap, leadIn: s.leadIn, afterBreak: s.sections?.afterBreak ?? "flush" }),
    set: (s, v) => { s.dropCap = Number(v.dropCap) as TemplateSpec["dropCap"]; s.leadIn = !!v.leadIn; if (s.sections?.afterBreak || v.afterBreak !== "flush") secs(s, { afterBreak: (v.afterBreak === "flush" ? undefined : v.afterBreak) as SectionStyles["afterBreak"] }); },
    galleries: () => [{ title: "Styles", presets: [face("Plain", { dropCap: 0, leadIn: false }), face("Small capitals", { dropCap: 0, leadIn: true }), face("Drop cap, 2 lines", { dropCap: 2, leadIn: false }), face("Drop cap, 3 lines", { dropCap: 3, leadIn: false }), face("2 lines and small capitals", { dropCap: 2, leadIn: true }), face("3 lines and small capitals", { dropCap: 3, leadIn: true })] }],
    settings: () => [{ key: "dropCap", label: "Drop cap", values: [[0, "None"], [2, "2 lines"], [3, "3 lines"]] }, { key: "leadIn", label: "First line", values: [[false, "Normal"], [true, "Small capitals"]] }, { key: "afterBreak", label: "After a scene break", values: [["flush", "No indent"], ["indent", "Indented"], ["small-caps", "Small capitals"], ["drop-cap", "Drop cap"]] }],
    sample: { page: section("chapter", "body", "", { hideHeading: true, blocks: [OPENING[0], p(MORE), { type: "scene-break" } as Block, p("By morning the lantern was gone. Mara stood on the wall and counted the steps of the tide, as she had been taught."), OPENING[2]] }) } }),
  typed("parts", [sectionPart("parts", "label", "Number"), sectionPart("parts", "title", "Title")], { id: "parts", group: "sections", name: "Parts and volumes", kind: "part", note: "The page that opens each part or volume. A single part can have a layout of its own: choose it above its page in the editor. Which page they begin on is set in the Book tab.",
    get: (s) => ({ ...(s.sections?.parts ?? PART_DEFAULT) }), set: (s, v) => secs(s, { parts: v as unknown as SectionStyles["parts"] }),
    galleries: () => [{ title: "Styles", presets: [face("As the template", { look: "style" }), face("Large numeral", { look: "numeral" }), face("Flush left, ruled", { look: "left" }), face("Spaced capitals", { look: "capitals" }), face("Title only", { look: "title-only" })] }],
    settings: () => [{ key: "number", label: "Number", values: [["words", "One, two, three"], ["numerals", "1, 2, 3"], ["roman", "I, II, III"]] }, { key: "place", label: "Place on the page", values: [["top", "Top"], ["upper", "Upper third"], ["middle", "Middle"]] }],
    sample: { page: section("part", "body", "The Coast", { label: "1" }) } }),
  typed("matter", [sectionPart("matter", "main", "Heading")], { id: "matter", group: "sections", name: "Front and back matter", kind: "matter", note: "Headings of the pages before and after the story, such as the foreword, contents, acknowledgements and about the author. Each page can also have a layout of its own: choose it above the page in the editor.",
    get: (s) => ({ matter: s.sections?.matter ?? "style" }), set: (s, v) => secs(s, { matter: (v.matter === "style" ? undefined : v.matter) as SectionStyles["matter"] }),
    galleries: () => [{ title: "Styles", presets: [face("As the template", { matter: "style" }), face("Italic", { matter: "italic" }), face("Spaced capitals", { matter: "capitals" }), face("Bold, left", { matter: "left" })] }],
    settings: () => [], sample: { page: section("acknowledgements", "back", "Acknowledgements", { blocks: [p("Thanks are due first to the harbour office at Aldwick, whose tide tables were lent without question and returned late."), p(MORE)] }) } }),

  // ---- subheadings
  { id: "headfont", group: "book", name: "Headings and subheadings", note: "The typeface of chapter headings, subheadings, parts, and the pages before and after the story, then the style of each level of subheading. How a chapter opens is under Chapter headings.",
    get: (s) => ({ headingFont: s.headingFont }), set: (s, v) => { s.headingFont = v.headingFont as FontId; },
    galleries: () => [{ title: "Styles", presets: fonts("headingFont") }], settings: () => [], sample: { page: CHAPTER } },
  ...([1, 2, 3] as const).map((n) => ({ ...look(`sub${n}`, `sub${n}`, "book", `Subheadings ${n}`, "Headings within a chapter. Their typeface is the one chosen above, unless a style here has its own.", [{ type: "heading", level: n + 1, content: [t("Across the flats")] } as Block, p(MORE)], SUBS), inside: "headfont" })),

  // ---- text blocks
  look("text", "tblock", "tblocks", "Text block", "A passage kept together as a block, with no box or special look.", [LEAD, GAP, tblock({}, p("Bring the lantern. Bring the ledger, too, and tell no one at the harbour."))], LETTERED),
  look("aligned", "aligned", "tblocks", "Alignment block", "Text blocks aligned left, right or centred.", [LEAD, GAP, tblock({ align: "center" }, p("Closed until the spring tide. Ask at the harbour office."))], LETTERED),
  look("inset", "inset", "tblocks", "Inset block", "Text blocks set in from both margins.", [LEAD, GAP, tblock({ indent: 1, indentRight: 1 }, p("Bring the lantern. Bring the ledger, too, and tell no one at the harbour."))], LETTERED),
  look("quote", "quote", "tblocks", "Quote block", "Longer passages quoted from elsewhere, set in from the text.", [LEAD, { type: "blockquote", blocks: [p("The sea gives nothing back that it has once been lent, and asks for no receipt.")] } as Block],
    [["Set in", {}], ["Italic", { face: "italic" }], ["Rule at the side", { mark: "bar" }], ["Between rules", { mark: "rules" }], ["Wide margins, small", { size: "small", margins: "wide" }], ["Italic between rules", { face: "italic", mark: "rules", margins: "wide" }], ["Sans serif, rule at the side", { face: "sans", size: "small", mark: "bar", margins: "narrow" }]]),
  look("verse", "verse", "tblocks", "Verse block", "Poems and songs, line by line.", [LEAD, { type: "verse", lines: [[t("Lend the tide a lantern,")], [t("lend the tide a line,")], [t("all that\u2019s hers is hers alone")], [t("and none of it is mine.")]] } as Block],
    [["Indented", {}], ["Deeply indented", { place: "deep" }], ["Centred", { place: "center" }], ["Italic", { face: "italic" }], ["Italic, centred", { face: "italic", place: "center" }], ["Small", { size: "small" }]]),
  look("callout", "callout", "tblocks", "Callouts", "Boxes and rules that set a passage apart: a tip, a warning, a summary. They can have a shadow, and a field for a title.", [LEAD, GAP, tblock({ callout: true }, p("Mind the tide", { role: "callout-title" }), p("Never cross after the second bell."))], [],
    { galleries: () => [{ title: "Styles", presets: [face("Solid box", CALLOUT_KINDS.shade), face("Hollow box", CALLOUT_KINDS.box), face("Rule at the side", CALLOUT_KINDS.bar), face("Rules above and below", CALLOUT_KINDS.rules),
      face("Rounded, solid", { ...CALLOUT_KINDS.shade, corners: "round" }), face("Rounded, hollow", { ...CALLOUT_KINDS.box, corners: "round" }), face("Shaded, rule at the side", { ...CALLOUT_KINDS.bar, border: "thick", fill: "pale" }), face("Heavy rules, roomy", { ...CALLOUT_KINDS.rules, border: "medium", pad: "large" }),
      face("Soft shadow", { ...CALLOUT_KINDS.box, corners: "round", shadow: "soft" }), face("Solid shadow", { ...CALLOUT_KINDS.box, shadow: "solid" }), face("Title in a band", CALLOUT_KINDS.title), face("Title above the text", { ...CALLOUT_KINDS.shade, title: "above" })] }],
      settings: (v) => calloutChoices(v as unknown as BlockStyles["callout"]) as unknown as Choice[],
      change: (v, key, to) => changeCallout(v as unknown as BlockStyles["callout"], key as keyof BlockStyles["callout"], to) as unknown as Value }),
  look("note", "note", "tblocks", "Written notes", "Handwritten notes, letters, emails and cards.", [tblock({ look: "note" }, p("Dear Mara,"), p("Gone to the island. Don\u2019t wait up."), p("T.", { role: "signature" }))],
    [["Handwritten note", {}], ["Flowing hand", { font: "flowing" }], ["Handwritten letter", { look: "letter", font: "neat" }], ["Typed letter", { look: "letter", font: "type" }], ["Letter in italics", { look: "letter", font: "italic" }], ["Letter in the book\u2019s typeface", { look: "letter", font: "book" }], ["Handwritten card", { look: "card", font: "hand" }], ["Typed card", { look: "card", font: "type" }]]),
  { id: "chat", group: "tblocks", name: "Conversations", kind: "chat", note: "Messages between two or more people.",
    parts: partsOf("chat"), get: (s) => ({ ...blockStyles(s.blocks).chat }), set: (s, v) => { s.blocks = { ...s.blocks, chat: v as unknown as BlockStyles["chat"] }; },
    galleries: () => [{ title: "Styles", presets: [face("Bubbles", { look: "bubbles" }), face("Outlined bubbles", { look: "outline" }), face("Plain text", { look: "plain" })] }],
    settings: () => [], sample: { blocks: [tblock({ look: "chat" }, p("Tomas", { role: "attribution" }), p("Where are you?"), p("On the road", { align: "right" }), p("Turn back. The bell has gone."))] } },

  // ---- lists and tables
  look("list", "bullets", "tblocks", "Bulleted lists", "The space between items is shared with numbered lists.", [items(false)], [],
    { kind: "bullets", parts: partsOf("list").filter((p) => p.id === "bullets"), galleries: () => [{ title: "Styles", presets: [["Dots", "disc", "tight"], ["Circles", "circle", "tight"], ["Squares", "square", "tight"], ["Dashes", "dash", "tight"], ["Dots, spaced", "disc", "open"], ["Dashes, spaced", "dash", "open"]].map(([n, bullet, spacing]) => face(n, { bullet, spacing })) }], settings: () => listSettings(false) as Choice[] }),
  look("list", "numbers", "tblocks", "Numbered lists", "The space between items is shared with bulleted lists.", [items(true)], [],
    { kind: "numbers", parts: partsOf("list").filter((p) => p.id === "numbers"), galleries: () => [{ title: "Styles", presets: [["1, 2, 3", "decimal", "tight"], ["a, b, c", "alpha", "tight"], ["i, ii, iii", "roman", "tight"], ["1, 2, 3, spaced", "decimal", "open"], ["a, b, c, spaced", "alpha", "open"], ["i, ii, iii, spaced", "roman", "open"]].map(([n, number, spacing]) => face(n, { number, spacing })) }], settings: () => listSettings(true) as Choice[] }),
  look("table", "table", "tblocks", "Tables", "Lines, shading and width of every table.", [TABLE],
    [["Line under every row", {}], ["Rules above and below", { look: "rules" }], ["Grid", { look: "grid" }], ["Shaded rows", { look: "stripes" }], ["Rules, full width", { look: "rules", width: "full" }], ["Shaded, full width", { look: "stripes", width: "full" }]]),
  look("scene", "scene", "tblocks", "Scene headers", "A place, a time or a few words that open a new scene within a chapter: London, 1987, Before, The next day. They can also be numbered.", [LEAD, tblock({ look: "scene" }, p("London, 1987")), p("By morning the lantern was gone, and so was the wall it had stood on.")],
    [["Lines above and below", {}], ["Short lines", { look: "short" }], ["Box", { look: "box" }], ["Bold, line below", { look: "below", letter: "bold", align: "left" }], ["Bold", { look: "none", letter: "bold" }], ["Italic", { look: "none", letter: "italic" }], ["Italic, on the left", { look: "none", letter: "italic", align: "left" }], ["Small capitals", { look: "none" }], ["Between dashes", { look: "dashes", letter: "book" }], ["Shaded band", { look: "shade", letter: "caps", size: "small" }], ["Numbered", { look: "none", figures: "arabic" }], ["Numbered, in a line", { look: "short", figures: "arabic", numberAt: "beside" }]]),

  // ---- breaks and numbers
  look("ornament", "breaks", "breaks", "Ornamental breaks", "The ornament between scenes within a chapter.", [LEAD, { type: "scene-break" } as Block, p("By morning the lantern was gone.")], [],
    { get: (s) => ({ ornament: s.sceneBreak, ...(blockStyles(s.blocks).ornament as unknown as Value) }), set: (s, { ornament, ...v }) => { s.sceneBreak = String(ornament); s.blocks = { ...s.blocks, ornament: v as unknown as BlockStyles["ornament"] }; },
      galleries: () => [{ title: "Styles", presets: named("scene-break", "ornament") }] }),
  look("line", "line", "breaks", "Horizontal lines", "Plain lines across the text. Whether one is solid, dotted or dashed, and how long, is set in its own menu.", [LEAD, { type: "divider", width: "half" } as Block, p("By morning the lantern was gone.")],
    [["Fine, grey", {}], ["Thin, black", { weight: "thin", shade: "black" }], ["Medium, grey", { weight: "medium" }], ["Medium, black", { weight: "medium", shade: "black" }], ["Thick, grey", { weight: "thick" }], ["Thick, black, roomy", { weight: "thick", shade: "black", space: "large" }]]),
  look("number", "number", "breaks", "Internal numbers", "Numbers that divide a chapter into sections.", [{ type: "internal-number" } as Block, p("By morning the lantern was gone, and so was the wall it had stood on.")],
    [["Between two rules", {}], ["The number alone", { look: "plain" }], ["Between dashes", { look: "dashes" }], ["In a box", { look: "box" }], ["Roman, alone", { look: "plain", figures: "roman" }], ["Roman, between rules", { figures: "roman" }], ["In words, small", { look: "plain", figures: "words", size: "small" }], ["Large, on the left", { look: "plain", size: "large", align: "left" }]]),

  // ---- pictures
  look("picture", "images", "breaks", "Pictures", "How pictures in the text are framed, captioned and sized. Full-page pictures are set in each entry\u2019s settings.", [{ type: "figure", assetId: "sample", alt: "", caption: [t("The harbour at low water, 1903")] } as Block], [],
    { get: (s) => { const p = blockStyles(s.blocks).picture; return { corners: p.corners, type: p.type, ...images(s) }; },
      set: (s, { corners, type, ...im }) => { s.images = { ...im, width: Number(im.width) } as TemplateSpec["images"]; s.blocks = { ...s.blocks, picture: { ...blockStyles(s.blocks).picture, corners: corners as "square", type: type as TypeSpecs | undefined } }; },
      galleries: () => [{ title: "Styles", presets: [["Plain", "none", "square", "italic"], ["Thin line", "hairline", "square", "italic"], ["Line with a gap", "frame", "square", "italic"], ["Rounded corners", "none", "round", "italic"], ["Thin line, small capitals", "hairline", "square", "small-caps"], ["Line with a gap, caption left", "frame", "square", "plain-left"]].map(([n, border, corners, caption]) => face(n, { border, corners, caption })) }],
      settings: () => [...SETTINGS.picture as Choice[], { key: "width", label: "Largest width", values: [[100, "Full width"], [75, "75%"], [50, "50%"]] }] }),
];
/** What says most about a type as it is now, for its line in the sidebar; nothing where it is as usual. */
export function detailOf(x: StyleType, s: TemplateSpec): string {
  if (x.id === "template") return s.name;
  const now = x.get(s), g = x.galleries()[0].presets.find((p) => Object.entries(p.value).every(([k, v]) => now[k] === v));
  const mine = mineOf(x).find((m) => inUse(x, s, m.value));
  if (mine) return mine.name;
  const here = project().components.find((c) => c.id === now.heading || c.id === now.sceneBreak);
  if (here) return here.name;
  if (x === BODY) return `${g?.name.replace(/^EB /, "")}, ${+Number(now.size).toFixed(2)} pt`;
  if (!g || now.type) return "Custom";
  return /^(The|As) (the )?(template|book)/.test(g.name) ? "" : g.name.replace(/^EB /, "");
}
/** What stands on the page of a type: itself, then those kept inside it. */
export const pageOf = (id: string): StyleType[] => { const x = typeOf(id), top = x.inside ?? x.id; return [typeOf(top), ...TYPES.filter((o) => o.inside === top)]; };
export const typeOf = (id: string): StyleType => TYPES.find((x) => x.id === id) ?? TYPES[0];

const blocksOf = (id: string): Block[] => { const s = typeOf(id).sample; return "blocks" in s ? s.blocks : []; };
const inText = (...blocks: Block[]): Sample => ({ page: section("chapter", "body", "", { hideHeading: true, blocks }) });
/** What the arrows on a template's picture go through: pages that show the parts of a book in it. */
export const TOUR: { name: string; sample: Sample }[] = [
  { name: "Chapter opening", sample: { page: CHAPTER } },
  { name: "Text, header and footer", sample: { spread: true, one: true } },
  { name: "Subheadings", sample: inText(OPENING[1], ...[1, 2, 3].flatMap((n) => blocksOf(`sub${n}`))) },
  { name: "Quotation and verse", sample: inText(...blocksOf("quote"), p(MORE), ...blocksOf("verse").slice(1), OPENING[2]) },
  { name: "Callout", sample: inText(p(MORE), ...blocksOf("callout"), GAP, OPENING[0]) },
  { name: "Lists and table", sample: inText(LEAD, ...blocksOf("bullets"), ...blocksOf("numbers"), ...blocksOf("table")) },
  { name: "Letter", sample: inText(LEAD, GAP, ...blocksOf("note"), GAP, OPENING[0]) },
  { name: "Break and picture", sample: inText(OPENING[1], { type: "scene-break" } as Block, ...blocksOf("images"), OPENING[2]) },
  { name: "Part", sample: typeOf("parts").sample },
  { name: "Front and back matter", sample: typeOf("matter").sample },
];
