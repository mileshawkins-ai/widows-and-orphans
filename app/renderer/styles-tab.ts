/**
 * Styles: the book's design.
 *
 * While the Styles tab is open, the sidebar lists every type of element, in groups, and the
 * middle panel (the manuscript editor steps aside) has the page of the one chosen: how many the
 * manuscript has, with arrows to step through them in the preview, a gallery of styles, and the
 * settings one by one. The preview on the right shows each choice as it is made.
 *
 * Changing anything on a built-in template first makes the user's own copy
 * ("Harbour 1", with a red asterisk), so the library templates never change. Custom templates
 * are kept in the user's library and travel inside the book's project file.
 */
import {
  newId,
  type Component, type HeadingComponent, type TemplateSpec,
} from "../../src/themes/templates.js";
import { instances, type Instance } from "../../src/model/instances.js";
import { TRIM_SIZES } from "../../src/export/trims.js";
import { asterisk } from "../../src/util/asterisk.js";
import { $, S, changed, emit, esc, h, info, on, settings, toast, wao } from "./state.js";
import { textSliders } from "./book-tab.js";
import { flushEditor } from "./editor.js";
import { ICONS } from "./icons.js";
import { markInstance } from "./preview.js";
import { sampleView } from "./sample.js";
import { sectionIcon, settingIcon } from "./setting-icons.js";
import { numberField } from "./number-field.js";
import { nextName } from "./style-names.js";
import { refreshStyleCss } from "./style-menu.js";
import { designerPage, draftOf, forgetDrafts, inUse, mineOf, newStyleName, ownStyles, plainly } from "./style-design.js";
import { blockStyles, type BlockStyles } from "../../src/themes/block-styles.js";
import { changeLook, tidySpecs, typeKey, type TypeSpecs } from "../../src/themes/type-spec.js";
import { BODY, detailOf, GROUPS, pageOf, TYPES, typeOf, type Choice, type StyleType, type Value } from "./style-types.js";

let designing = false;

export function initStylesTab() {
  on("book-opened", () => { forgetDrafts(); renameOld(); render(); });
  on("tab", (id: string) => {
    // The templates are the home page; only a design that isn't finished keeps its place.
    if (id === "styles-tab" && !pageOf(openType).some(draftOf)) { openType = "template"; $("style-designer").scrollTop = 0; }
    setDesigning(id === "styles-tab");
  });
  setDesigning(localStorage.getItem("tab") === "styles-tab");
}

/** Go to the page of one type, from anywhere. */
export function openStyles(type: string) {
  document.querySelector<HTMLElement>('#tabs [data-tab="styles-tab"]')?.click();
  open(type);
}

/** Swap the middle panel between the manuscript editor and the style designer. */
function setDesigning(on: boolean) {
  designing = on;
  const pane = document.querySelector<HTMLElement>(".editor-pane");
  if (!pane) return;
  pane.classList.toggle("designing", on);
  $("style-designer").hidden = !on;
  $("toolbar").hidden = on;
  $("editor-scroll").hidden = on;
  if (on) render();
  else { shownInstance = -1; markInstance(null); } // out of here, nothing is marked in the preview
}

function allTemplates(): TemplateSpec[] {
  const list = [...S.options.library, ...S.library.templates];
  // A book made elsewhere may carry a template this computer's library doesn't have.
  const embedded = (settings().template as { spec?: TemplateSpec } | undefined)?.spec;
  if (embedded && !list.some((t) => t.id === embedded.id)) list.push(embedded);
  return list;
}
const allComponents = (): Component[] => [...S.library.components, ...S.options.builtInComponents];
const heading = (id: string) => (allComponents().find((c) => c.kind === "heading" && c.id === id) ?? S.options.builtInComponents[0]) as HeadingComponent;
export const currentSpec = (): TemplateSpec => allTemplates().find((t) => t.id === settings().style) ?? S.options.library[0];

let saveTimer = 0;
export function saveLibrary() {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => wao.saveLibrary(S.library), 400);
}

/** Use a template for this book (and carry it in the book when it's a custom one). */
function apply(spec: TemplateSpec) {
  const st = settings();
  const before = [...S.options.library, ...S.library.templates].find((t) => t.id === st.style);
  // Leaving a template that set its own page economy: back to the trim's recommended layout.
  if (before?.layout && !spec.layout) { st.margins = undefined; st.lineHeight = undefined; }
  if (spec.layout) {
    const m = TRIM_SIZES[st.trim].margins;
    const k = spec.layout.marginScale, r = (v: number) => Math.round(v * k * 40) / 40;
    st.margins = { top: r(m.top), bottom: r(m.bottom), inside: Math.max(r(m.inside), m.inside), outside: r(m.outside) };
    st.lineHeight = undefined;
    st.fontSize = undefined;
    if (spec.layout.chapterStart) { st.chapterStart = spec.layout.chapterStart; emit("outline"); }
  }
  st.style = spec.id;
  if (spec.builtIn) st.template = undefined;
  else {
    const used = S.library.components.filter((c) => c.id === spec.heading || c.id === spec.sceneBreak);
    st.template = { spec, components: used };
  }
  refreshStyleCss();
  emit("style");
  changed(300);
}

/** After a custom template or component changes: refresh the copy embedded in the book. */
export function touched() {
  saveLibrary();
  const st = settings();
  const spec = S.library.templates.find((t) => t.id === st.style);
  if (spec) apply(spec);
}

/** Change the book's template, from a menu outside the Styles tab; a built-in one is copied first. */
export const editTemplate = (fn: (t: TemplateSpec) => void) => edit(fn);
/** The heading the book's style has now. */
export const templateHeading = (): HeadingComponent => heading(currentSpec().heading);
/** Keep a heading among the user's own components, under the next free name. */
export const keepHeading = (c: HeadingComponent): { id: string; name: string } => duplicate(c, newStyleName(typeOf("headings")));

export function edit(fn: (t: TemplateSpec) => void) {
  let t = currentSpec();
  if (t.builtIn) t = makeCopy(t);
  else if (!S.library.templates.includes(t)) { S.library.templates.push(t); } // embedded from elsewhere
  fn(t);
  touched();
  render();
}

/** The red asterisk after the name of anything of the user's own. */
export const customMark = (): HTMLElement => h("span", { class: "own-mark", title: "Custom", role: "img", "aria-label": "custom", html: asterisk(10) });
/** "Harbour 1", "Harbour 2": the template it was made from, and the next free number. */
const newTemplateName = (t: TemplateSpec): string => nextName(t.builtIn ? t.name : t.name.replace(/ \d+$/, ""), S.library.templates.map((x) => x.name));
/** Up to v0.5.0 templates were named "Harbour (my version)" and "Harbour (mine)". */
function renameOld() {
  const inBook = (settings().template as { spec?: TemplateSpec } | undefined)?.spec, old = / \((my version|mine)\)$/;
  for (const t of S.library.templates) if (old.test(t.name)) t.name = nextName(t.name.replace(old, ""), S.library.templates.map((x) => x.name));
  // Up to v0.5.0 page numbers had styles of their own, and callouts neither a shadow nor a title.
  const t = currentSpec(), usual = typeOf("headers").get(t);
  for (const l of S.library.looks ?? []) {
    const type = l.value.type as TypeSpecs | undefined;
    if (l.type === "callout") l.value = blockStyles({ callout: l.value } as unknown as Partial<BlockStyles>).callout as unknown as Value;
    else if (l.type === "folios") { l.type = "headers"; l.value = { ...usual, ...l.value, type: tidySpecs({ main: usual.type?.main ?? {}, folio: type?.main ?? {} }) }; }
    else if (l.type === "headers" && !l.value.folio) l.value = { ...usual, ...l.value, type: tidySpecs({ main: type?.main ?? {}, folio: usual.type?.folio ?? {} }) };
  }
  if (inBook && old.test(inBook.name)) inBook.name = S.library.templates.find((x) => x.id === inBook.id)?.name ?? nextName(inBook.name.replace(old, ""), S.library.templates.map((x) => x.name));
}

function makeCopy(t: TemplateSpec): TemplateSpec {
  const copy: TemplateSpec = { ...structuredClone(t), id: newId("tpl"), name: newTemplateName(t), builtIn: false, description: `Based on ${t.name}.` };
  S.library.templates.push(copy);
  saveLibrary();
  apply(copy);
  return copy;
}

function remove(t: TemplateSpec) {
  S.library.templates = S.library.templates.filter((x) => x.id !== t.id);
  saveLibrary();
  if (settings().style === t.id) apply(S.options.library.find((x) => x.id === t.base)!);
  render();
}

export function render() {
  renderOutline();
  if (designing) renderDesigner();
}

// ------------------------------------------------------------------ sidebar: the types, in groups

/** The type whose page is open in the middle panel, and which instance of which type there is on show in the preview. */
let openType = "template";
let shownInstance = -1, shownType = "";

const folded = (id: string) => localStorage.getItem(`style-group-${id}`) === "closed";
let counts: ReturnType<typeof instances> = {};
const countOf = (x: StyleType): Instance[] | null => (x.kind ? counts[x.kind] ?? [] : null);

function open(id: string) {
  const page = pageOf(id)[0].id;
  if (page !== openType) {
    openType = page; shownInstance = -1;
    markInstance(null);
    render();
    $("style-designer").scrollTop = 0;
  }
  if (page !== id) document.getElementById(`sd-top-${id}`)?.scrollIntoView({ block: "start" });
}

/** Two pages of a book, for the templates. */
const TEMPLATES = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.5 2.5h13v11h-13ZM8 2.5v11"/><path d="M3.3 5.6h3M3.3 8h3M3.3 10.4h2M10 7h2.6M10 9.3h2.6" stroke="#4c9bff"/></svg>`;
const usesOwn = (x: StyleType, t: TemplateSpec): boolean => mineOf(x).some((m) => inUse(x, t, m.value));

function renderOutline() {
  const root = $("styles-tab");
  const keep = root.scrollTop;
  root.innerHTML = "";
  if (!S.book) return;
  flushEditor();
  counts = instances(S.book.sections);
  const t = currentSpec();
  const go = (to: HTMLElement) => { open(to.dataset.el!); root.querySelector<HTMLElement>(`.so-el[data-el="${to.dataset.el}"]`)?.focus(); };
  const keys = (li: HTMLElement) => li.addEventListener("keydown", (e) => {
    const rows = [...root.querySelectorAll<HTMLElement>(".so-el")], i = rows.indexOf(li);
    const to = e.key === "ArrowDown" ? rows[i + 1] : e.key === "ArrowUp" ? rows[i - 1] : e.key === "Enter" || e.key === " " ? li : null;
    if (!to) return;
    e.preventDefault();
    go(to);
  });
  for (const g of GROUPS) {
    if (g.id === "home") {
      const on = openType === "template";
      const li = h("div", { class: "acc-head so-el so-home" + (on ? " active" : ""), role: "treeitem", tabindex: "0", "aria-selected": String(on), "data-el": "template", "data-group": g.id, title: t.name, onclick: () => open("template") },
        h("span", { class: "set-ico", html: TEMPLATES }), h("span", { class: "name acc-name" }, g.name), t.builtIn ? null : customMark());
      keys(li);
      root.append(li);
      continue;
    }
    const closed = folded(g.id);
    const toggle = () => { localStorage.setItem(`style-group-${g.id}`, closed ? "open" : "closed"); renderOutline(); };
    root.append(h("div", { class: "acc-head" + (closed ? " collapsed" : ""), "data-group": g.id },
      h("button", { class: "acc-toggle", type: "button", "aria-expanded": String(!closed), onclick: toggle }, h("span", { class: "chev", html: ICONS.chevron }), sectionIcon(g.name), h("span", { class: "acc-name" }, g.name))));
    if (closed) continue;
    root.append(h("ul", { class: "tree", role: "tree", "aria-label": g.name }, ...TYPES.filter((x) => x.group === g.id && !x.inside).map((x) => {
      const on = x.id === openType, detail = detailOf(x, t), list = countOf(x);
      const li = h("li", { class: "row so-el" + (on ? " active" : "") + (list && !list.length ? " none" : ""), role: "treeitem", tabindex: "0", "aria-selected": String(on), "data-el": x.id, title: detail || null, onclick: () => open(x.id) },
        h("span", { class: "name" }, x.name), pageOf(x.id).some((o) => usesOwn(o, t)) ? customMark() : null);
      keys(li);
      return li;
    })));
  }
  root.scrollTop = keep;
}

// ------------------------------------------------------------------ the page of one type (middle panel)

interface TileOption { label: string; preview: Node; on: boolean; tip?: string; pick: () => void }

/** Visual choices; the chosen one is outlined. */
export const tiles = (options: TileOption[], cls = "") => h("div", { class: `sd-tiles ${cls}`, role: "radiogroup" }, ...options.map((o) =>
  h("button", { class: "sd-tile" + (o.on ? " on" : ""), type: "button", role: "radio", "aria-checked": String(o.on), title: o.tip ?? o.label, onclick: o.pick },
    h("div", { class: "sd-tile-pv" }, o.preview), h("div", { class: "sd-tile-label" }, o.label))));

function select<T extends string>(value: T, options: [T, string][], onChange: (v: T) => void) {
  const el = h("select", {}, ...options.map(([v, n]) => h("option", { value: v, selected: v === value }, n))) as HTMLSelectElement;
  el.onchange = () => onChange(el.value as T);
  return el;
}
const row = (label: string, el: HTMLElement, hint?: string) => h("label", { class: "pf" }, h("span", {}, label, hint ? info(hint) : null), el);

/** One setting: a row of buttons, or a list where there are many or long values. */
export function setting(c: Choice, now: unknown, pick: (v: string | number | boolean) => void) {
  const name = () => h("span", { title: c.tip }, h("span", { class: "set-ico", html: settingIcon(c.key, c.icon) }), h("span", { class: "set-name" }, c.label), c.tip ? info(c.tip) : null);
  if (c.range) {
    const { min, max, step, unit } = c.range, el = h("input", { type: "range", min, max, step, value: Number(now), "aria-label": c.label }) as HTMLInputElement;
    const out = numberField({ key: `set-${c.key}`, label: c.label, value: Number(now), unit, step, min, max, write: (v, done) => { el.value = String(v); if (done) pick(v); } });
    el.oninput = () => { out.querySelector("input")!.value = el.value; };
    el.onchange = () => pick(Number(el.value));
    return h("div", { class: "sd-set", "data-key": c.key }, name(), h("div", { class: "sd-range" }, el, out));
  }
  if (c.text) {
    const el = h("input", { value: String(now ?? ""), placeholder: c.text.placeholder, "aria-label": c.label }) as HTMLInputElement;
    el.onchange = () => pick(el.value);
    return h("div", { class: "sd-set", "data-key": c.key }, name(), h("div", { class: "sd-text" }, el, ...(c.text.picks ?? []).map((g) => h("button", { class: "small glyph", type: "button", onclick: () => pick(g) }, g))));
  }
  if (c.values.length && c.values.every((v) => v[2])) return h("div", { class: "sd-set", "data-key": c.key }, name(), h("div", { class: "seg pics", role: "radiogroup", "aria-label": c.label },
    ...c.values.map(([v, l, icon]) => h("button", { type: "button", role: "radio", class: v === now ? "on" : "", "aria-checked": String(v === now), title: l, "aria-label": l, html: icon, onclick: () => pick(v) }))));
  const long = c.values.length > 4 || c.values.reduce((n, [, l]) => n + l.length + 4, 0) > 62;
  const control = long
    ? select(String(now), [...(now === undefined ? [["undefined", "As designed"] as [string, string]] : []), ...c.values.map(([v, l]): [string, string] => [String(v), l])], (v) => { const to = c.values.find(([x]) => String(x) === v); if (to) pick(to[0]); })
    : h("div", { class: "seg", role: "radiogroup", "aria-label": c.label }, ...c.values.map(([v, l]) => h("button", { type: "button", role: "radio", class: v === now ? "on" : "", "aria-checked": String(v === now), onclick: () => pick(v) }, l)));
  return h("div", { class: "sd-set", "data-key": c.key }, name(), control);
}

const matches = (now: Value, v: Value) => !now.type && Object.entries(v).every(([k, x]) => now[k] === x);
/** The template with some values of one type changed: what a tile of its gallery shows. */
function having(x: StyleType, v: Value): TemplateSpec {
  const t = structuredClone(currentSpec());
  x.set(t, plainly(x, x.get(t), v));
  return t;
}
/** Whether a type detail stands in for a setting, so that none of its values is the one in use. */
const overruled = (now: Value, key: string) => typeKey(changeLook(now, key, now[key]).type) !== typeKey(now.type);
const sizeOf = (x: StyleType) => ("page" in x.sample ? "pages" : "spread" in x.sample ? "spreads" : "pieces");
/** Drawn at the book's size and line spacing, unless the type is about those. */
function drawn(x: StyleType, t: TemplateSpec, v: Value = {}): HTMLElement {
  const text = { size: settings().fontSize, line: settings().lineHeight, ...x.text?.({ ...x.get(t), ...v }) };
  return sampleView(t, x.tile ?? x.sample, "blocks" in x.sample ? 0.68 : 0.42, ["headings", "subtitles", "headfont"].includes(x.id), text);
}

const SEE = `<svg viewBox="0 0 20 16" width="19" height="15" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 4C8.2 2.6 5.6 2.2 2 2.4v10.2c3.6-.2 6.2.2 8 1.6 1.8-1.4 4.4-1.8 8-1.6V2.4C14.4 2.2 11.8 2.6 10 4Z"/><path d="M5.4 8.2S7 5.7 10 5.7s4.6 2.5 4.6 2.5-1.6 2.5-4.6 2.5-4.6-2.5-4.6-2.5Z" stroke="#4c9bff" fill="var(--sd-bg, #f7f5ef)"/><circle cx="10" cy="8.2" r="1.1" fill="#4c9bff" stroke="none"/></svg>`;

/** How many there are (at least one), the arrows through them, and a way to see one in the book. */
function instanceBox(x: StyleType, list: Instance[]) {
  const n = list.length, own = list.filter((i) => i.own).length;
  const at = shownType === x.id ? shownInstance : -1;
  const show = (i: number, focus: string) => {
    shownInstance = i; shownType = x.id;
    markInstance(list[i], true);
    renderDesigner();
    document.querySelector<HTMLElement>(`#sd-top-${x.id} ${focus}`)?.focus({ preventScroll: true });
  };
  const step = (by: number) => show(at < 0 ? (by > 0 ? 0 : n - 1) : (at + by + n) % n, by > 0 ? ".se-next" : ".se-prev");
  const arrow = (by: number) => h("button", { class: `se-step ${by > 0 ? "se-next" : "se-prev"}`, type: "button", title: by > 0 ? "Next" : "Previous", "aria-label": `${by > 0 ? "Next" : "Previous"} of ${x.name.toLowerCase()}`, onclick: () => step(by),
    html: `<svg viewBox="0 0 12 12" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${by > 0 ? "M4.5 2.5 8 6l-3.5 3.5" : "M7.5 2.5 4 6l3.5 3.5"}"/></svg>` });
  return h("div", { class: "sd-inst" },
    h("div", { class: "se-steps" }, h("button", { class: "se-see", type: "button", title: "See in book", "aria-label": "See in book", html: SEE, onclick: () => show(Math.max(0, at), ".se-see") }), arrow(-1), arrow(1)),
    h("div", { class: "se-count", "aria-live": "polite", title: own ? `${own} with ${own === 1 ? "a style of its own" : "styles of their own"}: the settings here leave ${own === 1 ? "it" : "them"} as ${own === 1 ? "it is" : "they are"}` : null },
      `${at >= 0 ? `${at + 1} of ` : ""}${n} instance${n === 1 ? "" : "s"}`));
}

function renderDesigner() {
  const root = $("style-designer");
  const keep = root.scrollTop;
  root.innerHTML = "";
  if (!S.book) return;
  const page = pageOf(openType), draft = page.find(draftOf);
  if (draft) root.append(h("section", { class: "sd-sec ds", id: `sd-${draft.id}`, "data-type": draft.id }, ...designerPage(draft)));
  else root.append(...page.flatMap(typeSection));
  root.scrollTop = keep;
  // Back from designing something that stands further down its page.
  if (!draft && designed && designed !== openType) document.getElementById(`sd-top-${designed}`)?.scrollIntoView({ block: "start" });
  designed = draft?.id ?? "";
}

/** The type whose design was on show when the page was last drawn. */
let designed = "";

/** The styles of one type: its name, its gallery, its settings and one's own. */
function typeSection(x: StyleType): Node[] {
  const t = currentSpec(), now = x.get(t), list = countOf(x);
  if (list && shownType === x.id && shownInstance >= list.length) shownInstance = list.length - 1;
  const put = (v: Value) => {
    x.put?.({ ...now, ...v });
    edit((s) => x.set(s, { ...x.get(s), ...v }));
  };
  // A list's own details only: those of the other kind of list are not this page's.
  const mineNow = { ...now, type: (x.parts ?? []).some((p) => now.type?.[p.id]) ? now.type : undefined };

  const galleries = x.galleries().map((g, i) => {
    const on = g.presets.findIndex((p) => matches(mineNow, p.value));
    const options = g.presets.map((p, n): TileOption => ({ label: p.name, tip: p.tip, on: n === on, preview: drawn(x, having(x, p.value), p.value), pick: () => put(x.put ? p.value : plainly(x, now, p.value)) }));
    if (on < 0 && !mineOf(x).some((m) => inUse(x, t, m.value))) options.unshift({ label: "As set now", tip: "The settings below, which are none of these styles", on: true, preview: drawn(x, t), pick: () => {} });
    return [i || g.title !== "Styles" ? h("h2", {}, sectionIcon(g.title), g.title) : null, tiles(options, sizeOf(x))];
  }).flat();
  const rows = x.settings(now).map((c) => setting(c, overruled(now, c.key) ? undefined : now[c.key], (v) => put(x.change ? x.change(now, c.key, String(v)) : changeLook(now, c.key, v))));
  if (x === BODY) for (const e of textSliders()) {
    e.classList.add("sd-slide");
    const label = e.firstElementChild!;
    label.prepend(h("span", { class: "set-ico", html: settingIcon(label.textContent === "Size" ? "size" : "leading") }));
    e.addEventListener("change", () => setTimeout(render)); // let go of, or typed
    (rows as HTMLElement[]).push(e);
  }

  return [
    h("div", { class: "sd-top" + (x.inside ? " sd-inner" : ""), id: `sd-top-${x.id}` },
      h("div", { class: "sd-title" }, x.inside ? h("h2", {}, sectionIcon(x.name), x.name, info(x.note)) : h("h1", {}, x.name, info(x.note))),
      list?.length ? instanceBox(x, list) : null),
    h("section", { class: "sd-sec", id: `sd-${x.id}`, "data-type": x.id },
      ...(x.id === "template" ? templatePage(t) : galleries),
      settingsOf(x, rows, galleries.length > 0),
      ...(x.id === "template" ? [] : ownStyles(x))),
  ];
}

/** The types whose advanced settings are open. */
const advanced = new Set<string>();

/** The settings of a type, folded away under its ready-made styles. The body text's few are always in view, and so are those of a page with nothing else. */
function settingsOf(x: StyleType, rows: Node[], styled: boolean): Node | null {
  if (!rows.length) return null;
  const sets = h("div", { class: "sd-sets" }, ...rows);
  if (x === BODY || !styled) return h("div", {}, h("h2", {}, sectionIcon("Settings"), "Settings"), sets);
  const fold = h("details", { class: "sd-adv", ...(advanced.has(x.id) ? { open: "" } : {}) },
    h("summary", {}, h("span", { class: "chev", html: ICONS.chevron }), h("h2", {}, sectionIcon("Advanced settings"), "Advanced settings")), sets) as HTMLDetailsElement;
  fold.addEventListener("toggle", () => { if (fold.open) advanced.add(x.id); else advanced.delete(x.id); });
  return fold;
}

function templatePage(t: TemplateSpec): (Node | null)[] {
  const grid = h("div", { class: "sd-tiles pages" }, ...allTemplates().map((x) => {
    const card = h("div", { class: "sd-tile tpl-card" + (x.id === t.id ? " on selected" : "") + (x.builtIn ? "" : " own"), role: "button", tabindex: 0, title: x.description },
      h("div", { class: "sd-tile-pv" }, sampleView(x, typeOf("template").sample, 0.42)),
      h("div", { class: "tpl-meta" }, h("strong", {}, x.name, x.builtIn ? null : customMark()), info(x.description)),
      x.builtIn ? null : h("div", { class: "tpl-actions" },
        h("button", { class: "small", title: "Delete this template", onclick: (e: Event) => { e.stopPropagation(); remove(x); } }, h("span", { html: ICONS.trash }), " Delete")));
    card.addEventListener("click", () => { apply(x); render(); });
    card.addEventListener("keydown", (e) => { if (e.target === card && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); apply(x); render(); } });
    return card;
  }));
  const name = h("input", { value: t.name }) as HTMLInputElement;
  name.onchange = () => edit((s) => { s.name = name.value.trim() || s.name; });
  const keep = h("input", { value: newTemplateName(t), "aria-label": "Name of the new template" }) as HTMLInputElement;
  return [grid, t.builtIn ? null : h("div", { class: "sd-name" }, row("Name of your template", name)),
    h("h2", {}, sectionIcon("Custom library"), "Custom library", info("Keeps the design this book has now, with everything you have changed in it, as a template of your own that every book can use.")),
    h("div", { class: "sd-keep" }, keep, h("button", { class: "sd-new", type: "button", onclick: () => { const c = makeCopy(currentSpec()); c.name = keep.value.trim() || c.name; touched(); render(); toast(`\u201C${esc(c.name)}\u201D saved to your custom library.`); } }, h("span", { html: ICONS.insert }), "Save template to custom library"))];
}

// ------------------------------------------------------------------ headings and ornaments in the library

function duplicate(c: Component, name?: string): Component {
  const copy = { ...structuredClone(c), id: newId(c.kind === "heading" ? "hd" : "sb"), name: name ?? `${c.name} (copy)`, builtIn: false } as Component;
  if (copy.kind === "scene-break" && copy.svg) { copy.svg = undefined; copy.glyph = copy.glyph || "* * *"; }
  S.library.components.unshift(copy);
  saveLibrary();
  return copy;
}

export function removeComponent(c: Component) {
  if (S.library.templates.some((t) => t.heading === c.id || t.sceneBreak === c.id)) {
    alertInline(`\u201C${esc(c.name)}\u201D is used by one of your templates. Choose another there first.`);
    return;
  }
  S.library.components = S.library.components.filter((x) => x.id !== c.id);
  saveLibrary();
  render();
}

function alertInline(html: string) {
  const t = $("toast");
  t.innerHTML = html;
  t.hidden = false;
  setTimeout(() => { t.hidden = true; }, 5000);
}
