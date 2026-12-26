// Smoke test for designing a style of one's own: the sample, its type settings, saving, editing and
// deleting, and what it does in the book. Own port.
// Give it a new, empty folder.
// Usage: xvfb-run -a node scripts/smoke-design.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.mkdirSync(outDir, { recursive: true });
const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", "--remote-debugging-port=9354", `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9354", defaultViewport: null }).catch(() => undefined); }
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

  await insert(9, "Block", "Block quotation"); await page.keyboard.type("The sea gives nothing back."); await settle();
  await tab("styles-tab");
  const design = async (id) => { await open(id); await page.click(id === "headings" ? ".hc-more .sd-new" : `#sd-${id} > .sd-new`); await page.waitForSelector("#ds-save"); await sleep(500); };
  const put = async (f, v) => { await page.$eval(`[data-f="${f}"]`, (e, x) => { e.focus(); e.value = x; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }, String(v)); await sleep(150); };
  const press = async (group, name) => { await page.evaluate((g, n) => document.querySelector(`.ds-btns[aria-label="${g}"] button[title="${n}"]`).click(), group, name); await sleep(150); };
  const read = (f) => page.$eval(`[data-f="${f}"]`, (e) => (e.type === "checkbox" ? e.checked : e.type === "number" ? Number(e.value) : e.value));
  const sample = (sel, prop, pseudo) => page.evaluate((s, p, q) => { const e = document.querySelector(".ds-canvas .sd-sample").shadowRoot.querySelector(s); return e ? getComputedStyle(e, q || undefined)[p] : null; }, sel, prop, pseudo ?? "");
  const name = async (n) => { await page.$eval("#ds-name", (e, v) => { e.value = v; e.dispatchEvent(new Event("input", { bubbles: true })); }, n); };
  const save = async () => { await page.click("#ds-save"); await settle(); };
  const mine = () => page.$$eval("#sd-own .sd-tile", (l) => l.map((e) => e.querySelector(".sd-tile-label").textContent + (e.classList.contains("on") ? "*" : "")));
  const detail = (id) => page.$eval(`${el(id)}`, (e) => e.title);
  /** Every setting on show has an icon that draws something. */
  const bare = () => page.$$eval("#style-designer .ds-f, #style-designer .ds-check, #style-designer .sd-set > span:first-child", (l) => l.filter((e) => !e.querySelector(".set-ico svg")?.childElementCount).map((e) => e.textContent));
  const act = async (what, n) => { await page.evaluate((w, x) => document.querySelector(`.sd-act[title^="${w} \u201C${x}"]`).click(), what, n); await sleep(500); };
  const part = async (n) => { await page.click(`[data-f="part-${n}"]`); await sleep(200); };
  const near = (a, b, by = 0.3) => Math.abs(parseFloat(a) - b) <= by;
  const library = () => JSON.parse(fs.readFileSync(path.join(outDir, "profile", "library.json"), "utf8"));

  // ---- a quotation
  const before = await css(ON + "blockquote.lb-quote", "letterSpacing");
  await design("quote");
  const start = { size: await read("size"), leading: await read("leading"), tracking: await read("tracking"), words: await read("words"), left: await read("left") };
  check(near(start.size, 10.3, 0.2) && near(start.tracking, 0) && near(start.words, 100) && start.left > 10, `the settings start with what the style has (${JSON.stringify(start)})`);
  await shot("0-start");
  await put("font", "lora"); await put("size", 12); await put("leading", 18); await put("tracking", 40); await put("words", 140); await put("left", 36); await put("before", 20); await put("first", 10);
  await press("Slope", "Italic"); await press("Alignment", "Left"); await press("Shade", "60% black");
  check(near(await sample("blockquote", "fontSize"), 16) && near(await sample("blockquote", "lineHeight"), 24) && near(await sample("blockquote", "letterSpacing"), 0.64, 0.02) && near(await sample("blockquote", "marginLeft"), 48), "the sample follows each setting");
  check((await read("size")) === 12 && (await read("leading")) === 18 && (await read("words")) === 140 && (await read("left")) === 36, "and the settings keep what was typed");
  await put("size", 11); check((await read("left")) === 36 && (await read("before")) === 20, "another size leaves the spaces as they are");
  await page.click("#ds-undo"); await sleep(200); check((await read("size")) === 12, "undo takes back one step");
  await shot("1-quotation");
  check((await css(ON + "blockquote.lb-quote", "letterSpacing")) === before, "the book has not changed yet");
  await open("callout"); await open("quote"); check((await read("size")) === 12, "the draft is still there after a look at another page");
  check((await page.$eval("#ds-name", (e) => e.value)) === "Quote block 1" && (await page.$eval(".ds-type", (e) => e.textContent)) === "Quote block", "a new style is named after its type, with a number");
  await name("Harbour quotation"); await save();
  check((await page.$eval("#sd-own .sd-tile-type", (e) => e.textContent)) === "Quote block" && !!(await page.$("#sd-own .own-mark svg")), "renamed, it still says what it is for, with the red asterisk");
  const q = ON + "blockquote.lb-quote";
  const got = { size: await css(q, "fontSize"), lead: await css(q, "lineHeight"), track: await css(q, "letterSpacing"), font: await css(q, "fontFamily"), left: await css(q, "marginLeft"), align: await css(q + " p", "textAlign"), indent: await css(q + " p", "textIndent"), slope: await css(q, "fontStyle"), color: await css(q, "color") };
  check(near(got.size, 16) && near(got.lead, 24) && near(got.track, 0.64, 0.02) && got.font.startsWith("Lora") && near(got.left, 48) && got.align === "left" && near(got.indent, 13.3) && got.slope === "italic" && got.color === "rgb(102, 102, 102)", `saved, it is in the book (${JSON.stringify(got)})`);
  check(await (await live()).evaluate(() => document.fonts.check('italic 16px "Lora"')), "with its typeface");
  check((await mine()).join() === "Harbour quotation*" && (await detail("quote")) === "Harbour quotation", `and among one's own styles (${await mine()}; ${await detail("quote")})`);
  const framed = await page.evaluate(() => [...document.querySelectorAll(".sd-tile-pv")].map((e) => (getComputedStyle(e, "::before").borderLeftColor === "rgb(76, 155, 255)" && getComputedStyle(e, "::before").content !== "none" ? "[" : "") + (e.closest("#sd-own") ? "own" : "")));
  check(framed.filter((t) => t === "[own").length === 1 && framed.every((t) => t === "" || t === "[own"), "only one's own style is in blue brackets");
  check(await page.$eval("#sd-own .sd-tile-pv", (e) => getComputedStyle(e).borderRadius === "0px"), "with square corners: no rounded frame cuts them off");
  check(await (await live()).evaluate(() => !document.querySelector(".mark, [data-part]")), "and the book has none");
  await page.$eval("#sd-own", (e) => e.scrollIntoView({ block: "center" })); await shot("2-saved");
  // ---- ready-made and back
  await page.evaluate(() => [...document.querySelectorAll("#sd-quote .sd-tile")].find((e) => e.textContent.trim() === "Rule at the side").click()); await settle();
  check(!near(await css(q, "letterSpacing"), 0.64, 0.1) && (await css(q, "borderLeftStyle")) === "solid" && (await mine()).join() === "Harbour quotation", "a ready-made style takes the details out again");
  await page.click("#sd-own .sd-tile"); await settle(); check(near(await css(q, "letterSpacing"), 0.64, 0.02) && (await css(q, "borderLeftStyle")) === "none", "one's own comes back with a click");
  // ---- edited
  await act("Edit", "Harbour quotation"); check((await read("tracking")) === 40, "editing starts from what was saved"); await put("tracking", 100); await save();
  check(near(await css(q, "letterSpacing"), 1.6, 0.03) && (await mine()).length === 1, "an edited style in use changes the book");
  // ---- unlinked, it keeps the look
  await tab("contents-tab"); await star(".manuscript blockquote"); await (await item(LK)).click(); await sleep(400); await esc(); await settle();
  const own = await css(ON + "blockquote[class*=lb-own-]", "letterSpacing");
  check(near(own, 1.6, 0.03) && near(await page.$eval(".manuscript blockquote", (e) => parseFloat(getComputedStyle(e).letterSpacing) / parseFloat(getComputedStyle(e).fontSize)), 0.1, 0.01), `an unlinked quotation keeps the details, in the book and the editor (${own})`);
  await star(".manuscript blockquote"); await choose2("Size", "Small"); await esc(); await settle();
  check(parseFloat(await css(ON + "blockquote[class*=lb-own-]", "fontSize")) < 14, "and its own size can still be chosen in the menu");
  await tab("styles-tab");

  // ---- chapter headings: two parts, picked in the sample
  await design("headings");
  check((await page.$$eval(".ds-parts button", (l) => l.map((e) => e.textContent))).join() === "Number,Title", "a heading has two parts");
  const at = await page.evaluate(() => { const r = document.querySelector(".ds-canvas .sd-sample").shadowRoot.querySelector(".lb-title").getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
  await page.mouse.move(at.x - 4, at.y); await page.mouse.move(at.x, at.y); await sleep(150);
  check((await page.evaluate(() => [...document.querySelector(".ds-canvas .sd-sample").shadowRoot.querySelectorAll(".mark")].map((e) => e.className).join())) === "mark picked,mark over", "pointing at the title shows its brackets");
  if (process.env.WAO_SHOTS) await shot("3a-hover");
  await page.mouse.click(at.x, at.y); await sleep(250);
  check((await page.$eval(".ds-parts .on", (e) => e.textContent)) === "Title", "clicking the title in the sample picks it");
  const marks = await page.evaluate(() => { const r = document.querySelector(".ds-canvas .sd-sample").shadowRoot, box = (e) => e.getBoundingClientRect(), m = [...r.querySelectorAll(".mark.picked")], a = m[0] && box(m[0]), b = box(r.querySelector(".lb-title")); return { n: m.length, line: m[0] && getComputedStyle(m[0], "::before").borderLeft, off: a && [b.left - a.left, a.right - b.right, b.top - a.top, a.bottom - b.bottom].map(Math.round) }; });
  check(marks.n === 1 && marks.line === "1px solid rgb(76, 155, 255)" && marks.off.join() === "7,7,3,3", `thin blue brackets stand around it (${JSON.stringify(marks)})`);
  await put("font", "libre-baskerville"); await put("size", 24); await press("Capitals", "Small capitals"); await put("tracking", 80);
  await part("label"); await put("tracking", 300); await press("Shade", "60% black");
  await page.evaluate(() => { const e = document.querySelector('.sd-set[data-key="labelPrefix"] input'); e.value = "No."; e.dispatchEvent(new Event("change", { bubbles: true })); }); await sleep(250);
  await setting("Number", "1, 2, 3"); await shot("3-heading");
  await name("Tide heading"); await save();
  const head = { size: await css(ON + ".lb-chapter-head .lb-title", "fontSize") };
  if (!head.size) { await tab("contents-tab"); await openSec("Aldwick"); await settle(); await tab("styles-tab"); head.size = await css(ON + ".lb-chapter-head .lb-title", "fontSize"); }
  const label = await text(ON + ".lb-chapter-head .lb-label");
  check(near(head.size, 32) && (await css(ON + ".lb-chapter-head .lb-title", "fontFamily")).includes("Baskerville") && /^no\. 2$/i.test(label), `the chapter has it (${head.size}, ${label})`);
  check((await detail("headings")) === "Tide heading", "the sidebar names it");

  // ---- the running text, from the page of the font
  await design("body"); await put("size", 12); await put("leading", 17); await put("tracking", 10); await press("Alignment", "Left"); await put("first", 24); await shot("4-text"); await name("Airy text"); await save();
  const b = ON + ".lb-body > p:not(.lb-first)";
  check(near(await css(b, "fontSize"), 16) && near(await css(b, "lineHeight"), 22.7, 0.3) && (await css(b, "textAlign")) === "left" && near(await css(b, "textIndent"), 32) && near(await css(b, "letterSpacing"), 0.16, 0.02), "the running text takes size, spacing, indent and alignment together");
  check((await mine()).join() === "Airy text*" && (await detail("body")) === "Airy text", "it is one style, named on the line of the body text");
  check((await page.$$eval("#sd-body h2", (l) => l.map((e) => e.textContent))).join() === "Paragraphs,Settings,Style library" && !!(await page.$("#sd-headers .sd-tile")) && !(await page.$(el("headers"))), "paragraphs, and headers and footers, stand on its page");
  await page.evaluate(() => { document.getElementById("style-designer").scrollTop = 0; });

  // ---- an ornament, page headers, first letters, tables
  await design("breaks"); await page.evaluate(() => [...document.querySelectorAll('.sd-set[data-key="glyph"] button')].find((e) => e.textContent === "* * *").click()); await sleep(250); await put("tracking", 500); await shot("5-ornament"); await save();
  check(/^ornamental break 1$/i.test(await detail("breaks")), `an ornament of one's own (${await detail("breaks")})`);
  await design("headers"); check((await page.$$eval(".ds-parts button", (l) => l.map((e) => e.textContent))).join() === "Header,Page number", "headers and page numbers are designed together"); await put("size", 7); await put("tracking", 200); await save();
  check(await page.$eval("#sd-top-headers", (e) => { const r = e.getBoundingClientRect(), v = document.getElementById("style-designer").getBoundingClientRect(); return r.top >= v.top - 2 && r.top < v.bottom; }) && !!(await page.$("#sd-own-headers .sd-tile.on")), "saved, the page is back at the headers");
  const hd = await (await live()).evaluate(() => { const e = [...document.querySelectorAll(".pagedjs_margin-top-center .pagedjs_margin-content")].find((x) => getComputedStyle(x, "::after").content.length > 6) ?? document.querySelector(".pagedjs_margin-top-center .pagedjs_margin-content"); const c = getComputedStyle(e); return [parseFloat(c.fontSize), parseFloat(c.letterSpacing)]; });
  check(near(hd[0], 9.33, 0.2) && near(hd[1], 1.87, 0.1), `page headers in the margin (${hd})`);
  await design("opening"); await part("cap"); await put("font", "cormorant-garamond"); await save();
  await design("table"); check((await page.$$eval(".ds-parts button", (l) => l.length)) === 2, "a table\u2019s heading row and cells are apart"); await shot("6-table"); await page.click("#ds-cancel"); await sleep(300);
  check(!(await page.$("#ds-save")) && !(await page.$("#sd-own")), "cancel leaves everything as it was");
  await design("callout"); await setting("Corners", "Rounded"); await setting("Border", "Medium"); await page.click(".ds-switch"); await sleep(300); await put("font", "source-sans-3"); await put("size", 9.5); await shot("7-callout"); await name("Tip"); await save(); check((await mine()).join() === "Tip*", "a callout with its box and its type");
  // ---- a callout: the box first, the usual text and alignment until they are switched off
  const groups = () => page.$$eval(".ds-groups fieldset, .ds-groups legend", (l) => l.length), flip = async (n) => { await page.evaluate((i) => document.querySelectorAll(".ds-switch")[i].click(), n); await sleep(300); };
  const rowsAt = () => page.$$eval(".ds-box .set-name", (l) => l.map((e) => e.textContent).join());
  await open("callout"); check(await page.$eval(".sd-adv", (e) => !e.open && !e.querySelector(".sd-sets").checkVisibility()), "a type\u2019s settings are folded away as advanced settings");
  check((await page.$$eval("#style-designer h2", (l) => l.filter((e) => !e.querySelector(".set-ico svg")).length)) === 0, "with icons on the page\u2019s headings");
  await page.click(".sd-adv > summary"); await sleep(200); await setting("Corners", "Square"); await settle(); check(await page.$eval(".sd-adv", (e) => e.open), "once open they stay open while they are used");
  await choose("callout", "Hollow box"); await settle(); await design("callout");
  check(/Corners.*Drop shadow.*Title field/.test(await rowsAt()) && (await groups()) === 0, `the box comes first and the text is as in the book (${await rowsAt()})`);
  await setting("Border", "Thin"); await setting("Drop shadow", "Solid, to the lower right"); await setting("Title field", "In a band of its own"); await shot("8-callout-box");
  check((await sample(".lb-callout", "boxShadow")) !== "none" && (await page.evaluate(() => !!document.querySelector(".ds-canvas .sd-sample").shadowRoot.querySelector(".lb-callout-title"))), "a drop shadow and a title are drawn in the sample");
  await flip(0); const textOnly = await groups(); await flip(1); check(textOnly > 0 && (await groups()) > textOnly, "each toggle brings its own settings");
  const noSec = await page.$$eval("#styles-tab .acc-head, .ds-group legend, #book-tab details.fs > summary", (l) => l.filter((e) => !e.querySelector(".set-ico svg")).map((e) => e.textContent)); check(!noSec.length, `every section of settings has an icon (${noSec.join()})`); await shot("9-callout-advanced");
  const s0 = await read("size"), box = await page.$eval(".ds-num [data-f=size]", (e) => { const d = e.parentElement.querySelector(".nf-drag"); d.scrollIntoView({ block: "center" }); const r = d.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, cursor: getComputedStyle(d).cursor, tip: d.title || d.closest("[title]")?.title }; });
  await page.mouse.move(box.x, box.y); await page.mouse.down(); await page.mouse.move(box.x + 40, box.y, { steps: 8 }); await page.mouse.up(); await sleep(200); const s1 = await read("size");
  await page.click(".ds-num:has([data-f=size]) .nf-arrows button"); await sleep(200); const s2 = await read("size");
  check(s1 > s0 && s2 > s1 && box.cursor === "ew-resize" && !!box.tip, `the icon in a field can be dragged, and its arrows step (${s0}, ${s1}, ${s2}; ${box.cursor}; ${box.tip})`);
  await page.click("#ds-cancel"); await sleep(300); await page.click("#sd-own .sd-tile"); await settle();
  // ---- every page can start a design
  const errors = [], noIcon = [];
  for (const id of await page.$$eval(".so-el", (l) => l.map((e) => e.dataset.el))) { if (id === "template") continue; await open(id); if (id === "headfont") { await design("sub2"); } if (!(await page.$("#ds-save"))) await design(id); if (!(await page.$(".ds-canvas .sd-sample")) || !(await page.$(".ds-panels fieldset, .ds-panels .sd-set"))) errors.push(id); noIcon.push(...await bare()); await page.click("#ds-cancel"); await sleep(120); }
  check(!errors.length, `every type can be designed (${errors.join()})`);
  check(!noIcon.length, `every setting has an icon (${noIcon.join()})`);
  // ---- kept, deleted, brought back
  await sleep(700); const lib = library();
  check(lib.looks?.length === 5 && lib.components.length === 2, `kept in the library (${lib.looks?.map((l) => l.name)}; ${lib.components.map((c) => c.name)})`);
  await open("callout"); await act("Delete", "Tip"); check(!(await page.$("#sd-own")), "deleted"); await page.click("#toast-undo"); await sleep(300); check((await mine()).join() === "Tip*", "and brought back");
  await open("template"); await page.click(".sd-keep .sd-save"); await settle(); check(/^Harbour \(\* Custom\)$/.test(await detail("template")), `the whole design can be kept as a template (${await detail("template")})`);
  await page.$eval(".sd-keep input", (e) => { e.value = "The lighthouse keeper\u2019s collected letters, large print edition"; e.dispatchEvent(new Event("input", { bubbles: true })); }); await page.click(".sd-keep .sd-save"); await settle();
  const thumbs = await page.$$eval(".tpl-card .sd-tile-pv", (l) => l.map((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; }));
  const [w, tall] = thumbs[0];
  check(thumbs.every((t) => near(t[0], w, 0.1) && near(t[1], tall, 0.1)) && near(tall / w, 1.5, 0.02), `every template\u2019s picture is the same 6 by 9 page, whatever its name (${thumbs.length} of ${w} by ${tall})`);
  await page.evaluate(() => { document.getElementById("toast").hidden = true; }); await shot("8-template");
} finally {
  await browser.disconnect();
  proc.kill();
}
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
