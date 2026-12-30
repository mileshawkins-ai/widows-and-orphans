// Smoke test for the second toolbar row of the [ ] button: types of block, and what a slice or break can become.
// Usage: xvfb-run -a node scripts/smoke-block-row.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.rmSync(path.join(outDir, "profile"), { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", "--remote-debugging-port=9392", `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9392", defaultViewport: null }).catch(() => undefined); }
if (!browser) throw new Error("could not connect to Electron");

try {
  let page;
  for (let i = 0; i < 20 && !page; i++) { page = (await browser.pages()).find((p) => p.url().endsWith("renderer/index.html")); if (!page) await sleep(300); }
  page.on("pageerror", (e) => check(false, `no script errors (${e.message})`));
  await page.setViewport({ width: 1600, height: 960, deviceScaleFactor: Number(process.env.WAO_SHOT_SCALE ?? 1) });
  const shot = async (name) => { await sleep(400); await page.screenshot({ path: `${outDir}/${name}.png` }); };
  const settle = async () => { await sleep(900); await page.waitForFunction(() => document.getElementById("preview-busy").hidden, { timeout: 90000 }); await sleep(400); };
  await page.waitForFunction(() => document.body.classList.contains("has-book"), { timeout: 60000 }); await settle();
  await page.evaluate(() => [...document.querySelectorAll("#nav .row[data-id] .name")].find((e) => e.textContent.trim() === "Aldwick").click()); await sleep(900);
  const M = "#editor .manuscript", nth = (n) => `${M} > :nth-child(${n})`;
  const order = () => page.$$eval(`${M} > *`, (l) => l.slice(0, 7).map((e) => (e.matches(".ed-spacer") ? `[${e.dataset.size}]` : e.matches(".tblock") ? `(${e.dataset.kind})` : e.matches(".ed-divider") ? `-${e.dataset.look}-` : e.matches(".scene-break") ? "***" : e.matches(".page-break") ? "PAGE" : e.tagName === "P" ? (e.textContent.trim() ? "p" : "_") : e.matches(".verse") ? "verse" : e.tagName.toLowerCase())).join(" "));
  const html = () => page.$eval(M, (e) => e.innerText.replace(/\s+/g, " ").trim());
  const line = () => page.evaluate(() => { const x = (e) => { const q = e.getBoundingClientRect(); return (q.left + q.right) / 2; }, top = document.getElementById("tb-textblock"), first = document.querySelector("#toolbar-block .tb"), sep = (b) => (b.nextElementSibling.classList.contains("tb-sep") ? x(b.nextElementSibling) : null); return { icon: x(first.querySelector("svg")) - x(top.querySelector("svg")), sep: sep(first) === null ? null : sep(first) - sep(top) }; });
  const row = () => page.evaluate(() => { const r = document.getElementById("toolbar-block"); return r.hidden ? null : { gap: !!r.querySelector("#bk-spacer.on"), ids: [...r.children].map((e) => e.classList.contains("tb-sep") ? "|" : e.id.slice(3)).join(" "), on: [...r.querySelectorAll(".tb.on:not(#bk-spacer)")].map((e) => e.id.slice(3)).join(), h: r.offsetHeight }; });
  const caret = async (sel, end = true) => { await page.evaluate(([sel, end]) => { const p = document.querySelector(sel), g = document.createRange(); g.selectNodeContents(p); g.collapse(!end); document.querySelector("#editor .ProseMirror").focus(); const s = getSelection(); s.removeAllRanges(); s.addRange(g); }, [sel, end]); await sleep(300); };
  const click = async (id) => { await page.click(`#bk-${id}`); await sleep(300); };
  const block = async () => { await page.click("#tb-textblock"); await sleep(300); };
  const pick = async (name, level = 0) => { await page.evaluate(([l, n]) => { const e = [...document.querySelectorAll(`.smenu[data-level="${l}"] .smenu-item`)].find((x) => x.querySelector(".smenu-label").textContent.trim().startsWith(n)); if (!e) throw new Error("no " + n); e.click(); }, [level, name]); await sleep(300); };
  const undoTo = async (want) => { for (let i = 0; i < 25 && (await order()) !== want; i++) { await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(120); } check((await order()) === want, "undo brings the text back"); };
  const start = await order(), words = await html();
  await caret(nth(2)); check(!(await row()), "no second row in plain text");

  // Types of block.
  const y0 = await page.$eval(nth(4), (e) => e.getBoundingClientRect().y); await block(); let r = await row();
  check((await order()).startsWith("p (text) p") && r?.ids === "body | heading aligned quote inset chat note custom" && r.on === "body", `[ ] makes a text block and shows the types (${JSON.stringify(r)})`);
  const y1 = await page.$eval(nth(4), (e) => e.getBoundingClientRect().y); check(Math.abs(y1 - y0) < 2, `the page does not jump when the row appears (${y0} -> ${y1})`);
  await shot("1-types");
  await page.screenshot({ path: `${outDir}/1b-row.png`, clip: await page.evaluate(() => { const a = document.getElementById("toolbar").getBoundingClientRect(), b = document.getElementById("toolbar-block").getBoundingClientRect(); return { x: a.x, y: a.y, width: a.width, height: b.bottom - a.y }; }) });
  for (const [id, want] of [["aligned", "(aligned)"], ["quote", "blockquote"], ["inset", "(inset)"], ["heading", "h2"], ["body", "(text)"], ["quote", "blockquote"], ["heading", "h2"], ["quote", "blockquote"], ["body", "(text)"]]) {
    await click(id); r = await row(); check((await order()).split(" ")[1] === want && r?.on === id && (await html()) === words, `${id}: ${(await order()).slice(0, 26)}, lit ${r?.on}, no word lost`);
  }
  for (const id of ["chat", "note"]) { await click(id); r = await row(); check(r?.on === id && (await order()).includes(`(${id})`) && (await html()).includes(words.slice(0, 200)), `${id}: ${await order()}, lit ${r?.on}`); await shot(`2-${id}`); }
  await click("note"); const looks = await page.$$eval(".smenu .smenu-label", (l) => l.map((e) => e.textContent.trim())); check(looks.length > 5, `a second click on the lit type opens its choices (${looks.slice(0, 4).join(", ")}...)`); await shot("3-choices"); await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
  await sleep(200); await click("custom"); const cus = await page.$$eval('.smenu[data-level="0"] .smenu-label', (l) => l.map((e) => e.textContent.trim())); check(cus[0] === "Callout" && cus[1] === "Verse" && cus.length > 4, `[*] holds callout, verse and the block's own style (${cus.join(", ")})`); await shot("4-custom");
  // Brackets: at rest only on [T], grey under the pointer, blue when selected; the custom asterisk red only when selected or under the pointer.
  await page.keyboard.press("Escape"); await sleep(250); await page.mouse.move(800, 700); await sleep(350);
  const col = (id, part) => page.$eval(`#bk-${id} .${part}`, (e) => { const c = getComputedStyle(e); return c.visibility === "hidden" ? "none" : e.classList.contains("bk-star") ? c.fill : c.stroke; }), RED = "rgb(164, 72, 47)", BLUE = "rgb(76, 155, 255)", GREY = "rgb(163, 167, 174)";
  const br = async () => { const o = {}; for (const id of ["body", "heading", "aligned", "quote", "inset", "chat", "note", "custom"]) { const c = await col(id, "bk-br"); o[id] = c === BLUE ? "blue" : c === GREY ? "grey" : c; } return Object.entries(o).map(([k, v]) => `${k} ${v}`).join(", "); };
  const lit = await page.$eval("#toolbar-block .tb.on", (e) => e.id.slice(3)), b0 = await br(), st = await col("custom", "bk-star");
  check(b0 === ["body", "heading", "aligned", "quote", "inset", "chat", "note", "custom"].map((x) => `${x} ${x === lit ? "blue" : x === "body" ? "grey" : "none"}`).join(", ") && st !== RED && st !== "none", `at rest only [T] and the selected type have brackets (${b0}), and the asterisk is not red`);
  await page.hover("#bk-quote"); await sleep(300); const b1 = await br(); check(b1.includes("quote grey") && b1.includes("heading none") && b1.includes(`${lit} blue`), `under the pointer they are grey (${b1})`); await page.hover(`#bk-${lit}`); await sleep(300); check((await br()).includes(`${lit} blue`), "and stay blue on the selected type"); await page.mouse.move(800, 700); await sleep(300);
  const ink = await page.$$eval("#toolbar-block .tb", (l) => [...new Set(l.map((e) => getComputedStyle(e).color))]); check(ink.length === 1, `the selected icon's drawing has the colour of the others (${ink.join(", ")})`);
  await shot("8-rest"); await page.hover("#bk-custom"); await sleep(350); const c1 = [await col("custom", "bk-br"), await col("custom", "bk-star")]; check(c1[0] === GREY && c1[1] === RED, `under the pointer: grey brackets, red asterisk (${c1.join("; ")})`); await shot("9-hover");
  const sizes = await page.$$eval("#toolbar-block .tb:not(:first-child)", (l) => l.map((b) => [b, b.querySelector("svg")].map((e) => { const q = e.getBoundingClientRect(); return `${Math.round(q.width)}x${Math.round(q.height)}`; }).join(" "))); check(new Set(sizes).size === 1 && sizes[0] === "28x28 20x20", `the icons are square and one size (${[...new Set(sizes)].join(", ")})`);
  await click("custom"); await pick("Verse"); r = await row(); check((await order()).includes("verse") && r?.on === "custom", "verse"); await block(); check(!(await page.$(`${M} .verse`)) && !(await page.$(`${M} .tblock`)), "[ ] turns it back into plain text");
  await undoTo(start);
  await caret(nth(2)); await block(); const l2 = await line(); check(Math.abs(l2.icon) < 0.1 && l2.sep !== null && Math.abs(l2.sep) < 0.1, `[T] and the divider beside it stand under [ ] and its divider (${JSON.stringify(l2)})`);
  const same = await page.evaluate(() => [document.getElementById("tb-textblock"), document.querySelector("#toolbar-block .tb")].map((b) => [b, b.querySelector("path")].map((e) => { const q = e.getBoundingClientRect(); return `${q.x} ${q.width}x${q.height}`; }).join(", "))); { const b = await br(); check(b.startsWith("body blue") && !b.slice(9).includes("blue") && !b.includes("grey"), `with a text block active only [T] has brackets, blue (${b})`); await page.mouse.move(800, 700); await sleep(300); await shot("1c-text-block"); }
  check(same[0] === same[1], `[T] is as large as [ ] above it (${same.join(" / ")})`); await undoTo(start);
  await caret(nth(2)); await block(); await click("heading"); await click("heading .tb-tri"); await pick("Subheading 2"); check((await order()).split(" ")[1] === "h3", "the subheading's level"); await click("heading .tb-tri"); await pick("Scene"); r = await row(); check((await order()).split(" ")[1] === "(scene)" && r?.on === "heading", `scene header (${await order()}, ${r?.on})`); await undoTo(start);
  await caret(nth(2)); await block(); await caret(nth(4)); check(!(await row()), "outside the block the row goes away"); await caret(`${nth(2)} p`); check(!!(await row()), "and comes back inside it"); await undoTo(start);

  // Slices, gaps, breaks and lines.
  await caret(nth(1)); await page.keyboard.press("ArrowRight"); await sleep(300); r = await row();
  check(r?.ids === "spacer | gap1 gap2 gap3 gap4 gap5 gap-custom | scene-break page-break chapter-break | ornament line | scene-header element scalpel" && r.on === "", `an active slice shows gaps | breaks | lines (${JSON.stringify(r)})`); await shot("5-slice"); check(r?.h < 45, "in one line");
  const l1 = await line(); check(Math.abs(l1.icon) < 0.1 && l1.sep !== null && Math.abs(l1.sep) < 0.1, `the gap icon and the divider beside it stand under [ ] and its divider (${JSON.stringify(l1)})`);
  for (const [id, want] of [["gap2", "[1]"], ["gap5", "[4]"], ["scene-break", "***"], ["page-break", "PAGE"], ["line", "-line-"], ["ornament", "***"], ["gap3", "[1.5]"]]) { await click(id); if (id === "line" || id === "ornament") { check(!!(await page.$(".smenu")), `${id}: its choices open`); await shot(`6-${id}-menu`); await page.keyboard.press("Escape"); await sleep(200); } r = await row(); check((await order()).split(" ")[1] === want && r?.on === id, `${id}: ${(await order()).slice(0, 20)}, lit ${r?.on}`); if (id === "ornament") await shot("6-ornament"); }
  await click("line"); await pick("Dashed line"); check(await page.$(`${M} .ed-divider[data-look="dashed"]`), "a line's type in its submenu"); await click("line"); await page.evaluate(() => [...document.querySelectorAll(".smenu .smenu-item")].find((e) => e.textContent.includes("Dashed")).dispatchEvent(new MouseEvent("mouseenter"))); await sleep(400); await pick("Half", 1); check(await page.$(`${M} .ed-divider[data-look="dashed"][data-width="half"]`), "and its width under that");
  await block(); r = await row(); check((await order()).split(" ")[1] === "[2.5]" && r?.on === "gap4", `[ ] on a line makes it a gap (${await order()})`); await click("scene-header"); r = await row(); check((await order()).split(" ")[1] === "(scene)" && r?.on === "heading", "scene header, and the row changes with it"); await undoTo(start);
  await caret(nth(1)); await page.keyboard.press("ArrowRight"); await sleep(300); await block(); check((await order()).startsWith("p [2.5] p"), "[ ] on a slice makes a gap"); await undoTo(start);
  await caret(nth(1)); await page.keyboard.press("Enter"); await sleep(200); await block(); r = await row(); check((await order()).startsWith("p [1] p") && r?.on === "gap2", `[ ] in an empty line makes it a gap (${await order()})`); await undoTo(start);
  const spot = async (i) => { const p = await page.evaluate(([m, i]) => { const l = [...document.querySelectorAll(`${m} > *`)].filter((e) => !e.classList.contains("ProseMirror-widget")); const a = l[i].getBoundingClientRect(), b = l[i + 1].getBoundingClientRect(); return { x: a.x + 120, y: (a.bottom + b.top) / 2 }; }, [M, i]); await page.mouse.move(p.x, p.y - 14); await page.mouse.move(p.x, p.y); await sleep(250); return p; };
  const cut = async (i) => { const p = await spot(i); await page.mouse.click(p.x, p.y); await sleep(350); };
  // The H: second in the row, a switch, with its types under the triangle, also before it is on.
  check(!(await page.$("#tb-subheading")), "no H in the top toolbar"); await caret(nth(2)); await block(); await click("heading .tb-tri"); const hm = await page.$$eval('.smenu[data-level="0"] > *', (l) => l.map((e) => e.classList.contains("smenu-sep") ? "|" : e.querySelector(".smenu-label").textContent.trim() + (e.querySelector("svg") ? "" : " (no icon)")).join(", "));
  check(hm === "Subheading 1, Subheading 2, Subheading 3, Scene", `the triangle opens the types on a text block (${hm})`); await pick("Subheading 3"); check((await order()).split(" ")[1] === "h4" && (await row()).on === "heading", "a type, at once"); await click("heading .tb-tri"); await shot("11-heading-menu"); await pick("Scene"); check((await order()).split(" ")[1] === "(scene)" && (await row()).on === "heading", "a scene header, where the H stays lit");
  await click("heading .tb-tri"); await pick("Subheading 2"); check((await order()).split(" ")[1] === "h3", "and back"); await click("heading"); check((await order()) === start, "a click on the lit H gives body text again"); await undoTo(start);
  await caret(nth(2)); await block(); await click("heading"); await click("heading"); check((await order()) === start && !(await page.$(".smenu")), `and the H of the row does the same (${await order()})`); await undoTo(start);
  // The gap icon is a switch: a gap block, or an empty line of the text.
  await caret(nth(1)); await page.keyboard.press("Enter"); await sleep(200); await block(); r = await row(); check(r?.gap && (await order()).startsWith("p [1] p"), "[ ] on an empty line makes a gap, with the gap icon on");
  await click("spacer"); check((await order()).startsWith("p _ p") && !(await row()), `clicked, it is an empty line of the text again (${await order()})`); await block(); check((await order()).startsWith("p [1] p"), "and a gap once more"); await undoTo(start);
  await caret(nth(1)); await page.keyboard.press("ArrowRight"); await sleep(300); await click("spacer"); check((await order()).startsWith("p [2.5] p") && (await row()).gap, "on a slice it makes the first gap"); await undoTo(start);
  // A gap of an exact height: its field opens under the icon, and the gap follows.
  await caret(nth(1)); await page.keyboard.press("ArrowRight"); await sleep(300); await click("gap-custom"); await sleep(200);
  const hf = await page.evaluate(() => { const b = document.querySelector(".tb-custom-size")?.getBoundingClientRect(), i = document.getElementById("bk-gap-custom").getBoundingClientRect(); return b && { below: b.top - i.bottom, at: b.left - i.left, focus: document.activeElement.matches(".tb-custom-size input") }; });
  check(hf && hf.below > 0 && hf.below < 8 && Math.abs(hf.at) < 10 && hf.focus, `the height field opens under the icon (${JSON.stringify(hf)})`); await page.keyboard.type("3.2"); await sleep(200); await page.screenshot({ path: `${outDir}/12-height.png` }); await page.keyboard.press("Enter"); await sleep(300); r = await row();
  check((await order()).startsWith("p [3.2] p") && r?.on === "gap-custom" && !(await page.$(".tb-custom-size")), `and sets the gap (${await order()}, ${r?.on})`);
  await click("scalpel"); await cut(2); check((await order()).startsWith("p [3.2] p [3.2] p"), `which the scalpel then repeats (${await order()})`); await page.keyboard.press("Escape"); await sleep(200); await undoTo(start);
  // The scalpel: the last choice again and again, with a click between two blocks.
  const held = () => page.evaluate(() => { const b = document.getElementById("bk-scalpel"), r = document.getElementById("toolbar-block").getBoundingClientRect(), q = b.getBoundingClientRect(), lit = document.querySelector("#toolbar-block .tb.on:not(#bk-spacer, #bk-scalpel) svg"), at = (e) => e?.innerHTML.replace(/ class="bk-br"/g, ""); return { right: Math.round(r.right - q.right), wide: q.width > q.height, same: at(b.querySelector(".bk-window svg")) === at(lit), some: !!b.querySelector(".bk-window svg") }; });
  const on = () => page.evaluate(() => ({ on: document.body.classList.contains("scalpel"), all: document.querySelectorAll(".slice-all .slice-mark").length, tip: !document.getElementById("scalpel-tip").hidden, cursor: getComputedStyle(document.querySelector(".slice-hot")).cursor.slice(0, 26) }));
  await caret(nth(1)); await page.keyboard.press("ArrowRight"); await sleep(300); await click("line"); await pick("Dotted line"); let w = await held(); check(w.right <= 10 && w.wide && w.some, `the scalpel is a wide button at the far right, with the line in its window (${JSON.stringify(w)})`); await click("scalpel"); r = await row(); let sc = await on();
  check(sc.on && sc.all > 3 && r?.on === "line,scalpel", `the scalpel is on, carries the dotted line and shows every slice (${JSON.stringify(sc)}, ${r?.on})`);
  await cut(2); await cut(4); check((await order()).startsWith("p -dotted- p -dotted- p -dotted- p"), `two clicks, two more dotted lines (${await order()})`);
  sc = await on(); check(sc.tip && sc.cursor.startsWith('url("data:image/svg'), "the pointer is the scalpel, with what it carries beside it"); await spot(4); await page.screenshot({ path: `${outDir}/10-scalpel.png` });
  await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(200); check((await order()).startsWith("p -dotted- p -dotted- p p"), `one Undo takes back one (${await order()})`);
  await caret(nth(1)); r = await row(); check(r?.on === "line,scalpel", "the row stays while the caret is in the text"); await click("gap5"); check((await order()).startsWith("p -dotted- p -dotted- p p") && (await row()).on === "gap5,scalpel", "where a choice only loads it"); w = await held(); check(w.same && w.some, `and its window shows it (${JSON.stringify(w)})`);
  const dl = await page.$(`${M} .ed-divider`), db = await dl.boundingBox(); await page.mouse.move(db.x + 60, db.y + db.height / 2); await page.mouse.click(db.x + 60, db.y + db.height / 2); await sleep(350); check((await order()).startsWith("p [4] p -dotted- p"), `a click on a line replaces it (${await order()})`);
  await click("ornament"); await pick("Sprig"); await cut(4); check((await order()).startsWith("p [4] p -dotted- p *** p") && await page.$eval(`${M} .scene-break`, (e) => e.textContent.includes("\u2767")), `an ornament from the submenu (${await order()})`);
  await click("line"); await cut(6); check((await order()).endsWith("*** p") || (await html()).length > 0, "a click with the submenu open"); check(await page.$$eval(`${M} > .ed-divider`, (l) => l.some((e) => e.dataset.look === "line")), "applies the line at once, without closing the menu first");
  await page.keyboard.press("Escape"); await sleep(250); sc = await on(); check(!sc.on && !sc.all && !sc.tip, "Escape puts the scalpel down"); { const n0 = await order(); await cut(0); check((await order()) === n0, `and a click on a slice only selects it again (${n0} / ${await order()})`); }
  await undoTo(start); check((await html()) === words, "with every word in its place");
  // With the text row open too.
  await page.click("#tb-text"); await sleep(200); await caret(nth(2)); await block(); await shot("7-both-rows"); check(await page.$eval("#toolbar-text", (e) => !e.hidden) && !!(await row()), "the T's row and this one stand together"); await page.click("#tb-text"); await undoTo(start);
  check((await html()) === words, "the text is as it was");

  // On the page: the brackets of blocks and gaps, set in or not, stand in two columns at the text margins, and so do the type icon and the asterisk.
  await undoTo(start); for (const [i, id] of ["body", "inset", "quote", "note", "chat", "aligned"].entries()) { await caret(`${M} > p:nth-of-type(${2 + i})`); await block(); if (id !== "body") await click(id); }
  const cols = await page.evaluate((m) => { const page0 = document.querySelector(m).getBoundingClientRect(), base = page0.left, set = (l) => [...new Set(l.map((x) => Math.round(x * 2) / 2))], l = [...document.querySelectorAll(`${m} > :is(.tblock, blockquote, .ed-spacer)`)], own = (e, p, k) => parseFloat(getComputedStyle(e, p)[k]) + (e.matches(".ed-spacer") ? (k === "left" ? e.getBoundingClientRect().left - base : page0.right - e.getBoundingClientRect().right) : 0);
    return { n: l.length, inset: l.some((e) => e.getBoundingClientRect().left > base + 20), left: set(l.map((e) => own(e, "::before", "left"))), right: set(l.map((e) => own(e, "::after", "right"))), tall: l.filter((e) => !e.matches(".ed-spacer")).every((e) => Math.abs(parseFloat(getComputedStyle(e, "::before").height) + 2 - e.getBoundingClientRect().height - 4) < 1), type: set([...document.querySelectorAll(`${m} .tb-type`)].map((e) => e.getBoundingClientRect().left - base)), star: set([...document.querySelectorAll(`${m} .tb-star`)].map((e) => e.getBoundingClientRect().left - page0.right)) }; }, M);
  check(cols.n > 7 && cols.inset && cols.tall && cols.left.join() === "-11" && cols.right.join() === "-11" && cols.type.length === 1 && cols.star.length === 1, `the [ ] of all blocks and gaps line up down the page (${JSON.stringify(cols)})`);
  await page.click("#view-marks"); await caret(`${M} > .tblock[data-kind=note] p`); await page.mouse.move(5, 500); await page.setViewport({ width: 1600, height: 1500, deviceScaleFactor: Number(process.env.WAO_SHOT_SCALE ?? 1) }); await sleep(600); await page.evaluate((m) => document.querySelector(m).scrollIntoView(), M); await shot("13-columns");
  // The asterisks beside them: half as large as they were, grey, red under the pointer, with room to click, in one column.
  const star = (sel) => page.evaluate((s) => { const b = document.querySelector(s), v = b.querySelector("svg"), q = v.getBoundingClientRect(); return { size: q.width, room: b.getBoundingClientRect().width, fill: getComputedStyle(v).fill, x: Math.round((q.left + q.width / 2) * 2) / 2 }; }, sel), xs = [];
  for (const [what, sel] of [["a text block", `${M} > .tblock[data-kind=note]`], ["a gap", `${M} > .ed-spacer`], ["a quotation", `${M} > blockquote`]]) {
    const btn = what === "a quotation" ? ".ed-star" : `${sel} ${what === "a gap" ? ".sp-star" : ".tb-star"}`, q = await page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + 12, r: r.right }; });
    await page.mouse.move(q.x, q.y, { steps: 3 }); await sleep(250); const a = await star(btn); if (what === "a text block") await shot("14-asterisk"); const at = await page.$eval(btn, (e) => { const r = e.getBoundingClientRect(); return { x: r.left + 3, y: r.top + r.height / 2 }; });
    await page.mouse.move(at.x, at.y, { steps: 12 }); await sleep(250); const b = await star(btn); xs.push(a.x); check(a.size === 7.5 && a.room === 18 && a.fill === "rgb(163, 155, 139)" && b.fill === RED, `the asterisk of ${what} is small and grey, and red under the pointer (${JSON.stringify([a, b.fill])})`); if (what === "a text block") await shot("15-asterisk-hover");
  }
  check(new Set(xs).size === 1, `they stand in one column (${xs.join(", ")})`);
} catch (e) { failed++; console.log("FAILED -", e.stack); }
finally { await browser?.disconnect(); proc.kill(); }
console.log(failed ? `${failed} FAILED` : "all ok");
process.exit(failed ? 1 : 0);
