// Smoke test for linked styles: a callout, a list, a table and a chapter heading unlinked from the
// book's style, given a look of their own, and that look given to the whole book. Own port.
// Give it a new, empty folder.
// Usage: xvfb-run -a node scripts/smoke-linked.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.mkdirSync(outDir, { recursive: true });
const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", "--remote-debugging-port=9348", `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9348", defaultViewport: null }).catch(() => undefined); }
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

  const LK = "Linked to the book's style";
  const rclick = async (sel) => { const b = await page.evaluate((s) => { const e = document.querySelector(s); e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return { x: r.left + Math.min(30, r.width / 2), y: r.top + Math.min(12, r.height / 2) }; }, sel); await sleep(250); await page.mouse.click(b.x, b.y, { button: "right" }); await sleep(400); };
  const custom = async (name = "Block style") => { await (await item(name, 0)).hover(); await sleep(400); };
  const close = async () => { await page.keyboard.press("Escape"); await sleep(150); await page.keyboard.press("Escape"); await sleep(200); };
  const ticked = async (label) => page.evaluate((l) => { const e = [...document.querySelectorAll(".smenu [role^=menuitem], .smenu .sm-item, .smenu button")].find((x) => x.textContent.includes(l)); return e ? e.getAttribute("aria-checked") === "true" || !!e.querySelector(".tick, .sm-tick, .on") || e.classList.contains("checked") : null; }, label);
  const inBook = (sel, prop) => live().then((f) => f.evaluate((s, p) => { const e = document.querySelector(".pagedjs_pages " + s); return e ? getComputedStyle(e)[p] : null; }, sel, prop));
  const setDoc = async (n, kind) => { await page.evaluate((i) => { const p = document.querySelectorAll(".manuscript > p")[i]; const r = document.createRange(); r.selectNodeContents(p); r.collapse(false); const g = getSelection(); g.removeAllRanges(); g.addRange(r); document.querySelector(".manuscript").focus(); }, n); await sleep(250); if (kind) { await page.click("#tb-insert"); await sleep(350); await (await item("Block", 0)).hover(); await sleep(400); await (await item(kind, 1)).click(); await sleep(350); } };

  // ---- two callouts, one unlinked
  await openSec("Aldwick");
  await setDoc(1, "Callout"); await page.keyboard.type("Never cross after the second bell."); await sleep(200);
  await setDoc(4, "Callout"); await page.keyboard.type("The tide turns at six."); await settle();
  await rclick(".tb-callout p"); await custom();
  check(await ticked(LK) === true, "a callout is linked to the book's style");
  await (await item("Kind", 1)).hover(); await sleep(400); await shot("1-customisations-callout"); await (await item("Hollow box", 2)).click(); await sleep(400);
  check(await ticked(LK) === false, "choosing a look unlinks it"); await shot("2-unlinked"); await close(); await settle();
  const two = await page.$$eval(".manuscript .tb-callout", (l) => l.map((e) => [getComputedStyle(e).borderTopStyle, getComputedStyle(e).backgroundColor].join(" ")));
  check(two.length === 2 && two[0].startsWith("solid rgba(0, 0, 0, 0)") && two[1].startsWith("none rgb(236"), `only this one changes in the editor (${two.join(" | ")})`);
  check(await inBook("[class*=lb-own-callout-box]", "borderTopStyle") === "solid" && await inBook("[class*=lb-own-callout-box]", "backgroundColor") === "rgba(0, 0, 0, 0)" && await inBook(".lb-callout", "backgroundColor") === "rgb(236, 236, 236)", "and in the book");

  // ---- the book's style changes; the unlinked one keeps its look
  await rclick(".tb-callout p"); await custom(); await (await item("Apply custom style to all callouts", 0)).click(); await sleep(500); await close(); await settle();
  check(await inBook(".lb-callout", "borderTopStyle") === "solid" && (await live().then((f) => f.evaluate(() => document.querySelectorAll('.pagedjs_pages [class*="lb-own-"]').length))) === 0 && (await page.$$eval(".manuscript .tb-callout", (l) => l.every((e) => !e.dataset.own && getComputedStyle(e).borderTopStyle === "solid"))), "its look can be given to them all, and it is linked again");

  // ---- a list and a table
  await setDoc(8); await page.keyboard.press("Enter"); await page.click("#tb-bullets"); await sleep(200); await page.keyboard.type("A lantern"); await page.keyboard.press("Enter"); await page.keyboard.type("The ledger"); await sleep(200);
  await rclick(".manuscript ul p"); await custom(); await (await item("Bullets", 1)).hover(); await sleep(400); await (await item("Dash", 2)).click(); await sleep(300); await close(); await settle();
  check(/2013|–/.test(await page.$eval(".manuscript ul", (e) => getComputedStyle(e).listStyleType)) && /–/.test(await inBook("ul", "listStyleType") ?? ""), `a list can have bullets of its own (${await inBook("ul", "listStyleType")})`);

  // ---- a chapter heading
  const base = await inBook(".lb-chapter-head .lb-title", "textAlign");
  await rclick("#ed-title"); await custom("Customisations"); check(await ticked(LK) === true, "a chapter heading is linked too");
  await (await item("Alignment", 1)).hover(); await sleep(400); await shot("3-customisations-heading"); await (await item("Left", 2)).click(); await sleep(400); await close(); await settle();
  const heads = async () => (await live()).evaluate(() => [...document.querySelectorAll(".pagedjs_pages .lb-chapter-head .lb-title")].map((e) => getComputedStyle(e).textAlign));
  let hs = await heads();
  check(hs.filter((x) => x === "left").length === 1 && hs.filter((x) => x === base).length === hs.length - 1 && await page.$eval("#ed-head", (e) => e.classList.contains("unlinked")), `only this chapter's heading changes (${hs.join(", ")})`);
  await page.click("#pg-prev"); await sleep(700); await shot("4-own-heading");
  await rclick("#ed-title"); await custom("Customisations"); await shot("5-heading-menu"); await (await item("Apply custom style to all chapter headings", 1)).click(); await sleep(500); await close(); await settle();
  hs = await heads(); check(hs.length >= 4 && hs.every((x) => x === "left") && !(await page.$eval("#ed-head", (e) => e.classList.contains("unlinked"))), `and can be given to every chapter (${hs.join(", ")})`);
  await shot("6-all-headings");
} finally {
  await browser.disconnect();
  proc.kill();
}
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
