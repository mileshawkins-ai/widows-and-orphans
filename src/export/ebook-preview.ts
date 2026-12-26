/**
 * Ebook preview: the EPUB's own markup and CSS, shown as one scrolling page in a
 * phone-width column, so the app can preview the ebook without an EPUB reader.
 */
import fs from "node:fs";
import path from "node:path";
import type { Book } from "../model/types.js";
import { withBookFonts } from "../themes/extra-fonts.js";
import { esc, type RenderContext } from "../render/html.js";
import { editionOf } from "../model/editions.js";
import { prepareBook, renderSectionContent, sectionClasses } from "../render/sections.js";
import { baseCss } from "../themes/base.js";
import { withExtraFamilies } from "../themes/book-fonts.js";
import { fontFaceCss, fontFileName, type Theme } from "../themes/theme.js";

export async function buildEbookPreviewHtml(input: Book, baseTheme: Theme, dir: string): Promise<string> {
  const book = prepareBook(editionOf(input, "ebook"));
  const theme = withBookFonts(baseTheme, book);
  fs.mkdirSync(path.join(dir, "fonts"), { recursive: true });
  fs.mkdirSync(path.join(dir, "images"), { recursive: true });
  for (const f of theme.fonts) fs.copyFileSync(f.file, path.join(dir, "fonts", fontFileName(f)));
  for (const a of Object.values(book.assets)) fs.writeFileSync(path.join(dir, "images", a.fileName), a.data);

  const ctx: RenderContext = { book, theme, target: "epub", notes: [], traceBlocks: true };
  const sections = book.sections.map((s) =>
    `<div class="wao-screen"><section id="${s.id}" class="${sectionClasses(s)}">\n${renderSectionContent(s, ctx)}\n</section></div>`,
  ).join("\n");

  const html = `<!DOCTYPE html>
<html lang="${esc(book.meta.language)}">
<head>
<meta charset="utf-8"/>
<title>${esc(book.meta.title)}</title>
<style>
${fontFaceCss(theme.fonts, (f) => `fonts/${fontFileName(f)}`)}
${withExtraFamilies(`${baseCss("epub")}
${theme.css("epub")}`, theme.after)}
html { background: #d9d6cf; font-size: 17px; }
body { margin: 0; padding: 24px 0; }
.wao-screen { box-sizing: border-box; width: 390px; min-height: 640px; margin: 0 auto 24px; padding: 28px 22px; background: #fff; border-radius: 18px; box-shadow: 0 1px 4px rgba(0,0,0,0.25); }
[data-wb] { cursor: text; }
.wao-inst { outline: 2px solid #4c9bff; outline-offset: 5px; border-radius: 1px; }
section.lb-title-page { text-align: center; }
</style>
<script>
window.addEventListener("message", (e) => {
  const d = e.data || {};
  if (d.type === "wao-zoom") { document.documentElement.style.zoom = String(d.zoom); return; }
  if (d.type === "wao-instance") {
    document.querySelectorAll(".wao-inst").forEach((x) => x.classList.remove("wao-inst"));
    const root = d.id && (d.block >= 0 ? document.querySelector('[data-wb="' + d.id + ':' + d.block + '"]') : document.getElementById(d.id));
    if (!root) return;
    const el = root.matches(d.sel) && !d.nth ? root : root.querySelectorAll(d.sel)[root.matches(d.sel) ? d.nth - 1 : d.nth];
    if (el) { el.classList.add("wao-inst"); if (d.turn) el.scrollIntoView({ behavior: "smooth", block: "center" }); }
    return;
  }
  if (d.type === "wao-scroll" || d.type === "wao-reveal") {
    const el = (d.block >= 0 && document.querySelector('[data-wb="' + d.id + ':' + d.block + '"]')) || document.getElementById(d.id);
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (d.force || r.top < 0 || r.bottom > innerHeight) el.scrollIntoView({ behavior: "smooth", block: "center" });
  }
});
document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-wb]");
  if (el && window.parent !== window) { const [id, i] = el.dataset.wb.split(":"); window.parent.postMessage({ type: "wao-pick", id, block: Number(i) }, "*"); }
});
window.addEventListener("load", () => { if (window.parent !== window) window.parent.postMessage({ type: "wao-layout-done", pages: ${book.sections.length} }, "*"); });
</script>
</head>
<body>
${sections.replace(/href="(gen-[\w-]+|s\d+)\.xhtml"/g, 'href="#$1"')}
</body>
</html>`;
  const file = path.join(dir, "ebook.html");
  fs.writeFileSync(file, html);
  return file;
}
