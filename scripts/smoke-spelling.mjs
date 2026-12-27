// Smoke test for spelling and grammar hints: underlines, corrections, the book's own words, British
// and American lists, the list of words to check, and hints that are off until asked for.
// Runs on its own port. Give it a new, empty folder.
// Usage: xvfb-run -a node scripts/smoke-spelling.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.mkdirSync(outDir, { recursive: true });
const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [process.env.WAO_APP ?? ".", "--no-sandbox", "--remote-debugging-port=9349", `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9349", defaultViewport: null }).catch(() => undefined); }
if (!browser) throw new Error("could not connect to Electron");

try {
  let page;
  for (let i = 0; i < 20 && !page; i++) { page = (await browser.pages()).find((p) => p.url().endsWith("renderer/index.html")); if (!page) await sleep(300); }
  page.on("pageerror", (e) => check(false, `no script errors (${e.message})`));
  page.on("console", (m) => { if (/spelling|grammar/i.test(m.text())) console.log("console:", m.text()); });
  await page.setViewport({ width: 1600, height: 960, deviceScaleFactor: Number(process.env.WAO_SHOT_SCALE ?? 1) });
  const shot = async (name) => { await sleep(300); await page.screenshot({ path: `${outDir}/${name}.png` }); };
  const item = async (label, level = 0) => page.evaluateHandle((l, v) => [...document.querySelectorAll(`.smenu[data-level="${v}"] .smenu-item`)].find((e) => e.querySelector(".smenu-label").textContent.trim().startsWith(l)), label, level);
  const labels = () => page.$$eval('.smenu[data-level="0"] .smenu-item .smenu-label', (l) => l.map((e) => e.textContent.trim()));
  const esc = async () => { for (let i = 0; i < 2; i++) { await page.keyboard.press("Escape"); await sleep(80); } };
  const openSec = async (name) => { await page.click('#tabs [data-tab="contents-tab"]'); await sleep(200); await page.evaluate((n) => [...document.querySelectorAll("#nav .row[data-id] .name")].find((e) => e.textContent.trim().startsWith(n)).click(), name); await sleep(1500); };
  const bad = (sel = ".sp-bad") => page.$$eval(`#editor ${sel}`, (l) => l.map((e) => e.textContent));
  const rclick = async (sel, text) => { const b = await page.evaluate((s, t) => { const e = [...document.querySelectorAll(s)].find((x) => !t || x.textContent === t); e.scrollIntoView({ block: "center" }); const r = e.getClientRects()[0]; return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel, text); await sleep(250); await page.mouse.click(b.x, b.y, { button: "right" }); await sleep(900); };
  const para = async (n) => { await page.evaluate((i) => { const p = document.querySelectorAll("#editor .manuscript > p")[i]; p.scrollIntoView({ block: "center" }); const r = document.createRange(); r.selectNodeContents(p); r.collapse(false); const g = getSelection(); g.removeAllRanges(); g.addRange(r); document.querySelector("#editor .manuscript").focus(); }, n); await sleep(200); };
  await page.waitForFunction(() => document.body.classList.contains("has-book"), { timeout: 60000 });
  await sleep(2500);
  await openSec("Aldwick");

  check(await page.$eval("#editor .manuscript", (e) => e.getAttribute("spellcheck")) === "false", "the browser's own checker, which needs the internet, is off");
  const names = await bad();
  check(names.length > 0 && names.every((w) => /^[A-Z]/.test(w)) && !names.includes("harbour"), `British spelling: only names are marked at first (${[...new Set(names)].join(", ")})`);

  // ---- typing a mistake
  await para(1); await page.keyboard.type(" She recieved the the letter, and it was definately hers. Its a long way"); await sleep(100);
  check(!(await bad()).includes("way"), "the word being typed isn't marked");
  await page.keyboard.type(" "); await sleep(900);
  check((await bad()).includes("recieved") && (await bad()).includes("definately") && (await bad("[data-again]")).length === 1, `mistakes and a repeated word are marked (${(await bad()).join("|")})`);
  await rclick("#editor .sp-bad", "recieved");
  const fix = await labels();
  check(fix[0] === "received" && fix.includes("Add to this book\u2019s words") && fix.includes("Add to my dictionary") && fix.includes("Cut"), `a right-click offers corrections first (${fix.slice(0, 5).join(", ")})`);
  await shot("1-corrections");
  await (await item("received")).click(); await sleep(700);
  check(!(await bad()).includes("recieved") && await page.$eval("#editor .manuscript", (e) => e.textContent.includes("She received the")), "choosing one corrects the word");
  await rclick("#editor [data-again]"); await (await item("Remove the repeated word")).click(); await sleep(700);
  check(await page.$eval("#editor .manuscript", (e) => e.textContent.includes("received the letter")), "the repeated word goes");
  await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(600);
  check(await page.$eval("#editor .manuscript", (e) => e.textContent.includes("the the letter")), "and undo brings it back");
  const name = names[0];
  await rclick("#editor .sp-bad", name); await (await item("Add to this book")).click(); await sleep(900);
  check(!(await bad()).includes(name), `\u201C${name}\u201D is accepted after adding it to the book`);

  // ---- the Book tab
  await page.click('#tabs [data-tab="book-tab"]'); await sleep(1500);
  const list = () => page.$$eval("#sp-list .sp-word span", (l) => l.map((e) => e.textContent));
  await page.evaluate(() => document.getElementById("spelling-language").closest("details").scrollIntoView({ block: "start" }));
  const l1 = await list();
  check(l1.includes("definately") && !l1.includes(name) && l1.length >= 3, `the Book tab lists every word to check (${l1.join(", ")})`);
  await shot("2-book-tab");
  await page.select("#spelling-language", "en-US"); await sleep(1800);
  const us = await list();
  check(us.includes("harbour") && (await bad()).includes("harbour"), `American spelling marks harbour (${us.length} words)`);
  await page.select("#spelling-language", "en-GB"); await sleep(1200);
  await page.evaluate(() => [...document.querySelectorAll("#sp-list .sp-word")].find((e) => e.textContent.startsWith("definately")).click()); await sleep(900);
  check(await page.$eval("#find-input", (e) => e.value) === "definately" && !!(await page.$("#editor .find-current")), "a click on a listed word shows it in the text");
  await page.focus("#find-input"); await page.keyboard.press("Escape"); await sleep(300);
  await rclick("#editor .sp-bad", "definately"); await (await item("definitely")).click(); await sleep(1600);
  check(!(await list()).includes("definately"), "corrected, it leaves the list");
  await page.click("#sp-all"); await sleep(1500);
  check((await list()).length === 0 && (await page.$eval("#sp-count", (e) => e.textContent)) === "No words to check" && !!(await page.$("#sp-book")), "Accept all takes the names in at once");
  await page.evaluate(() => { document.querySelector("#sp-book summary").click(); document.querySelector("#sp-book .sp-chip button").click(); }); await sleep(1200);
  check((await list()).length === 1, "and a word can be taken out again");

  // ---- grammar hints
  check(!(await page.$("#editor .gr-hint")), "grammar hints are off at first");
  await page.evaluate(() => document.getElementById("grammar-hints").click());
  await page.waitForFunction(() => document.querySelector("#editor .gr-hint"), { timeout: 30000 });
  await sleep(1500);
  const hints = await bad(".gr-hint");
  check(hints.includes("Its") && hints.length <= 4, `turned on, they mark Its for It's and little else (${hints.join(", ")})`);
  await rclick("#editor .gr-hint", "Its"); const g = await labels();
  check(g.includes("It\u2019s") || g.includes("It's"), `with a suggestion (${g.slice(0, 4).join(", ")})`);
  await shot("3-grammar-hint");
  await (await item("Ignore this hint")).click(); await sleep(700);
  check(!(await bad(".gr-hint")).includes("Its"), "a hint can be dismissed for the book");
  await esc();
  await page.evaluate(() => document.getElementById("grammar-hints").click()); await sleep(600);
  check((await bad(".gr-hint")).length === 0 && !(await page.$("#sp-list .muted")), "and turned off again");
  await page.select("#spelling-language", "off"); await sleep(900);
  check((await bad()).length === 0 && !(await page.$("#sp-count")), "spelling can be turned off");
} finally {
  await browser.disconnect();
  proc.kill();
}
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
