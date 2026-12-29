// Smoke test for the sidebar's menus, the bar above the page, title pages, drafts and splitting. Runs on its own port, so it can run at
// the same time as the other smoke tests.
// Usage: xvfb-run -a node scripts/smoke-refine.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.rmSync(path.join(outDir, "profile"), { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", "--remote-debugging-port=9351", `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir, WAO_TEST_IMAGE: path.resolve("build/icon.png") }, stdio: "ignore",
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
  const shot = async (name) => { await sleep(400); await page.screenshot({ path: `${outDir}/${name}.png` }); };
  const settle = async () => { await sleep(900); await page.waitForFunction(() => document.getElementById("preview-busy").hidden, { timeout: 90000 }); await sleep(400); };
  const ev = (fn, ...a) => page.evaluate(fn, ...a);
  const open = async (id) => { await ev((x) => document.querySelector(`#nav .row[data-id="${x}"]`).click(), id); await sleep(500); };
  const item = async (re) => { await ev((r) => [...document.querySelectorAll(".smenu-item")].filter((x) => new RegExp(r).test(x.querySelector(".smenu-label").textContent.trim())).pop().click(), re); await sleep(500); };
  const esc = async () => { for (let i = 0; i < 3; i++) { await page.keyboard.press("Escape"); await sleep(60); } };
  const press = async (...keys) => { for (const k of keys) { await page.keyboard.press(k); await sleep(200); } };
  const ctrl = async (k) => { await page.keyboard.down("Control"); await page.keyboard.press(k); await page.keyboard.up("Control"); await sleep(500); };
  const rows = () => page.$$eval("#nav .row[data-id]", (l) => l.map((r) => ({ id: r.dataset.id, kind: r.className.match(/kind-(\S+)/)?.[1], name: r.querySelector(".name").textContent.trim(), draft: r.classList.contains("draft") })));
  const val = (q) => page.$eval(q, (e) => e.value);
  const toast = () => page.$eval("#toast", (e) => e.innerText);
  const printed = async (re) => { for (const f of page.frames()) { const r = await f.evaluate((x) => (innerWidth > 100 && document.querySelector(".pagedjs_pages") && getComputedStyle(frameElement).visibility !== "hidden" ? new RegExp(x, "i").test(document.querySelector(".pagedjs_pages").textContent.replace(/\u00AD/g, "").replace(/\s+/g, " ")) : null), re).catch(() => null); if (r !== null) return r; } return null; };

  await page.waitForFunction(() => document.body.classList.contains("has-book"), { timeout: 60000 });
  await settle();
  const all = await rows(), id = (kind, n = 0) => all.filter((r) => r.kind === kind)[n].id;

  // ---- the title page is written on the page itself, and the book's details follow
  await open(id("title-page"));
  check((await page.$$eval("#editor .tblock[data-field]", (l) => l.map((b) => b.dataset.field))).join() === "title,subtitle,author", "the title page has a block for each of the book's details");
  await page.click('#editor [data-field="title"] p'); await sleep(200); await press("End"); await page.keyboard.type(" North"); await sleep(700);
  const star = async () => { if (!(await page.$('#ed-above .sb-panel[data-panel="custom"]:not([hidden])'))) { await page.click("#sb-custom"); await sleep(400); } };
  check(!(await page.$("#sb-name")), "the bar has no field for the name"); await star();
  check(await val("#sb-name") === "The Salt Road North" && await val('#book-tab [data-key="title"]') === "The Salt Road North" && (await rows()).find((r) => r.kind === "title-page").name === "Title Page", "a title typed there is the book's title; the sidebar says \"Title Page\"");
  await ev((x) => document.querySelector(`#nav .row[data-id="${x}"] .name`).dispatchEvent(new MouseEvent("dblclick", { bubbles: true })), id("title-page")); await sleep(200);
  check(!(await page.$("#nav .name-edit")) && await val("#sb-name") === "The Salt Road North", "a double click there can't change the book's title");
  await page.click('#editor [data-field="title"] p'); await sleep(200);
  await press("Home", "ArrowRight", "ArrowRight", "ArrowRight", "Enter"); await sleep(400);
  check(await page.$eval('#editor [data-field="title"] .tb-body', (e) => e.querySelectorAll("p").length === 1 && !!e.querySelector("p br")) && await val("#sb-name") === "The Salt Road North", "Enter breaks the title's line and leaves its words alone");
  await page.click("#sb-name", { count: 3 }); await page.keyboard.type("Salt Roads"); await press("Enter"); await sleep(400);
  check(await page.$eval('#editor [data-field="title"] .tb-body', (e) => e.innerText.trim()) === "Salt Roads", "a title changed in the bar shows on the page");
  await page.click('[data-add="publisher"]'); await sleep(300); await page.keyboard.type("Gull Press"); await sleep(700);
  check(await val('#book-tab [data-key="publisher"]') === "Gull Press", "the Add line puts the publisher on the page, ready to type in");
  await ctrl("Enter"); check(/can.t be divided/.test(await toast()), "a title page can't be split");
  await settle(); check(await printed("Salt Roads.*Gull Press"), "the printed title page has the new words"); await shot("1-title-page");

  // ---- number and name
  const ch = id("chapter"), ch2 = id("chapter", 1);
  const number = () => page.$eval("#sb-number", (e) => e.tagName === "BUTTON" ? e.textContent : "a field").catch(() => "");
  const count = async (v) => { await star(); await page.click("#sb-number"); await sleep(300); await item(`^${v}$`); };
  await open(ch2); await star(); check(await number() === "Chapter 2", "the number of a chapter is chosen from a menu, not typed");
  await page.click("#sb-number"); await sleep(300); check(await ev(() => [...document.querySelectorAll(".smenu-item")].map((e) => `${e.querySelector(".smenu-label").textContent.trim()}${e.querySelector("svg") ? "" : " without icon"}`).join()) === "Chapter #,Uncategorised,Draft", "with a number, without one, or a draft, each with its icon"); await shot("1a-number"); await esc();
  await open(ch); await count("Uncategorised");
  check(await number() === "Uncategorised" && await page.$(`#nav .row[data-id="${ch}"] .no-number`) && (await page.$eval(".sb-type", (e) => e.textContent)) === "Chapter", "the number can be switched off");
  await count("Draft"); check(await number() === "Draft" && await page.$eval("#sb-toc", (e) => e.disabled), "a draft has no number and is not in the contents"); check(await page.$(`#nav .row[data-id="${ch}"] .num-pill.is-draft`), "a chapter can be a draft");
  await open(ch2); await star(); check(await number() === "Chapter 1", "the chapters after it are renumbered"); await open(ch);
  await count("Uncategorised"); check(await number() === "Uncategorised" && !(await page.$(`#nav .row[data-id="${ch}"].draft`)), "a draft goes back without a number"); await count("Chapter #"); check(await number() === "Chapter 1", "or with one");
  const eye = async () => { await star(); await page.click("#sb-heading"); await sleep(400); };
  // The page goes round three states; the box, with the eye on top of it, hides the header or shows it.
  const hdr = () => ev(() => { const q = (x) => document.querySelector(x), r = (x) => q(x).getBoundingClientRect(), b = r(".so-brackets"), e = r(".so-block-eye"), p = r(".so-page"); return {
    state: q("#sb-page").dataset.state, words: q(".so-brackets").innerText.replace(/\s+/g, " ").trim(), page: q(".so-page").innerHTML, eye: q(".so-block-eye").innerHTML, bracket: getComputedStyle(q(".so-brackets"), "::before").borderLeftColor, ink: getComputedStyle(q(".so-block-eye")).color,
    blues: q(".so-page").innerHTML.split("#4c9bff").length - 1, fits: p.height === b.height && p.right < b.left && Math.abs((e.left + e.right - b.left - b.right) / 2) < 1 && Math.abs((e.top + e.bottom) / 2 - b.top) < 3 }; });
  const turnPage = async () => { await page.click("#sb-page"); await page.mouse.move(800, 940); await sleep(400); return hdr(); };
  await star(); const h1 = await hdr(), h2 = await turnPage(), off2 = await page.$eval("#ed-head", (e) => e.classList.contains("off")), h3 = await turnPage(), off3 = await page.$eval("#ed-head", (e) => e.classList.contains("off")), h4 = await turnPage();
  check([h1, h2, h3, h4].map((x) => x.state).join() === "on,empty,hidden,on" && new Set([h1.page, h2.page, h3.page]).size === 3 && h4.page === h1.page && !off2 && off3, "the page beside the box goes round: on, on but empty, hidden");
  check([h1, h2, h3].map((x) => x.words).join() === "Chapter header block on,Chapter header block on, empty,Chapter header block hidden", `the words say how it is (${[h1, h2, h3].map((x) => x.words).join("; ")})`);
  check(h1.bracket === "rgb(76, 155, 255)" && h2.bracket === h1.bracket && h3.bracket !== h1.bracket && h1.ink === h1.bracket && h1.eye !== h2.eye && h2.eye === h3.eye, "blue brackets while the header has its place, with an eye of the same blue");
  check(h1.blues === 1 && h2.blues === 1 && h3.blues === 0 && [h1, h2, h3].every((x) => x.fits), "only the brackets are blue in the page, which is as tall as the box");
  await eye(); check((await hdr()).state === "hidden", "a click on the box hides the header"); await eye(); check((await hdr()).state === "on", "and shows it");
  check(!(await page.$("#ed-above .sb-panel .lk-fields")), "no settings for the look of a chapter are among its options");
  const inToc = () => ev(() => document.querySelector('[data-option="title"] #sb-toc').getAttribute("aria-pressed")); await page.click("#sb-toc"); await sleep(400);
  check(await inToc() === "false", "the list button leaves a chapter out of the contents"); check(await page.$eval("#sb-toc", (e) => e.title) === "Not included in Table of Contents", "and says so"); await page.click("#sb-toc"); await sleep(400); check(await inToc() === "true", "and lists it again"); check(await page.$eval("#sb-toc", (e) => e.title) === "Included in Table of Contents", "with its tooltip");
  await page.click('.sb-names [data-add="author"]'); await sleep(300); await page.keyboard.type("Ann Tide"); await sleep(400);
  check(await page.$eval("#ed-author", (e) => !e.hidden && e.value) === "Ann Tide", "an author can be added, and shows on the page");
  await page.click('.sb-names [data-add="icon"]'); await sleep(300); await page.click("#sb-icon"); await sleep(300);
  check((await page.$$(".icon-panel .ch")).length > 250, `the icon library has ${(await page.$$(".icon-panel .ch")).length} drawings`); await shot("1c-icon-library");
  await page.keyboard.type("harbour"); await sleep(200); check((await page.$$eval(".icon-panel .ch", (l) => l.map((b) => b.dataset.icon))).includes("anchor"), "a search finds icons by what they are about");
  await page.keyboard.press("Escape"); check(!(await page.$(".icon-panel")), "Escape closes the library"); await page.click("#sb-icon"); await sleep(300);
  await page.click('.icon-panel [data-icon="anchor"]'); await sleep(400); check(!(await page.$(".icon-panel")), "a click takes one and closes the library");
  check(await page.$("#ed-icon:not([hidden]) svg"), "an icon can be added"); await settle();
  await page.click("#sb-icon-upload"); await sleep(1200); check(await page.$("#ed-icon img") && await page.$(".sb-icon-now img"), "an image can be uploaded in its place"); await settle();
  check(await printed("Ann Tide"), "the printed chapter has its author"); await shot("1b-chapter-options");
  // The heading's parts one by one: a hidden one keeps its space; the whole block hidden, the text starts at the top.
  const first = async () => { await settle(); for (const f of page.frames()) { const r = await f.evaluate((x) => {
    const sec = innerWidth > 100 && document.querySelector(".pagedjs_pages") && getComputedStyle(frameElement).visibility !== "hidden" && [...document.querySelectorAll(".pagedjs_pages section")].find((e) => (e.dataset.id || e.id) === x);
    if (!sec) return null; const top = sec.closest(".pagedjs_page_content").getBoundingClientRect().top, t = sec.querySelector(".lb-title"), p = sec.querySelector(".lb-body p");
    return { text: Math.round(p.getBoundingClientRect().top - top), title: t ? getComputedStyle(t).visibility : "none" };
  }, ch).catch(() => null); if (r) return r; } };
  const whole = await first(); await page.click("#sb-eye-title"); const blank = await first();
  check(whole.title === "visible" && blank.title === "hidden" && Math.abs(blank.text - whole.text) <= 1, `a hidden title leaves its space (${JSON.stringify([whole, blank])})`);
  check(await ev(() => document.querySelector("#ed-title").classList.contains("unseen") && document.querySelector("#sb-name").value.length > 3), "and keeps its words, greyed on the page"); await shot("1d-title-hidden");
  await page.click("#sb-page"); const empty = await first();
  check(empty.title === "hidden" && Math.abs(empty.text - whole.text) <= 1, `an empty header keeps its whole space (${JSON.stringify([whole, empty])})`);
  let visible = "none"; for (const f of page.frames()) visible = await f.evaluate((x) => { const sec = innerWidth > 100 && document.querySelector(".pagedjs_pages") && getComputedStyle(frameElement).visibility !== "hidden" && [...document.querySelectorAll(".pagedjs_pages section")].find((e) => (e.dataset.id || e.id) === x); return sec ? [...sec.querySelectorAll("header, header *")].filter((e) => getComputedStyle(e).visibility !== "hidden").length : null; }, ch).catch(() => null) ?? visible;
  check(visible === 0, "with nothing in it to be seen, the number included"); await shot("1d2-block-empty"); await page.click("#sb-heading"); await sleep(300);
  await page.click("#sb-heading"); const none = await first();
  check(none.title === "none" && none.text < 12, `the whole block hidden, the text starts at the top of the page (${JSON.stringify(none)})`);
  check(await ev(() => [...document.querySelectorAll(".sb-names button[id^=sb-eye-]")].every((b) => b.disabled && b.getAttribute("aria-pressed") === "false")), "the eyes of its parts are closed and wait"); await shot("1e-block-hidden");
  await page.click("#sb-heading"); await sleep(400);
  check(await ev(() => ["title", "author", "icon"].map((x) => document.querySelector(`#sb-eye-${x}`).getAttribute("aria-pressed")).join()) === "false,true,true", "back again, each part is as it was"); await page.click("#sb-eye-title"); await sleep(300);
  // The icon library's second tab, and a search over both.
  await page.click("#sb-icon"); await sleep(300); await page.click('[data-tab="Classic"]'); await sleep(300);
  check(await ev(() => document.querySelectorAll(".icon-panel .ch-classic .ch").length > 80 && !document.querySelector(".icon-panel .ch-modern")), "the Classic tab has its own drawings"); await shot("1f-classic");
  await page.click(".icon-panel input"); await page.keyboard.type("ship"); await sleep(300);
  check(await ev(() => !!document.querySelector('.ch-modern [data-icon="ship"]') && !!document.querySelector('.ch-classic [data-icon="classic-ship"]')), "a search finds drawings of both tabs");
  await page.click('[data-icon="classic-ship"]'); await settle();
  let woodcut = false; for (const f of page.frames()) woodcut ||= await f.evaluate(() => [...document.querySelectorAll('.pagedjs_pages .lb-head-icon svg[fill="currentColor"]')].some((e) => e.getBoundingClientRect().height > 30)).catch(() => false);
  check(woodcut, "a woodcut stands on the page, larger than a line drawing"); await page.click('#sb-icon'); await sleep(300); await page.click('[data-tab="Modern"]'); await sleep(200); await page.click(`.icon-panel .ch-modern [data-icon]`); await sleep(300);

  // At rest the bar shows only the kind of section; pointing at it, or opening something from it, shows the rest.
  const seen = () => ev(() => [".sb-kind-ico", ".sb-templates", ".sb-end", ".sb-type-name"].map((q) => document.querySelector(`#ed-above ${q}`)).map((e) => e ? getComputedStyle(e).opacity : "none").join());
  await page.mouse.move(700, 960); await sleep(300); check((await seen()) === "1,none,1,1", "a chapter has no template selector"); await open(id("copyright")); await page.click("#sb-custom"); await page.mouse.move(700, 960); await sleep(300); check((await seen()) === "1,1,1,1", "open options keep the whole bar in sight");
  await page.click("#sb-custom"); await sleep(200); await page.mouse.move(700, 960); await sleep(400); check((await seen()) === "1,0,0,1", `at rest only the kind of section and its icon show (${await seen()})`); await shot("1g-bar-at-rest");
  await page.hover("#sb-templates"); await sleep(400); check((await seen()) === "1,1,1,1", "pointing at it brings the rest back");

  // Favourite templates come first, and marking one doesn't take it.
  await page.click("#sb-templates"); await sleep(800);
  const row = () => ev(() => [...document.querySelectorAll(".lk-thumb")].map((b) => b.dataset.layout + (b.classList.contains("on") ? "*" : "")));
  const r0 = await row(), pick = r0[4]; await ev((x) => document.querySelector(`[data-fav="section:copyright/${x}"]`).click(), pick); await sleep(500); const r1 = await row();
  check(r1[0] === pick && r1.includes(r0.find((x) => x.endsWith("*"))) && r1.length === r0.length, `a favourite moves to the front and is not applied (${r1.slice(0, 3)})`); await shot("1h-favourite");
  check(await ev((x) => document.querySelector(`[data-fav="section:copyright/${x}"]`).getAttribute("aria-pressed"), pick) === "true", "its asterisk is filled");
  await ev((x) => document.querySelector(`[data-fav="section:copyright/${x}"]`).click(), pick); await sleep(400); check((await row()).join() === r0.join(), "a second click puts it back"); await open(ch);
  await star();
  await page.click("#sb-style"); await sleep(600); check(await page.$eval("#style-designer", (e) => !e.hidden) && /Chapter headings/.test(await page.$eval("#style-designer", (e) => e.innerText)), "the last line opens the chapter headings in the Styles tab");
  await page.click('#tabs [data-tab="contents-tab"]').catch(() => ev(() => [...document.querySelectorAll("#tabs [data-tab]")][1].click())); await sleep(400); await open(ch); await star();
  await page.click("#sb-no-icon"); await sleep(300); check(!(await page.$("#ed-icon:not([hidden])")), "and taken off again");
  await page.click('[data-add="subtitle"]'); await sleep(300); await page.keyboard.type("A beginning"); await sleep(400);
  check(await page.$eval("#ed-subtitle", (e) => !e.hidden && e.value) === "A beginning", "the Add line adds a subtitle, on the page too");
  await open(id("copyright")); check(await page.$eval("#ed-head", (e) => e.hidden), "a copyright page shows no name"); await eye(); check(await page.$eval("#ed-head", (e) => !e.hidden), "until it is shown");

  // ---- the asterisk at the end of the bar goes with the section's name, and is red only when used
  await open(ch); await page.mouse.move(700, 960); await sleep(300);
  const starLook = () => ev(() => { const b = document.querySelector("#sb-custom"), c = getComputedStyle(b).color; return c === getComputedStyle(document.querySelector("#ed-above .sb-type")).color ? "grey" : c === "rgb(164, 72, 47)" ? "red" : c; });
  const looks = []; if (await page.$("#sb-custom.on")) { await page.click("#sb-custom"); await page.mouse.move(700, 960); await sleep(300); } looks.push(await starLook()); await page.hover("#sb-custom"); await sleep(200); looks.push(await starLook()); await page.click("#sb-custom"); await page.mouse.move(700, 960); await sleep(300); looks.push(await starLook()); await page.click("#sb-custom"); await page.mouse.move(700, 960); await sleep(300); looks.push(await starLook());
  check(looks.join() === "grey,red,red,grey", `the asterisk of the bar has the grey of the name, red under the pointer and while its panel is open (${looks.join()})`);

  const edges = await ev(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(), p = r(".editor-scroll > .sheet:not(.ed-peek)"), i = r("#ed-above .sb-kind-ico"); return { name: r("#ed-above .sb-type-name").left - p.left, star: r("#sb-custom svg").right - p.right, out: i.right <= p.left && i.bottom <= p.top, room: i.left - r(".editor-scroll").left }; });
  check(Math.abs(edges.name - 12.3) < 1 && Math.abs(edges.star) < 1 && edges.out && edges.room > 6, `the name begins one letter in from the left edge of the page, its icon stands in the corner outside it, the asterisk ends at the right edge (${JSON.stringify(edges)})`);

  // ---- another type: moves to its place, keeps the words, and can be undone
  await open(ch); const words = await page.$eval("#editor .manuscript > p:nth-of-type(3)", (e) => e.textContent), before = (await rows()).map((r) => r.id).join();
  check(await page.$eval(".sb-type", (e) => !e.querySelector(".sb-down") && e.querySelector("button").title) === "Convert chapter to\u2026", "the icon of the label is the button that converts the section, without an arrow");
  const face = () => ev(() => { const see = (x) => getComputedStyle(document.querySelector(`#ed-above .sb-kind-${x}`)), b = document.querySelector("#ed-above .sb-kind-front").getBoundingClientRect(); return [see("front").stroke === "rgb(76, 155, 255)" ? "blue" : "grey", see("lines").visibility, see("behind").visibility, document.querySelectorAll("#ed-above :is(.sb-kind-brackets, .sb-kind-star)").length, b.x, b.y].join(); }), nameAt = () => page.$eval("#ed-above .sb-type-name", (e) => e.getBoundingClientRect().left);
  await page.mouse.move(700, 960); await sleep(200); const f0 = await face(), x0 = await nameAt(); await page.hover("#ed-above .sb-kind-ico"); await sleep(200);
  check(/^grey,visible,hidden,0,/.test(f0) && await face() === f0.replace("grey,visible,hidden", "blue,hidden,visible") && await nameAt() === x0, "its page stands alone, without brackets; under the pointer other pages show behind it, it is empty with a blue outline, and nothing moves");
  await page.click(".sb-type button"); await page.mouse.move(700, 960); await sleep(300); check(/^blue,hidden,visible/.test(await face()) && await ev(() => [...document.querySelectorAll(".smenu-item")].every((e) => e.querySelector("svg"))), "it stays that while its menu is open, where every type has its icon"); await shot("2-types"); const typeNames = await page.$$eval(".smenu-item .smenu-label", (l) => l.map((e) => e.textContent.trim())); check(typeNames.slice(0, 3).join() === "Chapter,Uncategorised,Part" && !typeNames.includes("Section"), `the types begin with Chapter and Uncategorised, without a plain Section (${typeNames.slice(0, 3)})`); await item("^Dedication$");
  let now = await rows(); const at = now.findIndex((r) => r.id === ch);
  check(now[at].kind === "dedication" && at > now.findIndex((r) => r.kind === "copyright") && at < now.findIndex((r) => r.kind === "toc"), "a chapter made a dedication moves to the front, before the contents");
  check(await ev((w) => document.querySelector("#editor").textContent.includes(w) && document.querySelector("#editor").textContent.includes("A beginning"), words), "with all its words, title and subtitle");
  await page.click("#toast-undo"); await sleep(600); now = await rows();
  check(now.map((r) => r.id).join() === before && now.find((r) => r.id === ch).kind === "chapter", "Undo puts it back as it was");

  // ---- drafts
  await open(ch2); const p = await ev(() => { const r = document.querySelector("#editor .manuscript > p:nth-of-type(2)").getBoundingClientRect(); return [r.x + 40, r.y + 10]; });
  const draftWords = await page.$eval("#editor .manuscript > p:nth-of-type(2)", (e) => e.textContent.trim().slice(0, 40).replace(/[.*+?^${}()|[\]\\]/g, "."));
  await page.mouse.click(...p, { button: "right" }); await sleep(600); await item("^Draft"); await settle();
  check(await page.$("#editor .tb-hidden") && await printed(draftWords) === false, "a paragraph turned into a draft stays here and leaves the book");
  await ev((x) => { const r = document.querySelector(`#nav .row[data-id="${x}"]`), b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.x + 80, clientY: b.y + 8 })); }, ch2); await sleep(400);
  await item("^Included in"); await item("^Draft"); await esc(); await settle();
  check(await ev(() => { const r = document.querySelector("#nav .row.draft"); return !!r.querySelector(".num-pill.is-draft svg") && !r.querySelector(".in-edition"); }), "a draft shows its eye in the number's circle, and only there");
  check((await rows()).find((r) => r.id === ch2).draft && await page.$eval("#editor-scroll", (e) => e.classList.contains("draft")) && await printed(all.find((r) => r.id === ch2).name + ".*went no further") === false, "so does a whole chapter, greyed in the sidebar and on the page"); await shot("3-draft");

  // ---- splitting and breaks
  const ch3 = id("chapter", 2); await open(ch3); const n0 = (await rows()).length;
  await page.click("#editor .manuscript > p:nth-of-type(3)"); await sleep(200); const text0 = await page.$$eval("#editor .manuscript", (l) => l[0].textContent.replace(/\s+/g, ""));
  await ctrl("Enter"); await sleep(400); now = await rows(); const half2 = await page.$eval("#editor .manuscript", (e) => e.textContent.replace(/\s+/g, "")), next = now[now.findIndex((r) => r.id === ch3) + 1].id;
  await open(ch3); const half1 = await page.$eval("#editor .manuscript", (e) => e.textContent.replace(/\s+/g, ""));
  check(now.length === n0 + 1 && half1 && half2 && half1 + half2 === text0, "Ctrl+Enter starts a new chapter at the caret and loses nothing");
  await ev(() => { const l = document.querySelector("#editor .manuscript").lastElementChild; const g = document.createRange(); g.selectNodeContents(l); g.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(g); }); await page.focus("#editor .manuscript"); await sleep(200);
  await ctrl("Enter"); check((await rows()).length === n0 + 2 && await page.$eval("#editor .manuscript", (e) => e.textContent.trim()) === "", "at the end of the text it starts an empty one");

  // ---- the sidebar: rename, Delete, and asking first for a folded part
  await ev((x) => document.querySelector(`#nav .row[data-id="${x}"] .name`).dispatchEvent(new MouseEvent("dblclick", { bubbles: true })), next); await sleep(300);
  await ctrl("a"); await page.keyboard.type("Second half"); await press("Delete", "Enter"); await sleep(300);
  check((await rows()).find((r) => r.id === next)?.name === "Second half", "a name can be typed over in the sidebar; Delete there only deletes letters");
  await open(next); await ev((x) => document.querySelector(`#nav .row[data-id="${x}"]`).focus(), next); await press("Delete"); await sleep(300);
  check(!(await rows()).some((r) => r.id === next) && /Deleted/.test(await toast()), "the Delete key deletes the entry"); await page.click("#toast-undo"); await sleep(500);
  check((await rows()).some((r) => r.id === next), "and Undo brings it back");
  const part = id("part"); await page.click(`#nav .row[data-id="${part}"] .twist`); await sleep(300); await page.click(`#nav .row[data-id="${part}"] .name`); await sleep(400); await press("Delete"); await sleep(300);
  check(/\d+ items? with [\d,]+ words/.test(await page.$eval("#confirm-box", (e) => e.innerText)), "a folded part asks first, with the number of items and words"); await shot("4-confirm");
  const n1 = (await rows()).length; await press("Escape"); check((await rows()).length === n1 && !(await page.$("#confirm-box")), "Escape keeps it");

  // ---- numbers stand in a column against the page icons, and the icons line up
  const cols = await ev(() => { const x = (e, k) => Math.round(e.getBoundingClientRect()[k] * 10) / 10, by = {}; for (const r of document.querySelectorAll("#nav .row[data-id]")) { const p = r.querySelector(".num-pill"), i = r.querySelector(".start-ico"), g = r.querySelector(".grip"); (by[r.dataset.depth] ??= []).push([x(i, "left"), p ? x(i, "left") - x(p, "right") : null, p ? x(p, "left") - x(g, "right") : 9]); } return Object.values(by); });
  check(cols.every((l) => l.every((v) => v[0] === l[0][0] && (v[1] === null || Math.abs(v[1] - 2) < 0.3) && v[2] >= 0)), `chapter numbers stand flush against the page icons, clear of the handle (${cols.map((l) => l[0][0])})`);

  // ---- clicking a number: numbered, unnumbered, hidden, and round again
  const mark = (x) => ev((x) => { const r = document.querySelector(`#nav .row[data-id="${x}"]`), p = r.querySelector(".num-pill"); return `${p.matches(".off") ? (p.querySelector(".no-number") ? "circle" : "nothing") : p.querySelector("svg") ? (r.classList.contains("draft") ? "hidden" : "shown") : p.textContent}${r.querySelector(".in-edition") ? " one edition" : ""}`; }, x);
  const hit = async (x) => { await ev((x) => document.querySelector(`#nav .row[data-id="${x}"] .num-pill`).click(), x); await sleep(400); };
  const undo = async () => { await page.click("#toast-undo"); await sleep(400); };
  await ev((x) => { const r = document.querySelector(`#nav .row[data-id="${x}"]`), b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.x + 80, clientY: b.y + 8 })); }, ch3); await sleep(400);
  await item("^Included in"); await item("^Print only"); await esc();
  const turn = [await mark(ch3)]; for (let i = 0; i < 3; i++) { await hit(ch3); turn.push(await mark(ch3)); }
  check(/^\d+ one edition$/.test(turn[0]) && turn[1] === "circle one edition" && turn[2] === "hidden" && turn[3] === turn[0], `clicking a number goes round, and Print only comes back (${turn.join(", ")})`);
  await hit(ch3); await undo(); const u1 = await mark(ch3); await hit(ch3); await hit(ch3); await undo(); const u2 = await mark(ch3); await hit(ch3); await hit(ch3); await undo(); const u3 = await mark(ch3); await hit(ch3);
  check(u1 === turn[0] && u2 === turn[1] && u3 === turn[2] && await mark(ch3) === turn[0], `each of the three clicks can be undone (${[u1, u2, u3].join(", ")})`);
  const ack = id("acknowledgements"), e0 = await mark(ack); await hit(ack); const e1 = await mark(ack); await hit(ack);
  check(e0 === "shown" && e1 === "hidden" && await mark(ack) === "shown", "a section without a number is only hidden and shown");
  const kids = async () => (await rows()).map((r) => (r.draft ? 1 : 0)).join(""), k0 = await kids(); await hit(part); const k1 = await kids(); await hit(part);
  check(k1 !== k0 && await kids() === k0, `a part takes what is in it along, and a draft in it stays a draft (${k0}, ${k1})`);

  // ---- a new chapter from the gap above a page: in the sidebar, while the editor stays where it is
  const names = async () => (await rows()).map((r) => r.name), below = (await rows()).filter((r) => r.kind === "chapter")[1].id;
  await open(below); await page.click("#editor p"); await sleep(200); await ev(() => { document.querySelector("#editor-scroll").scrollTop = 12; }); await sleep(200);
  const still = () => ev(() => [document.querySelector("#nav .row.active").dataset.id, document.querySelector("#editor").getBoundingClientRect().top, document.activeElement.closest("#editor") ? "caret" : "no caret", getSelection().anchorOffset]);
  // A page scrolls by whole pixels, so up to one is no move.
  const same = (a, b) => a.every((x, i) => (typeof x === "number" ? Math.abs(x - b[i]) <= 1 : x === b[i]));
  const seenGap = () => page.$eval("#ed-gap .ed-gap-in", (e) => Number(getComputedStyle(e).opacity));
  await page.mouse.move(900, 900); await sleep(300); const gapRest = await seenGap(); await page.hover("#ed-gap"); await sleep(300);
  const gapWide = await ev(() => Math.abs(document.querySelector("#ed-gap .ed-gap-in").getBoundingClientRect().width - document.querySelector("#editor-scroll > .sheet:not(.ed-peek)").getBoundingClientRect().width));
  check(gapRest === 0 && await seenGap() === 1 && gapWide < 3 && await page.$eval("#ed-gap", (e) => e.innerText.trim()) === "Insert new chapter" && !(await page.$("#sb-add")), "the gap above the bar shows a dotted bar as wide as the page, only under the pointer");
  const gapN0 = await rows(), gapS0 = await still(); await page.click("#ed-gap"); await sleep(250);
  const gapN1 = await rows(), gapAt = gapN0.findIndex((r) => r.id === below), gapLit = await ev(() => document.querySelector("#nav .row.fresh")?.dataset.id);
  check(gapN1.length === gapN0.length + 1 && gapN1[gapAt].name === "Unnamed chapter" && gapN1[gapAt + 1].id === below && gapLit === gapN1[gapAt].id, `a new chapter stands above it in the sidebar, lit up (${gapN1[gapAt].name})`);
  await settle(); check(same(await still(), gapS0), `the editor has not moved (${gapS0} / ${await still()})`);
  check(!(await page.$("#nav .row.fresh")) || await ev(() => getComputedStyle(document.querySelector("#nav .row.fresh")).backgroundColor !== "rgb(207, 227, 255)"), "the light goes out again");
  check(/Unnamed chapter/.test(await page.$eval("#ed-peek-prev", (e) => e.title)), "the page above is now the new chapter");
  await page.click("#toast-undo"); await sleep(500); check((await names()).join() === gapN0.map((r) => r.name).join() && same(await still(), gapS0), "undo takes it out and the editor stays put");
  await page.click("#ed-gap"); await sleep(500); await ev(() => { document.querySelector("#editor-scroll").scrollTop = 0; }); await page.click("#ed-peek-prev"); await sleep(600);
  check(await ev(() => document.querySelector("#nav .row.active .name").textContent) === "Unnamed chapter", "a click on the page above opens it");
  await page.click("#editor"); await page.keyboard.type("Words."); await page.click("#toast-undo").catch(() => {}); await sleep(600);
  check((await rows()).length === gapN0.length && await page.$("#nav .row.active"), "undo while it is open goes to its neighbour");
  const where = async (at) => { const l = await rows(), i = l.findIndex(at); await open(l[i].id); await page.click("#ed-gap"); await sleep(400); const m = await rows(), k = m.findIndex((r) => !l.some((x) => x.id === r.id)); const out = [m[k - 1].kind, m[k + 1].kind, m.length - l.length, m[k + 1].name]; const words = await toast(); await page.click("#toast-undo"); await sleep(400); return [...out, words]; };
  const gapFr = await where((r) => r.kind === "copyright"), gapBk = await where((r, i, l) => i > l.findLastIndex((x) => x.kind === "chapter" || x.kind === "part") + 1), gapPt = await where((r) => r.kind === "part");
  check(/^(part|volume|chapter)$/.test(gapFr[1]) && /before the first chapter/.test(gapFr[4]) && gapFr[2] === 1, `above front matter it goes before the first chapter (${gapFr})`);
  check(gapBk[0] === "chapter" && gapBk[3] === (await ev(() => { const g = [...document.querySelectorAll("#nav .tree")].at(-1); return g.querySelector(".row[data-id] .name").textContent.trim(); })) && /after the last chapter/.test(gapBk[4]) && gapBk[2] === 1, `above back matter it goes after the last chapter (${gapBk})`);
  check(gapPt[1] === "part" && gapPt[2] === 1, `above a part it goes before the part (${gapPt})`);

  // ---- continuous mode: labels everywhere, settings only on the open one
  await page.click("#view-continuous"); await sleep(700);
  const c = await ev(() => [document.querySelectorAll(".cont-item").length, document.querySelectorAll(".cont-item .sb-type").length, document.querySelectorAll(".sb-rows").length, document.querySelectorAll(".cont-item :is(.sb-templates, .sb-name)").length]);
  check(c[0] > 5 && c[0] === c[1] && c[2] === 1 && c[3] === 0, `every page has its label, only the open one its settings (${c})`);
  await ev(() => [...document.querySelectorAll(".cont-item .sb-type button")].find((b) => b.getClientRects().length).click()); await sleep(300); check((await page.$$(".smenu-item")).length > 5, "a label in the continuous book opens the same menu"); await esc();
  await open(below); await page.click("#editor p"); await sleep(300); const c0 = await still(), l0 = (await rows()).length;
  await page.hover("#ed-gap"); await page.click("#ed-gap"); await sleep(600); const l1 = await rows();
  check(l1.length === l0 + 1 && same(await still(), c0) && await ev((x) => document.querySelector(`.cont-item[data-id="${x}"]`)?.nextElementSibling === null, l1[l1.findIndex((r) => r.id === below) - 1].id), `in the continuous book the chapter appears above the open one, which stays put (${c0} / ${await still()})`);
  await settle(); check(same(await still(), c0), "also once the preview is ready"); await page.click("#toast-undo"); await sleep(500); check((await rows()).length === l0 && same(await still(), c0), "and undo leaves it there");
  const other = await ev(() => { const v = document.querySelector("#editor-scroll"), g = document.querySelector("#ed-after .cont-item:nth-child(2) .ed-gap"); v.scrollTop += g.getBoundingClientRect().top - v.getBoundingClientRect().top - 200; return g.dataset.above; }); await sleep(300);
  const topOf = () => ev((x) => Math.round(document.querySelector(`.cont-item[data-id="${x}"]`).getBoundingClientRect().top), other), t0 = await topOf(); await page.click(`.ed-gap[data-above="${other}"]`); await sleep(500); const l2 = await rows();
  check(l2[l2.findIndex((r) => r.id === other) - 1].name === "Unnamed chapter" && await page.$eval("#nav .row.active", (e) => e.dataset.id) === below, `every gap in the continuous book has it (${t0}, ${await topOf()})`); await page.click("#toast-undo"); await sleep(400);
  await open(id("acknowledgements")); const far = await ev(() => { const v = document.querySelector("#editor-scroll"), d = document.querySelector("#ed-above").getBoundingClientRect().top - v.getBoundingClientRect().top; return [Math.round(d), Math.round(v.scrollHeight - v.clientHeight - v.scrollTop)]; });
  check(far[0] > -5 && (far[0] < 80 || far[1] < 3), `choosing an entry in the sidebar scrolls to it (${far})`); await shot("5-continuous");
} finally {
  await browser.disconnect();
  proc.kill();
}
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
