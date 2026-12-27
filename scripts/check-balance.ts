/**
 * Facing pages: lays out made-up novels with and without balancing and compares them.
 * Usage: tsx scripts/check-balance.ts [outDir] [seed ...]
 */
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { buildPrintHtml } from "../src/export/print-html.js";
import { TRIM_SIZES } from "../src/export/trims.js";
import { themeForSettings } from "../src/themes/index.js";
import type { Block, Book } from "../src/model/types.js";

const { chromium } = createRequire(import.meta.url)("playwright");

const out = process.argv[2] ?? "/tmp/balance";
const seeds = process.argv.length > 3 ? process.argv.slice(3).map(Number) : [7, 11, 23, 42, 77, 101, 555, 900, 901];
let seed = 1;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const WORDS = "the harbour lay quiet under a thin grey morning and nobody on the quay remembered when the last boat had come in with salt or letters from beyond the lighthouse where her brother kept his careful ledger of storms tides visitors and small unanswerable questions about departure".split(" ");
const sentence = () => { const n = 5 + Math.floor(rnd() * 18); const w = Array.from({ length: n }, () => WORDS[Math.floor(rnd() * WORDS.length)]); w[0] = w[0][0].toUpperCase() + w[0].slice(1); return w.join(" ") + "."; };
const para = (): Block => ({ type: "paragraph", content: [{ type: "text", text: Array.from({ length: rnd() < 0.3 ? 1 : 2 + Math.floor(rnd() * 6) }, sentence).join(" ") }] });
const blocks = (headings: boolean): Block[] => Array.from({ length: 70 }, (_, i): Block[] => {
  const r = rnd();
  if (i && r < 0.05) return [{ type: "scene-break" } as Block, para()];
  if (i && headings && r < 0.13) return [{ type: "heading", level: 2, content: [{ type: "text", text: "A smaller matter" }] } as Block, para()];
  if (i && headings && r < 0.17) return [{ type: "blockquote", blocks: [para()] } as Block, para()];
  return [para()];
}).flat();
const makeBook = () => ({
  meta: { title: "Level", author: "Test", language: "en" }, assets: {}, footnotes: {},
  sections: [0, 1, 2, 3].map((i) => ({ id: `c${i}`, kind: "chapter", matter: "body", title: `Chapter ${i + 1}`, label: String(i + 1), blocks: blocks(i > 1), notes: [] })),
}) as unknown as Book;

const browser = await chromium.launch();
const run = async (book: Book, balance: boolean) => {
  const settings = { style: "harbour", trim: "5.5x8.5", chapterStart: "right", autoNumber: true, balance } as any;
  const file = await buildPrintHtml({ ...book, settings }, { theme: themeForSettings(settings, { templates: [], components: [], textStyles: [] } as any), trim: TRIM_SIZES["5.5x8.5"], dir: path.join(out, String(balance)) });
  const page = await browser.newPage();
  page.on("console", (m: any) => { if (/warn|error/.test(m.type())) console.log("  page:", m.text().slice(0, 200)); });
  const t0 = Date.now();
  await page.goto(pathToFileURL(file).href);
  await page.waitForFunction("window.__lbDone === true", undefined, { timeout: 300000 });
  const ms = Date.now() - t0;
  const pages = await page.evaluate(`[...document.querySelectorAll(".pagedjs_page")].map((p) => {
    const a = p.querySelector(".pagedjs_page_content"), box = p.querySelector(".pagedjs_area").getBoundingClientRect();
    const ps = [...a.querySelectorAll("p")], last = ps[ps.length - 1];
    if (!last) return null;
    const r = document.createRange(); r.selectNodeContents(last);
    const b = [...r.getClientRects()].filter((x) => x.width > 1).pop(), lh = parseFloat(getComputedStyle(last).lineHeight);
    const lines = (el) => { const q = document.createRange(); q.selectNodeContents(el); return new Set([...q.getClientRects()].filter((x) => x.width > 1).map((x) => Math.round(x.top))).size; };
    return { side: p.classList.contains("pagedjs_left_page") ? "L" : "R", foot: ((b.top + b.bottom) / 2 + lh / 2 - box.top) / lh, room: box.height / lh, sec: a.querySelector("section").dataset.id || a.querySelector("section").id,
      over: ps.some((x) => [...x.getClientRects()].some((q) => q.left > box.right + 2 || q.bottom > box.bottom + 1)), widow: ps[0].hasAttribute("data-split-from") && lines(ps[0]) < 2, orphan: last.hasAttribute("data-split-to") && !last.hasAttribute("data-split-from") && lines(last) < 2 };
  })`) as ({ side: string; foot: number; room: number; sec: string; over: boolean; widow: boolean; orphan: boolean } | null)[];
  const text = await page.evaluate(`[...document.querySelectorAll(".pagedjs_page_content")].map((p) => p.textContent).join("").replace(/[\\s\\u00AD\\u2010\\u2011-]/g, "")`) as string;
  await page.close();
  const spreads: number[] = [];
  let uneven = 0;
  pages.forEach((p, i) => {
    const r = pages[i + 1], after = pages[i + 2];
    // Both pages in the middle of a chapter: the text goes on after the right-hand one.
    if (p?.side === "L" && r && after && r.sec === p.sec && after.sec === p.sec) { const d = Math.abs(p.foot - r.foot); spreads.push(d); if (d > 0.3) uneven++; }
  });
  return { ms, pages: pages.length, spreads: spreads.length, uneven, over: pages.filter((p) => p?.over).length, widows: pages.filter((p) => p?.widow).length, orphans: pages.filter((p) => p?.orphan).length, text, diffs: spreads.map((x) => +x.toFixed(2)) };
};
let failed = 0;
const check = (ok: boolean, what: string) => { console.log(`${ok ? "ok" : "FAILED"} - ${what}`); if (!ok) failed++; };
const sum = { spreads: 0, before: 0, after: 0, loneBefore: 0, loneAfter: 0, msBefore: 0, msAfter: 0, over: 0, changed: 0 };
for (const n of seeds) {
  seed = n;
  const book = makeBook();
  const off = await run(book, false), on = await run(book, true);
  console.log(`book ${n}: uneven ${off.uneven} -> ${on.uneven} of ${on.spreads}; lines apart ${on.diffs.join(" ")}`);
  sum.spreads += on.spreads; sum.before += off.uneven; sum.after += on.uneven; sum.over += on.over;
  sum.loneBefore += off.widows + off.orphans; sum.loneAfter += on.widows + on.orphans;
  sum.msBefore += off.ms; sum.msAfter += on.ms;
  if (on.text !== off.text) sum.changed++;
}
await browser.close();
check(sum.changed === 0, "no text is lost, repeated or moved");
check(sum.after <= sum.before / 4, `uneven spreads: ${sum.before} before, ${sum.after} after, of ${sum.spreads}`);
check(sum.over === 0, "nothing runs over the foot of a page");
check(sum.loneAfter <= sum.loneBefore, `no more widows and orphans than before (${sum.loneBefore} before, ${sum.loneAfter} after)`);
check(sum.msAfter < sum.msBefore * 1.6, `layout time ${sum.msBefore} ms before, ${sum.msAfter} ms after`);
process.exitCode = failed ? 1 : 0;
