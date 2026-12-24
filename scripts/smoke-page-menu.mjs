// Smoke test for the preview's own menus: headers and page numbers hidden by hovering or by
// right-click, the heading's choices, page settings and the page strip's menu.
// Runs on its own port. Give it a new, empty folder each time.
// Usage: xvfb-run -a node scripts/smoke-page-menu.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.mkdirSync(outDir, { recursive: true });
const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", "--remote-debugging-port=9344", `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9344", defaultViewport: null }).catch(() => undefined); }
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
  await openSec("Aldwick"); await settle();

  /** The middle of something in the preview, in the window's own measure. */
  const spot = async (sel) => {
    const f = await live(), o = await (await f.frameElement()).boundingBox();
    const r = await f.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.x + b.width / 2, y: b.y + b.height / 2 }; }, sel);
    if (!r) throw new Error(`nothing at ${sel}`);
    return { x: o.x + r.x, y: o.y + r.y };
  };
  const right = async (sel) => { const p = await spot(sel); await page.mouse.click(p.x, p.y, { button: "right" }); await sleep(500); };
  const ticked = async (l) => page.evaluate((e) => !!e?.classList.contains("checked"), await item(l));
  const pick = async (l, v = 0) => { await (await item(l, v)).click(); await sleep(200); };
  const ON = ".pagedjs_pages .pagedjs_page.wao-on ";
  /** What the page on show prints in its margins. */
  const marks = async () => (await live()).evaluate((on) => {
    const read = (s) => { const e = document.querySelector(on + s); return !e ? "" : e.classList.contains("wao-fol-hid") ? "(hidden)" : e.textContent; };
    return { head: read(".wao-head"), no: read(".wao-fol:not(.wao-head)") };
  }, ON);

  // ---- the header
  const n1 = Number(await page.$eval("#pg-input", (e) => e.value));
  await page.click("#pg-input", { clickCount: 3 }); await page.keyboard.type(String(n1 + 1)); await page.keyboard.press("Enter"); await sleep(700);
  let m = await marks();
  check(m.head.length > 2 && m.no, `the chapter's second page prints a header and a number (${JSON.stringify(m)})`);
  const hs = await spot(ON + ".wao-head .wao-fol-no"); await page.mouse.move(hs.x, hs.y); await sleep(300);
  check(await (await live()).evaluate((s) => getComputedStyle(document.querySelector(s)).opacity === "1", ON + ".wao-head button"), "pointing at the header shows brackets and an eye");
  await shot("1-header-hover");
  const eye = await spot(ON + ".wao-head button"); await page.mouse.click(eye.x, eye.y); await settle();
  m = await marks();
  check(m.head === "(hidden)" && m.no, `the eye leaves the header off this page and keeps the number (page ${n1 + 1}, now ${await page.$eval("#pg-input", (e) => e.value)}: ${JSON.stringify(m)})`);
  await right(ON + ".wao-head .wao-fol-no");
  check(!(await ticked("Header on this page")) && !(await ticked("Headers throughout")), `right-clicking the header has its choices (${(await labels()).join(", ")})`);
  await shot("2-header-menu");
  await pick("Header on this page"); await settle(); m = await marks();
  check(m.head.length > 2 && m.head !== "(hidden)", "Header on this page brings it back");
  await esc();
  await right(ON + ".wao-fol:not(.wao-head) .wao-fol-no");
  check((await labels())[0] === "Page number on this page" && await ticked("Page number on this page"), "right-clicking the number has the same for page numbers");
  await pick("Page numbers throughout"); await settle(); m = await marks();
  check(m.no === "(hidden)" && m.head !== "(hidden)", "page numbers can be left off the whole chapter");
  check(!(await ticked("Page number on this page")), "then none is ticked for this page");
  await pick("Page number on this page"); await settle(); m = await marks();
  check(m.no && m.no !== "(hidden)", "and one page can still have its number");
  await pick("Page numbers throughout"); await settle(); await esc();

  // ---- the heading
  await openSec("The Road"); await openSec("Aldwick"); await settle();
  await right(ON + ".lb-chapter-head .lb-title");
  check((await labels()).join("|").startsWith("Linked to the book's style|Look of this heading|Show heading|Show chapter number|Numbered|Include in contents"), `right-clicking the heading has its choices (${(await labels()).join(", ")})`);
  await shot("3-heading-menu");
  await pick("Show chapter number"); await settle();
  const head = async () => (await live()).evaluate((s) => document.querySelector(s)?.innerText.trim().replace(/\s+/g, " ") ?? "", ON + ".lb-chapter-head");
  check(/^Aldwick$/i.test(await head()), `the chapter number can be left out of the heading (${await head()})`);
  await pick("Show heading"); await settle();
  check((await head()) === "" && await page.$eval("#ed-head", (e) => e.classList.contains("off")), "and the heading altogether; the editor strikes it through");
  await esc(); await shot("4-heading-left-out");
  await page.click("#ed-title", { button: "right" }); await sleep(300);
  check((await labels()).includes("Show heading") && !(await ticked("Show heading")), "the heading in the editor has the same menu");
  await pick("Show heading"); await pick("Show chapter number"); await esc(); await settle();
  check(/Aldwick/i.test(await head()) && !/^Aldwick$/i.test(await head()), `ticked again, both are back (${await head()})`);

  // ---- a page
  await right(`${ON}p[data-wb], ${ON}[data-wb] p`);
  const pl = await labels();
  check(["Page number on this page", "Header on this page", "Show heading", "Blank page before", "All settings"].every((l) => pl.some((x) => x.startsWith(l))), `right-clicking a page has the page's settings (${pl.join(", ")})`);
  await shot("5-page-menu"); await esc();
  const g = await spot("#wao-gear"); await page.mouse.click(g.x, g.y); await sleep(400);
  check((await labels()).length === pl.length, "the settings button above the page opens the same menu");
  const pv = await (await (await live()).frameElement()).boundingBox(); await page.mouse.click(pv.x + 60, pv.y + 560); await sleep(300);
  check((await page.$$(".smenu")).length === 0, "a click in the preview closes the menu");

  // ---- the page strip
  await openSec("The Road"); await settle();
  const i = Number(await page.$eval("#pg-input", (e) => e.value)) - 1;
  await right(`.wao-th[data-i="${i}"]`);
  const tl = await labels();
  check(tl.some((l) => l.endsWith("starts on")) && tl.some((l) => l.startsWith("Blank page after")), `right-clicking a page in the strip has a menu (${tl.join(", ")})`);
  await shot("6-strip-menu");
  const rows = () => page.$$eval("#nav .row[data-id]", (l) => l.length);
  const n0 = await rows();
  await pick("Blank page after"); await settle();
  check(await rows() === n0 + 1, "Blank page after adds one");
  await esc(); await shot("7-blank-page-added");
} finally {
  await browser.disconnect();
  proc.kill();
}
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
