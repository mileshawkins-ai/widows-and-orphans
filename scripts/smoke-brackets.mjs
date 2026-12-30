// Smoke test for the [ ] button: a paragraph, selected text, an empty line and an empty line inside a
// block; and the block type icon above the left bracket. Own port.
// Give it a new, empty folder.
// Usage: xvfb-run -a node scripts/smoke-brackets.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.mkdirSync(outDir, { recursive: true });
const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", "--remote-debugging-port=9351", `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9351", defaultViewport: null }).catch(() => undefined); }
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
  const custom = async () => { await (await item("Block style", 0)).hover(); await sleep(400); };
  const close = async () => { await page.keyboard.press("Escape"); await sleep(150); await page.keyboard.press("Escape"); await sleep(200); };
  const ticked = async (label) => page.evaluate((l) => { const e = [...document.querySelectorAll(".smenu [role^=menuitem], .smenu .sm-item, .smenu button")].find((x) => x.textContent.includes(l)); return e ? e.getAttribute("aria-checked") === "true" || !!e.querySelector(".tick, .sm-tick, .on") || e.classList.contains("checked") : null; }, label);
  const inBook = (sel, prop) => live().then((f) => f.evaluate((s, p) => { const e = document.querySelector(".pagedjs_pages " + s); return e ? getComputedStyle(e)[p] : null; }, sel, prop));
  const setDoc = async (n, kind) => { await page.evaluate((i) => { const p = document.querySelectorAll(".manuscript > p")[i]; const r = document.createRange(); r.selectNodeContents(p); r.collapse(false); const g = getSelection(); g.removeAllRanges(); g.addRange(r); document.querySelector(".manuscript").focus(); }, n); await sleep(250); if (kind) { await page.click("#tb-insert"); await sleep(350); await (await item("Block", 0)).hover(); await sleep(400); await (await item(kind, 1)).click(); await sleep(350); } };

  const outline = () => page.$$eval(".manuscript > *", (l) => l.slice(0, 9).map((e) => (e.classList.contains("tblock") ? `[${[...e.querySelectorAll(".tb-body > *")].map((p) => p.textContent.slice(0, 12)).join("/")}]` : e.classList.contains("ed-spacer") ? `gap ${e.dataset.size ?? e.querySelector(".sp-val")?.textContent}` : e.textContent.slice(0, 12))));
  const press = async () => { await page.click("#tb-textblock"); await sleep(350); };
  const select = async (sel, from, to) => { await page.evaluate((s, a, b) => { const e = document.querySelector(s); document.querySelector(".manuscript").focus(); const w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT); const spot = (n) => { w.currentNode = e; let t, k = n; while ((t = w.nextNode())) { if (k <= t.length) return [t, k]; k -= t.length; } }; const r = document.createRange(); r.setStart(...spot(a)); r.setEnd(...spot(b)); const g = getSelection(); g.removeAllRanges(); g.addRange(r); }, sel, from, to); await sleep(250); };
  const undo = async (n = 1) => { for (let i = 0; i < n; i++) { await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(150); } };
  const start = await outline();

  // ---- the caret in a paragraph
  await setDoc(1); await press(); let o = await outline();
  check(o[1] === `[${start[1]}]` && await page.$eval(".tblock .tb-type", (e) => e.dataset.type) === "body", `with the caret in a paragraph it becomes a text block (${o.slice(0, 3).join(" | ")})`);
  const at = await page.evaluate(() => { const t = document.querySelector(".tblock .tb-type").getBoundingClientRect(), b = document.querySelector(".tblock").getBoundingClientRect(); return { top: t.top - (b.top - 2), side: b.left - 11 - t.right, line: [getComputedStyle(document.querySelector(".tblock .tb-type"), "::after").borderRightWidth, getComputedStyle(document.querySelector(".tblock"), "::before").borderLeftWidth] }; });
  check(Math.abs(at.top) < 1 && at.side >= 2 && at.side < 8 && at.line[0] === at.line[1], `its type is an icon in the same lines, left of the block and level with its top (${JSON.stringify(at)})`); await shot("1-paragraph");
  const ico = await page.$eval(".tblock .tb-type", (e) => e.innerHTML);
  await page.click(".tblock .tb-type"); await sleep(300); await shot("2-type-menu"); await (await item("Inset")).click(); await sleep(300); await esc();
  check(await page.$eval(".tblock .tb-type", (e, was) => e.dataset.type === "inset" && e.innerHTML !== was, ico), "changing the type changes the icon");
  await page.click(".tblock .tb-type"); await sleep(300); await (await item("Text block")).click(); await sleep(300); await esc();
  await page.click(".tblock p"); await press(); check((await outline())[1] === start[1], "clicked again, the block is body text again");

  // ---- a block of one line: the asterisk and the type icon keep out of each other's way, and there is no eye
  await setDoc(2); await press(); await sleep(200);
  const one = await page.evaluate(() => { const q = (s) => document.querySelector(".tblock" + s).getBoundingClientRect(), b = q(""), ty = q(" .tb-type"), pg = document.querySelector("#editor").parentElement.getBoundingClientRect(); return { h: Math.round(b.height), beside: q(" .tb-star svg").left > b.right + 11, room: Math.round(ty.left - pg.left), eyes: document.querySelectorAll(".tb-eye").length }; });
  check(one.h < 45 && one.beside && one.room > 4 && !one.eyes, `on one line the asterisk stands beside the ], the type icon is on the page, and there is no eye (${JSON.stringify(one)})`); await shot("2b-one-line");
  // Hiding is the first choice under the asterisk; a hidden block says so, keeps its asterisk in sight, and comes back from there or with the minus.
  const seen = () => page.evaluate(() => { const b = document.querySelector(".tblock"), o = (s) => { const e = b.querySelector(s); return e ? getComputedStyle(e).opacity : null; }; return { hidden: b.classList.contains("tb-hidden"), text: o(".tb-body"), star: o(".tb-star"), label: o(".tb-label"), says: b.querySelector(".tb-draft")?.textContent.trim() ?? "" }; });
  const openStar = async () => { await page.hover(".tblock"); await page.click(".tblock .tb-star"); await sleep(300); };
  await openStar(); const first = (await labels())[0]; await (await item("Draft content")).hover(); await shot("2d-asterisk-menu"); await (await item("Draft content")).click(); await sleep(300); await esc();
  await page.click(".manuscript > p:last-of-type"); await page.mouse.move(5, 500); await page.$eval(".tblock", (e) => e.scrollIntoView({ block: "center" })); await sleep(400); const gone = await seen(); await shot("2e-hidden-block");
  check(first === "Draft content (hidden)" && gone.hidden && gone.text === "0.4" && gone.star === "1" && gone.label === "1" && gone.says === "Draft", `a block is hidden from its asterisk, and stays recognisable (${first}, ${JSON.stringify(gone)})`);
  await openStar(); const tick = await page.$eval('.smenu[data-level="0"] .smenu-item .smenu-check', (e) => e.textContent); await shot("2f-hidden-menu"); await (await item("Draft content")).click(); await sleep(300); await esc(); const back = await seen();
  check(tick === "\u2713" && !back.hidden && !back.says, `the same choice, ticked, shows it again (${JSON.stringify(back)})`);
  await openStar(); await (await item("Draft content")).click(); await sleep(300); await esc(); await page.click(".tblock p"); await sleep(200); await shot("2g-hidden-active"); await page.click(".tblock .tb-draft button"); await sleep(300);
  check(!(await seen()).hidden, "and so does the minus beside the word Draft");
  await page.click(".tblock .tb-type"); await sleep(300); await (await item("Written note")).click(); await sleep(300); await esc(); await shot("2c-one-line-note"); for (let k = 0; k < 9 && (await outline()).join() !== start.join(); k++) await undo(1);
  check((await outline()).join() === start.join(), "and Undo puts it back");

  // ---- selected text
  await select(".manuscript > p:nth-child(2)", 9, 30); await press(); o = await outline();
  check(o[1] === start[1].slice(0, 9) && o[2].startsWith("[") && !o[3].startsWith("["), `selected text becomes a text block of its own (${o.slice(1, 4).join(" | ")})`); await undo(1);
  check((await outline()).join() === start.join(), "and one Undo puts it back");

  // ---- empty lines
  await setDoc(1); await page.keyboard.press("Enter"); await sleep(150); await press(); o = await outline();
  check(o[2] === "gap 1" || /^gap 1\b/.test(o[2]), `an empty line becomes a spacer of one line (${o.slice(1, 4).join(" | ")})`);
  check(await page.$eval(".ed-spacer", (e) => e.classList.contains("ProseMirror-selectednode") && getComputedStyle(e.querySelector(".sp-sizes")).opacity === "0"), "which is selected; its sizes wait for the pointer"); await settle(); await shot("3-empty-line");
  await page.keyboard.press("Delete"); await sleep(300); check((await outline()).join() === start.join(), "Delete takes the spacer out again");

  // ---- an empty line inside a block
  await setDoc(1); for (let i = 0; i < 3; i++) await page.keyboard.press("Enter"); await page.keyboard.type("Second part."); await sleep(150);
  await page.evaluate(() => { const p = document.querySelectorAll(".manuscript > p"); const r = document.createRange(); r.setStart(p[1], 0); r.setEnd(p[3], p[3].childNodes.length); const g = getSelection(); g.removeAllRanges(); g.addRange(r); }); await sleep(250); await press();
  check((await outline())[1].split("/").length === 3, `selected paragraphs with empty lines between them become one block (${(await outline())[1]})`);
  await page.click(".tblock p:nth-child(2)"); await sleep(200); await shot("4-before-split");
  await press(); o = await outline(); await shot("5-after-split");
  check(o[1] === `[${start[1]}]` && /^gap 1\b/.test(o[2]) && o[3] === "[Second part.]", `the lines become one spacer as high, between two text blocks (${o.slice(1, 4).join(" | ")})`);
  await settle(); check((await live()).evaluate && await (await live()).evaluate(() => { const b = [...document.querySelectorAll(".pagedjs_pages .lb-tblock")]; return b.length === 2 && !!document.querySelector(".pagedjs_pages .lb-spacer"); }), "and print so");

  // ---- selected text inside a block, and Shift+Enter
  await select(".tblock:nth-child(2) p", 4, 20); await press(); o = await outline();
  check([o[1], o[2], o[3]].every((x) => x.startsWith("[")) && /^gap/.test(o[4]), `text selected in a block becomes a block of its own (${o.slice(1, 5).join(" | ")})`); await undo(1);
  await setDoc(0); await page.keyboard.down("Shift"); await page.keyboard.press("Enter"); await page.keyboard.press("Enter"); await page.keyboard.up("Shift"); await page.keyboard.type("Below."); for (let i = 0; i < 7; i++) await page.keyboard.press("ArrowLeft");
  await sleep(200); await press(); o = await outline(); check(/^gap 1\b/.test(o[1]) && o[2] === "Below.", `so does the empty line made with Shift+Enter (${o.slice(0, 3).join(" | ")})`);
} finally {
  await browser.disconnect();
  proc.kill();
}
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
