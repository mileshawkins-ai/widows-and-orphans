/**
 * Styles: the book's design.
 *
 * While the Styles tab is open, the middle panel becomes the style designer (the
 * manuscript editor steps aside) and the preview on the right shows each choice
 * as it is made. The designer is a page of visual choices: template, text,
 * first paragraph, chapter headings, scene breaks, pictures, page headers, and
 * the user's own components. The sidebar keeps a short outline of the current
 * choices that jumps to each part of the designer.
 *
 * Changing anything on a built-in template first makes the user's own copy
 * ("… (my version)"), so the library templates never change. Custom templates
 * are kept in the user's library and travel inside the book's project file.
 */
import {
  formatChapterLabel, newId,
  type Component, type FontId, type HeadingComponent, type SceneBreakComponent, type TemplateSpec,
} from "../../src/themes/templates.js";
import { $, S, changed, emit, esc, h, info, on, settings, wao } from "./state.js";
import { TRIM_SIZES } from "../../src/export/trims.js";
import { ICONS } from "./icons.js";
import { refreshStyleCss } from "./style-menu.js";
import { blockStyleCss, blockStyles, type BlockStyles } from "../../src/themes/block-styles.js";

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
  if (on) renderDesigner();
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

// ------------------------------------------------------------------ sidebar outline

const SECTIONS: { id: string; name: string; summary: (t: TemplateSpec) => string }[] = [
  { id: "template", name: "Template", summary: (t) => t.name },
  { id: "text", name: "Text", summary: (t) => `${fontFamily(t.bodyFont)}, ${t.paragraphs === "spaced" ? "spaced paragraphs" : "indented paragraphs"}` },
  { id: "opening", name: "First paragraph", summary: (t) => [t.dropCap ? `${t.dropCap}-line drop cap` : "No drop cap", t.leadIn ? "small-caps opening" : ""].filter(Boolean).join(", ") },
  { id: "headings", name: "Chapter headings", summary: (t) => `${heading(t.heading).name}, ${fontFamily(t.headingFont)}` },
  { id: "breaks", name: "Scene breaks", summary: (t) => allComponents().find((c) => c.id === t.sceneBreak)?.name ?? "" },
  { id: "images", name: "Pictures", summary: (t) => { const im = t.images; return im ? `${im.border === "none" ? "No border" : im.border === "frame" ? "Framed" : "Hairline border"}, ${im.width}% wide` : "Style default"; } },
  { id: "blocks", name: "Lists, tables and blocks", summary: (t) => { const b = blockStyles(t.blocks); return `${b.callout === "shade" ? "Shaded" : b.callout === "box" ? "Boxed" : b.callout === "bar" ? "Side-ruled" : "Ruled"} call-outs, ${b.note === "hand" ? "handwritten" : b.note === "card" ? "boxed" : "italic"} notes`; } },
  { id: "pages", name: "Page headers and numbers", summary: (t) => `${t.runningHeads.folio === "top-outside" ? "Numbers top outside" : "Numbers bottom centre"}` },
  { id: "components", name: "My components", summary: () => { const n = S.library.components.length; return n ? `${n} of your own` : "None yet"; } },
];

function renderOutline() {
  const root = $("styles-tab");
  root.innerHTML = "";
  if (!S.book) return;
  const t = currentSpec();
  root.append(
    h("div", { class: "so-head" }, h("strong", {}, "Book design"),
      info("Your choices are made in the middle panel and shown in the preview on the right. Changing a built-in template makes your own copy, so the library stays as it is.")),
    h("ol", { class: "so-list" }, ...SECTIONS.map((s) =>
      h("li", {}, h("button", { class: "so-item", onclick: () => jump(s.id) }, h("span", { class: "so-name" }, s.name), h("small", {}, s.summary(t)))))),
  );
}

function jump(id: string) {
  if (!designing) document.querySelector<HTMLButtonElement>('#tabs [data-tab="styles-tab"]')?.click();
  const el = document.getElementById(`sd-${id}`);
  el?.scrollIntoView({ behavior: "smooth", block: "start" });
  el?.classList.add("flash");
  setTimeout(() => el?.classList.remove("flash"), 900);
}

// ------------------------------------------------------------------ the designer (middle panel)

interface TileOption<T> { value: T; label: string; preview: Node | string; note?: string }

/** A row of visual choices; the chosen one is outlined. */
function tiles<T>(options: TileOption<T>[], current: T, pick: (v: T) => void, cls = "") {
  return h("div", { class: `sd-tiles ${cls}`, role: "radiogroup" }, ...options.map((o) => {
    const on = o.value === current;
    const b = h("button", { class: "sd-tile" + (on ? " on" : ""), role: "radio", "aria-checked": String(on), title: o.note ?? o.label },
      h("div", { class: "sd-tile-pv" }, o.preview), h("div", { class: "sd-tile-label" }, o.label));
    b.addEventListener("click", () => pick(o.value));
    return b;
  }));
}

function sec(id: string, title: string, note: string, ...kids: (Node | null)[]) {
  return h("section", { class: "sd-sec", id: `sd-${id}` }, h("h2", {}, title, info(note)), ...kids.filter(Boolean) as Node[]);
}

function select<T extends string>(value: T, options: [T, string][], onChange: (v: T) => void) {
  const el = h("select", {}, ...options.map(([v, n]) => h("option", { value: v, selected: v === value }, n))) as HTMLSelectElement;
  el.onchange = () => onChange(el.value as T);
  return el;
}
const row = (label: string, el: HTMLElement, hint?: string) => h("label", { class: "pf" }, h("span", {}, label, hint ? info(hint) : null), el);

const SAMPLE = "The road ran out of the town and down to the flats, where the tide came in faster than a man could walk.";

function renderDesigner() {
  const root = $("style-designer");
  const keep = root.scrollTop;
  root.innerHTML = "";
  if (!S.book) return;
  const t = currentSpec();
  const bf = fontFamily(t.bodyFont), hf = fontFamily(t.headingFont);

  // ---- template
  const grid = h("div", { class: "tpl-grid sd-grid" });
  for (const x of allTemplates()) {
    const hc = heading(x.heading);
    const sample = h("div", { class: "tpl-sample", style: `--hf: "${fontFamily(x.headingFont)}"; --bf: "${fontFamily(x.bodyFont)}"` },
      h("div", { class: `s-label ls-${hc.labelStyle} al-${hc.align}` }, formatChapterLabel(hc, 1) || "\u00A0"),
      h("div", { class: `s-title ts-${hc.titleStyle} al-${hc.align}` }, "The Salt Road"),
      h("div", { class: "s-body" + (x.dropCap ? " dc" : "") }, "The road ran out of the town and down to the flats."));
    const card = h("div", { class: "tpl-card" + (x.id === t.id ? " selected" : ""), role: "button", tabindex: 0, title: x.description },
      sample,
      h("div", { class: "tpl-meta" }, h("strong", {}, x.name), x.builtIn ? null : h("span", { class: "badge" }, "Mine"), info(x.description)),
      x.builtIn ? null : h("div", { class: "tpl-actions" },
        h("button", { class: "small", title: "Delete this template", onclick: (e: Event) => { e.stopPropagation(); remove(x); } }, h("span", { html: ICONS.trash }), " Delete")));
    card.addEventListener("click", () => { apply(x); render(); });
    card.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); apply(x); render(); } });
    grid.append(card);
  }
  const nameInput = h("input", { value: t.name, disabled: !!t.builtIn }) as HTMLInputElement;
  nameInput.onchange = () => edit((s) => { s.name = nameInput.value.trim() || s.name; });

  // ---- text
  const fontTiles = (cur: FontId, pick: (f: FontId) => void, sample: string) => tiles(S.options.fonts.map((f) => ({
    value: f.id, label: f.family, note: f.note,
    preview: h("div", { class: "sd-font", style: `font-family: "${f.family}", serif` }, sample),
  })), cur, pick, "fonts");
  const paraPreview = (spaced: boolean) => h("div", { class: "sd-paras" + (spaced ? " spaced" : ""), style: `font-family: "${bf}", serif` },
    h("p", {}, "The road ran out of the town and down to the flats."), h("p", {}, "Nobody walked it after dark, and nobody said why."));

  // ---- first paragraph
  const opening = (drop: 0 | 2 | 3, lead: boolean) => h("div", { class: `sd-open dc${drop}${lead ? " lead" : ""}`, style: `font-family: "${bf}", serif` }, SAMPLE);

  // ---- headings
  const headingTiles = tiles(allComponents().filter((c): c is HeadingComponent => c.kind === "heading").map((c) => ({
    value: c.id, label: c.name + (c.builtIn ? "" : " (mine)"),
    preview: h("div", { class: "sd-head tpl-sample", style: `--hf: "${hf}"; --bf: "${bf}"` },
      h("div", { class: `s-label ls-${c.labelStyle} al-${c.align}` }, formatChapterLabel(c, 7) || "\u00A0"),
      c.rule !== "none" ? h("div", { class: `s-rule ${c.rule} al-${c.align}` }) : null,
      h("div", { class: `s-title ts-${c.titleStyle} al-${c.align}` }, "The Salt Road")),
  })), t.heading, (v) => edit((s) => { s.heading = v; }), "headings");
  const customHeading = S.library.components.find((c) => c.id === t.heading && c.kind === "heading") as HeadingComponent | undefined;

  // ---- scene breaks
  const breakTiles = tiles(allComponents().filter((c): c is SceneBreakComponent => c.kind === "scene-break").map((c) => ({
    value: c.id, label: c.name + (c.builtIn ? "" : " (mine)"),
    preview: h("div", { class: "sd-break", style: `font-family: "${bf}", serif` },
      c.svg ? h("span", { html: c.svg }) : h("span", { style: `font-size: ${c.size}em` }, c.glyph || "\u00A0")),
  })), t.sceneBreak, (v) => edit((s) => { s.sceneBreak = v; }), "breaks");
  const customBreak = S.library.components.find((c) => c.id === t.sceneBreak && c.kind === "scene-break") as SceneBreakComponent | undefined;

  // ---- pictures
  const im = t.images ?? { border: "none", caption: "italic", width: 100 };
  const setIm = <K extends keyof NonNullable<TemplateSpec["images"]>>(k: K) => (v: NonNullable<TemplateSpec["images"]>[K]) =>
    edit((s) => { s.images = { ...(s.images ?? { border: "none", caption: "italic", width: 100 }), [k]: v }; });
  const pic = (border: string, width = 100) => h("div", { class: `sd-pic b-${border}`, style: `--w: ${width}%` }, h("div", { class: "sd-pic-img" }));
  const cap = (style: string) => h("div", { class: "sd-pic-cap-pv" }, pic(im.border), h("div", { class: `sd-cap c-${style}`, style: `font-family: "${bf}", serif` }, "The harbour at low water, 1903"));

  // ---- lists, tables and blocks
  const bs = blockStyles(t.blocks);
  const setBs = (part: Partial<BlockStyles>) => edit((s) => { s.blocks = { ...s.blocks, ...part }; });
  /** One look, drawn by the same rules as the book: `part` is what this tile would change. */
  let samples = "";
  const blk = (html: string, part: Partial<BlockStyles>) => {
    const id = `sd-blk-${samples.split("/*").length}`;
    samples += `/* ${id} */\n${blockStyleCss({ ...bs, ...part }, { target: "print", scope: `.${id}` })}\n`;
    return h("div", { class: `sd-blk ${id}`, style: `font-family: "${bf}", serif`, html });
  };
  const UL = `<ul class="lb-list"><li>A lantern</li><li>Two days\u2019 bread</li><li>The ledger</li></ul>`, OL = UL.replace(/ul/g, "ol");
  const TABLE = `<table class="lb-table"><thead><tr><th>Tide</th><th>Time</th></tr></thead><tbody><tr><td>High</td><td>05.40</td></tr><tr><td>Low</td><td>11.52</td></tr><tr><td>High</td><td>18.06</td></tr></tbody></table>`;
  const CALL = `<div class="lb-callout"><p>Never cross after the second bell.</p></div>`;
  const NOTE = `<div class="lb-look-note"><p>Gone to the island. Don\u2019t wait up.</p></div>`;
  const LETTER = `<div class="lb-look-letter"><p>Dear Mara,</p><p>The house is yours now, and so is the ledger.</p></div>`;
  const CHAT = `<div class="lb-look-chat"><p class="lb-msg lb-msg-name">Tomas</p><p class="lb-msg">Where are you?</p><p class="lb-msg lb-msg-out">On the road</p></div>`;
  const opts = <K extends keyof BlockStyles>(key: K, html: string, list: [BlockStyles[K], string][]) =>
    tiles(list.map(([value, label]) => ({ value, label, preview: blk(html, { [key]: value } as Partial<BlockStyles>) })), bs[key], (v) => setBs({ [key]: v } as Partial<BlockStyles>));
  const listOpts = <K extends keyof BlockStyles["list"]>(key: K, html: string, list: [BlockStyles["list"][K], string][]) =>
    tiles(list.map(([value, label]) => ({ value, label, preview: blk(html, { list: { ...bs.list, [key]: value } }) })), bs.list[key], (v) => setBs({ list: { ...bs.list, [key]: v } }));
  const tableOpts = <K extends keyof BlockStyles["table"]>(key: K, list: [BlockStyles["table"][K], string][]) =>
    tiles(list.map(([value, label]) => ({ value, label, preview: blk(TABLE, { table: { ...bs.table, [key]: value } }) })), bs.table[key], (v) => setBs({ table: { ...bs.table, [key]: v } }));
  const blocksSec = sec("blocks", "Lists, tables and blocks", "How lists, tables, call-outs, written notes, letters and text conversations look wherever they are used in the book.",
    h("h3", {}, "Bulleted lists"), listOpts("bullet", UL, [["disc", "Dot"], ["circle", "Circle"], ["square", "Square"], ["dash", "Dash"]]),
    h("h3", {}, "Numbered lists"), listOpts("number", OL, [["decimal", "1, 2, 3"], ["alpha", "a, b, c"], ["roman", "i, ii, iii"]]),
    h("h3", {}, "Space between list items"), listOpts("spacing", UL, [["tight", "None"], ["open", "Half a line"]]),
    h("h3", {}, "Tables"), tableOpts("look", [["lines", "Line under each row"], ["rules", "Top, heading and foot"], ["grid", "Grid"], ["stripes", "Shaded rows"]]),
    h("h3", {}, "Table width"), tableOpts("width", [["auto", "As wide as needed"], ["full", "Full width"]]),
    h("h3", {}, "Call-outs"), opts("callout", CALL, [["shade", "Shaded"], ["box", "Box"], ["bar", "Rule at the side"], ["rules", "Rules above and below"]]),
    h("h3", {}, "Written notes"), opts("note", NOTE, [["hand", "Handwriting"], ["italic", "Italic"], ["card", "Card"]]),
    h("h3", {}, "Letters"), opts("letter", LETTER, [["plain", "Plain"], ["italic", "Italic"], ["hand", "Handwriting"]]),
    h("h3", {}, "Text conversations"), opts("chat", CHAT, [["bubbles", "Bubbles"], ["outline", "Outlined bubbles"], ["plain", "Plain text"]]));
  blocksSec.prepend(h("style", {}, samples));

  // ---- page headers
  const heads: [TemplateSpec["runningHeads"]["verso"], string][] = [["author", "Author"], ["title", "Book title"], ["chapter", "Chapter title"], ["none", "Nothing"]];

  root.append(
    h("div", { class: "sd-intro" },
      h("div", {}, h("h1", {}, "Book design"), h("p", { class: "muted" }, t.builtIn
        ? `Using ${t.name}. Any change below makes your own copy, \u201C${t.name} (my version)\u201D.`
        : `Editing your template \u201C${t.name}\u201D. Changes show in the preview straight away.`)),
      t.builtIn ? null : row("Template name", nameInput)),

    sec("template", "Template", "Choose a starting point for the whole book. You can change every part of it below.", grid),

    sec("text", "Text", "The typeface for the running text and how paragraphs are separated.",
      h("h3", {}, "Text typeface"), fontTiles(t.bodyFont, (f) => edit((s) => { s.bodyFont = f; }), "Aa Bb Cc \u2014 the tide came in"),
      h("h3", {}, "Paragraphs"),
      tiles([
        { value: "indented", label: "Indented", note: "First line indented, no space between paragraphs (fiction)", preview: paraPreview(false) },
        { value: "spaced", label: "Spaced", note: "No indent, a space between paragraphs (non-fiction)", preview: paraPreview(true) },
      ], t.paragraphs, (v) => edit((s) => { s.paragraphs = v as TemplateSpec["paragraphs"]; }), "wide")),

    sec("opening", "First paragraph", "How each chapter's first paragraph begins: a drop cap, and whether the first line is in small capitals.",
      h("h3", {}, "Drop cap"),
      tiles([0, 2, 3].map((d) => ({ value: d as 0 | 2 | 3, label: d ? `${d} lines` : "None", preview: opening(d as 0 | 2 | 3, t.leadIn) })), t.dropCap, (v) => edit((s) => { s.dropCap = v; }), "wide"),
      h("h3", {}, "Opening line"),
      tiles([
        { value: false, label: "Normal", preview: opening(0, false) },
        { value: true, label: "Small capitals", preview: opening(0, true) },
      ], t.leadIn, (v) => edit((s) => { s.leadIn = v; }), "wide")),

    sec("headings", "Chapter headings", "The design of each chapter's opening heading, and the typeface for headings.",
      headingTiles,
      customHeading ? h("div", { class: "sd-sub" }, h("h3", {}, `Adjust \u201C${customHeading.name}\u201D`), headingEditor(customHeading)) : null,
      h("div", { class: "pf-row" }, h("button", { class: "small", onclick: () => { const c = duplicate(heading(t.heading), `${heading(t.heading).name} (mine)`); edit((s) => { s.heading = c.id; }); } }, "+ Make my own from the chosen heading")),
      h("h3", {}, "Heading typeface"), fontTiles(t.headingFont, (f) => edit((s) => { s.headingFont = f; }), "Chapter Seven")),

    sec("breaks", "Scene breaks", "The ornament between scenes within a chapter.",
      breakTiles,
      customBreak ? h("div", { class: "sd-sub" }, h("h3", {}, `Adjust \u201C${customBreak.name}\u201D`), breakEditor(customBreak)) : null,
      h("div", { class: "pf-row" }, h("button", { class: "small", onclick: () => { const c = duplicate({ kind: "scene-break", id: "", name: "", glyph: "\u2766", size: 1.2 }, "My scene break"); edit((s) => { s.sceneBreak = c.id; }); } }, "+ Make my own ornament"))),

    sec("images", "Pictures", "How pictures in the text are framed, captioned and sized. Full-page pictures are set in each entry's settings.",
      h("h3", {}, "Border"),
      tiles([
        { value: "none", label: "None", preview: pic("none") },
        { value: "hairline", label: "Hairline", preview: pic("hairline") },
        { value: "frame", label: "Frame", note: "A fine line with a little white space inside", preview: pic("frame") },
      ], im.border, setIm("border")),
      h("h3", {}, "Caption"),
      tiles([
        { value: "italic", label: "Italic, centred", preview: cap("italic") },
        { value: "small-caps", label: "Small capitals", preview: cap("small-caps") },
        { value: "plain-left", label: "Plain, left", preview: cap("plain-left") },
      ], im.caption, setIm("caption")),
      h("h3", {}, "Largest width"),
      tiles([100, 75, 50].map((w) => ({ value: w as 100 | 75 | 50, label: w === 100 ? "Full width" : `${w}%`, preview: pic(im.border, w) })), im.width, setIm("width"))),

    blocksSec,

    sec("pages", "Page headers and numbers", "What runs along the top of left and right pages, and where page numbers go.",
      h("div", { class: "pf-row two" },
        row("Left page header", select(t.runningHeads.verso, heads, (v) => edit((s) => { s.runningHeads.verso = v; }))),
        row("Right page header", select(t.runningHeads.recto, heads, (v) => edit((s) => { s.runningHeads.recto = v; })))),
      tiles([
        { value: "bottom-center", label: "Bottom centre", preview: h("div", { class: "sd-folio bottom" }, h("span", {}, "27")) },
        { value: "top-outside", label: "Top, outside corner", preview: h("div", { class: "sd-folio top" }, h("span", {}, "27")) },
      ], t.runningHeads.folio, (v) => edit((s) => { s.runningHeads.folio = v as TemplateSpec["runningHeads"]["folio"]; }))),

    sec("components", "My components", "Chapter headings and scene breaks you have made. They can be used in any of your templates.", componentsList()),
  );
  root.scrollTop = keep;
}

// ------------------------------------------------------------------ components

function componentsList() {
  const mine = S.library.components;
  if (!mine.length) return h("p", { class: "muted" }, "None yet. Use \u201CMake my own\u201D under Chapter headings or Scene breaks.");
  const list = h("div", { class: "comp-list" });
  for (const c of mine) {
    const open = editingComponent === c.id;
    list.append(h("div", { class: "comp" + (open ? " open" : "") },
      h("div", { class: "comp-head" },
        h("span", { class: "kind-ico", html: c.kind === "heading" ? ICONS.heading : ICONS.scene }),
        h("span", { class: "name" }, c.name),
        h("span", { class: "tag" }, c.kind === "heading" ? "chapter heading" : "scene break"),
        h("span", { class: "spacer" }),
        h("button", { class: "small", onclick: () => { duplicate(c); render(); } }, "Duplicate"),
        h("button", { class: "small", onclick: () => { editingComponent = open ? null : c.id; render(); } }, open ? "Close" : "Edit"),
        h("button", { class: "small", title: "Delete", onclick: () => removeComponent(c) }, h("span", { html: ICONS.trash }))),
      open ? (c.kind === "heading" ? headingEditor(c) : breakEditor(c)) : null));
  }
  return list;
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
