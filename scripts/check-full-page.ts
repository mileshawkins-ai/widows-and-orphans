/**
 * Full-page images in the text: lays out made-up chapters with images on each kind of page and
 * checks where they land, that the text runs on past them, and that nothing is lost.
 * Usage: tsx scripts/check-full-page.ts [outDir]
 */
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { buildPrintHtml } from "../src/export/print-html.js";
import { TRIM_SIZES } from "../src/export/trims.js";
import { themeForSettings } from "../src/themes/index.js";
import type { Block, Book, ImagePage } from "../src/model/types.js";

const { chromium } = createRequire(import.meta.url)("playwright");
const out = process.argv[2] ?? "/tmp/full-page";
let failed = 0, seed = 5;
const check = (ok: boolean, msg: string) => { console.log(`${ok ? "ok" : "FAILED"} - ${msg}`); if (!ok) failed++; };
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const WORDS = "the harbour lay quiet under a thin grey morning and nobody on the quay remembered when the last boat had come in with salt or letters from beyond the lighthouse".split(" ");
const para = (tag: string): Block => ({ type: "paragraph", content: [{ type: "text", text: `${tag} ` + Array.from({ length: 40 + Math.floor(rnd() * 70) }, () => WORDS[Math.floor(rnd() * WORDS.length)]).join(" ") + "." }] });
const image = (page: ImagePage, alt: string): Block => ({ type: "figure", assetId: "map", alt, page });
/** A chapter of n paragraphs, with images after some of them (0 = before the first). */
const chapter = (id: string, n: number, images: [number, ImagePage][]) => ({
  id, kind: "chapter", matter: "body", title: id, blocks: Array.from({ length: n + 1 }, (_, i): Block[] => [...(i ? [para(`${id}p${i}`)] : []), ...images.filter(([at]) => at === i).map(([, p], k) => image(p, `${id}:${i}:${p}:${k}`))]).flat(),
});
const file = path.resolve("samples/source/salt-road-map.png");
const browser = await chromium.launch();
type Page = { side: string; imgs: string[]; text: string; room: number; blank: boolean; full: boolean; folio: string };
const lay = async (name: string, sections: unknown[]) => {
  const settings = { style: "harbour", trim: "5.5x8.5", chapterStart: "right", autoNumber: true } as any;
  const book = { meta: { title: "Images", author: "Test", language: "en" }, footnotes: {}, sections, settings,
    assets: { map: { id: "map", fileName: "map.png", mediaType: "image/png", data: fs.readFileSync(file) } } } as unknown as Book;
  const html = await buildPrintHtml(book, { theme: themeForSettings(settings, { templates: [], components: [], textStyles: [] } as any), trim: TRIM_SIZES["5.5x8.5"], dir: path.join(out, name) });
  const page = await browser.newPage();
  page.on("pageerror", (e: Error) => check(false, `${name}: no script errors (${e.message})`));
  await page.goto(pathToFileURL(html).href);
  await page.waitForFunction("window.__lbDone === true", undefined, { timeout: 120000 });
  const pages = await page.evaluate(`[...document.querySelectorAll(".pagedjs_page")].map((p) => {
    const a = p.querySelector(".pagedjs_page_content"), box = p.querySelector(".pagedjs_area").getBoundingClientRect(), pb = p.getBoundingClientRect();
    const ps = [...a.querySelectorAll("p")], last = ps[ps.length - 1], im = a.querySelector("img"), ir = im && im.getBoundingClientRect();
    let foot = 0, lh = 1;
    if (last) { const r = document.createRange(); r.selectNodeContents(last); const b = [...r.getClientRects()].filter((x) => x.width > 1).pop(); lh = parseFloat(getComputedStyle(last).lineHeight); foot = (b.top + b.bottom) / 2 + lh / 2; }
    return { side: p.classList.contains("pagedjs_left_page") ? "left" : "right", imgs: [...a.querySelectorAll("img")].map((i) => i.alt), text: a.textContent.trim(), room: last ? Math.round((box.bottom - foot) / lh) : 0, blank: !a.textContent.trim() && !im,
      full: !!ir && ir.left <= pb.left + 1 && ir.right >= pb.right - 1 && ir.top <= pb.top + 1 && ir.bottom >= pb.bottom - 2, folio: getComputedStyle(p).getPropertyValue("--lb-folio") };
  })`) as Page[];
  await page.pdf({ path: path.join(out, `${name}.pdf`), preferCSSPageSize: true, printBackground: true });
  await page.close();
  return pages;
};
const letters = (l: Page[]) => l.map((p) => p.text).join("").replace(/[\s\u00AD\u2010\u2011-]/g, "");
const at = (l: Page[], alt: string) => l.findIndex((p) => p.imgs.includes(alt));
const show = (l: Page[]) => l.map((p, i) => `${i + 1}${p.side[0].toUpperCase()}${p.imgs.length ? "*" : p.blank ? "-" : ""}`).join(" ");

for (const [n, p] of [["next", "next"], ["left", "left"], ["right", "right"], ["end", "end"], ["here", "here"]] as [string, ImagePage][]) {
  for (const after of [2, 7]) {
    seed = 5; const plain = await lay(`${n}-${after}-plain`, [chapter("A", 16, []), chapter("B", 4, [])]);
    seed = 5; const l = await lay(`${n}-${after}`, [chapter("A", 16, [[after, p]]), chapter("B", 4, [])]);
    const i = at(l, `A:${after}:${p}:0`), prev = l[i - 1], anchor = l.reduce((k, x, j) => (x.text.includes(`Ap${after} `) ? j : k), -1), lastA = l.reduce((k, x, j) => (/Ap\d+ /.test(x.text) && !/Bp/.test(x.text) ? j : k), -1);
    check(l.filter((x) => x.imgs.length).length === 1 && l[i].full && !l[i].text && letters(l) === letters(plain), `${n}, after paragraph ${after}: on a page of its own, edge to edge, no text lost (${show(l)})`);
    if (p === "here") check(prev.text.includes(`Ap${after} `) && !prev.text.includes(`Ap${after + 1} `), `  it stands exactly after its paragraph, ${prev.room} lines left empty before it`);
    else if (p === "end") check(i > lastA && i <= lastA + 2 && !l[i - 1].blank, `  it follows the chapter's last page of text`);
    else check(prev.room <= 2 && i > anchor && (p === "next" || l[i].side === p) && i - anchor <= 3, `  the page before it is full (${prev.room} lines free), and it lands on a ${l[i].side}-hand page, ${i - anchor} after its paragraph starts`);
    check(l.slice(l.findIndex((x) => /Ap1 /.test(x.text)), Math.max(i, lastA) + 1).every((x) => !x.blank), "  no blank page inside the chapter");
  }
}
{
  const l = await lay("together", [chapter("A", 14, [[3, "next"], [3, "next"], [4, "next"]]), chapter("B", 3, [])]);
  const p = ["A:3:next:0", "A:3:next:1", "A:4:next:0"].map((x) => at(l, x));
  check(p[1] === p[0] + 1 && p[2] > p[1], `images together keep their order on pages after one another (${show(l)})`);
}
{
  const l = await lay("short", [chapter("A", 2, [[1, "left"], [1, "end"], [2, "right"]]), chapter("B", 3, [[3, "next"]]), chapter("C", 2, [[0, "next"]])]);
  const p = ["A:1:left:0", "A:2:right:0", "A:1:end:1", "B:3:next:0", "C:0:next:0"].map((x) => at(l, x)), b = l.findIndex((x) => /Bp1 /.test(x.text)), c = l.findIndex((x) => /Cp1 /.test(x.text));
  check(p.every((x) => x > 0) && p[0] < p[1] && p[1] < p[2] && p[2] < b && p[3] > b && p[3] < c && p[4] > c, `when a chapter's text runs out, its images follow it and stay before the next chapter (${show(l)})`);
  check(l[b].side === "right" && l[c].side === "right", "the next chapters still open on right-hand pages");
}
await browser.close();
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
