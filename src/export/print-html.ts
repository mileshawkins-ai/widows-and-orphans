/**
 * Print layout: builds the paged HTML document (CSS Paged Media + Paged.js) for a book.
 * Used both by the command line (headless Chrome via puppeteer) and the desktop app
 * (Electron's own Chromium), so print output is identical in both.
 */
import { settingsAsterisk } from "../util/asterisk.js";
import { BALANCE_SCRIPT, HYPHEN_SCRIPT } from "./balance.js";
import { FLOAT_SCRIPT } from "./float-pages.js";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { PDFDocument } from "pdf-lib";
import type { Book, Section } from "../model/types.js";
import { esc, type RenderContext } from "../render/html.js";
import { EYE, EYE_OFF } from "../render/eye-icons.js";
import { editionOf } from "../model/editions.js";
import { prepareBook, renderSectionContent, runningTitle, sectionClasses } from "../render/sections.js";
import { baseCss } from "../themes/base.js";
import { packageDir } from "../util/pkg.js";
import { withBookFonts } from "../themes/extra-fonts.js";
import { withExtraFamilies } from "../themes/book-fonts.js";
import { fontFaceCss, fontFileName, type Theme } from "../themes/theme.js";
import { bookStart, isTwoPage } from "../model/outline.js";
import { hangRoom, TRIM_SIZES, type TrimSize } from "./trims.js";

const require = createRequire(import.meta.url);

export { TRIM_SIZES, type TrimSize };

export interface PrintHtmlOptions {
  theme: Theme;
  trim: TrimSize;
  /** Directory to write book.html, fonts and images into (created if missing). */
  dir: string;
  /** Add on-screen styling: grey desk, page shadows, facing-page spreads. */
  preview?: boolean;
  /**
   * A folder next to `dir` shared by every preview: Paged.js and the fonts are written there
   * once, so each new preview reuses the browser's compiled script and loaded fonts.
   */
  sharedDir?: string;
}

/** Tells AFTER_LAYOUT which of the section's pages print without a number or a header. */
const noFolio = (s: Section) => {
  const attr = (name: string, all?: boolean, pages?: number[]) => (all ? ` ${name}="all"` : pages?.length ? ` ${name}="${pages.join(" ")}"` : "");
  return attr("data-no-folio", s.noFolios, s.hiddenFolios) + attr("data-no-head", s.noHeads, s.hiddenHeads);
};

/** Write the paged HTML for `input` into opts.dir; returns the path of book.html. */
export async function buildPrintHtml(input: Book, opts: PrintHtmlOptions): Promise<string> {
  const book = prepareBook(editionOf(input, "print"));
  const { trim } = opts;
  const theme = withBookFonts(opts.theme, book);
  const dir = opts.dir;
  fs.mkdirSync(dir, { recursive: true });
  fs.mkdirSync(path.join(dir, "fonts"), { recursive: true });
  fs.mkdirSync(path.join(dir, "images"), { recursive: true });
  const shared = opts.sharedDir;
  const assetDir = shared ?? dir;
  if (shared) fs.mkdirSync(path.join(shared, "fonts"), { recursive: true });
  const copyOnce = (from: string, to: string) => { if (!shared || !fs.existsSync(to)) fs.copyFileSync(from, to); };
  for (const f of theme.fonts) copyOnce(f.file, path.join(assetDir, "fonts", fontFileName(f)));
  for (const a of Object.values(book.assets)) fs.writeFileSync(path.join(dir, "images", a.fileName), a.data);
  copyOnce(path.join(packageDir("pagedjs"), "dist", "paged.polyfill.js"), path.join(assetDir, "paged.polyfill.js"));
  const base = shared ? path.relative(dir, shared).split(path.sep).join("/") + "/" : "";

  const hyphenate = await bookHyphenator(book);
  const ctx: RenderContext = { book, theme, target: "print", hyphenate, notes: [], traceBlocks: opts.preview };

  let firstBody = true;
  const sectionsHtml = book.sections.map((s, i) => {
    const classes = [sectionClasses(s, bookStart(book, i))];
    if (s.matter !== "front" && firstBody) { classes.push("lb-first-body"); firstBody = false; }
    const runhead = s.matter === "front" ? "" : `<span class="lb-runhead-src">${esc(runningTitle(s, ctx))}</span>`;
    // A two-page part: the left-hand page faces the title, which goes on the right.
    const verso = isTwoPage(s) ? `<div class="lb-part-verso" aria-hidden="true"></div>\n` : "";
    return `<section id="${s.id}" class="${classes.join(" ")}${verso ? " lb-two-page" : ""}"${noFolio(s)}>${runhead}\n${verso}${renderSectionContent(s, ctx)}\n</section>`;
  }).join("\n\n");

  const html = `<!DOCTYPE html>
<html lang="${esc(book.meta.language)}">
<head>
<meta charset="utf-8"/>
<title>${esc(book.meta.title)}</title>
<style>
${fontFaceCss(theme.fonts, (f) => `${base}fonts/${fontFileName(f)}`)}
${withExtraFamilies(`${baseCss("print")}
${theme.css("print")}
${pageCss(book, theme, trim)}
${settingsCss(book)}`, theme.after)}
</style>
${opts.preview ? `<template id="wao-preview-css">${PREVIEW_CSS}</template>` : ""}
<script>
// A layout that fails tells the app, so its "Updating preview" never waits for ever.
addEventListener("error", (e) => { if (window.parent !== window) window.parent.postMessage({ type: "wao-layout-error", message: String(e.message || e.error || "error") }, "*"); });
addEventListener("unhandledrejection", (e) => { if (window.parent !== window) window.parent.postMessage({ type: "wao-layout-error", message: String(e.reason && e.reason.message || e.reason) }, "*"); });
// Folios: Chrome ignores CSS page-counter resets, so number pages ourselves once layout is done.
// Body pages count from 1 at the first body section; front matter carries no folio.
window.PagedConfig = { auto: true, after: ${AFTER_LAYOUT} };
</script>
${opts.preview ? previewScript(Math.round(trim.widthIn * 96), Math.round(trim.heightIn * 96)) : ""}
<script src="${base}paged.polyfill.js"></script>
${HYPHEN_SCRIPT}
${FLOAT_SCRIPT}
${book.settings?.balance === false ? "" : BALANCE_SCRIPT}
</head>
<body>
${sectionsHtml}
</body>
</html>`;
  const htmlPath = path.resolve(dir, "book.html");
  fs.writeFileSync(htmlPath, html);
  return htmlPath;
}

/** Once the pages exist: folios, the preview's own styling and controls, then tell the app. */
const AFTER_LAYOUT = `() => {
  const pages = Array.from(document.querySelectorAll(".pagedjs_page"));
  // Page 1 is the first body page; when the body opens with a two-page part, it is the part's
  // right-hand title page, so right-hand pages keep odd numbers.
  const start = Math.max(0, pages.findIndex((p) => p.querySelector(".lb-first-body.lb-two-page") ? p.querySelector(".lb-first-body.lb-two-page .lb-part-head") : p.querySelector(".lb-first-body")));
  // --lb-folio is the page's number; --lb-folio-shown is what is printed, empty where the author hid it.
  let hidden = [], bare = [], nth = -1;
  const off = (list) => list.includes("all") || list.includes(String(nth));
  pages.forEach((p, i) => {
    const folio = i >= start ? '"' + (i - start + 1) + '"' : '""';
    const sec = p.querySelector("section[id], section[data-id]");
    if (sec && !sec.hasAttribute("data-split-from")) { hidden = (sec.dataset.noFolio || "").split(" "); bare = (sec.dataset.noHead || "").split(" "); nth = -1; }
    if (sec) p.dataset.nth = String(++nth);
    p.style.setProperty("--lb-folio", folio);
    p.style.setProperty("--lb-folio-shown", sec && off(hidden) ? '""' : folio);
    const head = p.querySelector(".pagedjs_margin-top-center");
    if (head && sec && off(bare)) { head.style.visibility = "hidden"; p.dataset.noHead = "1"; }
  });
  // Contents page numbers: the folio printed on each entry's page (a two-page part counts from its title page).
  document.querySelectorAll('ol.lb-toc a[href^="#"]').forEach((a) => {
    const id = decodeURIComponent(a.getAttribute("href").slice(1));
    const head = document.querySelector('.lb-two-page[data-id="' + CSS.escape(id) + '"] .lb-part-head');
    const t = head || document.getElementById(id) || document.querySelector('[data-id="' + CSS.escape(id) + '"]');
    const pg = t && t.closest(".pagedjs_page");
    a.dataset.waoPage = pg ? (pg.style.getPropertyValue("--lb-folio") || "").replace(/"/g, "").trim() : "";
  });
  // On-screen preview styling is added after layout so Paged.js leaves it alone.
  const previewCss = document.getElementById("wao-preview-css");
  if (previewCss) {
    const st = document.createElement("style"); st.textContent = previewCss.innerHTML; document.head.appendChild(st);
    const sizer = document.createElement("div"); sizer.id = "wao-sizer"; document.body.appendChild(sizer);
    const q = new URLSearchParams(location.search);
    if (q.get("paper")) document.documentElement.style.setProperty("--wao-paper", q.get("paper"));
    window.__waoPreviewSetup(q.get("view"), Number(q.get("page")) || 1, Number(q.get("zoom")) || 1, Number(q.get("strip")) || 0);
  }
  window.__lbDone = true;
  if (window.parent !== window) window.parent.postMessage({ type: "wao-layout-done", pages: pages.length }, "*");
}`;

// ------------------------------------------------------------------ incremental preview

export interface PreviewPart {
  id: string;
  /** Changes whenever the section's laid-out pages could change (its HTML or the book's styles). */
  key: string;
  /** The page it must start on in the book. */
  start: "right" | "left" | "either";
  /** A document that lays out this section alone and reports its pages. */
  url: string;
}

export interface PreviewParts {
  /** The document that assembles the book from the sections' pages. */
  shell: string;
  parts: PreviewPart[];
}

const sha = (t: string) => createHash("sha1").update(t).digest("hex").slice(0, 16);

/**
 * The print preview, one section at a time. Every section starts on a new page, so a
 * section's pages depend only on its own content, the book's styles, and whether it starts
 * on a left or a right page. Each section gets its own small document (written once per
 * version, named by a hash of what goes into it), which the app lays out and caches; the
 * shell document then puts the book together from those pages. An edit lays out only the
 * sections it changed.
 */
export async function buildPreviewParts(input: Book, opts: { theme: Theme; trim: TrimSize; dir: string; sharedDir: string }): Promise<PreviewParts> {
  const book = prepareBook(editionOf(input, "print"));
  const { trim, dir, sharedDir } = opts;
  const theme = withBookFonts(opts.theme, book);
  fs.mkdirSync(path.join(dir, "images"), { recursive: true });
  fs.mkdirSync(path.join(sharedDir, "fonts"), { recursive: true });
  for (const f of theme.fonts) { const to = path.join(sharedDir, "fonts", fontFileName(f)); if (!fs.existsSync(to)) fs.copyFileSync(f.file, to); }
  for (const a of Object.values(book.assets)) { const to = path.join(dir, "images", a.fileName); if (!fs.existsSync(to)) fs.writeFileSync(to, a.data); }
  const paged = path.join(sharedDir, "paged.polyfill.js");
  if (!fs.existsSync(paged)) fs.copyFileSync(path.join(packageDir("pagedjs"), "dist", "paged.polyfill.js"), paged);
  const base = path.relative(dir, sharedDir).split(path.sep).join("/") + "/";

  const hyphenate = await bookHyphenator(book);
  const ctx: RenderContext = { book, theme, target: "print", hyphenate, notes: [], traceBlocks: true };
  const css = `${fontFaceCss(theme.fonts, (f) => `${base}fonts/${fontFileName(f)}`)}
${withExtraFamilies(`${baseCss("print")}
${theme.css("print")}
${pageCss(book, theme, trim)}
${settingsCss(book)}`, theme.after)}
/* Laid out alone, a section starts at once: the book's start rules are applied when the pages are put together. */
.wao-pad { break-after: page; height: 1px; }`;
  const cssKey = sha(HYPHEN_SCRIPT + FLOAT_SCRIPT + (book.settings?.balance === false ? "" : BALANCE_SCRIPT) + css + book.meta.language + book.meta.title);
  const head = (title: string) => `<!DOCTYPE html>
<html lang="${esc(book.meta.language)}">
<head>
<meta charset="utf-8"/>
<title>${esc(title)}</title>`;

  let firstBody = true;
  const parts: PreviewPart[] = book.sections.map((s, i) => {
    const classes = [sectionClasses(s, "flow" as never)];
    if (s.matter !== "front" && firstBody) { classes.push("lb-first-body"); firstBody = false; }
    const runhead = s.matter === "front" ? "" : `<span class="lb-runhead-src">${esc(runningTitle(s, ctx))}</span>`;
    const verso = isTwoPage(s) ? `<div class="lb-part-verso" aria-hidden="true"></div>\n` : "";
    const html = `<section id="${s.id}" class="${classes.join(" ")}${verso ? " lb-two-page" : ""}"${noFolio(s)}>${runhead}\n${verso}${renderSectionContent(s, ctx)}\n</section>`;
    const key = sha(cssKey + html);
    const file = path.join(dir, `part-${key}.html`);
    if (!fs.existsSync(file)) {
      fs.writeFileSync(file, `${head(s.title ?? s.kind)}
<style>
${css}
</style>
<script>
window.PagedConfig = { auto: true, after: () => {
  const pad = document.body.dataset.pad === "1";
  const pages = Array.from(document.querySelectorAll(".pagedjs_page")).slice(pad ? 1 : 0);
  const css = [];
  for (const sh of Array.from(document.styleSheets)) { try { for (const r of Array.from(sh.cssRules)) css.push(r.cssText); } catch (e) {} }
  parent.postMessage({ type: "wao-part-done", key: ${JSON.stringify(key)}, pad, pages: pages.map((p) => p.outerHTML), css }, "*");
} };
addEventListener("error", (e) => parent.postMessage({ type: "wao-part-error", key: ${JSON.stringify(key)}, message: String(e.message) }, "*"));
</script>
<script src="${base}paged.polyfill.js"></script>
${HYPHEN_SCRIPT}
${FLOAT_SCRIPT}
${book.settings?.balance === false ? "" : BALANCE_SCRIPT}
</head>
<body>
<script>if (location.search.indexOf("pad=1") >= 0) { document.body.dataset.pad = "1"; document.write('<div class="wao-pad"></div>'); }</script>
${html}
</body>
</html>`);
    }
    return { id: s.id, key, start: bookStart(book, i) as PreviewPart["start"], url: pathToFileURL(file).href };
  });

  const shell = path.join(dir, `shell-${cssKey}.html`);
  if (!fs.existsSync(shell)) {
    fs.writeFileSync(shell, `${head(book.meta.title)}
<template id="wao-preview-css">${PREVIEW_CSS}</template>
${previewScript(Math.round(trim.widthIn * 96), Math.round(trim.heightIn * 96))}
<script>
// Put the book together from the sections' pages, then run the preview as after a full layout.
addEventListener("message", (e) => {
  const d = e.data || {};
  if (d.type !== "wao-assemble") return;
  const st = document.createElement("style"); st.textContent = d.css.join("\\n"); document.head.appendChild(st);
  const box = document.createElement("div");
  box.className = "pagedjs_pages";
  const tpl = document.createElement("template");
  tpl.innerHTML = d.pages.filter(Boolean)[0] || "";
  const sample = tpl.content.firstElementChild;
  d.pages.forEach((html, i) => {
    let p;
    if (html) { const t = document.createElement("template"); t.innerHTML = html; p = t.content.firstElementChild; }
    else {
      // A blank page between sections: the page's frame, with nothing on it.
      p = sample.cloneNode(true);
      p.querySelectorAll(".pagedjs_margin").forEach((m) => m.remove());
      const c = p.querySelector(".pagedjs_page_content"); if (c) c.innerHTML = "";
      const fa = p.querySelector(".pagedjs_footnote_area"); if (fa) fa.remove();
      Array.from(p.classList).filter((c) => /^pagedjs_.+_(first_)?page$/.test(c) && !/^pagedjs_(left|right)_page$/.test(c)).forEach((c) => p.classList.remove(c));
      p.classList.add("pagedjs_blank_page");
    }
    const right = i % 2 === 0;
    p.classList.toggle("pagedjs_right_page", right);
    p.classList.toggle("pagedjs_left_page", !right);
    if (i > 0) p.classList.remove("pagedjs_first_page");
    p.id = "page-" + (i + 1);
    p.dataset.pageNumber = String(i + 1);
    box.appendChild(p);
  });
  document.body.appendChild(box);
  // Show the book once its fonts are in, so the text never flashes in a stand-in face.
  // (The files are local and already cached, so loading every face is quick.)
  Promise.all(Array.from(document.fonts).map((f) => f.load().catch(() => null))).then(() => window.PagedConfig.after());
});
window.PagedConfig = { after: ${AFTER_LAYOUT} };
parent.postMessage({ type: "wao-shell-ready" }, "*");
</script>
</head>
<body>
</body>
</html>`);
  }
  return { shell: pathToFileURL(shell).href, parts };
}

/**
 * On-screen preview (the app's right-hand panel). After Paged.js has laid out every
 * page, this shows one page at a time (default) or a two-page spread, scaled to fit,
 * with a soft shadow on the spine side so it is clear whether a page is a left or a
 * right page. The app drives it with postMessage; it reports the page shown.
 */
const previewScript = (pageW: number, pageH: number) => `<script>
(() => {
  const W = ${pageW}, H = ${pageH}, GAP = 28, NAV_W = 30;
  const st = { view: "single", index: 0, zoom: 1, ready: false, pages: [], sectionOfPage: [], strip: 0, thumbs: [] };
  const post = (m) => { if (window.parent !== window) window.parent.postMessage(m, "*"); };
  function setup() {
    st.pages = Array.from(document.querySelectorAll(".pagedjs_page"));
    const box = document.querySelector(".pagedjs_pages");
    let cur = "";
    st.pages.forEach((p) => {
      const g = document.createElement("div");
      g.className = "wao-gutter";
      p.appendChild(g);
      const starts = p.querySelectorAll("section[id]:not([data-split-from]), section[data-id]:not([data-split-from])");
      if (starts.length) cur = starts[0].id || starts[0].dataset.id;
      st.sectionOfPage.push(cur);
    });
    for (const where of ["start", "end"]) {
      const ph = document.createElement("div");
      ph.className = "wao-placeholder";
      ph.id = "wao-ph-" + where;
      where === "start" ? box.prepend(ph) : box.append(ph);
    }
    document.addEventListener("click", (e) => {
      const el = e.target.closest("[data-wb]");
      if (el) { const [id, i] = el.dataset.wb.split(":"); post({ type: "wao-pick", id, block: Number(i) }); return; }
      const pg = e.target.closest(".pagedjs_page");
      if (pg) post({ type: "wao-pick", id: st.sectionOfPage[st.pages.indexOf(pg)], block: -1 });
    });
    addEventListener("resize", layout);
    addEventListener("keydown", (e) => {
      if (e.key === "ArrowRight" || e.key === "PageDown") go(1);
      if (e.key === "ArrowLeft" || e.key === "PageUp") go(-1);
    });
    st.ready = true;
    reportBreaks();
    // Widow and orphan checks wait until the preview is on screen. Lines can only be
    // measured on pages that are shown, so they are all shown for a moment.
    setTimeout(() => {
      st.pages.forEach((p) => { p.style.display = "block"; });
      try { reportFlags(); } catch (e) { console.warn("wao flags", e); }
      st.pages.forEach((p) => { p.style.display = ""; });
    }, 30);
    buildStrip();
    buildNav();
    initPointing();
    reportSections();
    show();
  }
  /**
   * Where every page begins in the manuscript: the section, the top-level block, and
   * (when a paragraph runs over from the page before) how many characters into it.
   * The editor draws a faint line there.
   */
  function reportBreaks() {
    const len = (el) => {
      const c = el.cloneNode(true);
      c.querySelectorAll(".lb-footnote, .footnote-call, [data-footnote-call], .pagedjs_footnote").forEach((x) => x.remove());
      return (c.textContent || "").replace(/\u00AD/g, "").length;
    };
    const breaks = [];
    st.pages.forEach((p, i) => {
      const area = p.querySelector(".pagedjs_page_content") || p;
      const el = area.querySelector("[data-wb]");
      // An image that the text runs past is not where a page of text begins.
      if (!el || el.classList.contains("lb-fig-float")) return;
      const [id, b] = el.dataset.wb.split(":");
      let offset = -1;
      if (el.hasAttribute("data-split-from")) {
        offset = 0;
        for (const f of document.querySelectorAll('[data-wb="' + el.dataset.wb + '"]')) { if (f === el) break; offset += len(f); }
      }
      breaks.push({ page: i + 1, side: isRight(i) ? "right" : "left", id, block: Number(b), offset });
    });
    const images = [];
    st.pages.forEach((p, i) => p.querySelectorAll(".lb-fig-page[data-wb]").forEach((f) => { const [id, b] = f.dataset.wb.split(":"); images.push({ id, block: Number(b), page: i + 1, side: isRight(i) ? "right" : "left" }); }));
    post({ type: "wao-breaks", breaks, images });
  }
  /**
   * Widows, orphans and short last lines, like a spell check for the page layout.
   * Widow: a paragraph's last line alone at the top of a page. Orphan: its first line alone
   * at the foot of a page. Short last line: a paragraph that ends on one short word.
   * Each is reported by block and character offset, so the editor can underline the text.
   */
  function reportFlags() {
    const SKIP = ".lb-footnote, .footnote-call, [data-footnote-call], .pagedjs_footnote";
    const clean = (s) => s.split("\u00AD").join("");
    const textOf = (el) => { const c = el.cloneNode(true); c.querySelectorAll(SKIP).forEach((x) => x.remove()); return clean(c.textContent || ""); };
    const texts = (el) => {
      const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); const out = []; let n;
      while ((n = tw.nextNode())) if (!n.parentElement.closest(SKIP)) out.push(n);
      return out;
    };
    const tolOf = (el) => { const lh = parseFloat(getComputedStyle(el).lineHeight) || 16; const r = el.getBoundingClientRect(); const k = el.offsetHeight ? r.height / el.offsetHeight : 1; return lh * k * 0.45; };
    const lines = (el) => {
      const tol = tolOf(el), r = document.createRange(), seen = [];
      for (const t of texts(el)) { r.selectNodeContents(t); for (const x of r.getClientRects()) { if (x.width < 0.5) continue; if (!seen.some((b) => Math.abs(b - x.bottom) < tol)) seen.push(x.bottom); } }
      return seen.length;
    };
    /** The text of the element's last line, or null when it has only one line. */
    const lastLine = (el) => {
      const tol = tolOf(el), r = document.createRange(), ns = texts(el);
      let base = null, out = "";
      for (let j = ns.length - 1; j >= 0; j--) {
        const t = ns[j].data;
        for (let k = t.length - 1; k >= 0; k--) {
          const ch = t[k];
          // Measure where a word (or a hyphenated part) starts.
          const starts = k === 0 || t[k - 1] === " " || t[k - 1] === "\u00AD" || t[k - 1] === "-";
          if (starts && ch !== " ") {
            r.setStart(ns[j], k); r.setEnd(ns[j], k + 1);
            const rs = r.getClientRects(), rc = rs[rs.length - 1];
            if (rc && rc.width > 0) { const mid = (rc.top + rc.bottom) / 2; if (base === null) base = mid; else if (Math.abs(mid - base) > tol) return out; }
          }
          out = ch + out;
        }
      }
      return null;
    };
    const frags = new Map();
    st.pages.forEach((p, i) => {
      const area = p.querySelector(".pagedjs_page_content") || p;
      for (const el of area.querySelectorAll("p[data-wb]")) {
        if (!frags.has(el.dataset.wb)) frags.set(el.dataset.wb, []);
        frags.get(el.dataset.wb).push({ el, page: i + 1, folio: (p.style.getPropertyValue("--lb-folio") || "").replace(/"/g, "").trim() });
      }
    });
    const flags = [];
    for (const [wb, fs] of frags) {
      const [id, b] = wb.split(":");
      const block = Number(b);
      const align = getComputedStyle(fs[0].el).textAlign;
      if (align === "center" || align === "right") continue;
      const full = fs.map((f) => textOf(f.el)).join("");
      if (fs.length > 1) {
        const first = fs[0], last = fs[fs.length - 1];
        if (lines(first.el) === 1) { const t = textOf(first.el); flags.push({ id, block, offset: 0, length: t.length, kind: "orphan", page: first.page, folio: first.folio, text: t.trim() }); }
        if (lines(last.el) === 1) { const t = textOf(last.el); flags.push({ id, block, offset: full.length - t.length, length: t.length, kind: "widow", page: last.page, folio: last.folio, text: t.trim() }); }
      }
      const last = fs[fs.length - 1];
      if (fs.length === 1 && lines(last.el) < 2) continue;
      const ll = lastLine(last.el);
      if (ll === null) continue;
      const word = clean(ll).trim();
      // One word alone, or a few letters (e.g. "it." or "of it."), counts as a short last line.
      if (word && (!word.includes(" ") || word.length <= 8) && word.replace(/[^A-Za-z\u00C0-\u024F0-9]/g, "").length <= 10) {
        flags.push({ id, block, offset: full.trimEnd().length - word.length, length: word.length, kind: "short", page: last.page, folio: last.folio, text: word });
      }
    }
    post({ type: "wao-flags", flags });
  }
  /**
   * The words of one section that are broken at the end of a line: the block, how far into it,
   * the word, and how much of it stands before the break. Asked for a section at a time.
   */
  function reportHyphens(id) {
    const SHY = "\u00AD", SKIP = ".lb-footnote, .footnote-call, [data-footnote-call], .pagedjs_footnote";
    const sel = '[data-wb^="' + CSS.escape(id) + ':"]';
    const mine = st.pages.filter((p) => p.querySelector(sel));
    mine.forEach((p) => { p.style.display = "block"; });
    const letter = (c) => !!c && /[\\p{L}\\p{M}'\u2019]/u.test(c);
    const words = [], done = new Map(), r = document.createRange();
    const bottom = (n, k) => { r.setStart(n, k); r.setEnd(n, k + 1); const b = [...r.getClientRects()].pop(); return b && b.width > 0 ? b : null; };
    mine.forEach((p) => p.querySelectorAll(sel).forEach((el) => {
      const wb = el.dataset.wb, page = st.pages.indexOf(p) + 1;
      let base = done.get(wb) || 0;
      const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n; const ns = [];
      while ((n = tw.nextNode())) if (!n.parentElement.closest(SKIP)) ns.push(n);
      const add = (offset, head, tail) => words.push({ id, block: Number(wb.split(":")[1]), offset, word: head + tail, at: head.length, page });
      ns.forEach((t, j) => {
        const d = t.data;
        for (let k = 0; k < d.length; k++) {
          if (d[k] !== SHY) { base++; continue; }
          if (k === 0 || k === d.length - 1) continue;
          const a = bottom(t, k - 1), b = bottom(t, k + 1);
          if (!a || !b || b.top < a.bottom - 1 && Math.abs(b.bottom - a.bottom) < a.height * 0.6) continue;
          let s = k, e = k;
          while (s > 0 && (letter(d[s - 1]) || d[s - 1] === SHY)) s--;
          while (e < d.length && (letter(d[e]) || d[e] === SHY)) e++;
          const head = d.slice(s, k).split(SHY).join("");
          add(base - head.length, head, d.slice(k, e).split(SHY).join(""));
        }
        // A word that runs on to the next page: Paged.js wrote its hyphen into the text.
        if (j === ns.length - 1 && d.endsWith("-") && t.parentElement.classList.contains("pagedjs_hyphen")) {
          base--;
          const all = [...document.querySelectorAll('[data-wb="' + wb + '"]')].filter((x) => !x.closest("#wao-strip")), next = all[all.indexOf(el) + 1];
          const head = (d.slice(0, -1).split(SHY).join("").match(/[\\p{L}\\p{M}'\u2019]+$/u) || [""])[0];
          const tail = next ? (next.textContent.split(SHY).join("").match(/^\\s*([\\p{L}\\p{M}'\u2019]+)/u) || ["", ""])[1] : "";
          if (head && tail) add(base - head.length, head, tail);
        }
      });
      done.set(wb, base);
    }));
    mine.forEach((p) => { p.style.display = ""; });
    post({ type: "wao-hyphens", id, words });
  }
  /** Each section's first page and side, and how many pages it fills (for the navigator's icons). */
  function reportSections() {
    const out = {};
    const blank = (p) => { const a = p && (p.querySelector(".pagedjs_page_content") || p); return !!a && !a.textContent.trim() && !a.querySelector("img, svg"); };
    st.sectionOfPage.forEach((id, i) => {
      if (!id) return;
      if (!out[id]) out[id] = { page: i + 1, side: isRight(i) ? "right" : "left", pages: 0, blankBefore: i > 0 && blank(st.pages[i - 1]), last: false };
      out[id].pages++;
      if (i === st.pages.length - 1) out[id].last = true;
    });
    post({ type: "wao-sections", sections: out });
  }
  /**
   * The page strip along the bottom: a thumbnail of every page, grouped as the book
   * opens (first page alone on the right, then left/right spreads, a last left page alone).
   */
  function buildStrip() {
    const strip = document.createElement("div");
    strip.id = "wao-strip";
    let group = null;
    st.pages.forEach((p, i) => {
      const right = isRight(i);
      // A left page starts a spread; a right page joins it if the spread has only its left page.
      const ths = group ? group.querySelectorAll(".wao-th") : [];
      if (!group || !right || ths.length !== 1 || ths[0].classList.contains("wao-th-r")) {
        group = document.createElement("div");
        group.className = "wao-th-spread";
        const label = document.createElement("div");
        label.className = "wao-th-label";
        group.appendChild(label);
        strip.appendChild(group);
      }
      const th = document.createElement("div");
      th.className = "wao-th " + (right ? "wao-th-r" : "wao-th-l");
      th.title = "Page " + (i + 1) + (right ? " (right)" : " (left)");
      // The page itself is copied in only when its thumbnail scrolls into view.
      th.dataset.i = String(i);
      thumbObserver().observe(th);
      th.addEventListener("click", (e) => { e.stopPropagation(); st.index = i; show(); });
      group.insertBefore(th, group.lastChild);
      st.thumbs[i] = th;
    });
    strip.querySelectorAll(".wao-th-spread").forEach((g) => {
      const n = Array.from(g.querySelectorAll(".wao-th")).map((t) => st.thumbs.indexOf(t) + 1);
      g.lastChild.textContent = n.length > 1 ? n[0] + "\u2013" + n[1] : String(n[0]);
    });
    document.body.appendChild(strip);
    sizeStrip();
  }
  /**
   * Previous/next controls: slim bars down both sides of the page view, and arrows at
   * both ends of the page strip. Each moves one page (single view) or one spread.
   */
  function buildNav() {
    const chevron = (dir) => '<svg viewBox="0 0 12 20" width="12" height="20" aria-hidden="true"><path d="' + (dir < 0 ? "M9 2 2 10l7 8" : "M3 2l7 8-7 8") + '" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const make = (id, cls, dir, label) => {
      const b = document.createElement("button");
      b.id = id;
      b.className = cls + (dir < 0 ? " wao-prev" : " wao-next");
      b.title = label;
      b.setAttribute("aria-label", label);
      b.innerHTML = chevron(dir);
      b.addEventListener("click", (e) => { e.stopPropagation(); go(dir); });
      document.body.appendChild(b);
    };
    make("wao-nav-prev", "wao-nav", -1, "Previous page or spread (Left arrow)");
    make("wao-nav-next", "wao-nav", 1, "Next page or spread (Right arrow)");
    sizeStrip();
  }
  /** The author's note tags, small on the outer edge of their pages in the strip, half in the gap between two spreads. Only on screen: this is no part of the page. */
  function stripTags(pages) {
    document.querySelectorAll(".wao-th-tag").forEach((x) => x.remove());
    for (const n of Object.keys(pages)) {
      const th = st.thumbs[Number(n) - 1];
      if (!th) continue;
      // They hang on the spread, not on the page: a thumbnail cuts off whatever leaves it.
      const side = th.classList.contains("wao-th-r") ? "r" : "l";
      pages[n].slice(0, 6).forEach((c, k) => th.parentElement.insertAdjacentHTML("beforeend", '<svg class="wao-th-tag wao-th-tag-' + side + '" data-page="' + n + '" style="top:' + (5 + k * 7) + 'px" viewBox="0 0 8 5" width="8" height="5" aria-hidden="true"><path d="M.5 2.5 2.5.5H7.5V4.5H2.5Z" fill="' + c.fill + '" stroke="' + c.line + '" stroke-width=".8" stroke-linejoin="round"/></svg>'));
    }
  }
  function navState(vis) {
    const first = vis[0] <= 0, last = vis[vis.length - 1] >= st.pages.length - 1;
    for (const id of ["wao-nav-prev"]) { const b = document.getElementById(id); if (b) b.disabled = first; }
    for (const id of ["wao-nav-next"]) { const b = document.getElementById(id); if (b) b.disabled = last; }
  }
  let thumbIo = null;
  function thumbObserver() {
    if (thumbIo) return thumbIo;
    thumbIo = new IntersectionObserver((entries) => {
      for (const en of entries) {
        if (!en.isIntersecting) continue;
        const th = en.target;
        thumbIo.unobserve(th);
        const clone = st.pages[Number(th.dataset.i)].cloneNode(true);
        clone.classList.add("wao-on");
        clone.querySelectorAll("[id]").forEach((x) => x.removeAttribute("id"));
        clone.querySelectorAll("[data-wb]").forEach((x) => x.removeAttribute("data-wb"));
        th.appendChild(clone);
      }
    }, { root: null, rootMargin: "0px 800px" });
    return thumbIo;
  }
  function sizeStrip() {
    const strip = document.getElementById("wao-strip");
    if (!strip) return;
    strip.style.height = st.strip + "px";
    strip.style.display = st.strip > 0 ? "flex" : "none";
    document.documentElement.style.setProperty("--wao-strip", st.strip + "px");
    // Room for the top padding, the page-number label and a horizontal scrollbar.
    const s = Math.max(0.02, (st.strip - 8 - 20 - 16) / H);
    strip.style.setProperty("--th-w", W * s + "px");
    strip.style.setProperty("--th-h", H * s + "px");
    strip.style.setProperty("--th-s", String(s));
  }
  function markStrip(vis) {
    st.thumbs.forEach((t, i) => {
      t.classList.toggle("wao-th-on", vis.includes(i));
    });
    const cur = st.thumbs[vis[0]];
    if (cur && st.strip > 0) {
      const strip = document.getElementById("wao-strip");
      const g = cur.parentElement;
      if (g.offsetLeft < strip.scrollLeft || g.offsetLeft + g.offsetWidth > strip.scrollLeft + strip.clientWidth)
        strip.scrollTo({ left: g.offsetLeft - strip.clientWidth / 2 + g.offsetWidth / 2, behavior: "smooth" });
    }
  }
  const isRight = (i) => st.pages[i] && st.pages[i].classList.contains("pagedjs_right_page");
  /** Pages visible for the current index: a spread pairs each left page with the right page after it. */
  function visible() {
    const i = st.index;
    if (st.view === "single") return [i];
    if (isRight(i)) return i > 0 && !isRight(i - 1) ? [i - 1, i] : [i];
    return i + 1 < st.pages.length && isRight(i + 1) ? [i, i + 1] : [i];
  }
  function show() {
    if (!st.ready) return;
    const vis = visible();
    st.pages.forEach((p, i) => p.classList.toggle("wao-on", vis.includes(i)));
    const lone = st.view === "spread" && vis.length === 1;
    document.getElementById("wao-ph-start").classList.toggle("wao-on", lone && isRight(vis[0]));
    document.getElementById("wao-ph-end").classList.toggle("wao-on", lone && !isRight(vis[0]));
    document.body.dataset.view = st.view;
    markStrip(vis);
    navState(vis);
    vis.forEach(folioTool);
    vis.forEach(headTool);
    layout();
    const i = st.index;
    post({ type: "wao-page", page: i + 1, total: st.pages.length, side: isRight(i) ? "right" : "left",
      shown: vis.map((v) => v + 1), view: st.view, section: st.sectionOfPage[i] });
  }
  function layout() {
    const box = document.querySelector(".pagedjs_pages");
    if (!box) return;
    const cw = st.view === "spread" ? 2 * W : W;
    const vh = innerHeight - st.strip;
    const fit = Math.min((innerWidth - 2 * GAP - 2 * NAV_W) / cw, (vh - 2 * GAP) / H);
    const s = Math.max(0.1, fit * st.zoom);
    box.style.transform = "scale(" + s + ")";
    box.style.left = Math.max(GAP, (innerWidth - cw * s) / 2) + "px";
    box.style.top = Math.max(GAP, (vh - H * s) / 2) + "px";
    const sizer = document.getElementById("wao-sizer");
    sizer.style.width = (cw * s + 2 * GAP) + "px";
    sizer.style.height = (H * s + 2 * GAP + st.strip) + "px";
    sideTag(s);
    post({ type: "wao-scale", scale: s, fit });
  }
  /**
   * The page number of a page on show: hovering it draws brackets round it with a button to
   * hide it, or to bring a hidden one back. A real element takes the place of the printed
   * number, in the same box, so it can be pointed at.
   */
  function folioTool(i) {
    const p = st.pages[i];
    if (!p || p.dataset.nth === undefined || p.querySelector(".wao-fol")) return;
    const no = (p.style.getPropertyValue("--lb-folio") || "").replace(/"/g, "").trim();
    if (!no) return;
    const side = isRight(i) ? "right" : "left";
    const box = ["bottom-center", "top-" + side].map((k) => p.querySelector(".pagedjs_margin-" + k + " > .pagedjs_margin-content"))
      .find((b) => b && getComputedStyle(b, "::after").content !== "none");
    if (!box) return; // a page whose style prints no number
    const at = box.parentElement.classList.contains("pagedjs_margin-bottom-center") ? "center" : side;
    const f = document.createElement("span");
    f.className = "wao-fol wao-fol-" + at;
    const num = document.createElement("span"); num.className = "wao-fol-no"; num.textContent = no;
    const btn = document.createElement("button"); btn.type = "button";
    const paint = (hid) => {
      f.classList.toggle("wao-fol-hid", hid);
      btn.innerHTML = hid ? ${JSON.stringify(EYE_OFF)} : ${JSON.stringify(EYE)};
      btn.title = hid ? "Unhide: print this page number again" : "Hide: leave the number off this page; the page still counts";
      btn.setAttribute("aria-label", btn.title);
    };
    paint((p.style.getPropertyValue("--lb-folio-shown") || "").replace(/"/g, "").trim() === "");
    f.append(num, btn);
    f.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!btn.contains(e.target)) return;
      const hide = !f.classList.contains("wao-fol-hid");
      paint(hide);
      p.style.setProperty("--lb-folio-shown", hide ? '""' : '"' + no + '"');
      post({ type: "wao-folio", section: st.sectionOfPage[i], nth: Number(p.dataset.nth), hide });
    });
    box.classList.add("wao-fol-box");
    box.append(f);
  }
  /** The same for the header: brackets when pointed at, and an eye to leave it off this page. */
  function headTool(i) {
    const p = st.pages[i];
    if (!p || p.dataset.nth === undefined || p.querySelector(".wao-head")) return;
    const m = p.querySelector(".pagedjs_margin-top-center"), box = m && m.querySelector(".pagedjs_margin-content");
    if (!box) return;
    const c = getComputedStyle(box, "::after").content, text = /^"/.test(c) ? c.slice(1, -1).replace(/\\\\(.)/g, "$1").trim() : "";
    if (!text) return;
    const f = document.createElement("span");
    f.className = "wao-fol wao-head";
    const no = document.createElement("span"); no.className = "wao-fol-no"; no.textContent = text;
    const btn = document.createElement("button"); btn.type = "button";
    const paint = (hid) => {
      f.classList.toggle("wao-fol-hid", hid);
      btn.innerHTML = hid ? ${JSON.stringify(EYE_OFF)} : ${JSON.stringify(EYE)};
      btn.title = hid ? "Unhide: print this header again" : "Hide: leave the header off this page";
      btn.setAttribute("aria-label", btn.title);
    };
    paint(p.dataset.noHead === "1");
    m.style.visibility = "";
    f.append(no, btn);
    f.addEventListener("click", (e) => {
      e.stopPropagation();
      if (!btn.contains(e.target)) return;
      const hide = !f.classList.contains("wao-fol-hid");
      paint(hide);
      post({ type: "wao-head", section: st.sectionOfPage[i], nth: Number(p.dataset.nth), hide });
    });
    box.classList.add("wao-fol-box");
    box.append(f);
  }
  /** What the pointer is on: a page number, a header, a heading's line, a picture or an ornament. */
  const PARTS = ".lb-chapter-head > *, .lb-part-head > *, .lb-section-title, .lb-book-title, .lb-book-subtitle, .lb-book-author, .lb-book-publisher, figure.lb-figure, .lb-scene-break, table.lb-table, table[class^='lb-own-'], .lb-tblock, .lb-quote, .lb-verse";
  function kindOf(el) {
    if (el.closest("#wao-strip")) return "thumb";
    const f = el.closest(".wao-fol");
    if (f) return f.classList.contains("wao-head") ? "head" : "folio";
    return el.closest(".lb-chapter-head, .lb-part-head, .lb-section-title") ? "heading" : "page";
  }
  /** The page a click or the pointer is on, as its place in the book. */
  function pageAt(el) {
    const th = el.closest(".wao-th");
    if (th) return Number(th.dataset.i);
    const p = el.closest(".pagedjs_page");
    return p ? st.pages.indexOf(p) : -1;
  }
  function askMenu(el, i, x, y) {
    const p = st.pages[i];
    if (!p) return;
    show();
    const has = (sel) => !!p.querySelector(sel);
    const lit = p.classList.contains("wao-on");
    // A page not on show is shown for a moment, so that its margins can be read.
    if (!lit) { p.classList.add("wao-on"); folioTool(i); headTool(i); p.classList.remove("wao-on"); }
    post({ type: "wao-menu", el, section: st.sectionOfPage[i], nth: p.dataset.nth === undefined ? -1 : Number(p.dataset.nth), page: i + 1, folio: has(".wao-fol:not(.wao-head)"), head: has(".wao-head"), x, y });
  }
  function initPointing() {
    const box = document.createElement("div");
    box.id = "wao-hov"; box.setAttribute("aria-hidden", "true");
    document.body.append(box);
    const gear = document.createElement("button");
    gear.id = "wao-gear"; gear.type = "button"; gear.innerHTML = '${settingsAsterisk(16)}';
    document.body.append(gear);
    let at = -1;
    const clear = () => { box.style.display = "none"; };
    addEventListener("mousemove", (e) => {
      const t = e.target;
      if (!(t instanceof Element) || t.closest("#wao-gear, .wao-nav")) { clear(); return; }
      if (!t.closest("#wao-strip")) { const i = pageAt(t); if (i >= 0) at = i; }
      const p = t.closest("#wao-strip") ? null : t.closest(PARTS);
      if (!p) { clear(); return; }
      // A heading's line runs the width of the page; the brackets hold its words.
      const r = document.createRange(); r.selectNodeContents(p);
      const rs = p.matches("figure, table, .lb-tblock, .lb-quote, .lb-verse") ? [p.getBoundingClientRect()] : [...r.getClientRects()].filter((x) => x.width > 0.5);
      if (!rs.length) { clear(); return; }
      const l = Math.min(...rs.map((x) => x.left)), top = Math.min(...rs.map((x) => x.top)), rt = Math.max(...rs.map((x) => x.right)), b = Math.max(...rs.map((x) => x.bottom));
      box.style.cssText = "display:block;left:" + (l - 7) + "px;top:" + (top - 2) + "px;width:" + (rt - l + 14) + "px;height:" + (b - top + 4) + "px";
    });
    document.addEventListener("mouseleave", clear);
    addEventListener("scroll", clear, true);
    gear.addEventListener("mouseenter", () => { const i = visible().includes(at) ? at : st.index; gear.title = "Settings for page " + (i + 1); });
    gear.addEventListener("click", (e) => { e.stopPropagation(); const r = gear.getBoundingClientRect(); askMenu("page", visible().includes(at) ? at : st.index, r.left, r.bottom + 4); });
    addEventListener("pointerdown", () => post({ type: "wao-down" }), true);
    addEventListener("contextmenu", (e) => {
      const i = pageAt(e.target);
      e.preventDefault();
      if (i >= 0) { clear(); askMenu(kindOf(e.target), i, e.clientX, e.clientY); }
    });
  }
  /** The L/R icon beside the page is gone: the scrubber's thumb says which side the page is on. */
  function sideTag(s) {
    const old = document.getElementById("wao-side");
    if (old) old.remove();
    return;
    // eslint-disable-next-line no-unreachable
    let tag = document.getElementById("wao-side");
    if (!tag) { tag = document.createElement("div"); tag.id = "wao-side"; tag.setAttribute("aria-hidden", "true"); document.body.appendChild(tag); }
    const box = document.querySelector(".pagedjs_pages");
    if (st.view !== "single" || !box) { tag.style.display = "none"; return; }
    const right = isRight(st.index);
    tag.title = right ? "Right-hand page" : "Left-hand page";
    tag.innerHTML = '<svg viewBox="0 0 26 18" width="26" height="18"><rect x="0.5" y="0.5" width="25" height="17" rx="2" fill="#e9e5dc" stroke="#b9b2a4"/><rect x="' + (right ? 13 : 0.5) + '" y="0.5" width="12.5" height="17" rx="2" fill="#fff" stroke="#b9b2a4"/><path d="M13 0.5v17" stroke="#b9b2a4"/><text x="' + (right ? 19.25 : 6.75) + '" y="12.6" text-anchor="middle" font-size="9" font-family="Segoe UI, system-ui, sans-serif" fill="#7d7464">' + (right ? "R" : "L") + '</text></svg>';
    const left = parseFloat(box.style.left), top = parseFloat(box.style.top);
    tag.style.display = "block";
    tag.style.top = top + "px";
    tag.style.left = (right ? left + W * s + 8 : left - 34) + "px";
  }
  function go(delta) {
    if (!st.ready) return;
    if (st.view === "spread") {
      const vis = visible();
      const next = delta > 0 ? vis[vis.length - 1] + 1 : vis[0] - 1;
      if (next < 0 || next >= st.pages.length) return;
      st.index = next;
    } else st.index = Math.max(0, Math.min(st.pages.length - 1, st.index + delta));
    show();
  }
  /** Turn to the flagged line and ring it with a short, fading highlight. */
  function showFlag(d) {
    const i = d.page - 1, pg = st.pages[i];
    if (!pg) return;
    const el = [...pg.querySelectorAll('[data-wb="' + d.id + ':' + d.block + '"]')][0];
    if (!el) return;
    if (!visible().includes(i)) { st.index = i; show(); }
    // The words' boxes: the whole fragment for a widow or orphan, the last words for a short line.
    let rects = [];
    const want = (d.text || "").replace(/\\s+/g, " ").trim();
    if ((d.kind === "short" || d.kind === "hyphen") && want) {
      const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); const ns = []; let n;
      while ((n = tw.nextNode())) ns.push(n);
      let acc = "", map = [];
      for (const t of ns) for (let k = 0; k < t.data.length; k++) { if (t.data[k] === "\u00AD") continue; acc += t.data[k]; map.push([t, k]); }
      const flat = acc.replace(/\\s/g, " ");
      const boxes = (at, len) => { const r = document.createRange(); r.setStart(map[at][0], map[at][1]); const e2 = map[at + len - 1]; r.setEnd(e2[0], e2[1] + 1); return [...r.getClientRects()].filter((x) => x.width > 0.5); };
      if (d.kind === "short") { const at = flat.lastIndexOf(want); if (at >= 0) rects = boxes(at, want.length); }
      else {
        // The place where the word stands on two lines, or its first part at the foot of the page.
        for (let at = flat.indexOf(want); at >= 0; at = flat.indexOf(want, at + 1)) { const b = boxes(at, want.length); if (b.some((x) => x.top > b[0].bottom - 2)) { rects = b; break; } }
        const part = want.slice(0, d.at) + "-";
        if (!rects.length && flat.trimEnd().endsWith(part)) rects = boxes(flat.trimEnd().length - part.length, part.length);
      }
    }
    if (!rects.length) { const r = document.createRange(); r.selectNodeContents(el); rects = [...r.getClientRects()].filter((x) => x.width > 0.5); }
    if (!rects.length) rects = [el.getBoundingClientRect()];
    const pr = pg.getBoundingClientRect(), k = pr.width / (pg.offsetWidth || pr.width);
    pg.querySelectorAll(".wao-ring").forEach((x) => x.remove());
    // A broken word has a ring round each of its parts; anything else has one ring round it all.
    for (const rs of d.kind === "hyphen" ? [rects.filter((x) => x.top < rects[0].bottom - 2), rects.filter((x) => x.top >= rects[0].bottom - 2)].filter((x) => x.length) : [rects]) {
      const l = Math.min(...rs.map((x) => x.left)), t = Math.min(...rs.map((x) => x.top));
      const r2 = Math.max(...rs.map((x) => x.right)), b = Math.max(...rs.map((x) => x.bottom));
      const ring = document.createElement("div");
      ring.className = "wao-ring wao-ring-" + (d.kind === "short" || d.kind === "hyphen" ? "short" : "wo");
      ring.style.cssText = "left:" + ((l - pr.left) / k - 4) + "px;top:" + ((t - pr.top) / k - 2) + "px;width:" + ((r2 - l) / k + 8) + "px;height:" + ((b - t) / k + 4) + "px";
      pg.append(ring);
      setTimeout(() => ring.remove(), 2400);
    }
  }
  /** Mark one element, found inside its block or section, until the next message; turn to it if asked. */
  function markInstance(d) {
    document.querySelectorAll(".wao-inst").forEach((x) => x.classList.remove("wao-inst"));
    if (!d.id) return;
    const id = CSS.escape(d.id), found = [], main = (x) => !x.closest("#wao-strip");
    for (const root of [...document.querySelectorAll(d.block >= 0 ? '[data-wb="' + id + ":" + d.block + '"]' : '[id="' + d.id + '"], [data-id="' + d.id + '"]')].filter(main)) {
      if (root.matches(d.sel)) found.push(root);
      found.push(...root.querySelectorAll(d.sel));
    }
    // What runs over a page has a second half there: marked with it, not counted.
    const whole = found.filter((x, i) => !x.hasAttribute("data-split-from") && found.indexOf(x) === i), el = whole[d.nth] || whole[0];
    if (!el) return;
    const ref = el.getAttribute("data-ref");
    for (const x of found) if (x === el || (ref && x.getAttribute("data-ref") === ref)) x.classList.add("wao-inst");
    const i = pageOf(el);
    if (d.turn && i >= 0 && !visible().includes(i)) { st.index = i; show(); }
  }
  function pageOf(el) { const p = el && el.closest(".pagedjs_page"); return p ? st.pages.indexOf(p) : -1; }
  window.addEventListener("message", (e) => {
    const d = e.data || {};
    if (d.type === "wao-zoom") { st.zoom = d.zoom; layout(); }
    else if (d.type === "wao-strip") { st.strip = d.height; sizeStrip(); layout(); }
    else if (d.type === "wao-tags") stripTags(d.pages);
    else if (d.type === "wao-view") { st.view = d.view; show(); }
    else if (d.type === "wao-paper") document.documentElement.style.setProperty("--wao-paper", d.color);
    else if (d.type === "wao-go") { if (typeof d.page === "number") { st.index = Math.max(0, Math.min(st.pages.length - 1, d.page - 1)); show(); } else go(d.delta || 0); }
    else if (d.type === "wao-hyphens-of") { if (st.ready) reportHyphens(d.id); }
    else if (d.type === "wao-show-flag") showFlag(d);
    else if (d.type === "wao-instance") markInstance(d);
    else if (d.type === "wao-reveal" || d.type === "wao-scroll") {
      let el = d.block >= 0 ? document.querySelector('[data-wb="' + d.id + ':' + d.block + '"]') : null;
      if (!el) el = document.getElementById(d.id) || document.querySelector('[data-id="' + d.id + '"]');
      const i = pageOf(el);
      if (i >= 0 && !visible().includes(i)) { st.index = i; show(); }
      else if (i >= 0 && d.force) { st.index = i; show(); }
      if (el && d.flash) { el.classList.remove("wao-flash"); void el.offsetWidth; el.classList.add("wao-flash"); setTimeout(() => el.classList.remove("wao-flash"), 1300); }
    }
  });
  window.__waoPreviewSetup = (view, page, zoom, strip) => { st.view = view || "single"; st.zoom = zoom || 1; st.strip = strip || 0; st.index = Math.max(0, (page || 1) - 1); setup(); if (st.index >= st.pages.length) { st.index = st.pages.length - 1; show(); } };
})();
</script>`;

/** On-screen preview styling, added after layout so Paged.js leaves it alone. */
const PREVIEW_CSS = `
@media screen {
  html, body { background: #d9d6cf; margin: 0; }
  body { position: relative; overflow: auto; }
  #wao-sizer { position: absolute; left: 0; top: 0; pointer-events: none; }
  .pagedjs_pages { position: absolute; display: flex; align-items: flex-start; transform-origin: 0 0; }
  .wao-flash { animation: wao-flash 1.3s ease-out; }
  .pagedjs_margin-content.wao-fol-box::after { content: none !important; }
  .pagedjs_margin .pagedjs_margin-content.wao-fol-box .wao-fol { position: relative; display: inline-block !important; cursor: default; }
  #wao-strip .wao-fol { pointer-events: none; }
  #wao-hov { display: none; position: fixed; z-index: 12; pointer-events: none; }
  #wao-hov::before, #wao-hov::after { content: ""; position: absolute; top: 0; bottom: 0; width: 5px; border: 1.2px solid #4c9bff; opacity: 0.75; }
  #wao-hov::before { left: 0; border-right: 0; } #wao-hov::after { right: 0; border-left: 0; }
  #wao-gear { position: fixed; top: 8px; right: 40px; z-index: 16; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 5px; background: transparent; color: #8a8374; font: 14px/24px "Segoe UI", system-ui, sans-serif; cursor: pointer; opacity: 0; transition: opacity 0.15s; }
  body:hover #wao-gear, #wao-gear:focus-visible { opacity: 1; }
  #wao-gear:hover { background: #eaf3ff; color: #2f6fd6; }
  .wao-fol::before { content: ""; position: absolute; inset: -7px -14px; }
  .wao-fol-no { position: relative; }
  .wao-fol-no::before, .wao-fol-no::after { content: ""; position: absolute; top: -2px; bottom: -2px; width: 4px; border: 1.2px solid #4c9bff; opacity: 0; }
  .wao-fol-no::before { left: -8px; border-right: 0; } .wao-fol-no::after { right: -8px; border-left: 0; }
  .wao-fol-hid .wao-fol-no { color: transparent; }
  .wao-fol:is(:hover, :focus-within:has(:focus-visible)) .wao-fol-no::before, .wao-fol:is(:hover, :focus-within:has(:focus-visible)) .wao-fol-no::after { opacity: 1; }
  .wao-fol-hid:is(:hover, :focus-within:has(:focus-visible)) .wao-fol-no { color: #b9b2a4; }
  .wao-fol button { position: absolute; top: 50%; left: calc(100% + 12px); transform: translateY(-50%); padding: 2px 3px; border: 0; border-radius: 4px; background: #eaf3ff; color: #2f6fd6; line-height: 0; cursor: pointer; opacity: 0; pointer-events: none; z-index: 7; }
  .wao-fol-right button { left: auto; right: calc(100% + 12px); }
  .wao-fol:is(:hover, :focus-within:has(:focus-visible)) button { opacity: 1; pointer-events: auto; }
  .wao-fol button svg { display: block; }
  .wao-fol button:hover { background: #4c9bff; color: #fff; }
  .wao-fol button:focus-visible { outline: 1px solid #4c9bff; outline-offset: 0; }
  .wao-inst { outline: 2px solid #4c9bff !important; outline-offset: 5px; border-radius: 1px; }
  #wao-strip .wao-inst { outline: none !important; }
  .wao-ring { position: absolute; z-index: 6; pointer-events: none; border-radius: 4px; border: 2px solid rgba(217, 130, 43, 0.9); background: rgba(240, 170, 80, 0.18); animation: wao-ring 2.4s ease-out forwards; }
  .wao-ring-short { border-color: rgba(61, 104, 184, 0.85); background: rgba(61, 104, 184, 0.12); }
  @keyframes wao-ring { 0% { opacity: 0; transform: scale(1.6); } 18% { opacity: 1; transform: scale(1); } 30% { transform: scale(1.06); } 42% { transform: scale(1); } 75% { opacity: 1; } 100% { opacity: 0; } }
  @keyframes wao-flash { 0%, 40% { background: rgba(240, 190, 70, 0.5); } 100% { background: transparent; } }
  #wao-side { position: absolute; z-index: 5; pointer-events: auto; cursor: help; }
  .pagedjs_page { display: none; background: var(--wao-paper, #fff); box-shadow: 0 1px 4px rgba(0,0,0,0.22), 0 8px 24px rgba(0,0,0,0.08); position: relative; margin: 0 !important; cursor: text; }
  .pagedjs_page.wao-on { display: block; }
  .wao-placeholder { display: none; width: var(--pagedjs-width); height: var(--pagedjs-height); }
  .wao-placeholder.wao-on { display: block; }
  /* The spine: a soft shadow on the inside edge, and a faint fold line. */
  .wao-gutter { position: absolute; top: 0; bottom: 0; width: 100%; pointer-events: none; z-index: 10; }
  .pagedjs_right_page .wao-gutter { left: 0; background: linear-gradient(to right, rgba(60,45,20,0.16), rgba(60,45,20,0.05) 3.2%, rgba(60,45,20,0) 9%); border-left: 1px solid rgba(60,45,20,0.14); }
  /* The fore-edge: the edges of the pages beneath, on the outside of each page. */
  .pagedjs_page::after { content: ""; position: absolute; top: 2px; bottom: 2px; width: 7px; pointer-events: none; background: repeating-linear-gradient(to right, rgba(120,108,90,0.45) 0 1px, var(--wao-paper, #fff) 1px 2.4px); }
  .pagedjs_right_page::after { left: 100%; clip-path: polygon(0 0, 100% 3px, 100% calc(100% - 3px), 0 100%); }
  .pagedjs_left_page::after { right: 100%; clip-path: polygon(0 3px, 100% 0, 100% 100%, 0 calc(100% - 3px)); }
  .pagedjs_left_page .wao-gutter { right: 0; background: linear-gradient(to left, rgba(60,45,20,0.16), rgba(60,45,20,0.05) 3.2%, rgba(60,45,20,0) 9%); border-right: 1px solid rgba(60,45,20,0.14); }
  [data-wb].wao-hl { background: rgba(164,72,47,0.10); }
  /* Page strip (thumbnails of every spread) */
  .wao-nav { position: fixed; top: 0; bottom: var(--wao-strip, 0px); width: 34px; z-index: 15; border: 0; padding: 0; margin: 0; background: transparent; color: rgba(60,56,48,0.38); cursor: pointer; display: grid; place-items: center; transition: background 0.15s, color 0.15s; }
  .wao-nav.wao-prev { left: 0; } .wao-nav.wao-next { right: 0; }
  .wao-nav:hover:not(:disabled) { background: rgba(60,56,48,0.07); color: #a4482f; }
  .wao-nav:disabled { color: rgba(60,56,48,0.12); cursor: default; }
  #wao-strip { position: fixed; left: 0; right: 0; bottom: 0; display: flex; align-items: flex-start; gap: 14px; padding: 8px 12px 0; overflow-x: auto; overflow-y: hidden; background: #cfcbc2; border-top: 1px solid #bdb7aa; box-sizing: border-box; z-index: 20; }
  .wao-th-spread { display: grid; grid-auto-flow: column; position: relative; padding-bottom: 18px; flex: none; }
  .wao-th-label { position: absolute; left: 0; right: 0; bottom: 2px; text-align: center; font: 10px/1 "Segoe UI", system-ui, sans-serif; color: #5d5a52; }
  .wao-th { width: var(--th-w); height: var(--th-h); overflow: hidden; position: relative; background: var(--wao-paper, #fff); cursor: pointer; box-shadow: 0 1px 2px rgba(0,0,0,0.25); }
  .wao-th .pagedjs_page { transform: scale(var(--th-s)); transform-origin: 0 0; pointer-events: none; box-shadow: none; display: block !important; }
  .wao-th-tag { position: absolute; z-index: 3; display: block; pointer-events: none; }
  .wao-th-tag-r { right: -4px; }
  .wao-th-tag-l { left: -4px; transform: scaleX(-1); }
  /* What the preview shows: a thin blue line around the page, or one line around both pages of a spread. */
  .wao-th.wao-th-on { outline: 1px solid #4c9bff; z-index: 1; }
  .wao-th-spread:has(.wao-th-l.wao-th-on):has(.wao-th-r.wao-th-on)  .wao-th-on { outline: 0; }
  .wao-th-spread:has(.wao-th-l.wao-th-on):has(.wao-th-r.wao-th-on)::before { content: ""; position: absolute; top: -1px; left: -1px; right: -1px; bottom: 17px; border: 1px solid #4c9bff; z-index: 2; pointer-events: none; }
  .wao-th-spread:has(.wao-th-on) .wao-th-label { color: #1f5bbd; font-weight: 600; }
}`;

function cssString(s: string | undefined) {
  return `"${String(s ?? "").replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Standard print bleed (KDP, IngramSpark): 0.125 in on the top, bottom and outside edges. */
export const BLEED_IN = 0.125;

/** True when any full-page image or picture in the text bleeds; the whole PDF then carries bleed, as printers require. */
export function bookHasBleed(book: Book): boolean {
  return book.sections.some((s) => (s.kind === "full-page-image" && s.image?.bleed) || s.blocks.some((b) => b.type === "figure" && b.page && book.assets[b.assetId]));
}

/** CSS Paged Media rules: page size, mirrored margins, running heads, folios, openers, start pages, image pages. */
function pageCss(book: Book, theme: Theme, trim: TrimSize): string {
  const m = book.settings?.margins ?? trim.margins;
  const rh = theme.runningHeads;
  const headContent = (what: string) =>
    what === "author" ? cssString(book.meta.author) : what === "title" ? cssString(book.meta.title) : what === "chapter" ? "string(chapter)" : "none";
  const marginBox = `font-family: inherit; font-size: 8.5pt;`;
  const folioBottom = rh.folio === "bottom-center";
  // With bleed the page box grows by the bleed on the outside, top and bottom; text margins grow to match,
  // so the text block stays exactly where it is on the trimmed page.
  const b = bookHasBleed(book) ? BLEED_IN : 0;
  const pageW = trim.widthIn + b, pageH = trim.heightIn + 2 * b;
  const top = m.top + b, bottom = m.bottom + b, outside = m.outside + b, inside = m.inside;
  const noBoxes = "@top-center { content: none; } @bottom-center { content: none; } @top-left { content: none; } @top-right { content: none; }";
  const textAreaH = trim.heightIn - m.top - m.bottom;
  // The page count is not known before layout: about 1,800 characters of the book file fill a page.
  const hang = hangRoom(m, JSON.stringify(book.sections).length / 1800, b > 0);

  return `
@page {
  size: ${pageW}in ${pageH}in;
  margin: ${top}in ${outside}in ${bottom}in ${inside}in;
  @top-center { ${marginBox} vertical-align: bottom; padding-bottom: 0.18in; }
  @bottom-center { ${marginBox} vertical-align: top; padding-top: 0.2in; }
}
@page :left {
  margin-left: ${outside}in; margin-right: ${inside}in;
  @top-center { content: ${headContent(rh.verso)}; }
  ${folioBottom ? "@bottom-center { content: var(--lb-folio-shown); }" : "@top-left { content: var(--lb-folio-shown); " + marginBox + " vertical-align: bottom; padding-bottom: 0.18in; }"}
}
@page :right {
  margin-left: ${inside}in; margin-right: ${outside}in;
  @top-center { content: ${headContent(rh.recto)}; }
  ${folioBottom ? "@bottom-center { content: var(--lb-folio-shown); }" : "@top-right { content: var(--lb-folio-shown); " + marginBox + " vertical-align: bottom; padding-bottom: 0.18in; text-align: right; }"}
}
/* Front matter: no running heads or page numbers. */
@page front { ${noBoxes} }
/* Chapter openers: no running head; folio only at the foot (or none). */
@page opener:first { @top-center { content: none; } @top-left { content: none; } @top-right { content: none; } @bottom-center { content: ${folioBottom ? "var(--lb-folio-shown)" : "none"}; } }
@page part { ${noBoxes} }
@page :blank { ${noBoxes} }
/* Full-page images: within the margins, or edge to edge (bleed and spreads). */
@page image { ${noBoxes} }
@page edge { margin: 0; ${noBoxes} }
@page edge:left { margin: 0; }
@page edge:right { margin: 0; }

.pagedjs_margin-top-center .pagedjs_margin-content { ${runheadCss(theme)} ${theme.margins?.head ?? ""} }
${theme.margins?.folio ? `.pagedjs_margin-bottom-center .pagedjs_margin-content, .pagedjs_margin-top-left .pagedjs_margin-content, .pagedjs_margin-top-right .pagedjs_margin-content { ${theme.margins.folio} }` : ""}

html { font-size: ${book.settings?.fontSize ?? theme.bodySize(trim.widthIn)}pt; }
body { font-size: 1rem; }
section.lb-front { page: front; }
section.lb-chapter, section.lb-uncategorized.lb-body, section.lb-back { page: opener; }
section.lb-part, section.lb-volume { page: part; }
section.lb-full-page-image { page: image; }
section.lb-full-page-image.lb-edge { page: edge; }

/* Where each section starts: right-hand (odd) page, left-hand (even) page, or the next page. */
section.lb-start-right { break-before: right; }
section.lb-start-left { break-before: left; }
section.lb-start-either { break-before: page; }
.lb-part-verso { break-after: right; height: 1px; margin: 0; }
.lb-runhead-src { string-set: chapter content(text); display: block; height: 0; overflow: hidden; font-size: 0; }

.lb-fullpage { height: ${(textAreaH - 0.02).toFixed(3)}in; display: flex; align-items: center; justify-content: center; overflow: hidden; }
.lb-fullpage img { max-width: 100%; max-height: 100%; object-fit: contain; }
.lb-fullpage.lb-bleed { height: ${(pageH - 0.01).toFixed(3)}in; }
.lb-fullpage.lb-bleed img { width: ${pageW}in; height: ${pageH}in; max-width: none; max-height: none; object-fit: cover; }
/* Pictures in the text: never taller than a page; or a page of their own, edge to edge. */
figure.lb-figure img { max-height: ${(textAreaH * 0.9).toFixed(3)}in; object-fit: contain; }
.pagedjs_left_page { --lb-hang-left: ${hang.outside.toFixed(3)}in; --lb-hang-right: ${hang.inside.toFixed(3)}in; }
.pagedjs_right_page { --lb-hang-left: ${hang.inside.toFixed(3)}in; --lb-hang-right: ${hang.outside.toFixed(3)}in; }
figure.lb-figure.lb-fig-left img { object-position: left; }
figure.lb-figure.lb-fig-right img { object-position: right; }
figure.lb-figure.lb-fig-page { page: edge; margin: 0; height: ${(pageH - 0.01).toFixed(3)}in; overflow: hidden; }
figure.lb-figure.lb-fig-stop { break-before: page; break-after: page; }
figure.lb-figure.lb-fig-page img { display: block; width: ${pageW}in; height: ${pageH}in; max-width: none; max-height: none; object-fit: cover; border: 0; padding: 0; }
.lb-spread-half { width: ${pageW}in; height: ${(pageH - 0.01).toFixed(3)}in; overflow: hidden; position: relative; }
.lb-spread-half img { position: absolute; top: 0; width: ${2 * pageW}in; height: ${pageH}in; object-fit: cover; }
.lb-spread-left img { left: 0; }
.lb-spread-right img { left: -${pageW}in; }
.lb-spread-left { break-after: page; }

/* Footnotes (Paged.js): moved to the page foot, numbered automatically. */
.lb-footnote { float: footnote; font-size: 0.8rem; line-height: 1.3; text-align: left; text-indent: 0; hyphens: manual; }
.lb-footnote::footnote-call { content: counter(footnote); font-size: 0.65em; vertical-align: super; line-height: 0; }
.lb-footnote::footnote-marker { content: counter(footnote) ". "; }
.lb-fn-letters::footnote-call { content: counter(footnote, lower-alpha); }
.lb-fn-letters::footnote-marker { content: counter(footnote, lower-alpha) ". "; }
@page { @footnote { border-top: 0.4pt solid; padding-top: 0.5em; margin-top: 0.8em; } }
`;
}

/** The author's choices in the app: line spacing and which page each section opens on. */
function settingsCss(book: Book): string {
  if (!book.settings) return "";
  return `
${book.settings.widows ? `p { orphans: ${book.settings.widows}; widows: ${book.settings.widows}; }` : ""}
${book.settings.lineHeight ? `body { line-height: ${book.settings.lineHeight}; }` : ""}
`;
}

/** Paged.js copies margin-box styles from @page; theme run-head styling is applied to the content box. */
function runheadCss(theme: Theme): string {
  const m = theme.css("print").match(/\.lb-runhead\s*\{([^}]*)\}/);
  return m ? m[1] : "";
}

/** The language's hyphenation with the author's choices: off for the whole book, or for some words. */
async function bookHyphenator(book: Book): Promise<((t: string) => string) | undefined> {
  if (book.settings?.hyphenate === false) return undefined;
  const base = await loadHyphenator(book.meta.language);
  const never = new Set(book.settings?.noHyphen ?? []);
  if (!base || !never.size) return base;
  return (t) => base(t).replace(/[\p{L}\p{M}\u00AD'\u2019]+/gu, (w) => {
    const plain = w.replace(/\u00AD/g, "");
    return never.has(plain.toLowerCase()) ? plain : w;
  });
}

async function loadHyphenator(lang: string): Promise<((t: string) => string) | undefined> {
  const l = lang.toLowerCase();
  const mod = l.startsWith("en-us") || l === "en" ? "en-us" : l.startsWith("en") ? "en-gb" : l.split("-")[0];
  try {
    const h = require(`hyphen/${mod}`);
    // Only hyphenate longer words, and never leave fewer than 3 letters on a line.
    return (t: string) => h.hyphenateSync(t, { minWordLength: 7 }).replace(/\u00AD(?=[a-z]{0,2}(?![a-z\u00AD]))/gi, "").replace(/(^|[\s>])([a-z]{1,2})\u00AD/gi, "$1$2");
  } catch {
    return undefined;
  }
}

export async function setPdfMetadata(raw: Uint8Array, book: Book): Promise<Uint8Array> {
  const doc = await PDFDocument.load(raw);
  doc.setTitle(book.meta.title);
  doc.setAuthor(book.meta.author);
  if (book.meta.subtitle) doc.setSubject(book.meta.subtitle);
  doc.setCreator("Widows and Orphans");
  doc.setProducer("Widows and Orphans (Paged.js + Chromium)");
  doc.setLanguage(book.meta.language);
  return doc.save();
}
