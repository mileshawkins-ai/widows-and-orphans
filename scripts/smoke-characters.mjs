// Smoke test for characters: the picker, spaces and hyphens that can't be seen, formatting marks,
// redaction, and typefaces for Greek, Cyrillic, symbols and emoji in the page and in the ebook.
// Runs on its own port. Give it a new, empty folder.
// Usage: xvfb-run -a node scripts/smoke-characters.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.mkdirSync(outDir, { recursive: true });
const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", "--remote-debugging-port=9347", `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9347", defaultViewport: null }).catch(() => undefined); }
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
  const tab = async (id) => { await page.click(`#tabs [data-tab="${id}"]`); await sleep(400); };

  const text = () => page.evaluate(() => document.querySelector(".manuscript p").textContent);
  const caret = async (n) => { await page.evaluate((k) => { const p = document.querySelector(".manuscript p"), w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT); let left = k, t; while ((t = w.nextNode())) { if (t.length >= left) { const r = document.createRange(); r.setStart(t, left); r.collapse(true); const g = getSelection(); g.removeAllRanges(); g.addRange(r); break; } left -= t.length; } document.querySelector(".manuscript").focus(); }, n); await sleep(200); };
  const chord = async (mods, k) => { for (const m of mods) await page.keyboard.down(m); await page.keyboard.press(k); for (const m of mods.reverse()) await page.keyboard.up(m); await sleep(250); };
  await openSec("Aldwick");

  // ---- the picker
  await caret(3);
  await page.click("#tb-insert"); await sleep(350); await shot("1-insert-menu"); await (await item("Special character", 0)).click(); await sleep(500);
  check(await page.$eval(".char-panel", (e) => e.querySelectorAll(".ch").length) > 450, `Insert has a picker of ${await page.$$eval(".char-panel .ch", (l) => l.length)} characters`);
  await page.evaluate(() => Promise.all([...document.querySelectorAll(".char-panel .ch")].map((b) => document.fonts.load(`16px ${getComputedStyle(b).fontFamily}`, b.textContent))));
  await shot("2-picker");
  const odd = await page.$$eval(".char-panel .ch", (l) => { return l.filter((b) => !document.fonts.check(`16px ${getComputedStyle(b).fontFamily.split(",").slice(0, 6).join(",")}`, b.textContent)).map((b) => b.textContent).join(""); });
  check(odd === "", `their typefaces are loaded (missing: ${odd || "none"})`);
  await page.type(".char-panel input", "heart"); await sleep(300);
  const found = await page.$$eval(".char-panel .ch", (l) => l.map((e) => e.textContent).join(""));
  check(/❦/.test(found) && /♥/.test(found) && /💔/.test(found) && !/€/.test(found), `searching finds them by name (${found})`);
  await shot("3-search");
  await page.evaluate(() => [...document.querySelectorAll(".char-panel .ch")].find((e) => e.textContent === "❦").click()); await sleep(300);
  check((await text()).startsWith("The❦ train") && await page.$(".char-panel"), "a click puts one in the text, and the window stays");
  await page.evaluate(() => { const i = document.querySelector(".char-panel input"); i.value = "omega"; i.dispatchEvent(new Event("input")); }); await sleep(200);
  await page.evaluate(() => { const b = [...document.querySelectorAll(".char-panel .ch")]; b.find((e) => e.textContent === "Ω").click(); });
  await page.evaluate(() => { const i = document.querySelector(".char-panel input"); i.value = ""; i.dispatchEvent(new Event("input")); const b = [...document.querySelectorAll(".char-panel .ch")]; b.find((e) => e.textContent === "Я").click(); b.find((e) => e.textContent === "🔥").click(); }); await sleep(300);
  check((await text()).startsWith("The❦ΩЯ🔥 train"), `more follow at the caret (${(await text()).slice(0, 12)})`);
  check(await page.$eval('.char-panel [data-group="Recent"]', (e) => e.querySelectorAll(".ch").length) === 4, "and are kept under Recent");
  await page.focus(".char-panel input"); await page.keyboard.press("Escape"); await sleep(200);
  check(!(await page.$(".char-panel")), "Escape closes it");

  // ---- hidden spaces and hyphens, and the marks that show them
  const at = (await text()).indexOf("train") + 5;
  await caret(at); await chord(["Control", "Shift"], "Space");
  check((await text())[at] === "\u00A0", "Ctrl+Shift+Space puts in a non-breaking space");
  await chord(["Control", "Shift"], "Minus"); check((await text())[at + 1] === "\u2011", "Ctrl+Shift+- a non-breaking hyphen");
  await page.click("#tb-insert"); await sleep(350); await (await item("Space or hyphen", 0)).hover(); await sleep(400); await shot("4-spaces-menu"); await (await item("Soft hyphen", 1)).click(); await sleep(300);
  check((await text())[at + 2] === "\u00AD", "the menu has the rest");
  await chord(["Control", "Shift"], "Digit8"); await sleep(500);
  const seen = await page.evaluate(() => ["fm-sp", "fm-nbsp", "fm-nbh", "fm-shy"].map((c) => document.querySelectorAll(`.manuscript .${c}`).length));
  check(seen.every((n) => n > 0) && await page.evaluate(() => getComputedStyle(document.querySelector(".manuscript p"), "::after").content.includes("¶")), `formatting marks show them all (${seen.join(", ")})`);

  // ---- redaction
  await page.evaluate(() => { const p = document.querySelectorAll(".manuscript > p")[1]; const t = p.firstChild; const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT); let first = null, last = null, n = 0, a = 0, b = 0, x; while ((x = w.nextNode())) { if (first === null) { first = x; a = 0; } if (n + x.length >= 30) { last = x; b = 30 - n; break; } n += x.length; } const r = document.createRange(); r.setStart(first, a); r.setEnd(last, b); const g = getSelection(); g.removeAllRanges(); g.addRange(r); document.querySelector(".manuscript").focus(); }); await sleep(300);
  const secret = await page.evaluate(() => getSelection().toString());
  await page.click("#tb-text"); await sleep(350); await (await item("Redacted", 0)).click(); await sleep(300); await page.keyboard.press("Escape"); await sleep(200);
  check(await page.evaluate(() => [...document.querySelectorAll(".manuscript .redact")].map((e) => e.textContent).join("")) === secret, `text can be redacted (${secret})`);
  await settle(); await shot("5-marks-and-redaction");
  const pg = await (await live()).evaluate((sel) => { const p = document.querySelector(sel + '.lb-body [data-wb$=":0"]'), r = document.querySelector(sel + ".lb-redact"); return { first: p.textContent.replace(/\u00AD/g, ""), redacted: [...document.querySelectorAll(sel + ".lb-redact")].map((e) => e.textContent).join(""), all: document.querySelector(".pagedjs_pages").textContent, bg: r && getComputedStyle(r).backgroundColor, fam: getComputedStyle(p).fontFamily }; }, ON);
  check(/❦ΩЯ🔥/.test(pg.first) && /EB Garamond ext/.test(pg.fam) && /Book Emoji/.test(pg.fam), `the page has them, with their typefaces (${pg.first.slice(0, 20)}, ${pg.fam.slice(0, 60)})`);
  check(/^[x ]+$/.test(pg.redacted.replace(/\s/g, " ")) && !pg.all.includes(secret.trim()), "the page has a black bar, not the words");
  await chord(["Control", "Shift"], "Digit8"); await sleep(300);
  check(await page.evaluate(() => document.querySelectorAll(".manuscript .fm").length) === 0, "and the marks can be put away");
  await shot("6-page");
} finally {
  await browser.disconnect();
  proc.kill();
}
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
