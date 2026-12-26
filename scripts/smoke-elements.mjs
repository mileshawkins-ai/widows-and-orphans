// Smoke test for the Styles sidebar: each element's options, how many of it the manuscript has, and
// stepping through them in the preview. Own port.
// Give it a new, empty folder.
// Usage: xvfb-run -a node scripts/smoke-elements.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.mkdirSync(outDir, { recursive: true });
const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", "--remote-debugging-port=9353", `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9353", defaultViewport: null }).catch(() => undefined); }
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

  const el = (id) => `.so-el[data-el="${id}"]`;
  const HOST = { headers: "body", subtitles: "headings", opening: "headings", sub1: "headfont", sub2: "headfont", sub3: "headfont" };
  const open = async (id) => { if (!(await page.$(`#sd-${id}`))) { await page.click(el(HOST[id] ?? id)); await sleep(350); } };
  /** What the page of a type says of it: how many, which one is on show, its styles and its settings. */
  const row = async (id) => { await open(id); return page.$eval("#style-designer", (e) => ({ count: (e.querySelector(".se-count")?.textContent ?? "").replace(/^\d+ of /, ""), own: e.querySelector(".se-count")?.title ?? "", at: e.querySelector(".se-count")?.textContent.match(/^\d+ of \d+/)?.[0] ?? "", tiles: [...e.querySelectorAll(".sd-tile-label")].map((x) => x.textContent), chosen: [...e.querySelectorAll(".sd-tile.on .sd-tile-label")].map((x) => x.textContent).join(), opts: [...e.querySelectorAll(".sd-set")].map((x) => x.querySelector(".set-name").textContent) })); };
  const step = async (id, dir = "next") => { await open(id); await page.click(`#sd-top-${id} .se-${dir}`); await sleep(500); };
  const set = async (id, label, value) => { await open(id); await setting(label, value); await settle(); };
  /** The marked element: whether it is on the page shown, and what it is. */
  const marked = async () => (await live()).evaluate(() => {
    const m = [...document.querySelectorAll(".wao-inst")].filter((x) => !x.closest("#wao-strip")), p = m[0]?.closest(".pagedjs_page");
    return { n: m.length, tag: m[0]?.tagName.toLowerCase(), cls: m[0]?.className, shown: !!p && p.checkVisibility({ visibilityProperty: true }) && p.getBoundingClientRect().width > 50,
      page: p ? [...document.querySelectorAll(".pagedjs_pages > .pagedjs_page")].indexOf(p) + 1 : 0, text: m[0]?.textContent.replaceAll("\u00AD", "").trim().slice(0, 40) ?? "" };
  });

  // Two more ornamental breaks, a line and a quotation in "Aldwick".
  await insert(1, "Break", "Ornamental break"); await insert(6, "Break", "Ornamental break"); await insert(3, "Break", "Horizontal line");
  await insert(9, "Block", "Block quotation"); await page.keyboard.type("The sea gives nothing back."); await settle();
  await tab("styles-tab");
  const names = await page.$$eval("#styles-tab .so-el .name", (l) => l.map((e) => e.textContent));
  check(names[0] === "Templates" && names.length === 21 && names.indexOf("Body text") < names.indexOf("Chapter headings") && names.indexOf("Chapter headings") < names.indexOf("Ornamental breaks"), `the sidebar goes from the whole book to single elements (${names.length})`);

  // ---- counts
  let r = await row("breaks"); const total = Number(r.count.match(/^\d+/)?.[0]);
  const inPages = async () => (await live()).evaluate(() => [...document.querySelectorAll(".pagedjs_pages .lb-scene-break:not(.lb-scene-plain)")].filter((x) => !x.closest("#wao-strip")).length);
  check(total >= 4 && total === await inPages(), `ornamental breaks are counted (${r.count}; ${await inPages()} in the pages)`);
  check((await row("line")).count === "1 instance" && /^\d+ instances/.test((await row("headings")).count) && (await row("table")).count === "" && !(await page.$("#style-designer .se-count, #style-designer .se-next")), "one or several; nothing at all when there is none");
  // ---- every type has its page: styles to choose from, one of them (or "As set now") marked, each drawn
  const poor = [];
  for (const id of await page.$$eval("#styles-tab .so-el", (l) => l.map((e) => e.dataset.el))) {
    await open(id);
    const g = await page.$$eval("#style-designer .sd-tile", (l) => l.map((e) => { const b = e.querySelector(".sd-sample").shadowRoot.querySelector("body"), q = b.getBoundingClientRect(); return { on: e.classList.contains("on"), ok: q.width > 100 && q.height > 40 && (b.textContent.trim().length > 5 || !!b.querySelector("img")) }; }));
    if (g.length < 2 || !g.some((x) => x.on) || !g.every((x) => x.ok)) poor.push(`${id} ${JSON.stringify(g)}`);
    if (await page.$eval("#style-designer", (e) => e.scrollWidth > e.clientWidth + 1)) poor.push(`${id} too wide`);
  }
  check(!poor.length, `every type has a gallery drawn for it (${poor.join("; ") || names.length})`);
  await open("callout"); await shot("1-callouts"); await open("quote"); await shot("1b-quotations"); await open("headers"); await shot("1c-headers"); await open("template"); await shot("1d-templates");

  // ---- stepping through
  await open("breaks"); await page.click("#style-designer .se-see"); await sleep(600); check((await marked()).shown && (await row("breaks")).at === `1 of ${total}`, "See in book shows the first one"); await step("breaks", "prev");
  const seen = [];
  for (let i = 0; i < total; i++) { await step("breaks"); seen.push(await marked()); }
  check((await row("breaks")).at === `${total} of ${total}` && seen.every((m) => m.n === 1 && m.shown && /lb-scene-break/.test(m.cls)), `the arrows bring each one up, marked (pages ${seen.map((m) => m.page).join(", ")})`);
  check(seen.every((m, i) => !i || m.page >= seen[i - 1].page) && new Set(seen.map((m) => m.page)).size > 1, "in reading order");
  await step("breaks"); check((await row("breaks")).at === `1 of ${total}`, "after the last comes the first");
  await step("breaks", "prev"); check((await row("breaks")).at === `${total} of ${total}`, "and back");
  await step("breaks", "prev"); await shot("2-stepping");

  // ---- its options, for the whole book, with the instance still in view
  const was = await marked(); r = await row("breaks");
  await set("breaks", "Size", "Large"); await set("breaks", "Shade", "Grey");
  const now = await marked();
  check(now.n === 1 && now.shown && r.opts.join() === "Size,Space above and below,Shade", `its options are under it, and it stays in view and marked while they change (page ${was.page}, then ${now.page}; ${r.opts.join(", ")})`);
  check((await row("breaks")).at === `${total - 1} of ${total}`, "at the same place in the count"); await shot("3-changed");

  // ---- the other kinds of place: a section's opening, text inside it, and elements the middle panel doesn't have
  await step("headings"); await step("headings"); let m = await marked(); check(m.n === 1 && m.shown && /Aldwick/.test(m.text), `chapter headings (${m.text.replace(/\s+/g, " ")})`);
  await step("opening"); m = await marked(); check(m.n === 1 && m.shown && m.tag === "p", `first paragraphs (${m.text})`);
  await step("parts"); m = await marked(); check(m.n === 1 && m.shown && /The Coast/.test(m.text), `parts (${m.text.replace(/\s+/g, " ")})`);
  const quotes = Number((await row("quote")).count.match(/^\d+/)[0]);
  for (let i = 0; i < quotes; i++) { await step("quote"); m = await marked(); if (/gives nothing back/.test(m.text)) break; }
  check(m.shown && m.tag === "blockquote" && /gives nothing back/.test(m.text), `quotations (${m.text})`);
  await set("quote", "Typeface", "Sans serif"); check(/Source Sans/.test(await inBook("blockquote", "fontFamily") ?? "") && (await marked()).shown, "a quotation's look can be set for the whole book"); await shot("4-quotation");
  check((await row("quote")).chosen === "As set now", "settings that are none of the styles are shown as they are");
  await page.evaluate(() => [...document.querySelectorAll("#sd-quote .sd-tile")].find((e) => e.textContent.trim() === "Italic between rules").click()); await settle(); r = await row("quote");
  check(r.chosen === "Italic between rules" && await inBook("blockquote", "borderTopStyle") === "solid" && await inBook("blockquote", "fontStyle") === "italic", `choosing a style sets all of its settings (${r.chosen})`); await shot("4b-quotation-style");
  await open("body"); await shot("5-body");
  check((await page.$$("#sd-body input[type=range]")).length === 2 && (await marked()).n === 0, "the body text has sliders for its size and line spacing, and nothing is marked");
  const line = async (id) => page.$eval(el(id), (e) => ({ h: e.getBoundingClientRect().height, detail: e.title }));
  const was2 = await line("body"); await page.evaluate(() => { const e = document.querySelector("#sd-body input[type=range]"); e.value = 12; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }); await settle();
  check(was2.detail === "Garamond, 11 pt" && (await line("body")).detail === "Garamond, 12 pt" && (await (await live()).evaluate(() => getComputedStyle(document.documentElement).fontSize)) === "16px", `the size is on its line in the sidebar, and in the book (${was2.detail}, ${(await line("body")).detail})`);
  check((await page.$$eval("#styles-tab .row.so-el", (l) => new Set(l.map((e) => Math.round(e.getBoundingClientRect().height))).size)) === 1, "every type takes one line");
  check(await page.$$eval("#styles-tab .so-el", (l) => l.every((e) => e.textContent === e.querySelector(".name").textContent)), "with its name only; what is chosen is in the tooltip");

  // ---- one unlinked, one taken away: the count follows
  await tab("contents-tab"); await openSec("Aldwick"); check((await marked()).n === 0, "no mark outside the Styles tab");
  await star(".scene-break:not(.plain)"); await choose2("Size", "Small"); await esc(); await settle();
  await tab("styles-tab"); check(/^1 with a style of its own/.test((await row("breaks")).own), `one with its own style is said so (${(await row("breaks")).own})`);
  await tab("contents-tab"); await page.evaluate(() => document.querySelector(".scene-break:not(.plain)").scrollIntoView({ block: "center" })); await page.click(".scene-break:not(.plain)"); await page.keyboard.press("Delete"); await sleep(400);
  await tab("styles-tab"); check((await row("breaks")).count.startsWith(`${total - 1} instance`), `the count follows the manuscript (${(await row("breaks")).count})`);
} finally {
  await browser.disconnect();
  proc.kill();
}
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
