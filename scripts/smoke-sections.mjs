// Smoke test for the styles of book sections: part and volume openings, subtitles, paragraphs
// after a break, front and back matter, the folding groups of the Styles tab, ready-named pages
// in the Add menu, and where all parts begin. Runs on its own port. Give it a new, empty folder.
// Usage: xvfb-run -a node scripts/smoke-sections.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.mkdirSync(outDir, { recursive: true });
const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", "--remote-debugging-port=9346", `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9346", defaultViewport: null }).catch(() => undefined); }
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

  const ON = ".pagedjs_pages .pagedjs_page.wao-on ";
  const css = async (sel, prop) => (await live()).evaluate((s, p) => { const e = document.querySelector(s); return e ? getComputedStyle(e)[p] : null; }, sel, prop);
  const text = async (sel) => (await live()).evaluate((s) => document.querySelector(s)?.innerText.trim() ?? "", sel);
  const tab = async (id) => { await page.click(`#tabs [data-tab="${id}"]`); await sleep(400); };
  const jump = async (name) => { await page.evaluate((n) => [...document.querySelectorAll(".so-el")].find((e) => e.textContent.startsWith(n)).click(), name); await sleep(900); };
  /** One setting of the type that is open: a button of its row, or a value of its list. */
  const setting = async (label, value) => { await page.evaluate((l, v) => { const r = [...document.querySelectorAll("#style-designer .sd-set")].find((x) => x.querySelector(".set-name").textContent.startsWith(l)); const b = [...r.querySelectorAll(".seg button")].find((x) => (x.title || x.textContent) === v); if (b) return b.click(); const e = r.querySelector("select"); e.value = [...e.options].find((o) => o.textContent === v).value; e.dispatchEvent(new Event("change", { bubbles: true })); }, label, value); await sleep(400); };
  const choose = async (sec, label) => { await page.evaluate((s, t) => [...document.querySelectorAll(`#sd-${s} .sd-tile`)].find((e) => e.querySelector(".sd-tile-label").textContent.trim() === t).click(), sec, label); await sleep(400); };
  /** The part's title page: the second page of its two-page opening. */
  const openPart = async (n) => { await tab("contents-tab"); await openSec(n); await settle(); if (!(await css(ON + ".lb-part-head", "textAlign"))) { await page.click("#pg-next"); await sleep(700); } };

  // ---- the Styles tab in groups
  await tab("styles-tab");
  const groups = await page.$$eval("#styles-tab .acc-toggle", (l) => l.map((e) => e.textContent));
  check(groups.join() === "Content,Navigation,Blocks,Breaks and pictures", `the types are listed in groups (${groups.join(", ")})`);
  await page.click('#styles-tab [data-group="book"] .acc-toggle'); await sleep(300);
  check(!(await page.$('#styles-tab [data-el="body"]')), "a group folds");
  await shot("1-groups"); await page.click('#styles-tab [data-group="book"] .acc-toggle'); await sleep(300);

  // ---- parts
  await openPart("Part 1"); const before = await css(ON + ".lb-part-head .lb-title", "fontSize");
  await tab("styles-tab"); await jump("Parts and volumes"); await shot("2-part-styles");
  await choose("parts", "Flush left, ruled"); await setting("Number", "I, II, III"); await settle(); await openPart("Part 1");
  check(await css(ON + ".lb-part-head", "textAlign") === "left" && await css(ON + ".lb-part-head .lb-title", "borderTopStyle") === "solid" && /^Part I$/i.test(await text(ON + ".lb-part-head .lb-label")), `a part takes the design chosen (${before} to ${await css(ON + ".lb-part-head .lb-title", "fontSize")}, ${await text(ON + ".lb-part-head .lb-label")})`);
  await shot("3-part-opening");

  // ---- subtitle, after a break, front and back matter
  await openSec("Aldwick"); await page.click("#sb-custom"); await sleep(300); await page.click('[data-add="subtitle"]'); await sleep(300); await page.keyboard.type("In which the tide turns"); await page.keyboard.press("Tab"); await settle();
  await tab("styles-tab"); await jump("Chapter headings"); for (let i = 0; i < 12 && !(await page.$eval(".hc-name strong", (e) => e.textContent.startsWith("Spaced capitals"))); i++) { await page.click(".hc-next"); await sleep(200); } await settle();
  await choose("subtitles", "Small capitals"); await settle();
  await tab("contents-tab"); await openSec("Aldwick"); await settle();
  check(/small-caps/.test(await css(ON + ".lb-chapter-head .lb-subtitle", "fontVariant")), `the subtitle's style applies (${await css(ON + ".lb-chapter-head .lb-subtitle", "fontVariant")})`);
  await shot("4-subtitle");
  await tab("styles-tab"); await jump("Chapter headings"); await shot("5-after-a-break");
  await setting("After a scene break", "Drop cap"); await settle(); await page.click("#pg-next"); await sleep(700);
  check(/2/.test(await (await live()).evaluate((s) => { const e = document.querySelector(s); return e ? getComputedStyle(e, "::first-letter").initialLetter ?? getComputedStyle(e, "::first-letter").webkitInitialLetter : ""; }, ON + "p.lb-after-break")), "the first paragraph after a scene break can have a drop cap");
  await jump("Front and back matter"); await choose("matter", "Bold, left"); await settle(); await tab("contents-tab"); await openSec("Acknowledgements"); await settle();
  check(await css(ON + ".lb-chapter-head .lb-title", "textAlign") === "left" && await css(ON + ".lb-chapter-head .lb-title", "fontWeight") === "600", "back matter headings have a style of their own");
  await shot("6-back-matter");

  // ---- ready-named pages
  const names = () => page.$$eval("#nav .row[data-id] .name", (l) => l.map((e) => e.textContent.trim()));
  const add = async (menu, title) => { await page.click(".nav-add"); await sleep(350); await (await item(menu)).hover(); await sleep(400); if (title === "Prologue") await shot("7-add-pages"); await (await item(title, 1)).click(); await sleep(600); };
  await add("Prologue or epilogue", "Prologue"); await add("Prologue or epilogue", "Epilogue"); await add("Introductions", "Preface"); await add("More pages", "Afterword"); await settle();
  const l = await names(), at = (n) => l.indexOf(n);
  check(at("Prologue") >= 0 && l.findIndex((n) => n.startsWith("Part 1")) === at("Prologue") + 1 && at("Epilogue") > at("The Road") && at("Epilogue") < at("Acknowledgements") && at("Preface") < at("Prologue") && at("Afterword") > at("Epilogue"), `they go where they belong (${l.slice(2).join(", ")})`);
  await shot("8-pages-added");

  // ---- where parts begin, and lines kept together
  await tab("book-tab"); await page.select("#part-start", "either"); await settle();
  await openPart("Part 2");
  check(await page.evaluate(() => document.querySelectorAll("#nav .row[data-id]").length > 0) && await (await live()).evaluate(() => document.querySelectorAll(".pagedjs_pages .lb-part-verso").length) === 0, "all parts can open on a single page");
  await tab("book-tab"); await page.evaluate(() => document.getElementById("part-start").scrollIntoView({ block: "center" })); await shot("9-parts-begin-on");
  await page.select("#widows", "3"); await settle(); await tab("contents-tab"); await openSec("Aldwick"); await settle();
  check(await css(ON + "p[data-wb], " + ON + "[data-wb] p", "widows") === "3" || await css(ON + ".lb-body p", "widows") === "3", "three lines can be kept together at the turn of a page");
} finally {
  await browser.disconnect();
  proc.kill();
}
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
