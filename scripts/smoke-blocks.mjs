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
  const insert = async (label) => { await page.click("#tb-insert"); await sleep(300); await (await item("Block")).hover(); await sleep(400); await (await item(label, 1)).click(); await sleep(400); };
  const key = async (k) => { await page.keyboard.press(k); await sleep(60); };

  // ---- a conversation
  await page.evaluate(() => document.querySelector("#editor .manuscript > p:nth-of-type(2)").scrollIntoView({ block: "center" }));
  await page.click("#editor .manuscript > p:nth-of-type(2)"); await sleep(200);
  await page.click("#tb-insert"); await sleep(300); await (await item("Block")).hover(); await sleep(400);
  const kinds = await page.$$eval('.smenu[data-level="1"] .smenu-item .smenu-label', (l) => l.map((e) => e.textContent.trim()));
  check(kinds.join() === "Text block,Callout,Inset,Alignment block,Written note,Text conversation,Block quotation,Verse", `Insert has the block types (${kinds.join(", ")})`);
  check(await page.$$eval('.smenu[data-level="1"] .smenu-item', (l) => l.slice(0, 6).every((e) => !e.querySelector(".smenu-note")?.textContent && e.title.length > 15)), "with nothing in grey, and an explanation when the pointer rests on one");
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
  // Its [*] menu has a note's looks and lettering: here it becomes a letter, on a typewriter.
  await page.click("#editor .tb-look-note .tb-l-kind"); await sleep(300);
  check(await page.evaluate((e) => e.classList.contains("checked"), await item("Written note")), "its label opens the types, with Written note ticked");
  await (await item("Written note")).hover(); await sleep(400);
  const looksIn = await page.$$eval('.smenu[data-level="1"] .smenu-item .smenu-label', (l) => l.map((e) => e.textContent.trim()));
  check(looksIn.length === 9 && looksIn.includes("Letter or email") && looksIn.includes("Typewriter"), `a written note offers three looks and six letterings (${looksIn.join(", ")})`);
  await shot("4-note-looks");
  await (await item("Letter or email", 1)).click(); await sleep(300); await (await item("Typewriter", 1)).click(); await sleep(300); await esc(); await esc();
  await page.click("#editor .tb-look-note p"); await key("End"); await key("Enter"); await page.keyboard.type("The house is yours now, and so is the ledger."); await settle();
  const own = "[class*=lb-own-note-letter-type]";
  check(/Courier Prime/.test(await css(ON + own, "fontFamily")) && await (await live()).evaluate(() => [...document.fonts].some((f) => /Courier Prime/.test(f.family) && f.status === "loaded")), "as a typed letter it prints in the typewriter face, with the typeface in the book");
  check(/Courier Prime/.test(await page.$eval("#editor .tb-look-note", (e) => getComputedStyle(e).fontFamily)), "and shows so in the editor");
  await shot("5-typed-letter");
  // Alignment is a type with a choice of its own.
  await page.click("#editor .tb-look-note .tb-l-kind"); await sleep(300); await (await item("Alignment block")).hover(); await sleep(400);
  check((await page.$$eval('.smenu[data-level="1"] .smenu-item .smenu-label', (l) => l.map((e) => e.textContent.trim()))).join() === "Left,Centred,Right,Justified", "an alignment block is left, centred, right or justified");
  await shot("5b-alignment");
  await (await item("Right", 1)).click(); await sleep(300); await esc();
  check(await page.$('#editor .tblock[data-align="right"]') && !(await page.$("#editor .tb-look-note")), "choosing Right makes it a right-aligned block, no longer a note");
  await page.click('#editor .tblock[data-align="right"] .tb-l-kind'); await sleep(300);
  check(await page.evaluate((e) => e.classList.contains("checked"), await item("Alignment block")), "with Alignment block ticked");
  await (await item("Block quotation")).click(); await sleep(400);
  check(await page.$$eval("#editor .manuscript > blockquote p", (l) => l.at(-1)?.textContent.startsWith("The house")), "a block can become a block quotation");
  await insert("Written note"); await page.keyboard.type("Gone to the island."); await settle();

  // ---- callouts: a solid box, a hollow box, and one with a title
  await insert("Callout"); await page.keyboard.type("Never cross after the second bell."); await settle();
  const boxed = async (sel) => (await live()).evaluate((s) => { const c = getComputedStyle(document.querySelector(s)); return `${c.borderTopStyle} ${c.backgroundColor}`; }, ON + sel);
  check(await boxed(".lb-callout") === "none rgb(236, 236, 236)", `a callout is a solid grey box without a border (${await boxed(".lb-callout")})`);
  await page.click("#editor .tb-callout .tb-l-kind"); await sleep(300); await (await item("Callout")).hover(); await sleep(400);
  const kindsOf = await page.$$eval('.smenu[data-level="1"] .smenu-item .smenu-label', (l) => l.map((e) => e.textContent.trim()));
  check(kindsOf.slice(0, 3).join() === "Solid box,Hollow box,Title callout", `its submenu has the kinds of callout (${kindsOf.join(", ")})`);
  await shot("5c-callout-kinds");
  await (await item("Hollow box", 1)).click(); await settle();
  check(await boxed("[class*=lb-own-callout-box-]") === "solid rgba(0, 0, 0, 0)", `a hollow box has a border and no background (${await boxed("[class*=lb-own-callout-box-]")})`);
  await (await item("Title callout", 1)).click(); await sleep(400);
  const rows = () => page.$$eval("#editor .tb-callout .tb-body > p", (l) => l.map((e) => `${e.dataset.role ?? "text"}:${e.textContent}`).join(" | "));
  check(await rows() === "callout-title: | text:Never cross after the second bell.", `a title callout gets a row for its title, and keeps the text (${await rows()})`);
  await page.keyboard.type("Before you set out"); await key("Enter"); await page.keyboard.type("Remember: "); await settle();
  check(await rows() === "callout-title:Before you set out | text:Remember: Never cross after the second bell.", `the caret waits in the title, and Enter goes down to the text (${await rows()})`);
  const two = await (await live()).evaluate((s) => { const e = document.querySelector(s), [a, b] = e.children, c = getComputedStyle(a); return { title: a.textContent, bg: c.backgroundColor, line: c.borderBottomStyle, below: b.getBoundingClientRect().top >= a.getBoundingClientRect().bottom - 1, wide: a.getBoundingClientRect().width / e.getBoundingClientRect().width > 0.98 }; }, ON + "[class*=lb-own-callout-title-]");
  check(two.title === "Before you set out" && two.line === "solid" && two.below && two.wide, `the page has two rows, the title above (${JSON.stringify(two)})`);
  // Its own settings, in the [*] beside it.
  await page.click("#editor .tb-callout .tb-star"); await sleep(300);
  check((await labels()).slice(0, 6).join() === "Linked to the book's style,Kind,Corners,Border,Padding,Background", `a callout's settings come first in its menu (${(await labels()).slice(0, 6).join(", ")})`);
  const setTo = async (group, value) => { await (await item(group)).hover(); await sleep(400); await (await item(value, 1)).click(); await sleep(250); };
  await setTo("Corners", "Rounded"); await setTo("Border", "Medium"); await setTo("Padding", "Large");
  await (await item("Background")).hover(); await sleep(400); await shot("5d-title-callout"); await esc(); await settle();
  await page.evaluate(() => document.querySelector("#editor .tb-callout").scrollIntoView({ block: "center" })); await shot("5e-callout-settings");
  const style = async () => (await live()).evaluate((s) => { const c = getComputedStyle(document.querySelector(s)); return { radius: parseFloat(c.borderTopLeftRadius) > 5, border: +(parseFloat(c.borderTopWidth)).toFixed(1), bg: c.backgroundColor }; }, ON + "[class*=lb-own-callout-]");
  { const s = await style(); check(s.radius && s.border >= 1, `corners and border show on the page (${JSON.stringify(s)})`); }
  await page.click("#editor .tb-callout .tb-l-kind"); await sleep(300); await (await item("Callout")).hover(); await sleep(400); await (await item("Hollow box", 1)).click(); await sleep(300); await esc();
  await page.click("#editor .tb-callout .tb-star"); await sleep(300); await setTo("Border", "None"); await esc(); await settle();
  { const s = await style(); check(s.border === 0 && s.bg === "rgb(236, 236, 236)", `taking the border from a hollow box gives it a background, so it never vanishes (${JSON.stringify(s)})`); }
  check(await rows() === "text:Before you set out | text:Remember: Never cross after the second bell.", `back to a solid box, the title becomes ordinary text (${await rows()})`);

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
  await choose("Text conversations", "Outlined bubbles"); await choose("Written notes", "Card with a border"); await choose("Bulleted lists", "Dash"); await settle();
  const looks = { chat: await css(ON + ".lb-look-chat .lb-msg:not(.lb-msg-out):not(.lb-msg-name)", "borderTopStyle"), note: await css(".pagedjs_pages .lb-look-note", "borderTopStyle"), list: await css(ON + "ul.lb-list", "listStyleType") };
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
