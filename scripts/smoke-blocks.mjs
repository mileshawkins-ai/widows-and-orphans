// Smoke test for set-apart blocks and their styles: written notes, letters, text conversations,
// quotations and verse from the block menu, and the choices for lists, tables and blocks.
// Runs on its own port. Give it a new, empty folder each time.
// Usage: xvfb-run -a node scripts/smoke-blocks.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.mkdirSync(outDir, { recursive: true });
const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", "--remote-debugging-port=9345", `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9345", defaultViewport: null }).catch(() => undefined); }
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
  const insert = async (label) => { await page.click("#tb-insert"); await sleep(300); await (await item("Text block")).hover(); await sleep(400); await (await item(label, 1)).click(); await sleep(400); };
  const key = async (k) => { await page.keyboard.press(k); await sleep(60); };

  // ---- a conversation
  await page.evaluate(() => document.querySelector("#editor .manuscript > p:nth-of-type(2)").scrollIntoView({ block: "center" }));
  await page.click("#editor .manuscript > p:nth-of-type(2)"); await sleep(200);
  await page.click("#tb-insert"); await sleep(300); await (await item("Text block")).hover(); await sleep(400);
  const kinds = await page.$$eval('.smenu[data-level="1"] .smenu-item .smenu-label', (l) => l.map((e) => e.textContent.trim()));
  check(["Written note", "Letter", "Text conversation", "Block quotation", "Verse"].every((k) => kinds.includes(k)), `Insert has the new blocks (${kinds.join(", ")})`);
  await shot("1-insert-menu"); await esc();
  await insert("Text conversation");
  await page.keyboard.type("Tomas"); await key("Enter"); await page.keyboard.type("Where are you?"); await key("Enter"); await page.keyboard.type("On the road, nearly there"); await key("Enter"); await page.keyboard.type("The tide turns at six. Don't be late."); await key("Enter"); await page.keyboard.type("Late for what?"); await sleep(200);
  const msgs = () => page.$$eval("#editor .tb-look-chat .tb-body > p", (l) => l.map((e) => `${e.dataset.role === "attribution" ? "name" : e.dataset.align === "right" ? "sent" : "got"}:${e.textContent}`));
  check((await msgs()).map((m) => m.split(":")[0]).join() === "got,sent,got,sent,got", `Enter goes on to the other person's message (${(await msgs()).join(" | ")})`);
  await page.click("#editor .tb-look-chat .tb-body > p:first-child", { button: "right" }); await sleep(300);
  check((await labels()).slice(0, 3).join() === "Message received,Message sent,Name or time", `a message has its own choices (${(await labels()).slice(0, 4).join(", ")})`);
  await shot("2-message-menu");
  await (await item("Name or time")).click(); await sleep(300);
  for (let i = 2; i <= 5; i++) { await page.click(`#editor .tb-look-chat .tb-body > p:nth-child(${i})`); await key("Tab"); }
  check((await msgs()).map((m) => m.split(":")[0]).join() === "name,got,sent,got,sent", `Tab changes who sent it, and a line can be a name (${(await msgs()).join(" | ")})`);
  await settle();
  const seen = await (await live()).evaluate((on) => { const l = [...document.querySelectorAll(on + ".lb-look-chat .lb-msg")]; const b = l[0]?.parentElement.getBoundingClientRect(); return l.map((e) => { const r = e.getBoundingClientRect(); return `${e.classList.contains("lb-msg-name") ? "name" : Math.abs(r.right - b.right) < 2 ? "right" : Math.abs(r.left - b.left) < 2 ? "left" : "?"}${r.width < b.width * 0.8 ? "" : " wide"}`; }); }, ON);
  check(seen.join() === "name,left,right,left,right", `the page sets them as bubbles, left and right (${seen.join(", ")})`);
  await shot("3-conversation");

  // ---- a note, then a letter
  await insert("Written note"); await page.keyboard.type("Gone to the island. Don't wait up."); await settle();
  check(/Caveat/.test(await css(ON + ".lb-look-note", "fontFamily")) && await (await live()).evaluate(() => document.fonts.check("16px Caveat") && [...document.fonts].some((f) => /Caveat/.test(f.family) && f.status === "loaded")), "a written note prints in handwriting, with its typeface in the book");
  await insert("Letter"); await page.keyboard.type("Dear Mara,"); await key("Enter"); await page.keyboard.type("The house is yours now, and so is the ledger. Keep both dry."); await settle();
  check(await page.$$eval("#editor .tb-look-letter .tb-body > p", (l) => l.length) === 2 && !!(await css(ON + ".lb-look-letter", "marginLeft")), "a letter is a block of its own");
  await shot("4-note-and-letter");
  await page.click("#editor .tb-look-letter .tb-l-kind"); await sleep(300);
  check(await page.evaluate((e) => e.classList.contains("checked"), await item("Letter")), "its label opens the types, with Letter ticked");
  await shot("5-block-types");
  await (await item("Block quotation")).click(); await sleep(400);
  check(await page.$$eval("#editor .manuscript > blockquote p", (l) => l.at(-1)?.textContent.startsWith("The house")) && !(await page.$("#editor .tb-look-letter")), "a block can become a block quotation");
  await page.keyboard.down("Control"); await key("z"); await page.keyboard.up("Control"); await sleep(300);
  check(!!(await page.$("#editor .tb-look-letter")), "and undo brings the letter back");

  // ---- a list and a table, and the choices in the Styles tab
  await page.click("#editor .manuscript > p:nth-of-type(2)"); await key("End"); await key("Enter");
  await page.evaluate(() => document.getElementById("tb-bullets")?.click()); await sleep(200);
  await page.keyboard.type("A lantern"); await key("Enter"); await page.keyboard.type("Two days' bread"); await settle();
  await page.click('#tabs [data-tab="styles-tab"]'); await sleep(500);
  await page.evaluate(() => [...document.querySelectorAll(".so-item")].find((e) => e.textContent.startsWith("Lists")).click()); await sleep(900);
  await shot("6-style-choices");
  const heads = await page.$$eval("#sd-blocks h3", (l) => l.map((e) => e.textContent));
  check(heads.length === 9, `the Styles tab has a part for them (${heads.join(", ")})`);
  const choose = async (group, label) => { await page.evaluate((g, t) => { const hd = [...document.querySelectorAll("#sd-blocks h3")].find((e) => e.textContent === g); [...hd.nextElementSibling.querySelectorAll(".sd-tile")].find((e) => e.textContent.trim().endsWith(t)).click(); }, group, label); await sleep(500); };
  await choose("Text conversations", "Outlined bubbles"); await choose("Written notes", "Card"); await choose("Bulleted lists", "Dash"); await settle();
  const looks = { chat: await css(ON + ".lb-look-chat .lb-msg:not(.lb-msg-out):not(.lb-msg-name)", "borderTopStyle"), note: await css(ON + ".lb-look-note", "borderTopStyle"), list: await css(ON + "ul.lb-list", "listStyleType") };
  check(looks.chat === "solid" && looks.note === "solid" && looks.list.includes("\u2013"), `choices show in the book (${JSON.stringify(looks)})`);
  await page.evaluate(() => { const s = document.getElementById("sd-blocks"); document.getElementById("style-designer").scrollTop = s.offsetTop + s.offsetHeight - 850; }); await shot("7-more-choices");
  await page.click('#tabs [data-tab="contents-tab"]'); await sleep(500);
  check(await page.$eval("#editor .tb-look-note", (e) => getComputedStyle(e).borderTopStyle) === "solid", "and in the editor");
  await shot("8-in-the-editor");
} finally {
  await browser.disconnect();
  proc.kill();
}
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
