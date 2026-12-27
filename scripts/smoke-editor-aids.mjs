// Smoke test for the editor's print aids: words that break at a line's end, the line that shows
// where a split will fall, empty lines, the page's own right-click menu, and dropping a chapter
// on a part. Runs on its own port. Give it a new, empty folder each time.
// Usage: xvfb-run -a node scripts/smoke-editor-aids.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.mkdirSync(outDir, { recursive: true });
const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", "--remote-debugging-port=9343", `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9343", defaultViewport: null }).catch(() => undefined); }
if (!browser) throw new Error("could not connect to Electron");

try {
  let page;
  for (let i = 0; i < 20 && !page; i++) { page = (await browser.pages()).find((p) => p.url().endsWith("renderer/index.html")); if (!page) await sleep(300); }
  page.on("pageerror", (e) => check(false, `no script errors (${e.message})`));
  await page.setViewport({ width: 1600, height: 960, deviceScaleFactor: Number(process.env.WAO_SHOT_SCALE ?? 1) });
  const shot = async (name) => { await sleep(300); await page.screenshot({ path: `${outDir}/${name}.png` }); };
  const settle = async () => { await sleep(900); await page.waitForFunction(() => document.getElementById("preview-busy").hidden, { timeout: 90000 }); await sleep(700); };
  const live = async () => { for (const f of page.frames()) if (await f.evaluate(() => !!document.querySelector(".wao-on") && innerWidth > 100 && getComputedStyle(frameElement).visibility !== "hidden").catch(() => false)) return f; };
  const openSec = async (name) => { await page.evaluate((n) => [...document.querySelectorAll("#nav .row[data-id] .name")].find((e) => e.textContent.trim().startsWith(n)).click(), name); await sleep(900); };
  const item = async (label, level = 0) => page.evaluateHandle((l, v) => [...document.querySelectorAll(`.smenu[data-level="${v}"] .smenu-item`)].find((e) => e.querySelector(".smenu-label").textContent.trim().startsWith(l)), label, level);
  const labels = () => page.$$eval('.smenu[data-level="0"] .smenu-item .smenu-label', (l) => l.map((e) => e.textContent.trim()));
  const esc = async () => { for (let i = 0; i < 2; i++) { await page.keyboard.press("Escape"); await sleep(80); } };
  await page.waitForFunction(() => document.body.classList.contains("has-book"), { timeout: 60000 });
  await settle();
  await openSec("Aldwick");

  // ---- words that break
  const words = () => page.$$eval("#editor .wo-hyphen-a", (l) => l.map((e) => ({ head: e.textContent, tail: document.querySelectorAll(`#editor .wo-hyphen[data-hyphen="${e.dataset.hyphen}"]`)[1]?.textContent, tip: e.title })));
  /** What the printed pages really show: words whose letters stand on two lines. */
  const printed = async () => (await live()).evaluate(() => {
    const out = [];
    for (const el of document.querySelectorAll(".pagedjs_pages .pagedjs_page.wao-on [data-wb]")) {
      if (el.closest("#wao-strip")) continue;
      const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n;
      while ((n = tw.nextNode())) for (const m of n.data.matchAll(/[\p{L}\u00AD'\u2019]{5,}/gu)) {
        const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
        const b = [...r.getClientRects()].filter((x) => x.width > 0.5);
        if (b.some((x) => x.top > b[0].bottom - 2)) out.push(m[0].replace(/\u00AD/g, ""));
      }
    }
    return out;
  });
  let ws = await words();
  check(ws.length > 2 && ws.every((w) => w.head && w.tail && w.tip.includes(`${w.head}-${w.tail}`)), `broken words are underlined, with a mark at the break (${ws.map((w) => `${w.head}-${w.tail}`).join(", ")})`);
  const onPage = await printed();
  const pageNo = await page.$eval("#pg-input", (e) => e.value);
  const here = ws.filter((w) => w.tip.includes(`on page ${pageNo}:`)).map((w) => w.head + w.tail);
  check(onPage.length > 0 && onPage.every((w) => here.includes(w)) && here.length >= onPage.length && here.length <= onPage.length + 1, `they are the words the print page breaks (${onPage.join(", ")} / ${here.join(", ")})`);
  await shot("1-hyphenated-words");
  await page.click("#editor .wo-hyphen-a"); await sleep(500);
  check(await (await live()).evaluate(() => document.querySelectorAll(".wao-ring").length) >= 1, "clicking one rings it in the preview");
  await shot("2-shown-in-preview");
  const first = ws[0].head + ws[0].tail;
  await page.click("#editor .wo-hyphen-a", { button: "right" }); await sleep(300);
  check((await labels()).includes(`Hyphenate \u201C${first}\u201D`) && await page.evaluate((e) => e.classList.contains("checked"), await item("Hyphenate")), `right-clicking it offers Hyphenate "${first}", ticked`);
  await shot("3-hyphenate-menu");
  await (await item("Hyphenate")).click(); await settle();
  ws = await words();
  check(ws.length > 0 && !ws.some((w) => w.head + w.tail === first), `with the tick off, "${first}" no longer breaks`);

  // ---- where a split falls
  await page.evaluate(() => { const p = document.querySelectorAll("#editor .manuscript > p")[1]; p.scrollIntoView({ block: "center" }); });
  const spot = await page.evaluate(() => { const p = document.querySelectorAll("#editor .manuscript > p")[1]; const r = p.getBoundingClientRect(); return { x: r.x + r.width * 0.5, y: r.y + r.height * 0.5 }; });
  await page.mouse.click(spot.x, spot.y, { button: "right" }); await sleep(300);
  check(!(await page.$(".split-line")), "no line until a break is pointed at");
  await (await item("Split chapter")).hover(); await sleep(250);
  check((await page.$$(".split-line")).length === 3, "pointing at Split chapter here draws the line through the paragraph at the caret");
  await shot("4-split-line");
  await (await item("Slice above")).hover(); await sleep(250);
  check((await page.$$(".split-line")).length === 1, "Slice above draws it between the paragraphs");
  await (await item("Insert break")).hover(); await sleep(400); await (await item("Above", 1)).hover(); await sleep(400);
  await shot("5-insert-break");
  const n0 = await page.$$eval("#editor .manuscript > *", (l) => l.length);
  await (await item("Page break", 2)).click(); await sleep(400);
  check(await page.$$eval("#editor .manuscript > *", (l) => l.length) === n0 + 1 && !!(await page.$("#editor .manuscript > p + .page-break + p")), "Insert break, Above, Page break puts it before the paragraph");
  check(!(await page.$(".split-line")), "the line goes with the menu");
  await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(300);
  check(await page.$$eval("#editor .manuscript > *", (l) => l.length) === n0, "one undo takes it away");

  // ---- an empty line, and the page's own menu
  const below = await page.evaluate(() => { const sc = document.getElementById("editor-scroll"); sc.scrollTop = sc.scrollHeight; const s = document.querySelector("#editor-scroll .sheet:not(.ed-peek)").getBoundingClientRect(); return { x: s.x + 14, y: s.bottom - 14 }; });
  await sleep(200); await page.mouse.click(below.x, below.y, { button: "right" }); await sleep(300);
  let ls = await labels();
  check(ls[0] === "Write at the end" && ls.some((l) => l.startsWith("Settings for")) && ls.includes("Continuous mode"), `right-clicking the empty page has a menu of its own (${ls.join(", ")})`);
  await shot("6-empty-page-menu");
  await (await item("Write at the end")).click(); await sleep(300);
  check(await page.evaluate(() => { const l = document.querySelector("#editor .manuscript").lastElementChild; return l.tagName === "P" && !l.textContent && l.contains(getSelection().anchorNode); }), "Write at the end puts the caret in a new line");
  await page.keyboard.type("The end."); await page.keyboard.press("Enter"); await page.keyboard.press("Enter"); await page.keyboard.type("After."); await sleep(200);
  await (await page.evaluateHandle(() => [...document.querySelectorAll("#editor .manuscript > p")].filter((p) => !p.textContent).pop())).click({ button: "right" }); await sleep(300);
  check((await labels())[0] === "Space here", "an empty line offers Space here");
  await (await item("Space here")).hover(); await sleep(350); await shot("7-empty-line");
  await (await item("Scene space", 1)).click(); await sleep(400);
  check(await page.$eval("#editor .manuscript > .ed-spacer", (e) => e.dataset.size) === "2.5", "and becomes a space of the size chosen");
  await page.click("#editor .manuscript > .ed-spacer .sp-val", { button: "right" }); await sleep(300);
  check((await labels()).includes("Also in the ebook") && !(await page.evaluate((e) => e.classList.contains("checked"), await item("Also in the ebook"))), "a space is for print only, unless ticked");
  await esc();

  // ---- a chapter dropped on a part
  const box = (name) => page.evaluate((n) => { const r = [...document.querySelectorAll("#nav .row[data-id]")].find((e) => e.querySelector(".name").textContent.trim().startsWith(n)).getBoundingClientRect(); return { x: r.x + 110, y: r.y + r.height / 2 }; }, name);
  const a = await box("Aldwick"), b = await box("Part 2");
  await page.mouse.move(a.x, a.y); await page.mouse.down(); await page.mouse.move(a.x + 8, a.y + 8, { steps: 3 }); await page.mouse.move(b.x, b.y, { steps: 8 }); await sleep(200);
  check(await page.$eval("#nav .row.drop-into .name", (e) => e.textContent) .then((t) => t.startsWith("Part 2")).catch(() => false), "a chapter held over a part lights the part up");
  await shot("8-drop-on-part");
  await page.mouse.up(); await sleep(600);
  const order = await page.$$eval("#nav .row[data-id] .name", (l) => l.map((e) => e.textContent.trim()));
  check(order.indexOf("Aldwick") === order.indexOf("The Road") + 1 && await page.evaluate(() => [...document.querySelectorAll("#nav .row[data-id]")].find((e) => e.textContent.includes("Aldwick")).dataset.depth) === "1", `dropped there, it is the part's last chapter (${order.slice(6, 12).join(", ")})`);
  await settle();

  // ---- hyphenation off
  await page.click('#tabs [data-tab="book-tab"]'); await sleep(300);
  await page.evaluate(() => document.getElementById("hyphenate").click()); await settle();
  check((await words()).length === 0 && (await printed()).length === 0, "Hyphenate words can be turned off for the whole book");
} finally {
  await browser.disconnect();
  proc.kill();
}
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
