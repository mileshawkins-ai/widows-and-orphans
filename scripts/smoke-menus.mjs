// Smoke test for the menu standard: every menu and drop-down list has the same columns (icon,
// name, value or hotkey, tick, arrow), and on or off is a tick, never a word. Runs on its own
// port, so it can run at the same time as the others. Give it a new, empty folder each time.
// Usage: xvfb-run -a node scripts/smoke-menus.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.mkdirSync(outDir, { recursive: true });
const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", "--remote-debugging-port=9342", `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9342", defaultViewport: null }).catch(() => undefined); }
if (!browser) throw new Error("could not connect to Electron");

try {
  let page;
  for (let i = 0; i < 20 && !page; i++) { page = (await browser.pages()).find((p) => p.url().endsWith("renderer/index.html")); if (!page) await sleep(300); }
  page.on("pageerror", (e) => check(false, `no script errors (${e.message})`));
  await page.setViewport({ width: 1600, height: 960, deviceScaleFactor: Number(process.env.WAO_SHOT_SCALE ?? 1) });
  const shot = async (name) => { await sleep(300); await page.screenshot({ path: `${outDir}/${name}.png` }); };
  await page.waitForFunction(() => document.body.classList.contains("has-book"), { timeout: 60000 });
  await page.waitForFunction(() => document.getElementById("preview-busy").hidden, { timeout: 90000 }); await sleep(500);
  await page.evaluate(() => [...document.querySelectorAll("#nav .row[data-id] .name")].find((e) => e.textContent.trim() === "Aldwick").click()); await sleep(900);

  /** The open menus' columns: each must stand in one line, with the tick after the name. */
  const standard = async (name) => {
    const r = await page.evaluate(() => [...document.querySelectorAll(".smenu")].map((m) => {
      const x = (s) => [...new Set([...m.querySelectorAll(s)].map((e) => Math.round(e.getBoundingClientRect().left)))];
      const c = { lead: x(".smenu-lead"), label: x(".smenu-label"), check: x(".smenu-check"), arrow: x(".smenu-arrow") };
      const ends = [...new Set([...m.querySelectorAll(".smenu-check, .smenu-arrow")].map((e) => Math.round(e.getBoundingClientRect().right)))].length;
      return { rows: m.querySelectorAll(".smenu-item").length, cols: [c.lead, c.label, c.check, c.arrow].map((l) => l.length), order: !c.check.length || c.check[0] > c.label[0], words: /\b(on\/off|On|Off)\b/.test(m.textContent), ends, over: m.scrollWidth > m.clientWidth + 1 };
    }));
    check(r.length > 0 && r.every((m) => m.rows > 0 && m.cols.every((n) => n <= 1) && m.order && !m.words && !m.over), `${name}: icons, names, ticks and arrows line up (${r.map((m) => `${m.rows} rows ${m.cols.join("/")}`).join("; ")})`);
  };
  const esc = async () => { for (let i = 0; i < 2; i++) { await page.keyboard.press("Escape"); await sleep(80); } };
  const hover = async (label, level) => { await (await page.evaluateHandle((l, v) => [...document.querySelectorAll(`.smenu[data-level="${v}"] .smenu-item`)].find((e) => e.querySelector(".smenu-label").textContent.trim().startsWith(l)), label, level)).hover(); await sleep(350); };

  await page.click("#tb-style"); await sleep(250); await hover("Subheading", 0); await standard("Style menu, Subheading"); await shot("1-style-menu");
  await hover("Alignment", 0); await standard("Style menu, Alignment"); await hover("Indent", 0); await standard("Style menu, Indent"); await esc();
  await page.click("#tb-text"); await sleep(250); await standard("Text menu"); await esc();
  await page.click("#tb-insert"); await sleep(250); await standard("Insert menu"); await esc();
  await page.click("#editor .manuscript > :nth-child(2)", { button: "right" }); await sleep(300); await standard("Right-click in the text"); await esc();
  await page.click("#editor .manuscript > :nth-child(2)"); await page.keyboard.down("Control"); await page.keyboard.press("t"); await page.keyboard.up("Control"); await sleep(300);
  await page.click("#editor .manuscript .tblock p", { button: "right" }); await sleep(300); await standard("Right-click in a text block");
  check(await page.evaluate(() => { const r = document.querySelector(".smenu-item"); return r.querySelector(".smenu-label").textContent === "Set as a block" && r.classList.contains("checked"); }), "the text block's row has a tick while it is on");
  await shot("2-text-block-menu"); await hover("Block type", 0); await standard("Block type"); await esc();
  await page.click("#nav .row.active", { button: "right" }).catch(() => page.evaluate(() => 0)); await sleep(300);
  if (!(await page.$(".smenu"))) { await (await page.evaluateHandle(() => [...document.querySelectorAll("#nav .row[data-id]")].find((e) => /Aldwick/.test(e.textContent)))).click({ button: "right" }); await sleep(300); }
  await standard("Right-click in Contents"); await shot("3-contents-menu"); await esc();
  await page.click("#export-menu"); await sleep(250); await standard("Export menu"); await shot("4-export-menu"); await esc();

  // Drop-down lists in the settings open the same menu.
  await page.evaluate(() => [...document.querySelectorAll('[data-tab="book"], #tab-book, .tabs button')].find((b) => /Book/.test(b.textContent)).click()); await sleep(500);
  const trimBtn = await page.$(".trim-pick"); if (trimBtn) { await trimBtn.click(); await sleep(250); await standard("Trim size"); await shot("5-trim-menu"); await esc(); }
  const langs = await page.evaluateHandle(() => [...document.querySelectorAll("select")].find((s) => s.offsetParent && s.options.length > 3));
  const before = await langs.evaluate((s) => s.value);
  await langs.click(); await sleep(250); await standard("Language list");
  check(await page.$$eval(".smenu-item.checked", (l) => l.length) === 1, "a drop-down list ticks the current choice"); await shot("6-language-list");
  await page.keyboard.press("ArrowDown"); await page.keyboard.press("ArrowDown"); await page.keyboard.press("Enter"); await sleep(400);
  const after = await page.evaluate(() => [...document.querySelectorAll("select")].find((s) => s.offsetParent && s.options.length > 3).value);
  check(after !== before && !(await page.$(".smenu")), `the arrow keys and Enter choose from it (${before} to ${after})`);
  await page.evaluate(() => [...document.querySelectorAll('[data-tab="contents"], #tab-contents, .tabs button')].find((b) => /Contents/.test(b.textContent)).click()); await sleep(400);
  await page.evaluate(() => [...document.querySelectorAll("#nav .row[data-id]")].find((e) => /Aldwick/.test(e.textContent)).querySelector(".gear").click()); await page.waitForSelector("#popover:not([hidden])"); await sleep(200);
  const start = await page.evaluateHandle(() => [...document.querySelectorAll("#popover select")].find((s) => [...s.options].some((o) => o.value === "left")));
  await start.click(); await sleep(250); await standard("Entry settings, start page"); await shot("7-entry-settings-list");
  await (await page.evaluateHandle(() => [...document.querySelectorAll(".smenu .smenu-item")].find((e) => /left/i.test(e.textContent)))).click(); await sleep(400);
  check(await page.evaluate(() => { const p = document.querySelector("#popover"); return !p.hidden && [...p.querySelectorAll("select")].some((s) => s.value === "left"); }), "choosing there keeps the settings open and sets the value");
} finally {
  await browser.disconnect();
  proc.kill();
}
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
