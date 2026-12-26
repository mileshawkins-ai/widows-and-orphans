/**
 * Book tab: book details (title, author, publisher, logo, ISBNs...), the project
 * file, print settings (KDP trim sizes, type size, line spacing, margins) and
 * book-wide preferences such as which page chapters open on.
 */
import { detailsChanged } from "./details.js";
import type { BookMeta, ChapterStartRule } from "../../src/model/types.js";
import { KDP_MIN_OUTSIDE, kdpMinGutter, TRIM_SIZES } from "../../src/export/trims.js";
import { ICONS } from "./icons.js";
import { sectionIcon } from "./setting-icons.js";
import { respell, spellingSettings } from "./spelling.js";
import { popupMenu } from "./style-menu.js";
import { $, S, changed, emit, esc, h, info, on, onSynced, settings, toast, unwrap, wao } from "./state.js";
import { openAsBook } from "../../src/model/outline.js";

const LANGUAGES: [string, string][] = [
  ["en-GB", "English (UK)"], ["en-US", "English (US)"], ["en-AU", "English (Australia)"], ["en-CA", "English (Canada)"],
  ["de-DE", "German"], ["fr-FR", "French"], ["es-ES", "Spanish"], ["it-IT", "Italian"], ["nl-NL", "Dutch"], ["pt-PT", "Portuguese"],
];

const RULES: { id: ChapterStartRule; name: string; note: string }[] = [
  { id: "right", name: "All chapters on a right-hand page", note: "The classic choice; may leave blank left pages." },
  { id: "either", name: "Next page, left or right", note: "No blank pages; saves paper." },
  { id: "first-right", name: "First chapter on the right, then next page", note: "A strong start without blank pages later." },
  { id: "left", name: "All chapters on a left-hand page", note: "For books with a picture or epigraph facing each opener." },
  { id: "alternate", name: "Alternate right and left", note: "Chapter 1 right, chapter 2 left, and so on." },
];

export function initBookTab() {
  on("book-opened", async () => { await loadDefaults(); render(); });
  // A new style or trim size changes the style's own size and spacing.
  let seen = "";
  onSynced(async () => {
    if (!S.book) return;
    const key = `${settings().style}|${settings().trim}`;
    if (key === seen) return;
    const first = !seen;
    seen = key;
    if (first) return;
    await loadDefaults();
    render();
  });
  on("pages", marginCheck);
}

async function loadDefaults() {
  try { styleDefaults = unwrap(await wao.styleDefaults()); } catch { styleDefaults = null; }
}

/** A collapsible group; `title` may carry an explanation shown from an (i) icon. */
function section(heading: string | [string, string], ...kids: (Node | null)[]) {
  const [title, note] = Array.isArray(heading) ? heading : [heading, ""];
  const open = localStorage.getItem(`book-sec-${title}`) !== "closed";
  const det = h("details", { class: "fs", open }, h("summary", {}, sectionIcon(title), title, note ? info(note) : null), ...kids.filter(Boolean) as Node[]);
  det.addEventListener("toggle", () => localStorage.setItem(`book-sec-${title}`, det.open ? "open" : "closed"));
  return det;
}

function text(label: string, key: keyof BookMeta, opts: { placeholder?: string; multiline?: boolean; hint?: string } = {}) {
  const meta = S.book!.meta as unknown as Record<string, string | undefined>;
  const el = (opts.multiline ? h("textarea", { rows: 3 }) : h("input", { placeholder: opts.placeholder ?? "" })) as HTMLInputElement;
  el.value = meta[key] ?? "";
  el.dataset.key = key;
  el.addEventListener("input", () => {
    const v = el.value, was = { ...S.book!.meta };
    if (key === "title" || key === "author") meta[key] = v || meta[key];
    else meta[key] = v.trim() ? v : undefined;
    if (key === "title" || key === "subtitle" || key === "author" || key === "publisher") { detailsChanged(was); return; }
    changed();
    document.dispatchEvent(new Event("wao-meta")); // fields in the editor show the new value
  });
  return h("label", { class: "pf" }, h("span", {}, label, opts.hint ? info(opts.hint) : null), el);
}

function render() {
  const root = $("book-tab");
  root.innerHTML = "";
  const b = S.book;
  if (!b) return;
  const st = settings();

  // ---------------- details
  const lang = h("select", {}, ...LANGUAGES.map(([v, n]) => h("option", { value: v, selected: b.meta.language === v }, n))) as HTMLSelectElement;
  if (!LANGUAGES.some(([v]) => v === b.meta.language)) lang.prepend(h("option", { value: b.meta.language, selected: true }, b.meta.language));
  lang.onchange = () => { b.meta.language = lang.value; changed(); respell(); emit("spelling"); };

  const logoBox = h("div", { class: "logo-box" });
  const drawLogo = () => {
    logoBox.innerHTML = "";
    const a = b.meta.publisherLogo ? b.assets[b.meta.publisherLogo] : undefined;
    logoBox.append(
      a ? h("img", { src: a.url, alt: "Publisher logo" }) : h("span", { class: "muted" }, "No logo"),
      h("button", { class: "small", onclick: chooseLogo }, a ? "Change\u2026" : "Choose\u2026"),
    );
    if (a) logoBox.append(h("button", { class: "small", onclick: () => { b.meta.publisherLogo = undefined; drawLogo(); changed(); } }, "Remove"));
  };
  const chooseLogo = async () => {
    try {
      const a = unwrap(await wao.addImage());
      if (!a) return;
      b.assets[a.id] = a;
      b.meta.publisherLogo = a.id;
      drawLogo();
      changed();
    } catch (e) { toast(esc((e as Error).message)); }
  };
  drawLogo();

  // ---------------- file
  root.append(section(["File", "Projects (.wao) keep your edits, pictures and settings. Your Word file is never changed."],
    h("div", { class: "file-line" }, h("span", { class: "muted" }, S.projectPath ? "Project" : "Not saved yet"), h("span", { class: "path", title: S.projectPath }, S.projectPath ? S.projectPath.split(/[\\/]/).pop()! : S.fileName)),
    h("div", { class: "pf-row" },
      h("button", { class: "small", onclick: () => emitMenu("save") }, "Save"),
      h("button", { class: "small", onclick: () => emitMenu("save-as") }, "Save as\u2026"),
      h("button", { class: "small", onclick: () => emitMenu("open-project") }, "Open book project\u2026")),
  ));

  root.append(section("Book details",
    text("Title", "title"),
    text("Subtitle", "subtitle", { placeholder: "Optional" }),
    text("Author", "author"),
    text("Publisher", "publisher", { placeholder: "Optional" }),
    h("div", { class: "pf" }, h("span", {}, "Publisher logo", info("Shown at the foot of the title page.")), logoBox),
    h("label", { class: "pf" }, h("span", {}, "Language", info("Sets hyphenation, and British or American spelling unless you choose otherwise below.")), lang),
    h("div", { class: "pf-row two" }, text("Print ISBN", "identifier", { placeholder: "978\u2026" }), text("Ebook ISBN", "ebookIsbn", { placeholder: "Optional" })),
    text("Copyright line", "rights", { placeholder: `Copyright \u00A9 ${new Date().getFullYear()} ${b.meta.author}` }),
    text("Description", "description", { multiline: true, hint: "Used in the ebook's catalogue details." }),
  ));

  root.append(section("Spelling and grammar", ...spellingSettings()));

  // ---------------- print
  const trim = h("select", {}) as HTMLSelectElement;
  for (const group of ["Novels and memoir", "Non-fiction and textbooks", "Large, square and landscape"]) {
    const og = h("optgroup", { label: group });
    for (const t of S.options.trims.filter((x) => x.group === group)) og.append(h("option", { value: t.id, selected: t.id === st.trim }, `${t.label}${t.hardcover ? " \u00B7 hardcover too" : ""}`));
    trim.append(og);
  }
  trim.onchange = () => { st.trim = trim.value; if (st.margins) st.margins = undefined; changed(); drawMargins(); };
  trim.hidden = true;
  const trimBtn = h("button", { class: "trim-pick", type: "button", "aria-haspopup": "menu", title: "Choose a trim size" }, ...trimLabel(TRIM_SIZES[st.trim]));
  trimBtn.addEventListener("click", () => {
    const r = trimBtn.getBoundingClientRect();
    const groups = ["Novels and memoir", "Non-fiction and textbooks", "Large, square and landscape"] as const;
    popupMenu(() => groups.flatMap((g, gi) => [
      ...(gi ? [{ label: "", sep: true }] : []),
      ...S.options.trims.filter((x) => x.group === g).map((t) => ({
        label: t.label, checked: t.id === st.trim,
        lead: ICONS.paperback + (t.hardcover ? ICONS.hardcover : ICONS.blank),
        run: () => { trim.value = t.id; trim.dispatchEvent(new Event("change")); },
      })),
    ]), { x: r.left, y: r.bottom + 2 });
  });

  const [fontSlider, lhSlider] = sizeSliders();

  const t = TRIM_SIZES[st.trim];
  const m = st.margins ?? t.margins;
  const mAuto = h("input", { type: "checkbox", checked: !st.margins }) as HTMLInputElement;
  mAuto.onchange = () => { st.margins = mAuto.checked ? undefined : { ...t.margins }; render(); changed(); };
  const level = h("input", { type: "checkbox", id: "balance-pages", checked: st.balance !== false }) as HTMLInputElement;
  level.onchange = () => { st.balance = level.checked ? undefined : false; changed(); };
  const hyph = h("input", { type: "checkbox", id: "hyphenate", checked: st.hyphenate !== false }) as HTMLInputElement;
  hyph.onchange = () => { st.hyphenate = hyph.checked ? undefined : false; changed(); };
  const widows = h("select", { id: "widows" }, ...([[2, "At least 2 lines (usual)"], [3, "At least 3 lines"], [1, "Allow single lines"]] as const).map(([v, n]) => h("option", { value: v, selected: v === (st.widows ?? 2) }, n))) as HTMLSelectElement;
  widows.onchange = () => { const v = Number(widows.value) as 1 | 2 | 3; st.widows = v === 2 ? undefined : v; changed(); };
  const marginInput = (k: keyof typeof m, label: string) => {
    const el = h("input", { type: "number", min: 0.25, max: 2, step: 0.025, value: m[k], disabled: !st.margins, class: "narrow" }) as HTMLInputElement;
    el.onchange = () => { const v = Number(el.value); if (st.margins && v > 0 && v < 3) { st.margins[k] = v; marginCheck(); drawMargins(); changed(); } };
    const lbl = h("label", { class: "pf mini" }, h("span", {}, label), el);
    for (const ev of ["mouseenter", "focusin"]) lbl.addEventListener(ev, () => markMargin(k));
    for (const ev of ["mouseleave", "focusout"]) lbl.addEventListener(ev, () => markMargin(null));
    return lbl;
  };

  root.append(section("Print settings",
    h("label", { class: "pf" }, h("span", {}, "Trim size (Amazon KDP)", info("Every paperback size KDP offers. Pb: paperback. Hc: hardcover is offered in this size too.")), trimBtn, trim),
    h("div", { class: "pf" }, h("span", {}, "Type size", info("Most novels use 10.5\u201312 pt; large print starts at 14 pt.")), fontSlider),
    h("div", { class: "pf" }, h("span", {}, "Line spacing", info("Multiple of the type size. Books usually sit between 1.3 and 1.45.")), lhSlider),
    h("div", { class: "pf" }, h("span", {}, "Margins (inches)"),
      h("label", { class: "check" }, mAuto, " Recommended for this trim size"),
      h("div", { class: "margin-diagram", id: "margin-diagram", title: "The margins on a two-page spread. Point at a margin box to see which edge it sets." }),
      h("div", { class: "pf-row four" }, marginInput("top", "Top"), marginInput("bottom", "Bottom"), marginInput("inside", "Inside"), marginInput("outside", "Outside")),
      h("small", { id: "margin-check" })),
    h("label", { class: "check" }, level, " Balance facing pages", info("The two pages of a spread end on the same line. Where they would not, space round headings and scene breaks opens a little, or both pages end a line or two early. Pages with footnotes are left as they are.")),
    h("label", { class: "check" }, hyph, " Hyphenate words", info("Long words may break at the end of a line, which keeps the spaces between words even. Broken words have a faint underline in the editor; right-click one to stop it breaking. Ebook readers make their own choice.")),
    h("label", { class: "pf" }, h("span", {}, "Lines kept together", info("When a paragraph runs over a page, how many of its lines must stay together at the foot of one page (orphans) and the head of the next (widows).")), widows),
  ));

  // ---------------- book-wide preferences
  const rules = h("div", { class: "radio-list" }, ...RULES.map((r) => {
    const input = h("input", { type: "radio", name: "chapter-start", value: r.id, checked: st.chapterStart === r.id }) as HTMLInputElement;
    input.onchange = () => { st.chapterStart = r.id; changed(); emit("outline"); };
    return h("label", { class: "radio" }, input, h("span", {}, h("strong", {}, r.name), info(r.note)));
  }));
  /** One choice for every part (or volume); a part changed on its own later keeps its own. */
  const openings = (kind: "part" | "volume", label: string, tip: string) => {
    const key = kind === "part" ? "partStart" : "volumeStart";
    const sel = h("select", { id: `${kind}-start` }, ...([
      ...(kind === "part" ? [["two-page", "Two pages, title on the right"]] : []),
      ["right", "Right-hand page"], ["left", "Left-hand page"], ["either", "Next page, left or right"],
    ] as [string, string][]).map(([v, n]) => h("option", { value: v, selected: v === (st[key] ?? (kind === "part" ? "two-page" : "right")) }, n))) as HTMLSelectElement;
    sel.onchange = () => {
      if (kind === "part") st.partStart = sel.value as typeof st.partStart; else st.volumeStart = sel.value as typeof st.volumeStart;
      b.sections = b.sections.map((s) => (s.kind === kind ? openAsBook(s, st) : s));
      changed(); emit("outline");
    };
    return h("label", { class: "pf" }, h("span", {}, label, info(tip)), sel);
  };
  const auto = h("input", { type: "checkbox", checked: st.autoNumber }) as HTMLInputElement;
  auto.onchange = () => { st.autoNumber = auto.checked; changed(); emit("outline"); };
  root.append(section(["Chapter openings", "Any entry can override this in its settings in the Contents tab."],
    rules,
    openings("part", "Parts begin on", "Applies to every part in the book. A single part can still be changed in its own settings."),
    openings("volume", "Volumes begin on", "Applies to every volume in the book. A single volume can still be changed in its own settings."),
    h("label", { class: "check" }, auto, " Number chapters and parts automatically, in order"),
  ));
  marginCheck();
  drawMargins();
}

/** A two-page spread with its text blocks, drawn to scale; each margin can be lit up. */
function drawMargins() {
  const el = document.getElementById("margin-diagram");
  if (!el || !S.book) return;
  const st = settings();
  const t = TRIM_SIZES[st.trim];
  const m = st.margins ?? t.margins;
  const H = 74, k = H / t.heightIn, W = t.widthIn * k, pad = 6;
  const page = (x: number, left: boolean) => {
    const ins = m.inside * k, out = m.outside * k, top = m.top * k, bot = m.bottom * k;
    const tx = left ? x + out : x + ins, tw = W - ins - out;
    const lines = Array.from({ length: 7 }, (_, i) => `<path d="M${tx + 2} ${pad + top + 3 + i * ((H - top - bot - 6) / 6)}h${tw - 4}" class="md-line"/>`).join("");
    return `<rect x="${x}" y="${pad}" width="${W}" height="${H}" class="md-page"/>
      <rect x="${x}" y="${pad}" width="${W}" height="${top}" class="md-m" data-m="top"/>
      <rect x="${x}" y="${pad + H - bot}" width="${W}" height="${bot}" class="md-m" data-m="bottom"/>
      <rect x="${left ? x + W - ins : x}" y="${pad}" width="${ins}" height="${H}" class="md-m" data-m="inside"/>
      <rect x="${left ? x : x + W - out}" y="${pad}" width="${out}" height="${H}" class="md-m" data-m="outside"/>
      <rect x="${tx}" y="${pad + top}" width="${tw}" height="${H - top - bot}" class="md-text"/>${lines}`;
  };
  const x0 = 4;
  el.innerHTML = `<svg viewBox="0 0 ${2 * W + 8} ${H + 2 * pad}" width="${2 * W + 8}" height="${H + 2 * pad}" aria-hidden="true">${page(x0, true)}${page(x0 + W, false)}<path d="M${x0 + W} ${pad - 2}v${H + 4}" class="md-fold"/></svg>`;
}

function markMargin(k: string | null) {
  document.querySelectorAll<SVGElement>("#margin-diagram .md-m").forEach((r) => r.classList.toggle("on", r.dataset.m === k));
}

// ------------------------------------------------------------------ marked slider

/** The style's own size and spacing for this book (shown when nothing is overridden). */
/** The text's size and line spacing, here and in the Styles tab. */
function sizeSliders() {
  const st = settings();
  const defaults = textDefaults();
  const fontSlider = markedSlider({
    min: 8, max: 14, step: 0.25, unit: "pt", value: st.fontSize, styleValue: defaults.fontSize,
    marks: [9, 10, 10.5, 11, 11.5, 12, 13, 14].map((v) => ({ v, label: Number.isInteger(v) ? String(v) : "" })),
    limits: [6, 24],
    onChange: (v) => { st.fontSize = v; changed(900); },
  });
  const lhSlider = markedSlider({
    min: 1.1, max: 1.8, step: 0.01, unit: "\u00D7", value: st.lineHeight, styleValue: defaults.lineHeight, digits: 2,
    marks: [{ v: 1.2, label: "1.2" }, { v: 1.3, label: "1.3" }, { v: 1.4, label: "1.4" }, { v: 1.5, label: "1.5" }, { v: 1.6, label: "1.6" }],
    limits: [1, 2.5],
    onChange: (v) => { st.lineHeight = v; changed(900); },
  });
  return [fontSlider, lhSlider];
}
/** The size and line spacing of the book's style, where the author has set none. */
export const textDefaults = () => styleDefaults ?? { fontSize: 11, lineHeight: 1.38 };
export function textSliders(): HTMLElement[] {
  const [size, line] = sizeSliders();
  return [h("div", { class: "pf" }, h("span", {}, "Size"), size), h("div", { class: "pf" }, h("span", {}, "Line spacing"), line)];
}

let styleDefaults: { fontSize: number; lineHeight: number } | null = null;

interface SliderOpts {
  min: number; max: number; step: number; unit: string; digits?: number;
  /** Current override, or undefined to follow the style. */
  value: number | undefined;
  styleValue: number;
  marks: { v: number; label: string }[];
  /** Range the number box accepts (wider than the slider). */
  limits: [number, number];
  onChange: (v: number | undefined) => void;
}

/**
 * A slider with labelled marks at the usual values (it snaps to them when close),
 * a number box to type any value, and a way back to the style's own setting.
 */
function markedSlider(o: SliderOpts) {
  const fmt = (v: number) => (o.digits ? v.toFixed(o.digits) : String(Math.round(v * 100) / 100));
  const listId = `marks-${Math.random().toString(36).slice(2, 7)}`;
  const range = h("input", { type: "range", min: o.min, max: o.max, step: o.step, list: listId, value: o.value ?? o.styleValue }) as HTMLInputElement;
  const num = h("input", { type: "number", min: o.limits[0], max: o.limits[1], step: o.step, class: "narrow", value: o.value !== undefined ? fmt(o.value) : "", placeholder: fmt(o.styleValue) }) as HTMLInputElement;
  const reset = h("button", { class: "link", title: "Use the style's setting again" }, "Style default");
  const wrap = h("div", { class: "mslider" + (o.value === undefined ? " is-default" : "") });
  const set = (v: number | undefined) => {
    wrap.classList.toggle("is-default", v === undefined);
    range.value = String(v ?? o.styleValue);
    num.value = v === undefined ? "" : fmt(v);
    reset.hidden = v === undefined;
    o.onChange(v);
  };
  range.addEventListener("input", () => {
    let v = Number(range.value);
    const near = o.marks.find((m) => Math.abs(m.v - v) <= o.step * 1.5 + 0.001);
    if (near) v = near.v;
    set(v);
  });
  num.addEventListener("change", () => {
    const v = Number(num.value);
    if (!num.value.trim()) set(undefined);
    else if (v >= o.limits[0] && v <= o.limits[1]) set(v);
    else num.value = o.value !== undefined ? fmt(o.value) : "";
  });
  reset.addEventListener("click", () => set(undefined));
  reset.hidden = o.value === undefined;
  const pct = (v: number) => ((v - o.min) / (o.max - o.min)) * 100;
  const ticks = h("div", { class: "ms-marks" }, ...o.marks.map((m) =>
    h("button", { class: "ms-mark", style: `left: ${pct(m.v)}%`, title: `${m.v} ${o.unit}`, onclick: () => set(m.v) }, m.label)));
  const styleMark = h("span", { class: "ms-style", style: `left: ${pct(Math.min(o.max, Math.max(o.min, o.styleValue)))}%`, title: `Style default: ${fmt(o.styleValue)} ${o.unit}` });
  wrap.append(
    h("datalist", { id: listId }, ...o.marks.map((m) => h("option", { value: m.v }))),
    h("div", { class: "ms-row" }, h("div", { class: "ms-track" }, range, styleMark, ticks), num, h("span", { class: "muted" }, o.unit)),
    reset,
  );
  return wrap;
}

/** KDP's minimum margins for the current page count. */
function marginCheck() {
  const el = document.getElementById("margin-check");
  if (!el || !S.book) return;
  const st = settings();
  const m = st.margins ?? TRIM_SIZES[st.trim].margins;
  if (!S.pages) { el.textContent = ""; return; }
  const min = kdpMinGutter(S.pages);
  const problems: string[] = [];
  if (m.inside < min) problems.push(`inside margin should be at least ${min} in for ${S.pages} pages`);
  for (const k of ["top", "bottom", "outside"] as const) if (m[k] < KDP_MIN_OUTSIDE) problems.push(`${k} margin should be at least ${KDP_MIN_OUTSIDE} in`);
  el.className = `kdp-check ${problems.length ? "warn" : "ok"}`;
  el.replaceChildren(
    h("span", { class: "kdp-ico", html: problems.length ? ICONS.warning : ICONS.tick }),
    h("span", {}, problems.length ? `KDP: ${problems.join("; ")}.` : `Meets KDP's minimum margins for ${S.pages} pages (inside at least ${min} in).`));
}

let menuHandler: (cmd: string) => void = () => {};
export function onBookTabCommand(fn: (cmd: string) => void) {
  menuHandler = fn;
}
function emitMenu(cmd: string) {
  menuHandler(cmd);
}

export { render as renderBookTab };

/** The trim button's content: size, then a paperback (and hardcover) icon. */
function trimLabel(t: { widthIn: number; heightIn: number; hardcover: boolean } | undefined): Node[] {
  if (!t) return [document.createTextNode("Choose\u2026")];
  return [
    h("span", { class: "tp-size" }, `${t.widthIn} \u00D7 ${t.heightIn} in`),
    h("span", { class: "tp-icons", title: t.hardcover ? "Paperback and hardcover" : "Paperback only", html: t.hardcover ? ICONS.paperback + ICONS.hardcover : ICONS.paperback }),
    h("span", { class: "tp-caret", "aria-hidden": "true" }, "\u25BE"),
  ];
}
