// Smoke test for the customisations asterisk: the menu beside every kind of block and object, a style
// copied to another, given to all of its kind in every chapter, and taken back. Own port.
// Give it a new, empty folder.
// Usage: xvfb-run -a node scripts/smoke-custom.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.mkdirSync(outDir, { recursive: true });
const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", "--remote-debugging-port=9350", `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9350", defaultViewport: null }).catch(() => undefined); }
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

  const star = async (sel) => { const b = await page.evaluate((s) => { const e = document.querySelector(s); e.scrollIntoView({ block: "center" }); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel); await sleep(300); await page.mouse.move(b.x - 5, b.y); await page.mouse.move(b.x, b.y); await sleep(200); await page.waitForSelector(".ed-star:not([hidden])", { timeout: 3000 }); const r = await page.$eval(".ed-star", (e) => { const q = e.getBoundingClientRect(); return { x: q.x + 9, y: q.y + 9 }; }); await page.mouse.move(r.x, r.y, { steps: 12 }); await sleep(150); await page.mouse.click(r.x, r.y); await sleep(350); };
  const choose2 = async (setting, value) => { const e = await item(setting, 0); if (!e.asElement()) { await shot("failed"); throw new Error(`no ${setting} in the menu: ${await all()}`); } await e.hover(); await sleep(350); await (await item(value, 1)).click(); await sleep(350); };
  const all = () => page.$$eval('.smenu[data-level="0"] .smenu-item .smenu-label', (l) => l.map((e) => e.textContent.trim()));
  const insert = async (after, ...path) => { await setDoc(after); await page.click("#tb-insert"); await sleep(350); for (const [i, l] of path.entries()) { const e = await item(l, i); if (i < path.length - 1) { await e.hover(); await sleep(350); } else await e.click(); } await sleep(400); };

  // ---- a line in one chapter, and two in another
  await insert(1, "Break", "Horizontal line"); await insert(4, "Break", "Horizontal line"); await insert(6, "Break", "Ornamental break"); await settle();
  await star(".ed-divider");
  check((await all())[0] === "Linked to the book's style" && await page.$eval(".smenu", (e) => !e.textContent.includes("Customisations")), "the asterisk beside a line opens straight onto its options");
  let l = await all(); await shot("1-line");
  check(await page.$eval(".ed-star", (e) => e.title) === "Block customisations" && l.slice(1, 7).join() === "Line,Width,Thickness,Shade,Alignment,Space above and below" && l.at(-2) === "Copy style customisation settings" && l.at(-1) === "Apply custom style to all horizontal lines", `a line has a style, and ends with copy and apply to all (${l.join(", ")})`);
  await choose2("Thickness", "Thick"); await choose2("Width", "Half width"); await choose2("Line", "Dotted"); await (await item("Copy style customisation settings")).click(); await sleep(300); await esc(); await settle();
  const lines = () => page.$$eval(".ed-divider", (x) => x.map((e) => [e.dataset.look, e.dataset.width, getComputedStyle(e.querySelector("hr")).borderTopWidth].join(" ")));
  let v = await lines(); check(v[0].startsWith("dotted half") && v[1].startsWith("line full"), `only this line changes (${v.join(" | ")})`);
  await star(".ed-divider:nth-of-type(n+2) ~ .ed-divider, .ed-divider ~ .ed-divider"); l = await all(); await (await item("Paste style customisation settings")).click(); await sleep(400); await esc(); await settle();
  v = await lines(); check(l.includes("Paste style customisation settings") && v[0] === v[1], `the style can be pasted onto another line (${v.join(" | ")})`);
  check(await inBook("hr.lb-dotted.lb-w-half", "borderTopWidth") !== null && parseFloat(await inBook("hr.lb-dotted.lb-w-half", "borderTopWidth")) > 3, `and prints (${await inBook("hr.lb-dotted.lb-w-half", "borderTopWidth")})`);

  // ---- an ornament, for the whole book
  const orn = async () => (await live()).evaluate(() => [...document.querySelectorAll(".pagedjs_pages .lb-scene-break:not(.lb-scene-plain)")].map((e) => [Math.round(parseFloat(getComputedStyle(e).fontSize) * 10) / 10, e.querySelector("svg")?.getAttribute("viewBox") ?? e.textContent].join(" ")));
  const before = await orn();
  await star(".scene-break:not(.plain)"); await choose2("Ornament", "Sprig"); await choose2("Size", "Large"); await shot("2-ornament"); await (await item("Apply custom style to all ornaments")).click(); await sleep(600); await shot("3-applied"); await settle();
  let o = await orn(); check(o.length > 1 && new Set(o).size === 1 && o[0] !== before[0] && o[0].includes("0 0 80 16"), `one ornament's style goes to all of them, in every chapter (${before.join(" | ")} → ${o.join(" | ")})`);
  await page.click("#toast-undo"); await sleep(600); await settle(); o = await orn();
  check(o.filter((x) => x === before[0]).length === o.length - 1, `Undo takes it back from the others (${o.join(" | ")})`);

  // ---- quotation, subheading, number, list: each asterisk
  await insert(8, "Block", "Block quotation"); await page.keyboard.type("The sea gives nothing back."); await settle();
  await star(".manuscript > blockquote"); await choose2("Typeface", "Italic"); await choose2("Rule", "At the side"); await shot("4-quotation"); await esc(); await settle();
  check(await inBook("blockquote[class*=lb-own-quote]", "fontStyle") === "italic" && await inBook("blockquote[class*=lb-own-quote]", "borderLeftStyle") === "solid" && await page.$eval(".manuscript > blockquote", (e) => getComputedStyle(e).fontStyle) === "italic", "a quotation can be italic with a rule at its side, in the editor and in print");
  await setDoc(9); await page.keyboard.press("Enter"); await page.keyboard.type("Of tides"); await sleep(200);
  await page.evaluate(() => 0); await page.click("#tb-textblock"); await sleep(350); await page.click("#bk-heading"); await sleep(400); await esc();
  if (await page.$(".manuscript > h2")) { await star(".manuscript > h2"); await choose2("Lettering", "Spaced capitals"); await choose2("Rule", "Below"); await shot("5-subheading"); await esc(); await settle();
    check(await inBook("h2.lb-h2", "textTransform") === "uppercase" && await inBook("h2.lb-h2", "borderBottomStyle") === "solid", "a subheading can have lettering and a rule of its own"); } else check(false, "a subheading for the test");

  // ---- a text block: its look, and its formatting with it
  await setDoc(1, "Text block"); await page.keyboard.type("First block."); await setDoc(3, "Text block"); await page.keyboard.type("Second block."); await sleep(300);
  await page.hover(".tblock"); await page.click(".tblock .tb-star"); await sleep(350); l = await all(); await choose2("Typeface", "Sans serif"); await shot("6-text-block");
  await (await item("Copy style customisation settings")).click(); await sleep(200); await esc();
  check(l.includes("Typeface") && l.at(-1) === "Apply custom style to all text blocks", `a text block has the same menu (${l.join(", ")})`);
  await settle(); check(/Source Sans/.test(await inBook(".lb-tb-text", "fontFamily") ?? ""), "its typeface prints");
  await page.evaluate(() => document.querySelectorAll(".tblock")[1].scrollIntoView({ block: "center" })); await sleep(300);
  // The second one, clicked into and right-clicked: paste, then back to the book's.
  const own = () => page.$$eval(".tblock", (x) => x.map((e) => [e.dataset.own ?? "", getComputedStyle(e.querySelector("p")).fontFamily.split(",")[0]].join(" ")));
  await page.evaluate(() => getSelection().removeAllRanges()); const p2 = (await page.$$(".tblock p"))[1]; await p2.click(); await p2.click({ button: "right" }); await sleep(400);
  const cu = await item("Block style", 0); await cu.hover(); await sleep(400); await shot("6-paste");
  l = await all(); const inSub = await page.$$eval('.smenu[data-level="1"] .smenu-label', (x) => x.map((e) => e.textContent.trim()));
  check(l.slice(0, 7).join() === "Unblock,Block type,Block style,Draft content (hidden),Copy style customisation settings,Paste style customisation settings,Apply custom style to all text blocks" && !inSub.some((x) => l.includes(x)), `the right-click menu has these once each (${l.join(", ")}; ${inSub.join(", ")})`);
  await (await item("Paste style customisation settings", 0)).click(); await sleep(400); await esc(); await esc(); await settle();
  let w = await own(); await page.mouse.move(700, 300); await shot("6-margin"); check(/Sans/.test(w[1]) && w[0] === w[1], `a text block's settings can be pasted onto another one, from its right-click menu (${w.join(" | ")})`);
  await page.click("#tb-undo").catch(async () => { await p2.click(); await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); }); await sleep(400); await settle();
  w = await own(); check(!/Sans/.test(w[1]), `and undone (${w.join(" | ")})`);
  // Anything copied after it, here or in another program, takes the paste away.
  const offered = async () => { await p2.click({ button: "right" }); await sleep(400); const y = (await all()).includes("Paste style customisation settings"); await esc(); await esc(); return y; };
  const copy = async () => { await p2.click({ button: "right" }); await sleep(400); await (await item("Copy style customisation settings", 0)).click(); await sleep(300); };
  const seen = [await offered()]; await p2.click({ count: 3 }); await page.keyboard.down("Control"); await page.keyboard.press("c"); await page.keyboard.up("Control"); await sleep(200); seen.push(await offered());
  await copy(); seen.push(await offered()); await page.evaluate(() => navigator.clipboard.writeText("elsewhere")); await sleep(200); seen.push(await offered());
  await star(".ed-divider"); await (await item("Copy style customisation settings")).click(); await sleep(300); await esc(); await p2.evaluate((e) => e.scrollIntoView({ block: "center" })); await sleep(200); seen.push(await offered());
  check(seen.join() === "true,false,true,false,false", `paste is offered only while this kind of style was the last thing copied (${seen.join(", ")})`);
  const two = await page.$$(".tblock"); await two[1].hover(); await (await two[1].$(".tb-star")).click(); await sleep(350); await (await item("Apply custom style to all text blocks")).click(); await sleep(500); await settle();
  check(await page.$$eval(".tblock", (x) => x.every((e) => !e.dataset.own)), "a block that follows the book gives that to all the others");

  // ---- the chapter heading
  await page.evaluate(() => { document.getElementById("editor-scroll").scrollTop = 0; }); await page.hover("#ed-head"); await page.click("#ed-head-star"); await sleep(400); l = await all(); await shot("7-heading");
  check(l.includes("Copy style customisation settings") && l.at(-1) === "Apply custom style to all chapter headings", `so has the chapter heading (${l.join(", ")})`); await esc();
  const head = async () => { await page.evaluate(() => { document.getElementById("editor-scroll").scrollTop = 0; }); await page.hover("#ed-head"); await page.click("#ed-head-star"); await sleep(400); };
  await head(); await (await item("Copy style customisation settings")).click(); await sleep(300); await esc(); await setDoc(4); await head(); l = await all();
  check(l.includes("Paste style customisation settings"), "a chapter heading's settings can be pasted onto another chapter's"); await esc();
} finally {
  await browser.disconnect();
  proc.kill();
}
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
