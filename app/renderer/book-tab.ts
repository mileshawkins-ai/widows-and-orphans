/**
 * Book tab: book details (title, author, publisher, logo, ISBNs...), the project
 * file, print settings (KDP trim sizes, type size, line spacing, margins) and
 * book-wide preferences such as which page chapters open on.
 */
import type { BookMeta, ChapterStartRule } from "../../src/model/types.js";
import { KDP_MIN_OUTSIDE, kdpMinGutter, TRIM_SIZES } from "../../src/export/trims.js";
import { $, S, changed, emit, esc, h, on, settings, toast, unwrap, wao } from "./state.js";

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
  on("book-opened", render);
  on("pages", marginCheck);
}

function section(title: string, ...kids: (Node | null)[]) {
  const open = localStorage.getItem(`book-sec-${title}`) !== "closed";
  const det = h("details", { class: "fs", open }, h("summary", {}, title), ...kids.filter(Boolean) as Node[]);
  det.addEventListener("toggle", () => localStorage.setItem(`book-sec-${title}`, det.open ? "open" : "closed"));
  return det;
}

function text(label: string, key: keyof BookMeta, opts: { placeholder?: string; multiline?: boolean; hint?: string } = {}) {
  const meta = S.book!.meta as unknown as Record<string, string | undefined>;
  const el = (opts.multiline ? h("textarea", { rows: 3 }) : h("input", { placeholder: opts.placeholder ?? "" })) as HTMLInputElement;
  el.value = meta[key] ?? "";
  el.addEventListener("input", () => {
    const v = el.value;
    if (key === "title" || key === "author") meta[key] = v || meta[key];
    else meta[key] = v.trim() ? v : undefined;
    if (key === "title") emit("outline");
    changed();
  });
  return h("label", { class: "pf" }, h("span", {}, label), el, opts.hint ? h("small", {}, opts.hint) : null);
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
  lang.onchange = () => { b.meta.language = lang.value; changed(); };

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

  root.append(section("Book details",
    text("Title", "title"),
    text("Subtitle", "subtitle", { placeholder: "Optional" }),
    text("Author", "author"),
    text("Publisher", "publisher", { placeholder: "Optional" }),
    h("div", { class: "pf" }, h("span", {}, "Publisher logo"), logoBox, h("small", {}, "Shown at the foot of the title page.")),
    h("label", { class: "pf" }, h("span", {}, "Language"), lang, h("small", {}, "Sets hyphenation and spelling conventions.")),
    h("div", { class: "pf-row two" }, text("Print ISBN", "identifier", { placeholder: "978\u2026" }), text("Ebook ISBN", "ebookIsbn", { placeholder: "Optional" })),
    text("Copyright line", "rights", { placeholder: `Copyright \u00A9 ${new Date().getFullYear()} ${b.meta.author}` }),
    text("Description", "description", { multiline: true, hint: "Used in the ebook's catalogue details." }),
  ));

  // ---------------- file
  root.append(section("File",
    h("div", { class: "file-line" }, h("span", { class: "muted" }, S.projectPath ? "Project" : "Not saved yet"), h("span", { class: "path", title: S.projectPath }, S.projectPath ? S.projectPath.split(/[\\/]/).pop()! : S.fileName)),
    h("div", { class: "pf-row" },
      h("button", { class: "small", onclick: () => emitMenu("save") }, "Save"),
      h("button", { class: "small", onclick: () => emitMenu("save-as") }, "Save as\u2026"),
      h("button", { class: "small", onclick: () => emitMenu("open-project") }, "Open project\u2026")),
    h("small", { class: "pf-note" }, "Projects (.wao) keep your edits, pictures and settings. Your Word file is never changed."),
  ));

  // ---------------- print
  const trim = h("select", {}) as HTMLSelectElement;
  for (const group of ["Novels and memoir", "Non-fiction and textbooks", "Large, square and landscape"]) {
    const og = h("optgroup", { label: group });
    for (const t of S.options.trims.filter((x) => x.group === group)) og.append(h("option", { value: t.id, selected: t.id === st.trim }, `${t.label}${t.hardcover ? " \u00B7 hardcover too" : ""}`));
    trim.append(og);
  }
  trim.onchange = () => { st.trim = trim.value; if (st.margins) st.margins = undefined; render(); changed(); };

  const fontAuto = h("input", { type: "checkbox", checked: st.fontSize === undefined }) as HTMLInputElement;
  const font = h("input", { type: "number", min: 8, max: 16, step: 0.25, value: st.fontSize ?? "", disabled: st.fontSize === undefined, class: "narrow" }) as HTMLInputElement;
  fontAuto.onchange = () => { st.fontSize = fontAuto.checked ? undefined : 11; render(); changed(); };
  font.onchange = () => { const v = Number(font.value); if (v >= 7 && v <= 18) { st.fontSize = v; changed(); } };

  const lhAuto = h("input", { type: "checkbox", checked: st.lineHeight === undefined }) as HTMLInputElement;
  const lh = h("input", { type: "range", min: 1.1, max: 1.8, step: 0.02, value: st.lineHeight ?? 1.38, disabled: st.lineHeight === undefined }) as HTMLInputElement;
  const lhLabel = h("span", { class: "range-val" }, st.lineHeight ? st.lineHeight.toFixed(2) : "style");
  lhAuto.onchange = () => { st.lineHeight = lhAuto.checked ? undefined : 1.38; render(); changed(); };
  lh.oninput = () => { st.lineHeight = Number(lh.value); lhLabel.textContent = st.lineHeight.toFixed(2); changed(900); };

  const t = TRIM_SIZES[st.trim];
  const m = st.margins ?? t.margins;
  const mAuto = h("input", { type: "checkbox", checked: !st.margins }) as HTMLInputElement;
  mAuto.onchange = () => { st.margins = mAuto.checked ? undefined : { ...t.margins }; render(); changed(); };
  const marginInput = (k: keyof typeof m, label: string) => {
    const el = h("input", { type: "number", min: 0.25, max: 2, step: 0.025, value: m[k], disabled: !st.margins, class: "narrow" }) as HTMLInputElement;
    el.onchange = () => { const v = Number(el.value); if (st.margins && v > 0 && v < 3) { st.margins[k] = v; marginCheck(); changed(); } };
    return h("label", { class: "pf mini" }, h("span", {}, label), el);
  };

  root.append(section("Print settings",
    h("label", { class: "pf" }, h("span", {}, "Trim size (Amazon KDP)"), trim, h("small", {}, "Every paperback size KDP offers. Sizes marked \u201Chardcover too\u201D also work for KDP hardcovers.")),
    h("div", { class: "pf" }, h("span", {}, "Type size"), h("div", { class: "pf-row" }, h("label", { class: "check" }, fontAuto, " Style's size"), h("span", { class: "spacer" }), font, h("span", { class: "muted" }, "pt"))),
    h("div", { class: "pf" }, h("span", {}, "Line spacing"), h("div", { class: "pf-row" }, h("label", { class: "check" }, lhAuto, " Style's spacing"), lh, lhLabel)),
    h("div", { class: "pf" }, h("span", {}, "Margins (inches)"),
      h("label", { class: "check" }, mAuto, " Recommended for this trim size"),
      h("div", { class: "pf-row four" }, marginInput("top", "Top"), marginInput("bottom", "Bottom"), marginInput("inside", "Inside"), marginInput("outside", "Outside")),
      h("small", { id: "margin-check" })),
  ));

  // ---------------- book-wide preferences
  const rules = h("div", { class: "radio-list" }, ...RULES.map((r) => {
    const input = h("input", { type: "radio", name: "chapter-start", value: r.id, checked: st.chapterStart === r.id }) as HTMLInputElement;
    input.onchange = () => { st.chapterStart = r.id; changed(); emit("outline"); };
    return h("label", { class: "radio" }, input, h("span", {}, h("strong", {}, r.name), h("small", {}, r.note)));
  }));
  const auto = h("input", { type: "checkbox", checked: st.autoNumber }) as HTMLInputElement;
  auto.onchange = () => { st.autoNumber = auto.checked; changed(); emit("outline"); };
  root.append(section("Chapter openings",
    rules,
    h("small", { class: "pf-note" }, "Any entry can override this in its settings in the Contents tab."),
    h("label", { class: "check" }, auto, " Number chapters and parts automatically, in order"),
  ));
  marginCheck();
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
  el.className = problems.length ? "warn" : "ok";
  el.textContent = problems.length ? `KDP: ${problems.join("; ")}.` : `Meets KDP's minimum margins for ${S.pages} pages (inside at least ${min} in).`;
}

let menuHandler: (cmd: string) => void = () => {};
export function onBookTabCommand(fn: (cmd: string) => void) {
  menuHandler = fn;
}
function emitMenu(cmd: string) {
  menuHandler(cmd);
}

export { render as renderBookTab };
