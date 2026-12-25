/**
 * Styles: the book's design.
 *
 * While the Styles tab is open, the sidebar lists every type of element, in groups, and the
 * middle panel (the manuscript editor steps aside) has the page of the one chosen: how many the
 * manuscript has, with arrows to step through them in the preview, a gallery of styles, and the
 * settings one by one. The preview on the right shows each choice as it is made.
 *
 * Changing anything on a built-in template first makes the user's own copy
 * ("… (my version)"), so the library templates never change. Custom templates
 * are kept in the user's library and travel inside the book's project file.
 */
import {
  newId,
  type Component, type HeadingComponent, type SceneBreakComponent, type TemplateSpec,
} from "../../src/themes/templates.js";
import { instances, type Instance } from "../../src/model/instances.js";
import { TRIM_SIZES } from "../../src/export/trims.js";
import { $, S, changed, emit, esc, h, info, on, settings, wao } from "./state.js";
import { textSliders } from "./book-tab.js";
import { flushEditor } from "./editor.js";
import { ICONS } from "./icons.js";
import { markInstance } from "./preview.js";
import { sampleView } from "./sample.js";
import { refreshStyleCss } from "./style-menu.js";
import { detailOf, GROUPS, TYPES, typeOf, type Choice, type StyleType, type Value } from "./style-types.js";

let editingComponent: string | null = null;
let designing = false;

export function initStylesTab() {
  on("book-opened", render);
  on("tab", (id: string) => setDesigning(id === "styles-tab"));
  setDesigning(localStorage.getItem("tab") === "styles-tab");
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
const currentSpec = (): TemplateSpec => allTemplates().find((t) => t.id === settings().style) ?? S.options.library[0];

let saveTimer = 0;
function saveLibrary() {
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
  changed(300);
}

/** After a custom template or component changes: refresh the copy embedded in the book. */
function touched() {
  saveLibrary();
  const st = settings();
  const spec = S.library.templates.find((t) => t.id === st.style);
  if (spec) apply(spec);
}

/** Change the book's template; a built-in one is copied to "(my version)" first. */
/** The same, from a menu outside the Styles tab. */
export const editTemplate = (fn: (t: TemplateSpec) => void) => edit(fn);
/** The heading the book's style has now. */
export const templateHeading = (): HeadingComponent => heading(currentSpec().heading);
/** Keep a heading among the user's own components; returns its id. */
export const keepHeading = (c: HeadingComponent, name: string): string => duplicate(c, name).id;

function edit(fn: (t: TemplateSpec) => void) {
  let t = currentSpec();
  if (t.builtIn) t = makeCopy(t);
  else if (!S.library.templates.includes(t)) { S.library.templates.push(t); } // embedded from elsewhere
  fn(t);
  touched();
  render();
}

function makeCopy(t: TemplateSpec): TemplateSpec {
  const copy: TemplateSpec = { ...structuredClone(t), id: newId("tpl"), name: `${t.name} (my version)`, builtIn: false, description: `Based on ${t.name}.` };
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

/** The type whose page is open in the middle panel, and which of its instances is on show in the preview. */
let openType = "template";
let shownInstance = -1;

const folded = (id: string) => localStorage.getItem(`style-group-${id}`) === "closed";
let counts: ReturnType<typeof instances> = {};
const countOf = (x: StyleType): Instance[] | null => (x.kind ? counts[x.kind] ?? [] : null);

function open(id: string) {
  if (id === openType) return;
  openType = id; shownInstance = -1;
  markInstance(null);
  render();
  $("style-designer").scrollTop = 0;
}

function renderOutline() {
  const root = $("styles-tab");
  const keep = root.scrollTop;
  root.innerHTML = "";
  if (!S.book) return;
  flushEditor();
  counts = instances(S.book.sections);
  const t = currentSpec();
  for (const g of GROUPS) {
    const closed = folded(g.id);
    const toggle = () => { localStorage.setItem(`style-group-${g.id}`, closed ? "open" : "closed"); renderOutline(); };
    root.append(h("div", { class: "acc-head" + (closed ? " collapsed" : ""), "data-group": g.id },
      h("button", { class: "acc-toggle", type: "button", "aria-expanded": String(!closed), onclick: toggle }, h("span", { class: "chev", html: ICONS.chevron }), h("span", { class: "acc-name" }, g.name))));
    if (closed) continue;
    root.append(h("ul", { class: "tree", role: "tree", "aria-label": g.name }, ...TYPES.filter((x) => x.group === g.id).map((x) => {
      const on = x.id === openType, detail = detailOf(x, t), list = countOf(x);
      const li = h("li", { class: "row so-el" + (on ? " active" : "") + (list && !list.length ? " none" : ""), role: "treeitem", tabindex: "0", "aria-selected": String(on), "data-el": x.id, onclick: () => open(x.id) },
        h("span", { class: "name" }, x.name), detail ? h("span", { class: "so-detail", title: detail }, detail) : null);
      li.addEventListener("keydown", (e) => {
        const rows = [...root.querySelectorAll<HTMLElement>(".so-el")], i = rows.indexOf(li);
        const to = e.key === "ArrowDown" ? rows[i + 1] : e.key === "ArrowUp" ? rows[i - 1] : e.key === "Enter" || e.key === " " ? li : null;
        if (!to) return;
        e.preventDefault();
        open(to.dataset.el!);
        root.querySelector<HTMLElement>(`.so-el[data-el="${to.dataset.el}"]`)?.focus();
      });
      return li;
    })));
  }
  root.scrollTop = keep;
}

// ------------------------------------------------------------------ the page of one type (middle panel)

interface TileOption { label: string; preview: Node; on: boolean; tip?: string; pick: () => void }

/** Visual choices; the chosen one is outlined. */
const tiles = (options: TileOption[], cls = "") => h("div", { class: `sd-tiles ${cls}`, role: "radiogroup" }, ...options.map((o) =>
  h("button", { class: "sd-tile" + (o.on ? " on" : ""), type: "button", role: "radio", "aria-checked": String(o.on), title: o.tip ?? o.label, onclick: o.pick },
    h("div", { class: "sd-tile-pv" }, o.preview), h("div", { class: "sd-tile-label" }, o.label))));

function select<T extends string>(value: T, options: [T, string][], onChange: (v: T) => void) {
  const el = h("select", {}, ...options.map(([v, n]) => h("option", { value: v, selected: v === value }, n))) as HTMLSelectElement;
  el.onchange = () => onChange(el.value as T);
  return el;
}
const row = (label: string, el: HTMLElement, hint?: string) => h("label", { class: "pf" }, h("span", {}, label, hint ? info(hint) : null), el);

/** One setting: a row of buttons, or a list where there are many or long values. */
function setting(c: Choice, now: unknown, pick: (v: string | number | boolean) => void) {
  const long = c.values.length > 4 || c.values.reduce((n, [, l]) => n + l.length + 4, 0) > 62;
  const control = long
    ? select(String(now), c.values.map(([v, l]) => [String(v), l]), (v) => pick(c.values.find(([x]) => String(x) === v)![0]))
    : h("div", { class: "seg", role: "radiogroup", "aria-label": c.label }, ...c.values.map(([v, l]) => h("button", { type: "button", role: "radio", class: v === now ? "on" : "", "aria-checked": String(v === now), onclick: () => pick(v) }, l)));
  return h("div", { class: "sd-set", "data-key": c.key }, h("span", {}, c.label, c.tip ? info(c.tip) : null), control);
}

const matches = (now: Value, v: Value) => Object.entries(v).every(([k, x]) => now[k] === x);
/** The template with some values of one type changed: what a tile of its gallery shows. */
function having(x: StyleType, v: Value): TemplateSpec {
  const t = structuredClone(currentSpec());
  x.set(t, { ...x.get(t), ...v });
  return t;
}
const sizeOf = (x: StyleType) => ("page" in x.sample ? "pages" : "spread" in x.sample ? "spreads" : "pieces");
/** Drawn at the book's size and line spacing, unless the type is about those. */
function drawn(x: StyleType, t: TemplateSpec, v: Value = {}): HTMLElement {
  const text = { size: settings().fontSize, line: settings().lineHeight, ...x.text?.({ ...x.get(t), ...v }) };
  return sampleView(t, x.sample, "blocks" in x.sample ? 0.68 : 0.42, ["headings", "subtitles", "headfont"].includes(x.id), text);
}

const SEE = `<svg viewBox="0 0 20 16" width="19" height="15" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 4C8.2 2.6 5.6 2.2 2 2.4v10.2c3.6-.2 6.2.2 8 1.6 1.8-1.4 4.4-1.8 8-1.6V2.4C14.4 2.2 11.8 2.6 10 4Z"/><path d="M5.4 8.2S7 5.7 10 5.7s4.6 2.5 4.6 2.5-1.6 2.5-4.6 2.5-4.6-2.5-4.6-2.5Z" stroke="#4c9bff" fill="var(--sd-bg, #f7f5ef)"/><circle cx="10" cy="8.2" r="1.1" fill="#4c9bff" stroke="none"/></svg>`;

/** How many there are, the arrows through them, and a way to see one in the book. */
function instanceBox(x: StyleType, list: Instance[]) {
  const n = list.length, own = list.filter((i) => i.own).length;
  const show = (i: number, focus: string) => {
    shownInstance = i;
    markInstance(list[i], true);
    renderDesigner();
    document.querySelector<HTMLElement>(`#style-designer ${focus}`)?.focus({ preventScroll: true });
  };
  const step = (by: number) => show(shownInstance < 0 ? (by > 0 ? 0 : n - 1) : (shownInstance + by + n) % n, by > 0 ? ".se-next" : ".se-prev");
  const arrow = (by: number) => h("button", { class: `se-step ${by > 0 ? "se-next" : "se-prev"}`, type: "button", title: by > 0 ? "Next" : "Previous", "aria-label": `${by > 0 ? "Next" : "Previous"} of ${x.name.toLowerCase()}`, onclick: () => step(by),
    html: `<svg viewBox="0 0 12 12" width="13" height="13" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${by > 0 ? "M4.5 2.5 8 6l-3.5 3.5" : "M7.5 2.5 4 6l3.5 3.5"}"/></svg>` });
  return h("div", { class: "sd-inst" },
    n ? h("div", { class: "se-steps" }, h("button", { class: "se-see", type: "button", title: "See in book", "aria-label": "See in book", html: SEE, onclick: () => show(Math.max(0, shownInstance), ".se-see") }), arrow(-1), arrow(1)) : null,
    h("div", { class: "se-count", "aria-live": "polite", title: own ? `${own} with ${own === 1 ? "a style of its own" : "styles of their own"}: the settings here leave ${own === 1 ? "it" : "them"} as ${own === 1 ? "it is" : "they are"}` : null },
      `${shownInstance >= 0 ? `${shownInstance + 1} of ` : ""}${n || "No"} instance${n === 1 ? "" : "s"}`));
}

function renderDesigner() {
  const root = $("style-designer");
  const keep = root.scrollTop;
  root.innerHTML = "";
  if (!S.book) return;
  const x = typeOf(openType), t = currentSpec(), now = x.get(t), list = countOf(x);
  if (list && shownInstance >= list.length) shownInstance = list.length - 1;
  const put = (v: Value) => x.put ? (x.put({ ...now, ...v }), render()) : edit((s) => x.set(s, { ...x.get(s), ...v }));

  const galleries = x.galleries().map((g, i) => {
    const on = g.presets.findIndex((p) => matches(now, p.value));
    const options = g.presets.map((p, n): TileOption => ({ label: p.name, tip: p.tip, on: n === on, preview: drawn(x, having(x, p.value), p.value), pick: () => put(p.value) }));
    if (on < 0) options.unshift({ label: "As set now", tip: "The settings below, which are none of these styles", on: true, preview: drawn(x, t), pick: () => {} });
    return [i || g.title !== "Styles" ? h("h2", {}, g.title) : null, tiles(options, sizeOf(x))];
  }).flat();
  const rows = x.settings(now).map((c) => setting(c, now[c.key], (v) => put(x.change ? x.change(now, c.key, String(v)) : { [c.key]: v })));
  if (x.put) {
    const e = textSliders()[x.id === "size" ? 0 : 1];
    e.classList.add("sd-slide");
    e.addEventListener("change", () => setTimeout(render)); // let go of, or typed
    (rows as HTMLElement[]).push(e);
  }

  root.append(
    h("div", { class: "sd-top" },
      h("div", { class: "sd-title" }, h("h1", {}, x.name, info(x.note))),
      list ? instanceBox(x, list) : null),
    h("section", { class: "sd-sec", id: `sd-${x.id}`, "data-type": x.id },
      ...(x.id === "template" ? templatePage(t) : galleries),
      rows.length ? h("h2", {}, "Settings") : null, rows.length ? h("div", { class: "sd-sets" }, ...rows) : null,
      ...(x.id === "headings" || x.id === "breaks" ? ownDesigns(x.id === "headings" ? "heading" : "scene-break", t) : [])));
  root.scrollTop = keep;
}

function templatePage(t: TemplateSpec): (Node | null)[] {
  const grid = h("div", { class: "sd-tiles pages" }, ...allTemplates().map((x) => {
    const card = h("div", { class: "sd-tile tpl-card" + (x.id === t.id ? " on selected" : ""), role: "button", tabindex: 0, title: x.description },
      h("div", { class: "sd-tile-pv" }, sampleView(x, typeOf("template").sample, 0.42)),
      h("div", { class: "tpl-meta" }, h("strong", {}, x.name), x.builtIn ? null : h("span", { class: "badge" }, "Mine"), info(x.description)),
      x.builtIn ? null : h("div", { class: "tpl-actions" },
        h("button", { class: "small", title: "Delete this template", onclick: (e: Event) => { e.stopPropagation(); remove(x); } }, h("span", { html: ICONS.trash }), " Delete")));
    card.addEventListener("click", () => { apply(x); render(); });
    card.addEventListener("keydown", (e) => { if (e.target === card && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); apply(x); render(); } });
    return card;
  }));
  const name = h("input", { value: t.name }) as HTMLInputElement;
  name.onchange = () => edit((s) => { s.name = name.value.trim() || s.name; });
  return [grid, t.builtIn ? null : h("div", { class: "sd-name" }, row("Name of your template", name))];
}

// ------------------------------------------------------------------ headings and ornaments of the user's own

function ownDesigns(kind: "heading" | "scene-break", t: TemplateSpec): (Node | null)[] {
  const mine = S.library.components.filter((c) => c.kind === kind), used = kind === "heading" ? t.heading : t.sceneBreak;
  const make = () => {
    const c = kind === "heading" ? duplicate(heading(t.heading), `${heading(t.heading).name} (mine)`) : duplicate({ kind: "scene-break", id: "", name: "", glyph: "\u2766", size: 1.2 }, "My ornament");
    editingComponent = c.id;
    edit((s) => { if (kind === "heading") s.heading = c.id; else s.sceneBreak = c.id; });
  };
  return [
    h("h2", {}, "Your own"),
    mine.length ? h("div", { class: "comp-list" }, ...mine.map((c) => {
      const open = editingComponent === c.id;
      return h("div", { class: "comp" + (open ? " open" : "") },
        h("div", { class: "comp-head" },
          h("span", { class: "kind-ico", html: kind === "heading" ? ICONS.heading : ICONS.scene }),
          h("span", { class: "name" }, c.name), c.id === used ? h("span", { class: "tag" }, "in use") : null,
          h("span", { class: "spacer" }),
          h("button", { class: "small", onclick: () => { duplicate(c); render(); } }, "Duplicate"),
          h("button", { class: "small", onclick: () => { editingComponent = open ? null : c.id; render(); } }, open ? "Close" : "Edit"),
          h("button", { class: "small", title: "Delete", onclick: () => removeComponent(c) }, h("span", { html: ICONS.trash }))),
        open ? (c.kind === "heading" ? headingEditor(c) : breakEditor(c)) : null);
    })) : null,
    h("div", { class: "pf-row" }, h("button", { class: "small", onclick: make }, kind === "heading" ? "+ Make my own from the chosen heading" : "+ Make my own ornament")),
  ];
}

function duplicate(c: Component, name?: string): Component {
  const copy = { ...structuredClone(c), id: newId(c.kind === "heading" ? "hd" : "sb"), name: name ?? `${c.name} (copy)`, builtIn: false } as Component;
  if (copy.kind === "scene-break" && copy.svg) { copy.svg = undefined; copy.glyph = copy.glyph || "* * *"; }
  S.library.components.unshift(copy);
  saveLibrary();
  return copy;
}

function removeComponent(c: Component) {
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

function headingEditor(c: HeadingComponent) {
  const set = <K extends keyof HeadingComponent>(k: K) => (v: HeadingComponent[K]) => { c[k] = v; touched(); render(); };
  const name = h("input", { value: c.name }) as HTMLInputElement;
  name.onchange = () => { c.name = name.value || c.name; touched(); render(); };
  const prefix = h("input", { value: c.labelPrefix, placeholder: "e.g. Chapter" }) as HTMLInputElement;
  prefix.onchange = () => { c.labelPrefix = prefix.value; touched(); render(); };
  const sink = h("input", { type: "range", min: 0, max: 40, step: 1, value: c.sink }) as HTMLInputElement;
  const sinkVal = h("span", { class: "range-val" }, `${c.sink}%`);
  sink.oninput = () => { c.sink = Number(sink.value); sinkVal.textContent = `${c.sink}%`; touched(); };
  return h("div", { class: "comp-body" },
    row("Name", name),
    h("div", { class: "pf-row two" },
      row("Number as", select(c.labelFormat, [["words", "Words (One)"], ["numerals", "Numerals (1)"], ["roman", "Roman (I)"], ["none", "No number"]], set("labelFormat"))),
      row("Word before", prefix)),
    h("div", { class: "pf-row two" },
      row("Number style", select(c.labelStyle, [["small-caps", "Small capitals"], ["numeral-large", "Large numeral"], ["caps-tracked", "Spaced capitals"], ["italic", "Italic"]], set("labelStyle"))),
      row("Title style", select(c.titleStyle, [["italic", "Italic"], ["caps-tracked", "Spaced capitals"], ["regular", "Regular"], ["bold", "Bold"], ["large", "Large, light"]], set("titleStyle")))),
    h("div", { class: "pf-row two" },
      row("Alignment", select(c.align, [["center", "Centred"], ["left", "Left"], ["right", "Right"]], set("align"))),
      row("Rule", select(c.rule, [["none", "None"], ["short", "Short rule"], ["long", "Full-width rule"]], set("rule")))),
    h("div", { class: "pf" }, h("span", {}, "Space above", info("How far down the page the heading starts, as a share of the page.")), h("div", { class: "pf-row" }, sink, sinkVal)),
  );
}

function breakEditor(c: SceneBreakComponent) {
  const name = h("input", { value: c.name }) as HTMLInputElement;
  name.onchange = () => { c.name = name.value || c.name; touched(); render(); };
  const glyph = h("input", { value: c.glyph, placeholder: "e.g. * * * or \u2766 or ~" }) as HTMLInputElement;
  glyph.oninput = () => { c.glyph = glyph.value; touched(); preview.textContent = c.glyph || "\u00A0"; };
  const size = h("input", { type: "range", min: 0.6, max: 2.4, step: 0.1, value: c.size }) as HTMLInputElement;
  const preview = h("div", { class: "sb-preview", style: `font-size: ${c.size * 18}px` }, c.glyph || "\u00A0");
  size.oninput = () => { c.size = Number(size.value); preview.style.fontSize = `${c.size * 18}px`; touched(); };
  const pick = (g: string) => h("button", { class: "small glyph", onclick: () => { c.glyph = g; glyph.value = g; preview.textContent = g; touched(); render(); } }, g);
  return h("div", { class: "comp-body" },
    row("Name", name),
    row("Ornament", glyph, "Type any characters, or pick one below."),
    h("div", { class: "pf-row wrap" }, ...["* * *", "\u2042", "\u2766", "\u2767", "\u2619", "~", "\u00B7 \u00B7 \u00B7", "\u2014 \u25C6 \u2014", "\u2726"].map(pick)),
    h("div", { class: "pf" }, h("span", {}, "Size"), size),
    preview,
  );
}
