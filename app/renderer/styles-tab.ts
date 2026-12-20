/**
 * Styles tab: choose a template from the library, make your own templates, and
 * build reusable components (chapter headings, scene breaks) that templates use.
 * Custom templates are kept in the user's library and travel inside the book's
 * project file, so a book opens the same on another computer.
 */
import {
  formatChapterLabel, newId,
  type Component, type FontId, type HeadingComponent, type SceneBreakComponent, type TemplateSpec,
} from "../../src/themes/templates.js";
import { $, S, changed, esc, h, info, on, settings, wao } from "./state.js";
import { ICONS } from "./icons.js";

let editing: string | null = null;
let editingComponent: string | null = null;

export function initStylesTab() {
  on("book-opened", render);
}

function allTemplates(): TemplateSpec[] {
  const list = [...S.options.library, ...S.library.templates];
  // A book made elsewhere may carry a template this computer's library doesn't have.
  const embedded = (settings().template as { spec?: TemplateSpec } | undefined)?.spec;
  if (embedded && !list.some((t) => t.id === embedded.id)) list.push(embedded);
  return list;
}
const allComponents = (): Component[] => [...S.library.components, ...S.options.builtInComponents];
const fontFamily = (id: FontId) => S.options.fonts.find((f) => f.id === id)?.family ?? "serif";
const heading = (id: string) => (allComponents().find((c) => c.kind === "heading" && c.id === id) ?? S.options.builtInComponents[0]) as HeadingComponent;

let saveTimer = 0;
function saveLibrary() {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(() => wao.saveLibrary(S.library), 400);
}

/** Use a template for this book (and carry it in the book when it's a custom one). */
function apply(spec: TemplateSpec) {
  const st = settings();
  st.style = spec.id;
  if (spec.builtIn) st.template = undefined;
  else {
    const used = S.library.components.filter((c) => c.id === spec.heading || c.id === spec.sceneBreak);
    st.template = { spec, components: used };
  }
  changed(300);
}

/** After a custom template or component changes: refresh the copy embedded in the book. */
function touched() {
  saveLibrary();
  const st = settings();
  const spec = S.library.templates.find((t) => t.id === st.style);
  if (spec) apply(spec);
}

export function render() {
  const root = $("styles-tab");
  root.innerHTML = "";
  if (!S.book) return;
  const current = settings().style;

  const grid = h("div", { class: "tpl-grid" });
  for (const t of allTemplates()) {
    const hc = heading(t.heading);
    const sample = h("div", { class: "tpl-sample", style: `--hf: "${fontFamily(t.headingFont)}"; --bf: "${fontFamily(t.bodyFont)}"` },
      h("div", { class: `s-label ls-${hc.labelStyle} al-${hc.align}` }, formatChapterLabel(hc, 1) || "\u00A0"),
      h("div", { class: `s-title ts-${hc.titleStyle} al-${hc.align}` }, "The Salt Road"),
      h("div", { class: "s-body" + (t.dropCap ? " dc" : "") }, "The road ran out of the town and down to the flats."));
    const card = h("div", { class: "tpl-card" + (t.id === current ? " selected" : ""), role: "button", tabindex: 0, title: t.description },
      sample,
      h("div", { class: "tpl-meta" }, h("strong", {}, t.name), t.builtIn ? null : h("span", { class: "badge" }, "Mine"), info(t.description)),
      h("div", { class: "tpl-actions" },
        t.builtIn
          ? h("button", { class: "small", onclick: (e: Event) => { e.stopPropagation(); customise(t); } }, "Customise")
          : h("button", { class: "small", onclick: (e: Event) => { e.stopPropagation(); editing = editing === t.id ? null : t.id; apply(t); render(); } }, editing === t.id ? "Close" : "Edit"),
        t.builtIn ? null : h("button", { class: "small", onclick: (e: Event) => { e.stopPropagation(); remove(t); } }, "Delete")));
    card.addEventListener("click", () => { apply(t); render(); });
    card.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); apply(t); render(); } });
    grid.append(card);
  }

  root.append(h("details", { class: "fs", open: true }, h("summary", {}, "Template library", info("Choose a look for the whole book. Customise makes your own copy to change.")), grid));

  const edited = S.library.templates.find((t) => t.id === editing);
  if (edited) root.append(templateEditor(edited));
  root.append(componentsSection());
}

function customise(t: TemplateSpec) {
  const copy: TemplateSpec = { ...structuredClone(t), id: newId("tpl"), name: `${t.name} (my version)`, builtIn: false, description: `Based on ${t.name}.` };
  S.library.templates.push(copy);
  saveLibrary();
  editing = copy.id;
  apply(copy);
  render();
}

function remove(t: TemplateSpec) {
  S.library.templates = S.library.templates.filter((x) => x.id !== t.id);
  saveLibrary();
  if (settings().style === t.id) apply(S.options.library.find((x) => x.id === t.base)!);
  if (editing === t.id) editing = null;
  render();
}

// ------------------------------------------------------------------ template editor

function select<T extends string>(value: T, options: [T, string][], onChange: (v: T) => void) {
  const el = h("select", {}, ...options.map(([v, n]) => h("option", { value: v, selected: v === value }, n))) as HTMLSelectElement;
  el.onchange = () => onChange(el.value as T);
  return el;
}
const row = (label: string, el: HTMLElement, hint?: string) => h("label", { class: "pf" }, h("span", {}, label, hint ? info(hint) : null), el);

function templateEditor(t: TemplateSpec) {
  const set = <K extends keyof TemplateSpec>(k: K) => (v: TemplateSpec[K]) => { t[k] = v; touched(); render(); };
  const fonts = S.options.fonts.map((f) => [f.id, `${f.family} \u2014 ${f.note}`] as [FontId, string]);
  const headings = allComponents().filter((c) => c.kind === "heading").map((c) => [c.id, c.name + (c.builtIn ? "" : " (mine)")] as [string, string]);
  const breaks = allComponents().filter((c) => c.kind === "scene-break").map((c) => [c.id, c.name + (c.builtIn ? "" : " (mine)")] as [string, string]);
  const heads: [TemplateSpec["runningHeads"]["verso"], string][] = [["author", "Author"], ["title", "Book title"], ["chapter", "Chapter title"], ["none", "Nothing"]];
  const name = h("input", { value: t.name }) as HTMLInputElement;
  name.onchange = () => { t.name = name.value || t.name; touched(); render(); };
  const lead = h("input", { type: "checkbox", checked: t.leadIn }) as HTMLInputElement;
  lead.onchange = () => { t.leadIn = lead.checked; touched(); };

  return h("details", { class: "fs editor-fs", open: true }, h("summary", {}, `Edit template: ${t.name}`),
    row("Name", name),
    row("Text font", select(t.bodyFont, fonts, set("bodyFont"))),
    row("Heading font", select(t.headingFont, fonts, set("headingFont"))),
    row("Chapter heading", select(t.heading, headings, set("heading")), "A component: make your own under Components below."),
    row("Scene break", select(t.sceneBreak, breaks, set("sceneBreak"))),
    row("Drop cap", select(String(t.dropCap) as "0" | "2" | "3", [["0", "None"], ["2", "Two lines"], ["3", "Three lines"]], (v) => set("dropCap")(Number(v) as 0 | 2 | 3))),
    h("label", { class: "check" }, lead, " First line of each chapter in small capitals"),
    row("Paragraphs", select(t.paragraphs, [["indented", "Indented (fiction)"], ["spaced", "Spaced, no indent (non-fiction)"]], set("paragraphs"))),
    h("div", { class: "pf-row two" },
      row("Left page header", select(t.runningHeads.verso, heads, (v) => { t.runningHeads.verso = v; touched(); })),
      row("Right page header", select(t.runningHeads.recto, heads, (v) => { t.runningHeads.recto = v; touched(); }))),
    row("Page numbers", select(t.runningHeads.folio, [["bottom-center", "Bottom centre"], ["top-outside", "Top, outside corner"]], (v) => { t.runningHeads.folio = v; touched(); })),
  );
}

// ------------------------------------------------------------------ components

function componentsSection() {
  const list = h("div", { class: "comp-list" });
  for (const c of allComponents()) {
    const open = editingComponent === c.id;
    list.append(h("div", { class: "comp" + (open ? " open" : "") },
      h("div", { class: "comp-head" },
        h("span", { class: "kind-ico", html: c.kind === "heading" ? ICONS.heading : ICONS.scene }),
        h("span", { class: "name" }, c.name),
        c.builtIn ? h("span", { class: "tag" }, "built in") : h("span", { class: "badge" }, "Mine"),
        h("span", { class: "spacer" }),
        h("button", { class: "small", onclick: () => duplicate(c) }, "Duplicate"),
        c.builtIn ? null : h("button", { class: "small", onclick: () => { editingComponent = open ? null : c.id; render(); } }, open ? "Close" : "Edit"),
        c.builtIn ? null : h("button", { class: "small", title: "Delete", onclick: () => removeComponent(c) }, h("span", { html: ICONS.trash }))),
      open ? (c.kind === "heading" ? headingEditor(c) : breakEditor(c)) : null));
  }
  return h("details", { class: "fs", open: true }, h("summary", {}, "Components", info("Building blocks that templates use. Duplicate one to make your own, then pick it in a template. Text styles for paragraphs and subheadings are made from the style menu above the manuscript.")),
    h("div", { class: "pf-row" },
      h("button", { class: "small", onclick: () => duplicate(S.options.builtInComponents.find((c) => c.kind === "heading")!, "New chapter heading") }, "+ Chapter heading"),
      h("button", { class: "small", onclick: () => duplicate({ kind: "scene-break", id: "", name: "", glyph: "\u2766", size: 1.2 }, "New scene break") }, "+ Scene break")),
    list);
}

function duplicate(c: Component, name?: string) {
  const copy = { ...structuredClone(c), id: newId(c.kind === "heading" ? "hd" : "sb"), name: name ?? `${c.name} (copy)`, builtIn: false } as Component;
  if (copy.kind === "scene-break" && copy.svg) { copy.svg = undefined; copy.glyph = copy.glyph || "* * *"; }
  S.library.components.unshift(copy);
  editingComponent = copy.id;
  saveLibrary();
  render();
}

function removeComponent(c: Component) {
  if (S.library.templates.some((t) => t.heading === c.id || t.sceneBreak === c.id)) {
    alertInline(`\u201C${esc(c.name)}\u201D is used by one of your templates. Choose another component there first.`);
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
    h("div", { class: "pf" }, h("span", {}, "Space above"), h("div", { class: "pf-row" }, sink, sinkVal)),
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
  const pick = (g: string) => h("button", { class: "small glyph", onclick: () => { c.glyph = g; glyph.value = g; preview.textContent = g; touched(); } }, g);
  return h("div", { class: "comp-body" },
    row("Name", name),
    row("Ornament", glyph, "Type any characters, or pick one:"),
    h("div", { class: "pf-row wrap" }, ...["* * *", "\u2042", "\u2766", "\u2767", "\u2619", "~", "\u00B7 \u00B7 \u00B7", "\u2014 \u25C6 \u2014", "\u2726"].map(pick)),
    h("div", { class: "pf" }, h("span", {}, "Size"), size),
    preview,
  );
}
