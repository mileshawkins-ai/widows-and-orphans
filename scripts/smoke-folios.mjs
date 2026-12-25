// Smoke test for hiding page numbers in the print preview. Runs on its own port, so it can run at
// the same time as the other smoke tests.
// Usage: xvfb-run -a node scripts/smoke-folios.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import puppeteer from "puppeteer-core";
import JSZip from "jszip";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.rmSync(path.join(outDir, "profile"), { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", "--remote-debugging-port=9337", `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9337", defaultViewport: null }).catch(() => undefined); }
if (!browser) throw new Error("could not connect to Electron");

try {
  let page;
  for (let i = 0; i < 20 && !page; i++) { page = (await browser.pages()).find((p) => p.url().endsWith("renderer/index.html")); if (!page) await sleep(300); }
  page.on("pageerror", (e) => check(false, `no script errors (${e.message})`));
  await page.setViewport({ width: 1600, height: 960, deviceScaleFactor: Number(process.env.WAO_SHOT_SCALE ?? 1) });
  const shot = async (name) => { await sleep(400); await page.screenshot({ path: `${outDir}/${name}.png` }); };
  const settle = async () => { await sleep(900); await page.waitForFunction(() => document.getElementById("preview-busy").hidden, { timeout: 90000 }); await sleep(400); };
  const live = async () => { for (const f of page.frames()) if (await f.evaluate(() => !!document.querySelector(".wao-on") && innerWidth > 100 && getComputedStyle(frameElement).visibility !== "hidden").catch(() => false)) return f; };
  const go = async (n) => { await page.click("#pg-input", { clickCount: 3 }); await page.keyboard.type(String(n)); await page.keyboard.press("Enter"); await sleep(500); };
  /** The page on show: its number tool, and where it is on the screen. */
  const tool = async () => (await live()).evaluate(() => {
    const p = document.querySelector(".pagedjs_page.wao-on"), f = p.querySelector(".wao-fol:not(.wao-head)");
    if (!f) return null;
    const o = frameElement.getBoundingClientRect(), r = f.querySelector(".wao-fol-no").getBoundingClientRect(), b = f.querySelector("button").getBoundingClientRect(), k = o.width / innerWidth, pr = p.getBoundingClientRect();
    return { no: f.textContent.trim(), tip: f.querySelector("button").title.split(":")[0], strokes: f.querySelectorAll("button svg path").length, hidden: f.classList.contains("wao-fol-hid"), x: o.x + (r.x + r.width / 2) * k, y: o.y + (r.y + r.height / 2) * k, bx: o.x + (b.x + b.width / 2) * k, by: o.y + (b.y + b.height / 2) * k,
      brackets: getComputedStyle(f.querySelector(".wao-fol-no"), "::before").opacity, colour: getComputedStyle(f.querySelector(".wao-fol-no"), "::before").borderLeftColor, inside: b.left >= pr.left && b.right <= pr.right, ink: getComputedStyle(f.querySelector(".wao-fol-no")).color, shown: p.style.getPropertyValue("--lb-folio-shown") };
  });
  /** Screenshots drop the pointer inside the preview; keyboard focus shows the same controls. */
  const focused = async (name) => { const f = await live(); await f.evaluate(() => document.querySelector(".pagedjs_page.wao-on .wao-fol:not(.wao-head) button").focus({ focusVisible: true })); await page.keyboard.press("Shift"); await shot(name); await f.evaluate(() => document.activeElement.blur()); };
  const press = async () => { let t = await tool(); await page.mouse.move(t.x, t.y); await sleep(200); t = await tool(); await page.mouse.move(t.bx, t.by, { steps: 6 }); await sleep(100); await page.mouse.click(t.bx, t.by); await sleep(200); };

  await page.waitForFunction(() => document.body.classList.contains("has-book"), { timeout: 60000 });
  await settle();
  const first = Number(await page.$eval("#scrub .scrub-tick.chapter", (e) => e.title.match(/page (\d+)/)[1]));
  await go(first); await page.mouse.move(5, 5); await sleep(200);
  let t = await tool();
  check(t && t.no.startsWith("3") && !t.hidden && t.brackets === "0", `a page number shows no controls until pointed at (${JSON.stringify(t)})`);
  await page.mouse.move(t.x, t.y); await sleep(250);
  t = await tool();
  check(t.brackets === "1" && t.colour === "rgb(76, 155, 255)" && t.no === "3" && t.tip === "Hide" && t.strokes === 1, "pointing at it draws blue brackets and an eye icon to hide it");
  await focused("1-page-number-hover");
  await press();
  check((await tool()).hidden, "Hide takes the number off at once");
  await settle(); await page.mouse.move(5, 5); await sleep(200);
  t = await tool();
  check(t.hidden && t.shown === '""' && t.ink === "rgba(0, 0, 0, 0)", "it stays off once the page is laid out again");
  await shot("2-page-number-hidden");
  await page.mouse.move(t.x, t.y); await sleep(250);
  t = await tool();
  check(t.no === "3" && t.tip === "Unhide" && t.strokes === 2 && t.brackets === "1", "pointing at the empty spot shows a crossed-out eye to bring it back");
  await focused("3-page-number-unhide");
  await go(first + 1);
  check((await tool()).no.startsWith("4") && !(await tool()).hidden, "the next page is still 4");
  // Text added before the chapter does not move the choice: it belongs to the chapter's first page.
  await page.evaluate(() => { const r = [...document.querySelectorAll("#nav .row[data-id]")].find((x) => /Aldwick/.test(x.textContent)); r.click(); }); await sleep(600); await settle();
  t = await tool();
  const ald = t.no;
  await press(); await settle();
  await page.evaluate(() => [...document.querySelectorAll("#nav .row[data-id]")].find((x) => /Lighthouse/.test(x.textContent)).click()); await sleep(500);
  await page.focus("#editor .manuscript");
  const long = "The tide went out and the tide came in, and the ledger lay where it was. ".repeat(60);
  await page.evaluate((x) => { const p = document.querySelectorAll("#editor .manuscript > p")[2]; const g = document.createRange(); g.setStart(p.firstChild, 3); g.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(g); document.execCommand("insertText", false, x); }, long);
  await settle();
  await page.evaluate(() => [...document.querySelectorAll("#nav .row[data-id]")].find((x) => /Aldwick/.test(x.textContent)).click()); await sleep(600);
  t = await tool();
  check(t.hidden && t.no !== ald, `when the chapter moves, its first page keeps its number hidden (${ald} -> ${t.no})`);
  // The PDF.
  await page.click("#export-all"); 
  const pdf = path.join(outDir, "The Salt Road.pdf");
  for (let i = 0; i < 120 && !(fs.existsSync(pdf) && fs.statSync(pdf).size > 1000); i++) await sleep(500);
  await sleep(1500);
  const pages = execFileSync("pdftotext", ["-layout", pdf, "-"], { encoding: "utf8" }).split("\f").map((x) => x.trim().split("\n").pop().trim());
  const n = Number(t.no.replace(/\D/g, ""));
  check(!pages.includes("3") && pages.includes("4") && !pages.includes(String(n)) && pages.includes(String(n + 1)), `the PDF leaves out 3 and ${n} and prints the rest (${pages.filter((x) => /^\d+$/.test(x))})`);
  await press(); await settle();
  check(!(await tool()).hidden, "Unhide brings the number back");
  // A spread, and a style with its numbers at the outer top corner.
  await page.click('#view [data-view="spread"]'); await sleep(500);
  check(await (await live()).evaluate(() => [...document.querySelectorAll(".pagedjs_pages .pagedjs_page.wao-on")].filter((p) => !p.closest("#wao-strip")).every((p) => p.querySelector(".wao-fol:not(.wao-head)") || !p.dataset.nth)), "both pages of a spread have it");
  await page.click('#view [data-view="single"]'); await sleep(300);
  await page.click('#tabs [data-tab="styles-tab"]'); await sleep(500);
  await page.evaluate(() => { const c = [...document.querySelectorAll("#style-designer .tpl-card, #styles-tab .tpl-card, .tpl-card")].find((x) => /Meridian/.test(x.textContent)); c?.click(); }); await settle();
  await go(first + 1);
  for (const [k, name] of [[1, "4-top-corner-left"], [2, "5-top-corner-right"]]) {
    await go(first + k); t = await tool();
    if (!t) { console.log("no number on page", first + k); continue; }
    await page.mouse.move(t.x, t.y); await sleep(250); t = await tool();
    check(t.inside, `at the top corner the button stays on the page (${t.no})`);
    await focused(name);
  }

  // Balancing facing pages is on, and can be turned off in the print settings.
  await page.evaluate(() => document.querySelector('#tabs [data-tab="book-tab"]').click()); await sleep(300);
  const pagesNow = () => page.$eval("#pg-input", (e) => e.parentElement.textContent.trim());
  const count = await pagesNow();
  check(await page.$eval("#balance-pages", (e) => e.checked), "balancing facing pages is on to begin with");
  await page.evaluate(() => document.querySelector("#balance-pages").scrollIntoView({ block: "center" })); await shot("9-balance-setting");
  await page.evaluate(() => document.querySelector("#balance-pages").click()); await settle();
  check(await live() && await pagesNow() === count && !(await page.$eval("#balance-pages", (e) => e.checked)), `the book is laid out afresh without it (${count})`);
} finally {
  await browser.disconnect();
  proc.kill();
}
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
