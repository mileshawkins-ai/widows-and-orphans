/**
 * Designing a style of one's own, at the end of each page in the Styles tab: a large sample to work
 * on, the type settings of the part that was clicked in it, and the settings of the element itself.
 * Saved, it is one of the user's own styles for that type, offered in every book. The book changes
 * only when it is saved.
 *
 * Chapter headings and ornaments are kept among the library's components, as they always were; all
 * other styles are in the library's looks. A book holds a copy of the values, so it never needs the
 * library it was made with.
 */
import type { Component, HeadingComponent, SceneBreakComponent, TemplateSpec } from "../../src/themes/templates.js";
import { newId } from "../../src/themes/templates.js";
import { HEADING_PARTS } from "../../src/themes/template-theme.js";
import { changeLook, isPlain, shadeColor, tidySpecs, TYPE_FACES, typeKey, type TypeFont, type TypeSpec, type TypeSpecs } from "../../src/themes/type-spec.js";
import { S, esc, h, info, settings, toast } from "./state.js";
import { ICONS } from "./icons.js";
import { sampleView } from "./sample.js";
import { sectionIcon, settingIcon } from "./setting-icons.js";
import { numberField } from "./number-field.js";
import { calloutKindChoice, calloutShape, reshape } from "./linked.js";
import { nextName, oneOf, styleName } from "./style-names.js";
import { BODY, type Choice, type Part, type StyleType, type Value } from "./style-types.js";
import { currentSpec, edit, nameLater, removeComponent, render, saveLibrary, saveRow, setting, tiles, toLibrary, touched } from "./styles-tab.js";
import { allComponents, keyOf, originOf, ownComponents, ownProject, project } from "./project-styles.js";
import { textDefaults } from "./book-tab.js";

export interface Look { id: string; name: string; value: Value }

const componentKind = (x: StyleType): Component["kind"] | null => (x.id === "headings" ? "heading" : x.id === "breaks" ? "scene-break" : null);

/** The user's own styles for a type. */
export function mineOf(x: StyleType): Look[] {
  const kind = componentKind(x);
  if (kind) return S.library.components.filter((c) => c.kind === kind).map((c) => ({ id: c.id, name: c.name, value: c as unknown as Value }));
  return (S.library.looks ?? []).filter((l) => l.type === x.id) as Look[];
}

const LISTS: Record<string, string> = { bullets: "number", numbers: "bullet" };
/** What a style of this type holds: lists share their settings, so each leaves the other's out. */
function valueOf(x: StyleType, v: Value): Value {
  const out = { ...v }, ids = (x.parts ?? []).map((p) => p.id);
  if (LISTS[x.id]) delete out[LISTS[x.id]];
  out.type = tidySpecs(Object.fromEntries(Object.entries((v.type ?? {}) as TypeSpecs).filter(([k]) => ids.includes(k))));
  return structuredClone(out);
}
/** A type's values with a style's in their place. */
function withLook(x: StyleType, now: Value, look: Value): Value {
  const ids = (x.parts ?? []).map((p) => p.id);
  const others = Object.fromEntries(Object.entries((now.type ?? {}) as TypeSpecs).filter(([k]) => !ids.includes(k)));
  return { ...now, ...look, type: tidySpecs({ ...others, ...(look.type as TypeSpecs | undefined) }) };
}
/** A ready-made style has no type details, so choosing one takes them out. */
export const plainly = (x: StyleType, now: Value, look: Value): Value => withLook(x, now, { ...look, type: undefined });

export function inUse(x: StyleType, s: TemplateSpec, look: Value): boolean {
  const kind = componentKind(x);
  if (kind) return (kind === "heading" ? s.heading : s.sceneBreak) === look.id;
  const now = valueOf(x, x.get(s));
  return Object.keys({ ...look, type: 0 }).every((k) => (k === "type" ? typeKey(now.type) === typeKey(look.type) : now[k] === look[k]));
}

function use(x: StyleType, look: Look) {
  const kind = componentKind(x);
  edit((s) => {
    if (kind === "heading") s.heading = look.id;
    else if (kind) s.sceneBreak = look.id;
    else { const v = withLook(x, x.get(s), structuredClone(look.value)); x.put?.(v); x.set(s, v); }
  });
}

// ------------------------------------------------------------------ the gallery of one's own

/** What a template looks like with some values of a type; `value` may be a component of its own. */
function drawing(x: StyleType, value: Value): { spec: TemplateSpec; components: Component[]; text: { size?: number; line?: number } } {
  const spec = structuredClone(currentSpec()), kind = componentKind(x);
  const text = { size: settings().fontSize, line: settings().lineHeight, ...(x.text?.({ ...x.get(spec), ...value }) ?? {}) };
  if (!kind) { x.set(spec, withLook(x, x.get(spec), value)); return { spec, components: ownComponents(), text }; }
  if (kind === "heading") spec.heading = "draft"; else spec.sceneBreak = "draft";
  return { spec, components: [{ ...value, kind, id: "draft", name: "", builtIn: false } as unknown as Component, ...ownComponents()], text };
}

export function ownStyles(page: StyleType): (Node | null)[] {
  const x = page, mine = mineOf(x), t = currentSpec();
  const small = (icon: string, title: string, run: () => void) => h("button", { class: "sd-act", type: "button", title, "aria-label": title, html: icon, onclick: (e: Event) => { e.stopPropagation(); run(); } });
  const grid = tiles(mine.map((m) => {
    const d = drawing(x, m.value);
    return { label: m.name, on: inUse(x, t, m.value), preview: sampleView(d.spec, x.tile ?? x.sample, "blocks" in x.sample ? 0.68 : 0.42, x.id === "headings", d.text, d.components), pick: () => use(x, m) };
  }), "page" in x.sample ? "pages" : "spread" in x.sample ? "spreads" : "pieces");
  grid.id = page.inside ? `sd-own-${x.id}` : "sd-own";
  // Two small buttons beside each name: a button cannot stand inside another, so they lie over the tile.
  [...grid.children].forEach((tile, i) => {
    const cell = h("div", { class: "sd-own-cell" });
    tile.replaceWith(cell);
    tile.querySelector(".sd-tile-label")!.replaceChildren(...styleName(mine[i].name, true));
    tile.append(h("div", { class: "sd-tile-type" }, x.name));
    cell.append(tile, h("div", { class: "sd-acts" }, small(PENCIL, `Edit \u201C${mine[i].name}\u201D`, () => begin(page, mine[i])), small(ICONS.trash, `Delete \u201C${mine[i].name}\u201D`, () => drop(x, mine[i]))));
  });
  const face = x.id === "headfont"; // only a typeface; what it sets is designed on the other pages
  return [
    face && !mine.length ? null : h("h2", {}, sectionIcon("Style library"), "Style library", info(x === BODY ? "Designs of the body text: its typeface, size, spacing and paragraphs together. They are offered in all your projects." : "Styles you have saved. They are offered in all your projects.")),
    mine.length ? grid : null,
    face ? null : h("button", { class: "sd-new", type: "button", onclick: () => begin(page) }, h("span", { html: ICONS.insert }), "Design your own"),
    saveStyleRow(x),
  ];
}

/** The project's own heading or ornament that is in use, if it has one. */
export function projectsOwn(x: StyleType): Component | undefined {
  const kind = componentKind(x), t = currentSpec();
  return kind ? project().components.find((c) => c.kind === kind && c.id === (kind === "heading" ? t.heading : t.sceneBreak)) : undefined;
}

/** Whether a type is not as in the template the project started from. */
export function changedHere(x: StyleType): boolean {
  if (componentKind(x)) return !!projectsOwn(x);
  const t = currentSpec(), usual = x.get(originOf(t));
  if (x === BODY) Object.assign(usual, { size: textDefaults().fontSize, line: textDefaults().lineHeight });
  return keyOf(valueOf(x, x.get(t))) !== keyOf(valueOf(x, usual));
}

/** "Save to style library", under the settings of a type. */
export function saveStyleRow(x: StyleType): HTMLElement {
  const t = currentSpec(), saved = mineOf(x).find((m) => inUse(x, t, m.value)), here = projectsOwn(x);
  return saveRow(x.id, {
    name: saved?.name ?? here?.name ?? newStyleName(x), changed: !saved && changedHere(x), renames: !!saved, what: "style",
    save: (name) => {
      const other = mineOf(x).find((m) => m.name === name);
      if (saved) rename(x, saved, name);
      else if (here) {
        if (other) { ownProject().components = project().components.filter((c) => c !== here); toLibrary({ ...here, id: other.id, name }); use(x, other); }
        else { here.name = name; toLibrary(here); touched(); }
      } else putLook(x, name, valueOf(x, x.get(t)), other?.id);
      saveLibrary(); render();
      return !!other;
    },
  });
}
function rename(x: StyleType, look: Look, name: string) {
  const c = S.library.components.find((o) => o.id === look.id), l = S.library.looks?.find((o) => o.id === look.id);
  if (c) c.name = name; else if (l) l.name = name;
  touched();
}
/** A style of the library, new or in the place of another. */
function putLook(x: StyleType, name: string, value: Value, id?: string) {
  const looks = (S.library.looks ??= []), old = looks.find((l) => l.id === id);
  if (old) Object.assign(old, { name, value }); else looks.push({ id: newId("look"), type: x.id, name, value });
}

export function drop(x: StyleType, look: Look) {
  if (componentKind(x)) { removeComponent(S.library.components.find((c) => c.id === look.id)!); return; }
  const before = S.library.looks;
  S.library.looks = before!.filter((l) => l.id !== look.id);
  saveLibrary(); render();
  toast(`\u201C${esc(look.name)}\u201D deleted. <button class="link" id="toast-undo" type="button">Undo</button>`, 9000);
  document.getElementById("toast-undo")!.onclick = () => { document.getElementById("toast")!.hidden = true; S.library.looks = before; saveLibrary(); render(); };
}

// ------------------------------------------------------------------ the designer

interface Draft {
  /** One of the project's own headings or ornaments, not in the library. */
  here?: boolean;
  x: StyleType; value: Value; name: string; id?: string; part: string; past: string[];
  /** Whose type or alignment is no longer the book's, though nothing in it may be changed yet: "main.char". */
  open: Set<string>;
}
/** One for each type, so that looking at another page meanwhile loses nothing. */
const drafts = new Map<string, Draft>();
export const forgetDrafts = () => drafts.clear();
export const draftOf = (page: StyleType): Draft | undefined => drafts.get(page.id);

const HEADING_DESIGN: Part[] = [{ id: "label", name: "Number", ...HEADING_PARTS.label, without: ["gap", "first"] }, { id: "title", name: "Title", ...HEADING_PARTS.title, without: ["gap", "first"] }];
const BREAK_DESIGN: Part[] = [{ id: "main", name: "Ornament", sel: ".lb-glyph-break", without: ["size", "align", "first", "left", "right", "before", "after", "gap", "hyphens", "leading", "caps", "tabular", "kerning", "ligatures"] }];
const partsFor = (x: StyleType): Part[] => (x.id === "headings" ? HEADING_DESIGN : x.id === "breaks" ? BREAK_DESIGN : x.parts ?? []);

const HEADING_SETTINGS: Choice[] = [
  { key: "labelFormat", label: "Number", values: [["words", "One, two, three"], ["numerals", "1, 2, 3"], ["roman", "I, II, III"], ["none", "No number"]] },
  { key: "labelPrefix", label: "Word before the number", values: [], text: { placeholder: "Such as Chapter; may be empty" } },
  { key: "labelStyle", label: "Number style", tip: "A starting point: the type settings above then change it", values: [["small-caps", "Small capitals"], ["numeral-large", "Large"], ["caps-tracked", "Spaced capitals"], ["italic", "Italic"]] },
  { key: "titleStyle", label: "Title style", tip: "A starting point: the type settings above then change it", values: [["italic", "Italic"], ["regular", "Upright"], ["bold", "Bold"], ["large", "Large"], ["caps-tracked", "Spaced capitals"]] },
  { key: "align", label: "Alignment", values: [["left", "Left"], ["center", "Centred"], ["right", "Right"]] },
  { key: "rule", label: "Rule under the number", values: [["none", "None"], ["short", "Short"], ["long", "Full width"]] },
  { key: "sink", label: "Space above", tip: "How far down the page the heading starts, as a share of the text\u2019s width. In an ebook there is a fixed space above.", values: [], range: { min: 0, max: 60, step: 1, unit: "%" } },
];
const BREAK_SETTINGS: Choice[] = [
  { key: "glyph", label: "Ornament", tip: "Type any characters, or pick some", values: [], text: { placeholder: "Such as * * *", picks: ["* * *", "\u2042", "\u2766", "\u2767", "\u2619", "~", "\u00B7 \u00B7 \u00B7", "\u2014 \u25C6 \u2014", "\u2726"] } },
  { key: "size", label: "Size", values: [], range: { min: 0.6, max: 3, step: 0.1, unit: "\u00D7" } },
];
/** Settings that the type panels say more exactly. */
const BODY_SETTINGS: Choice[] = [{ key: "paragraphs", label: "Paragraphs", values: [["indented", "Indented"], ["spaced", "Spaced"]] }];
const COVERED = ["face", "size", "font", "style", "caption", "margins"];
function settingsFor(d: Draft): Choice[] {
  if (d.x.id === "headings") return HEADING_SETTINGS;
  if (d.x.id === "breaks") return BREAK_SETTINGS;
  if (d.x === BODY) return BODY_SETTINGS;
  if (d.x.id === "callout") return [calloutKindChoice(), ...d.x.settings(d.value)];
  const all = d.x.settings(d.value);
  if (!d.x.parts?.length) return all;
  const sub = /^sub\d/.test(d.x.id);
  return all.filter((c) => !COVERED.includes(c.key) && !(sub && c.key === "look") && !(d.x.id === "number" && c.key === "align"));
}

/** "Callout 1", "Callout 2" and so on; it can be renamed, and stays a style for callouts. */
export const newStyleName = (x: StyleType): string => nextName(oneOf(x.id, x.name), mineOf(x).map((m) => m.name));

export function begin(page: StyleType, look?: Look, here = false) {
  const x = page, kind = componentKind(x), t = currentSpec();
  let value: Value;
  if (look) value = structuredClone(look.value);
  else if (kind) {
    const c = allComponents().find((c) => c.kind === kind && c.id === (kind === "heading" ? t.heading : t.sceneBreak)) as HeadingComponent | SceneBreakComponent;
    value = structuredClone(c) as unknown as Value;
    if (c.kind === "scene-break" && !c.glyph.trim()) value = { glyph: "\u2766", size: 1.2 };
  } else value = valueOf(x, x.get(t));
  for (const k of ["id", "name", "kind", "builtIn", "svg"]) if (kind) delete value[k];
  const name = look?.name ?? newStyleName(x);
  drafts.set(x.id, { here, x, value, name, id: look?.id, part: partsFor(x)[0]?.id ?? "", past: [], open: new Set() });
  render();
  document.getElementById("style-designer")!.scrollTop = 0;
}

/** The design is used in this project; only when asked for does it also go into the library. */
function finish(d: Draft, inLibrary: boolean) {
  const x = d.x, kind = componentKind(x), name = d.name.trim() || newStyleName(x);
  const value: Value = { ...d.value, type: tidySpecs(d.value.type) };
  const other = inLibrary ? mineOf(x).find((m) => m.name === name) : undefined;
  drafts.delete(x.id);
  if (kind) {
    const old = d.here ? project().components.find((c) => c.id === d.id) : undefined;
    const c = { ...value, kind, id: inLibrary ? d.here ? other?.id ?? d.id : d.id ?? other?.id : old?.id, name, builtIn: false } as unknown as Component;
    c.id ??= newId(kind === "heading" ? "hd" : "sb");
    if (d.here && inLibrary) ownProject().components = project().components.filter((o) => o.id !== d.id);
    if (inLibrary) { toLibrary(c); saveLibrary(); }
    else if (old) { const list = ownProject().components; list[list.indexOf(old)] = c; }
    else ownProject().components.unshift(c);
    use(x, { id: c.id, name, value });
  } else {
    // A saved style that the book doesn't use can be changed without changing the book.
    const old = mineOf(x).find((l) => l.id === d.id), used = !inLibrary || !old || inUse(x, currentSpec(), old.value);
    if (inLibrary) { putLook(x, name, value, d.id ?? other?.id); saveLibrary(); } else nameLater(x.id, name);
    if (used) use(x, { id: "", name, value }); else render();
  }
  toast(inLibrary ? `\u201C${esc(name)}\u201D saved to your style library.` : `\u201C${esc(name)}\u201D is used in this project.`);
}

// ---- measures: what the sample shows now, for whatever is not set

interface Measures { size: number; around: number; font: TypeFont | ""; weight: number; italic: boolean; caps: "none" | "small" | "all"; tracking: number; words: number; leading: number; shade: number; kerning: boolean; ligatures: boolean; tabular: boolean; align: string; first: number; left: number; right: number; before: number; after: number; gap: number; hyphens: boolean }
/** Sizes in points, spaces too; tracking and words as they are set. */
function measure(root: ShadowRoot, part: Part): Measures | null {
  const el = root.querySelector<HTMLElement>(part.sel);
  if (!el) return null;
  const c = getComputedStyle(el, part.pseudo), para = (part.para && root.querySelector(part.para)) || el, q = getComputedStyle(para);
  const px = (v: string) => (Number.isFinite(parseFloat(v)) ? parseFloat(v) : 0), pt = (v: string) => px(v) * 0.75, size = px(c.fontSize);
  const second = part.para ? [...root.querySelectorAll(part.para)].find((p) => p.previousElementSibling?.matches(part.para!)) : null;
  const around = part.pseudo ? el : el.parentElement ?? el;
  const family = c.fontFamily.split(",")[0].replace(/["']/g, "").trim();
  const ink = c.color.match(/[\d.]+/g)?.map(Number) ?? [0, 0, 0];
  return {
    size: size * 0.75, around: pt(getComputedStyle(around).fontSize), font: (Object.keys(TYPE_FACES) as TypeFont[]).find((k) => TYPE_FACES[k].family === family) ?? "",
    weight: Number(c.fontWeight) || 400, italic: c.fontStyle === "italic", caps: c.textTransform === "uppercase" ? "all" : c.fontVariantCaps !== "normal" ? "small" : "none",
    tracking: (px(c.letterSpacing) / size) * 1000, words: 100 + (px(c.wordSpacing) / size) * 400, leading: c.lineHeight === "normal" ? size * 0.9 : pt(c.lineHeight),
    shade: Math.round(100 - (ink[0] / 255) * 100) > 85 && ink[0] < 40 ? 100 : Math.round(100 - (ink[0] / 255) * 100),
    kerning: c.fontKerning !== "none", ligatures: c.fontVariantLigatures !== "none", tabular: c.fontVariantNumeric.includes("tabular"),
    align: { start: "left", end: "right" }[q.textAlign] ?? q.textAlign, first: pt(q.textIndent), left: pt(c.marginLeft), right: pt(c.marginRight), before: pt(c.marginTop), after: pt(c.marginBottom),
    gap: second ? pt(getComputedStyle(second).marginTop) : 0, hyphens: q.hyphens !== "none",
  };
}

const PENCIL = `<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 13l.7-2.8L10.9 3l2.1 2.1-7.2 7.2Z"/><path d="M9.4 4.5l2.1 2.1" stroke="#4c9bff"/></svg>`;
const lines = (d: string) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" aria-hidden="true"><path d="${d}"/></svg>`;
const ALIGNS: [NonNullable<TypeSpec["align"]>, string, string][] = [["left", "Left", lines("M2 3.5h12M2 6.5h7M2 9.5h11M2 12.5h6")], ["center", "Centred", lines("M2 3.5h12M4.5 6.5h7M2.5 9.5h11M5 12.5h6")], ["right", "Right", lines("M2 3.5h12M7 6.5h7M3 9.5h11M8 12.5h6")], ["justify", "Justified", lines("M2 3.5h12M2 6.5h12M2 9.5h12M2 12.5h7")]];
const WEIGHTS: Record<number, string> = { 300: "Light", 400: "Regular", 500: "Medium", 600: "Semibold", 700: "Bold" };
const CSS = `body { overflow: visible !important; }
[data-part] { cursor: pointer; }
/* Thin blue brackets around the part that is designed, paler around the one under the pointer. */
:host { position: relative; }
.mark { display: none; position: absolute; pointer-events: none; }
.mark.picked, .mark.over { display: block; }
.mark::before, .mark::after { content: ""; position: absolute; top: 0; bottom: 0; width: 5px; border: 1px solid #b9d6fb; }
.mark.picked::before, .mark.picked::after { border-color: #4c9bff; }
.mark::before { left: 0; border-right: 0; }
.mark::after { right: 0; border-left: 0; }`;

/** Two elements of one part that stand together: paragraphs or items in a row, or cells of one table. */
const together = (a: Element, b: Element) => a.nextElementSibling === b || (!!a.closest("table") && a.closest("table") === b.closest("table"));
/**
 * A pair of brackets for each part of the sample; neighbours of one part (the items of a list, the
 * cells of a row) share a pair. They are anchored to what they mark, so they follow it when a
 * typeface arrives late. Only the designer has them, never the book.
 */
function bracketParts(root: ShadowRoot, picked: string) {
  const runs: HTMLElement[][] = [];
  for (const el of root.querySelectorAll<HTMLElement>("[data-part]")) {
    const run = runs.at(-1), last = run?.at(-1);
    if (last?.contains(el) && last.dataset.part === el.dataset.part) continue;
    if (last && last.dataset.part === el.dataset.part && together(last, el)) run!.push(el); else runs.push([el]);
  }
  const marks = runs.map((run, i) => {
    const names = run.map((el, k) => { const name = `--part-${i}-${k}`; el.style.setProperty("anchor-name", name); return name; });
    const edge = (side: string, room: number) => `${side}: calc(min(${names.map((n) => `anchor(${n} ${side})`).join(", ")}) - ${room}px);`;
    const mark = h("i", { class: "mark" + (run[0].matches(picked) ? " picked" : "") });
    // A list's bullets and numbers stand outside it, in the margin.
    mark.style.cssText = edge("top", 3) + edge("right", 7) + edge("bottom", 3) + edge("left", run[0].matches("ul, ol") ? 27 : 7);
    return mark;
  });
  root.append(...marks);
  const over = (e: Event | null) => {
    const el = (e?.target as HTMLElement | undefined)?.closest?.<HTMLElement>("[data-part]");
    runs.forEach((run, i) => marks[i].classList.toggle("over", !!el && run.includes(el)));
  };
  root.addEventListener("pointerover", over);
  root.host.addEventListener("pointerleave", () => over(null));
}

export function designerPage(page: StyleType): Node[] {
  const d = draftOf(page)!, x = d.x, parts = partsFor(x);
  const canvas = h("div", { class: `ds-canvas ${"page" in x.sample ? "page" : "spread" in x.sample ? "spread" : "piece"}` });
  const panels = h("div", { class: "ds-panels" });
  let root!: ShadowRoot;
  const part = () => parts.find((p) => p.id === d.part)!;
  const spec = (): TypeSpec => ((d.value.type ?? {}) as TypeSpecs)[d.part] ?? {};

  const draw = () => {
    const a = drawing(x, d.value);
    const host = sampleView(a.spec, x.sample, "blocks" in x.sample ? 1.35 : "spread" in x.sample ? 1 : 1.05, false, a.text, a.components);
    root = host.shadowRoot!;
    const own = new CSSStyleSheet();
    own.replaceSync(CSS);
    root.adoptedStyleSheets = [...root.adoptedStyleSheets, own];
    for (const p of [...parts].reverse()) for (const el of root.querySelectorAll<HTMLElement>(p.sel)) el.dataset.part = p.id;
    if (!parts.length) root.querySelector<HTMLElement>("hr")?.setAttribute("data-part", ""); // a line has no type
    root.addEventListener("click", (e) => {
      const el = (e.target as HTMLElement).closest<HTMLElement>("[data-part]");
      if (el && el.dataset.part !== d.part) { d.part = el.dataset.part!; draw(); controls(); }
    });
    bracketParts(root, part()?.sel ?? "hr");
    canvas.replaceChildren(host);
  };

  /** Change the draft; `done` = a finished step, which can be undone. */
  let from: string | null = null;
  const change = (next: Value, done = true) => {
    from ??= JSON.stringify(d.value);
    d.value = next;
    draw();
    if (!done) return;
    if (from !== JSON.stringify(d.value)) d.past.push(from);
    from = null;
    controls();
  };
  const patch = (p: TypeSpec, done = true) => change({ ...d.value, type: tidySpecs({ ...d.value.type, [d.part]: { ...spec(), ...p } }) }, done);

  const controls = () => {
    const focus = (document.activeElement as HTMLElement | null)?.dataset?.f;
    const shown = parts.filter((p) => root.querySelector(p.sel));
    if (shown.length && !shown.some((p) => p.id === d.part)) { d.part = shown[0].id; draw(); }
    const p = part(), m = p && measure(root, p), now = spec();
    const has = (k: keyof TypeSpec) => !p.without?.includes(k);
    /** The icon stands in the field itself; its name and what it does are the tooltip. */
    const icon = (key: string) => h("span", { class: "set-ico", html: settingIcon(key) });
    const field = (set: boolean, ...kids: HTMLElement[]) => h("div", { class: "ds-f" + (set ? " set" : "") }, ...kids);
    const num = (key: string, label: string, value: number, unit: string, step: number, min: number, max: number, set: boolean, write: (v: number, done: boolean) => void, tip?: string) =>
      field(set, numberField({ key, label, tip, icon: settingIcon(key), value, unit, step, min, max, write }));
    const pick = <T extends string>(key: string, label: string, value: T, options: [T, string][], set: boolean, write: (v: T) => void) => {
      const el = h("select", { "data-f": key, "aria-label": label }, ...options.map(([v, n]) => h("option", { value: v, selected: v === value }, n))) as HTMLSelectElement;
      el.onchange = () => write(el.value as T);
      return field(set, h("span", { class: "ds-num ds-pick", title: label }, icon(key), el));
    };
    const buttons = <T,>(key: string, label: string, list: [T, string, string][], value: unknown, set: boolean, write: (v: T) => void) => field(set, h("span", { class: "ds-row", title: label }, icon(key), h("span", { class: "ds-btns", role: "radiogroup", "aria-label": label },
      ...list.map(([v, name, html]) => h("button", { type: "button", role: "radio", "aria-checked": String(v === value), title: name, "aria-label": name, class: v === value ? "on" : "", html, onclick: () => write(v) })))));
    const check = (key: "kerning" | "ligatures" | "tabular" | "hyphens", label: string, tip: string) => {
      const el = h("input", { type: "checkbox", "data-f": key, checked: m![key] }) as HTMLInputElement;
      el.onchange = () => patch({ [key]: el.checked });
      return h("label", { class: "ds-check" + (now[key] !== undefined ? " set" : ""), title: tip }, el, icon(key), label);
    };
    /** A callout's text is the book's until its switch is off; back on, it takes the changes out. */
    const isCallout = x.id === "callout", CHAR: (keyof TypeSpec)[] = ["font", "size", "weight", "italic", "leading", "tracking", "words", "caps", "shade", "kerning", "ligatures", "tabular"], PARA: (keyof TypeSpec)[] = ["align", "first", "left", "right", "before", "after", "gap", "hyphens"];
    const usual = (what: string, keys: (keyof TypeSpec)[]) => isCallout && !d.open.has(`${d.part}.${what}`) && keys.every((k) => now[k] === undefined);
    const toggle = (what: string, keys: (keyof TypeSpec)[], label: string, tip: string) => {
      const on = usual(what, keys), el = h("input", { type: "checkbox", role: "switch", "data-f": `usual-${what}`, checked: on }) as HTMLInputElement;
      el.onchange = () => {
        if (el.checked) { d.open.delete(`${d.part}.${what}`); if (keys.some((k) => now[k] !== undefined)) patch(Object.fromEntries(keys.map((k) => [k, undefined]))); else controls(); }
        else { d.open.add(`${d.part}.${what}`); controls(); }
      };
      return h("label", { class: "ds-switch", title: tip }, el, h("span", { class: "ds-knob" }), label);
    };

    const groups: Node[] = [];
    if (p && m) {
      const body = x === BODY, v = d.value;
      const font = (body ? v.font : now.font ?? m.font) as TypeFont, face = TYPE_FACES[font] ?? TYPE_FACES["eb-garamond"];
      const near = face.weights.reduce((a, b) => (Math.abs(b - m.weight) < Math.abs(a - m.weight) ? b : a));
      const setSize = (pts: number, done: boolean) => {
        if (body) return change({ ...v, size: pts }, done);
        // The spaces are in ems: kept as they are in points, they don't move when the size does.
        const k = m.size / pts, moved = Object.fromEntries((["first", "left", "right", "before", "after", "gap"] as const).filter((n) => now[n] !== undefined).map((n) => [n, now[n]! * k]));
        patch({ size: pts / m.around, ...(done ? moved : {}) }, done);
      };
      const space = (key: "first" | "left" | "right" | "before" | "after" | "gap", label: string, tip?: string) => (has(key) ? num(key, label, m[key], "pt", 0.5, key === "first" ? -72 : 0, 144, now[key] !== undefined, (n, done) => patch({ [key]: n / m.size }, done), tip) : null);
      if (!usual("char", CHAR)) groups.push(h("fieldset", { class: "ds-group", id: "ds-char" }, h("legend", {}, sectionIcon("Character"), "Character"),
        pick("font", "Font", font, [...S.options.fonts.map((f): [TypeFont, string] => [f.id, f.family]), ["mono", "IBM Plex Mono"], ["type", "Courier Prime (typewriter)"], ["hand", "Caveat (handwriting)"], ["flowing", "Dancing Script (flowing hand)"], ["neat", "Patrick Hand (neat hand)"]], body ? false : now.font !== undefined, (f) => (body ? change({ ...v, font: f }) : patch({ font: f }))),
        h("div", { class: "ds-two" },
          pick("weight", "Weight", String(near), face.weights.map((w) => [String(w), WEIGHTS[w]]), now.weight !== undefined, (w) => patch({ weight: Number(w) })),
          has("italic") ? buttons("italic", "Slope", [[false, "Upright", `<span style="font:15px 'WAO Garamond'">A</span>`], [true, "Italic", `<span style="font:italic 15px 'WAO Garamond'">A</span>`]], m.italic, now.italic !== undefined, (i) => patch({ italic: i })) : null,
          has("size") ? num("size", "Size", m.size, "pt", 0.5, 4, 96, now.size !== undefined, setSize) : null,
          has("leading") ? num("leading", "Line spacing", m.leading, "pt", 0.5, 4, 144, now.leading !== undefined, (n, done) => (body ? change({ ...v, line: +(n / m.size).toFixed(3) }, done) : patch({ leading: n / m.size }, done)), "From one line to the next (leading)") : null,
          has("tracking") ? num("tracking", "Character spacing", m.tracking, "", 5, -100, 1000, now.tracking !== undefined, (n, done) => patch({ tracking: n }, done), "Tracking, in thousandths of an em, as in InDesign") : null,
          has("words") ? num("words", "Word spacing", m.words, "%", 5, 50, 400, now.words !== undefined, (n, done) => patch({ words: n }, done), "100% is the typeface\u2019s own space") : null,
          has("caps") ? buttons("caps", "Capitals", [["none", "As typed", "Aa"], ["small", "Small capitals", `A<small>A</small>`], ["all", "All capitals", "AA"]] as ["none" | "small" | "all", string, string][], m.caps, now.caps !== undefined, (c) => patch({ caps: c })) : null,
          has("shade") ? buttons("shade", "Shade", [100, 80, 60, 45].map((n): [number, string, string] => [n, n === 100 ? "Black" : `${n}% black`, `<b style="background:${shadeColor(n)}"></b>`]), m.shade, now.shade !== undefined, (n) => patch({ shade: n })) : null),
        h("div", { class: "ds-checks" },
          has("kerning") ? check("kerning", "Kerning", "Pairs such as AV and To move closer together, as the typeface\u2019s designer set them") : null,
          has("ligatures") ? check("ligatures", "Ligatures", "Joined letters such as fi and fl. Letters that are spaced out are never joined.") : null,
          has("tabular") ? check("tabular", "Figures of equal width", "For numbers that stand in columns") : null)));
      const paras = [
        has("align") ? buttons("align", "Alignment", ALIGNS, m.align, now.align !== undefined, (a) => patch({ align: a })) : null,
        space("first", "First line indent"), space("left", "Left indent"), space("right", "Right indent"), space("before", "Space before"), space("after", "Space after"),
        space("gap", "Between paragraphs"), has("hyphens") ? check("hyphens", "Hyphenate", "Words may be divided at the end of a line") : null];
      if (paras.some(Boolean) && !usual("para", PARA)) groups.push(h("fieldset", { class: "ds-group", id: "ds-para" }, h("legend", {}, sectionIcon("Paragraph"), "Paragraph"), h("div", { class: "ds-two" }, ...paras)));
    }
    const rows = settingsFor(d).map((c) => (isCallout && c.key === "kind"
      ? setting(c, calloutShape(d.value as never), (to) => change(reshape(d.value as never, String(to)) as unknown as Value))
      : setting(c, d.value[c.key], (to) => change(x.change ? x.change(d.value, c.key, String(to)) : changeLook(d.value, c.key, to)))));
    const choose = shown.length > 1 ? h("div", { class: "seg ds-parts", role: "radiogroup", "aria-label": "Part" }, ...shown.map((q) => h("button", { type: "button", role: "radio", "data-f": `part-${q.id}`, class: q.id === d.part ? "on" : "", "aria-checked": String(q.id === d.part), onclick: () => { d.part = q.id; draw(); controls(); } }, q.name))) : null;
    const undo = h("button", { class: "small", id: "ds-undo", type: "button", disabled: !d.past.length, onclick: () => { d.value = JSON.parse(d.past.pop()!); from = null; draw(); controls(); } }, "Undo");
    const text = groups.length ? h("div", { class: "ds-groups" }, ...groups) : null, box = rows.length ? h("div", { class: "sd-sets" + (isCallout ? " ds-box" : "") }, ...rows) : null;
    const bar = (...kids: (HTMLElement | null)[]) => h("div", { class: "ds-bar" }, ...kids);
    const all: (HTMLElement | null)[] = isCallout ? [
      // The box and its style come first; its text follows the book until told otherwise.
      bar(h("span", { class: "spacer" }), undo), box,
      h("div", { class: "ds-usual" }, choose,
        toggle("char", CHAR, d.part === "title" ? "Default title text" : "Default body text", `On, the ${d.part === "title" ? "title is set in the bold of the book\u2019s typeface" : "text is set as the book\u2019s body text is"}. Turn it off to choose a typeface, size and more.`),
        toggle("para", PARA, "Default alignment", "On, the alignment, indents and spacing are the usual ones. Turn it off to change them.")),
      text] : [
      bar(choose, h("span", { class: "spacer" }),
        h("button", { class: "small", type: "button", disabled: isPlain(now), title: "Takes out the type settings of this part", onclick: () => change({ ...d.value, type: tidySpecs({ ...d.value.type, [d.part]: {} }) }) }, "Reset"), undo),
      text, box];
    panels.replaceChildren(...all.filter((n) => n !== null));
    if (focus) panels.querySelector<HTMLElement>(`[data-f="${focus}"]`)?.focus({ preventScroll: true });
  };

  const name = h("input", { id: "ds-name", value: d.name, "aria-label": "Name of the style" }) as HTMLInputElement;
  name.oninput = () => { d.name = name.value; };
  // The sample has to be on the page before it can be measured.
  queueMicrotask(() => { draw(); controls(); });
  return [
    h("div", { class: "ds-head" }, h("div", { class: "ds-name" }, name, h("span", { class: "ds-type", title: "What this style is for. It stays the same when the style is renamed." }, x.name), info(`A style for ${x.name.toLowerCase()}. ${parts.length > 1 ? "Click a part of the sample to set its type. " : ""}What you set is in dark type; the rest follows the style. The book changes when you use or save the style. Ebook readers can choose a typeface, size and spacing of their own, which then go before the book\u2019s.`)),
      h("div", { class: "ds-does" }, h("button", { type: "button", id: "ds-cancel", onclick: () => { drafts.delete(x.id); render(); } }, "Cancel"), h("button", { type: "button", id: "ds-use", title: "Only this project gets it", onclick: () => finish(d, false) }, "Use in this project"), h("button", { type: "button", class: "primary", id: "ds-save", title: "It is used here, and offered in all your projects", onclick: () => finish(d, true) }, "Save to style library"))),
    canvas, panels,
  ];
}
