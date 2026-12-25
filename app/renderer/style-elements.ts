/**
 * The Styles tab's sidebar: every kind of element in the book, from the running text down to a
 * single ornament, each with its own options, how many of them the manuscript has, and a way to
 * step through those in the preview. The visual choices in the middle panel follow along.
 */
import type { TemplateSpec, FontId, HeadingComponent } from "../../src/themes/templates.js";
import { CALLOUT_KINDS, calloutKind, type BlockStyles } from "../../src/themes/block-styles.js";
import { PART_DEFAULT, type PartStyle, type SectionStyles } from "../../src/themes/section-styles.js";
import { instances, type ElementKind, type Instance } from "../../src/model/instances.js";
import { textSliders } from "./book-tab.js";
import { flushEditor } from "./editor.js";
import { bookStyles, CALLOUT_LOOKS, calloutChoices, changeCallout, listSettings, SETTINGS, type Setting } from "./linked.js";
import { markInstance } from "./preview.js";
import { S, h, info } from "./state.js";

/** What the sidebar needs of the designer it stands beside. */
export interface Designer {
  spec: TemplateSpec;
  templates: TemplateSpec[];
  components: (HeadingComponent | { kind: string; id: string; name: string; builtIn?: boolean })[];
  edit(fn: (t: TemplateSpec) => void): void;
  apply(t: TemplateSpec): void;
  /** Bring the matching part of the middle panel into view: a section, and one of the headings in it. */
  jump(id: string, heading?: string): void;
}
interface Element {
  id: string;
  group: "template" | "book" | "sections" | "blocks";
  name: string;
  /** What to count and step through; without it the row has a summary instead. */
  kind?: ElementKind;
  /** The part of the middle panel that shows the same choices. */
  at?: [section: string, heading?: string];
  /** A short label over the first of a set. */
  over?: string;
  summary?: (d: Designer) => string;
  options?: (d: Designer) => HTMLElement[];
}

type Opt = readonly [value: string, label: string];
const choice = (label: string, value: string, options: readonly Opt[], pick: (v: string) => void, tip?: string) => {
  const el = h("select", { "aria-label": label }, ...options.map(([v, n]) => h("option", { value: v, selected: v === value }, n))) as HTMLSelectElement;
  el.onchange = () => pick(el.value);
  return h("label", { class: "se-row" }, h("span", {}, label, tip ? info(tip) : null), el);
};
const fonts = () => S.options.fonts.map((f) => [f.id, f.family] as const);
const named = (d: Designer, kind: string) => d.components.filter((c) => c.kind === kind).map((c) => [c.id, c.name + (c.builtIn ? "" : " (mine)")] as const);

/** The options of a kind that has a look: the same ones as in its asterisk's menu, here for the whole book. */
function lookOptions(d: Designer, kind: Exclude<keyof BlockStyles, "chat" | "callout">, settings: Setting[]): HTMLElement[] {
  const now = bookStyles()[kind] as unknown as Record<string, string>;
  return settings.map((s) => choice(s.label, now[s.key], s.values, (v) => d.edit((t) => {
    // A picture's border and caption are kept with the template's picture settings.
    if (kind === "picture" && (s.key === "border" || s.key === "caption")) t.images = { ...{ border: "none", caption: "italic", width: 100 }, ...t.images, [s.key]: v } as TemplateSpec["images"];
    else t.blocks = { ...t.blocks, [kind]: { ...now, [s.key]: v } } as Partial<BlockStyles>;
  }), s.tip));
}
const look = (kind: Exclude<keyof typeof SETTINGS, "chat" | "callout" | "list">) => (d: Designer) => lookOptions(d, kind, SETTINGS[kind]);
const sections = (d: Designer, part: Partial<SectionStyles>) => d.edit((t) => { t.sections = { ...t.sections, ...part }; });

const HEADS: Opt[] = [["author", "Author"], ["title", "Book title"], ["chapter", "Chapter title"], ["none", "Nothing"]];
const PARTS: Opt[] = [["style", "As the template"], ["numeral", "Large numeral"], ["left", "Flush left, ruled"], ["capitals", "Spaced capitals"], ["title-only", "Title only"]];

const ELEMENTS: Element[] = [
  { id: "template", group: "template", name: "Template", at: ["template"], summary: (d) => d.spec.name,
    options: (d) => [choice("Template", d.spec.id, d.templates.map((t) => [t.id, t.name] as const), (v) => d.apply(d.templates.find((t) => t.id === v)!))] },

  { id: "text", group: "book", name: "Text", at: ["text"], summary: (d) => S.options.fonts.find((f) => f.id === d.spec.bodyFont)?.family ?? "",
    options: (d) => [
      choice("Typeface", d.spec.bodyFont, fonts(), (v) => d.edit((t) => { t.bodyFont = v as FontId; })),
      ...textSliders(),
      choice("Paragraphs", d.spec.paragraphs, [["indented", "Indented"], ["spaced", "Spaced"]], (v) => d.edit((t) => { t.paragraphs = v as TemplateSpec["paragraphs"]; })),
    ] },
  { id: "pages", group: "book", name: "Page headers and numbers", at: ["pages"], summary: (d) => (d.spec.runningHeads.folio === "top-outside" ? "Numbers top outside" : "Numbers bottom centre"),
    options: (d) => [
      choice("Left page", d.spec.runningHeads.verso, HEADS, (v) => d.edit((t) => { t.runningHeads.verso = v as TemplateSpec["runningHeads"]["verso"]; })),
      choice("Right page", d.spec.runningHeads.recto, HEADS, (v) => d.edit((t) => { t.runningHeads.recto = v as TemplateSpec["runningHeads"]["recto"]; })),
      choice("Page number", d.spec.runningHeads.folio, [["bottom-center", "Bottom centre"], ["top-outside", "Top, outside corner"]], (v) => d.edit((t) => { t.runningHeads.folio = v as TemplateSpec["runningHeads"]["folio"]; })),
    ] },

  { id: "headings", group: "sections", name: "Chapter headings", kind: "heading", at: ["headings"],
    options: (d) => [
      choice("Design", d.spec.heading, named(d, "heading"), (v) => d.edit((t) => { t.heading = v; })),
      choice("Typeface", d.spec.headingFont, fonts(), (v) => d.edit((t) => { t.headingFont = v as FontId; }), "Also used for subheadings, parts and the pages before and after the story."),
    ] },
  { id: "subtitles", group: "sections", name: "Subtitles", kind: "subtitle", at: ["headings", "Subtitles"],
    options: (d) => {
      const s = d.spec.sections?.subtitle ?? { style: "italic", size: "normal" };
      return [
        choice("Lettering", s.style, [["italic", "Italic"], ["regular", "Upright"], ["small-caps", "Small capitals"], ["caps", "Spaced capitals"]], (v) => sections(d, { subtitle: { ...s, style: v } as SectionStyles["subtitle"] })),
        choice("Size", s.size, [["small", "Small"], ["normal", "Text size"], ["large", "Large"]], (v) => sections(d, { subtitle: { ...s, size: v } as SectionStyles["subtitle"] })),
      ];
    } },
  { id: "opening", group: "sections", name: "First paragraphs", kind: "opening", at: ["opening"],
    options: (d) => [
      choice("Drop cap", String(d.spec.dropCap), [["0", "None"], ["2", "2 lines"], ["3", "3 lines"]], (v) => d.edit((t) => { t.dropCap = Number(v) as TemplateSpec["dropCap"]; })),
      choice("Opening line", d.spec.leadIn ? "sc" : "", [["", "Normal"], ["sc", "Small capitals"]], (v) => d.edit((t) => { t.leadIn = !!v; })),
      choice("After a scene break", d.spec.sections?.afterBreak ?? "flush", [["flush", "No indent"], ["indent", "Indented"], ["small-caps", "Small capitals"], ["drop-cap", "Drop cap"]], (v) => sections(d, { afterBreak: (v === "flush" ? undefined : v) as SectionStyles["afterBreak"] })),
    ] },
  { id: "parts", group: "sections", name: "Parts and volumes", kind: "part", at: ["parts"],
    options: (d) => {
      const p = d.spec.sections?.parts ?? PART_DEFAULT, set = (x: Partial<PartStyle>) => sections(d, { parts: { ...p, ...x } });
      return [
        choice("Design", p.look, PARTS, (v) => set({ look: v as PartStyle["look"] })),
        choice("Number", p.number, [["words", "One, two, three"], ["numerals", "1, 2, 3"], ["roman", "I, II, III"]], (v) => set({ number: v as PartStyle["number"] })),
        choice("Place on the page", p.place, [["top", "Top"], ["upper", "Upper third"], ["middle", "Middle"]], (v) => set({ place: v as PartStyle["place"] })),
      ];
    } },
  { id: "matter", group: "sections", name: "Front and back matter", kind: "matter", at: ["matter"],
    options: (d) => [choice("Headings", d.spec.sections?.matter ?? "style", [["style", "As the template"], ["italic", "Italic"], ["capitals", "Spaced capitals"], ["left", "Bold, left"]], (v) => sections(d, { matter: (v === "style" ? undefined : v) as SectionStyles["matter"] }))] },

  ...([1, 2, 3] as const).map((n): Element => ({ id: `sub${n}`, group: "blocks", name: `Subheadings, level ${n}`, kind: `sub${n}`, over: n === 1 ? "Text" : undefined, options: look(`sub${n}`) })),
  { id: "quote", group: "blocks", name: "Block quotations", kind: "quote", options: look("quote") },
  { id: "verse", group: "blocks", name: "Verse", kind: "verse", options: look("verse") },
  { id: "bullets", group: "blocks", name: "Bulleted lists", kind: "bullets", at: ["blocks", "Bulleted lists"], options: (d) => lookOptions(d, "list", listSettings(false)) },
  { id: "numbers", group: "blocks", name: "Numbered lists", kind: "numbers", at: ["blocks", "Numbered lists"], options: (d) => lookOptions(d, "list", listSettings(true)) },
  { id: "table", group: "blocks", name: "Tables", kind: "table", at: ["blocks", "Tables"], options: look("table") },

  { id: "tblock", group: "blocks", name: "Text blocks", kind: "text", over: "Blocks", options: look("text") },
  { id: "callout", group: "blocks", name: "Callouts", kind: "callout", at: ["blocks", "Callouts"],
    options: (d) => {
      const now = bookStyles().callout, set = (c: BlockStyles["callout"]) => d.edit((t) => { t.blocks = { ...t.blocks, callout: c }; });
      return [
        choice("Kind", calloutKind(now), CALLOUT_LOOKS, (v) => set({ ...CALLOUT_KINDS[v as keyof typeof CALLOUT_KINDS] })),
        ...calloutChoices(now).map((s) => choice(s.label, now[s.key], s.values, (v) => set(changeCallout(now, s.key, v)), s.tip)),
      ];
    } },
  { id: "inset", group: "blocks", name: "Insets", kind: "inset", options: look("inset") },
  { id: "aligned", group: "blocks", name: "Alignment blocks", kind: "aligned", options: look("aligned") },
  { id: "note", group: "blocks", name: "Written notes", kind: "note", at: ["blocks", "Written notes"], options: look("note") },
  { id: "chat", group: "blocks", name: "Text conversations", kind: "chat", at: ["blocks", "Text conversations"],
    options: (d) => [choice("Look", bookStyles().chat, [["bubbles", "Bubbles"], ["outline", "Outlined bubbles"], ["plain", "Plain text"]], (v) => d.edit((t) => { t.blocks = { ...t.blocks, chat: v as BlockStyles["chat"] }; }))] },

  { id: "breaks", group: "blocks", name: "Ornamental breaks", kind: "ornament", at: ["breaks"], over: "Breaks and pictures",
    options: (d) => [choice("Ornament", d.spec.sceneBreak, named(d, "scene-break"), (v) => d.edit((t) => { t.sceneBreak = v; })), ...look("ornament")(d)] },
  { id: "line", group: "blocks", name: "Horizontal lines", kind: "line", options: look("line") },
  { id: "number", group: "blocks", name: "Internal numbers", kind: "number", options: look("number") },
  { id: "images", group: "blocks", name: "Pictures", kind: "picture", at: ["images"],
    options: (d) => [...look("picture")(d), choice("Largest width", String(d.spec.images?.width ?? 100), [["100", "Full width"], ["75", "75%"], ["50", "50%"]], (v) => d.edit((t) => { t.images = { ...{ border: "none", caption: "italic" }, ...t.images, width: Number(v) } as TemplateSpec["images"]; }))] },
  { id: "components", group: "blocks", name: "My components", at: ["components"], over: "Your own", summary: () => { const n = S.library.components.length; return n ? `${n} of your own` : "None yet"; } },
];

let openId: string | null = null;
/** The instance on show, of the kind that is open. */
let current = -1;

/** Out of the Styles tab, nothing is marked in the preview. */
export function leaveElements() { current = -1; markInstance(null); }

/** The list of a group's elements. */
export function elementList(d: Designer, group: string, redraw: () => void): HTMLElement {
  flushEditor();
  const all = instances(S.book!.sections);
  return h("ol", { class: "so-list" }, ...ELEMENTS.filter((e) => e.group === group).flatMap((e) => [
    e.over ? h("li", { class: "so-over" }, e.over) : null,
    element(e, d, e.kind ? all[e.kind] ?? [] : null, redraw),
  ]).filter((x): x is HTMLElement => !!x));
}

function element(e: Element, d: Designer, list: Instance[] | null, redraw: () => void): HTMLElement {
  const on = openId === e.id;
  if (on && list && current >= list.length) current = list.length - 1;
  const own = list?.filter((x) => x.own).length ?? 0;
  const count = !list ? e.summary?.(d) ?? "" : !list.length ? "None in manuscript yet" : `${list.length} instance${list.length === 1 ? "" : "s"} in manuscript`;
  const toggle = () => {
    openId = on ? null : e.id;
    current = -1; markInstance(null);
    redraw();
    if (!on && e.at) d.jump(...e.at);
  };
  const step = (by: number) => {
    if (!on) { openId = e.id; current = by > 0 ? 0 : list!.length - 1; if (e.at) d.jump(...e.at); }
    else current = current < 0 ? (by > 0 ? 0 : list!.length - 1) : (current + by + list!.length) % list!.length;
    markInstance(list![current], true);
    redraw();
    document.querySelector<HTMLElement>(`.so-el[data-el="${e.id}"] .se-${by > 0 ? "next" : "prev"}`)?.focus({ preventScroll: true });
  };
  const arrow = (by: number) => h("button", { class: `se-step ${by > 0 ? "se-next" : "se-prev"}`, type: "button", title: `${by > 0 ? "Next" : "Previous"} one in the preview`, "aria-label": `${by > 0 ? "Next" : "Previous"} of ${e.name.toLowerCase()}`, onclick: () => step(by),
    html: `<svg viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${by > 0 ? "M4.5 2.5 8 6l-3.5 3.5" : "M7.5 2.5 4 6l3.5 3.5"}"/></svg>` });
  return h("li", { class: "so-el" + (on ? " open" : "") + (list && !list.length ? " none" : ""), "data-el": e.id },
    h("div", { class: "so-top" },
      h("button", { class: "so-item", type: "button", "aria-expanded": e.options ? String(on) : null, onclick: e.options ? toggle : () => e.at && d.jump(...e.at) },
        h("span", { class: "so-name" }, e.name),
        h("small", {}, count, own ? h("span", { class: "so-own", title: "Changed in the manuscript: the settings here leave these as they are" }, ` \u00B7 ${own} with ${own === 1 ? "a style of its own" : "styles of their own"}`) : null)),
      list?.length ? h("div", { class: "se-steps" }, arrow(-1), h("span", { class: "se-at", "aria-live": "polite" }, on && current >= 0 ? `${current + 1} of ${list.length}` : ""), arrow(1)) : null),
    on && e.options ? h("div", { class: "se-options" }, ...e.options(d)) : null) as HTMLElement;
}
