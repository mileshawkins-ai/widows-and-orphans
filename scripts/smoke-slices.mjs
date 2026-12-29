// Smoke test for slices (the places between blocks), gaps made with Enter, and scene headers.
// Usage: xvfb-run -a node scripts/smoke-slices.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.rmSync(path.join(outDir, "profile"), { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", "--remote-debugging-port=9391", `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9391", defaultViewport: null }).catch(() => undefined); }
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
  const M = "#editor .manuscript";
  const order = () => page.$$eval(`${M} > *`, (l) => l.map((e) => (e.matches(".ed-spacer") ? `[${e.dataset.size}]` : e.matches(".tb-look-scene") ? `{${[...e.querySelectorAll("p")].map((p) => p.textContent).join("/")}}` : e.matches(".tblock") ? `(${e.querySelectorAll("p").length})` : e.matches(".ed-divider") ? "---" : e.matches(".scene-break") ? "***" : e.matches(".page-break") ? "PAGE" : e.matches("h2, h3, h4") ? "h" : e.textContent.trim() ? "p" : "_")).join(" "));
  const start = await order(), text = () => page.$eval(M, (e) => e.textContent.length);
  const rect = (sel) => page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height, b: r.bottom }; });
  const nth = (n) => `${M} > :nth-child(${n})`;
  const between = async (n) => { const a = await rect(nth(n)), b = await rect(nth(n + 1)); return { x: a.x + a.w / 2, y: (a.b + b.y) / 2 }; };
  const key = async (...k) => { for (const x of k) { await page.keyboard.press(x); await sleep(70); } };
  const undoAll = async () => { for (let i = 0; i < 12 && (await order()) !== start; i++) { await page.keyboard.down("Control"); await key("z"); await page.keyboard.up("Control"); } check(await order() === start, "undo brings the chapter back"); };
  const active = () => page.evaluate(() => { const m = document.querySelector(".slice-mark.active"); if (!m || m.hidden) return null; const r = m.getBoundingClientRect(); return { y: r.y, h: r.height, w: r.width, c: getComputedStyle(m).backgroundColor }; });
  const caret = (n, end = false) => page.evaluate(([sel, end]) => { const p = document.querySelector(sel), g = document.createRange(); g.selectNodeContents(p); g.collapse(!end); const s = getSelection(); s.removeAllRanges(); s.addRange(g); p.closest(".ProseMirror").focus(); }, [nth(n), end]).then(() => sleep(120));
  const inBlock = () => page.evaluate(() => { let e = getSelection().anchorNode; e = e?.nodeType === 1 ? e : e?.parentElement; const top = e?.closest("#editor .manuscript > *"); return top ? [...top.parentElement.children].indexOf(top) + 1 : 0; });
  const items = (level = 0) => page.$$eval(`.smenu[data-level="${level}"] .smenu-item`, (l) => l.map((e) => (e.querySelector(".smenu-label") ?? e).textContent.trim()));
  const pick = async (...path) => { for (const [i, name] of path.entries()) {
    const h = await page.evaluateHandle(([i, name]) => [...document.querySelectorAll(`.smenu[data-level="${i}"] .smenu-item`)].find((e) => e.textContent.includes(name)), [i, name]);
    if (!h.asElement()) throw new Error(`no "${name}" in the menu: ${(await items(i)).join(", ")}`);
    await h.hover(); await sleep(260); if (i === path.length - 1) { await h.evaluate((e) => e.click()); await sleep(250); } } };
  await page.evaluate(() => document.querySelector("#editor .manuscript").scrollIntoView({ block: "start" })); await sleep(300);

  // Asleep, hovered, active.
  check(!(await page.$(".ed-divider[data-look=slice]")) && await page.$eval(".slice-hot", (e) => e.hidden) && !(await active()), "no slice is seen until the pointer is on it");
  const g1 = await between(1);
  await page.mouse.move(g1.x, g1.y + 40); await page.mouse.move(g1.x, g1.y); await sleep(200);
  const hot = await page.$eval(".slice-hot", (e) => { const s = getComputedStyle(e, "::before"); return { hidden: e.hidden, h: s.height, c: s.backgroundColor, w: e.getBoundingClientRect().width }; });
  check(!hot.hidden && hot.h === "1px" && hot.w > 300, `a one-pixel light grey line under the pointer (${JSON.stringify(hot)})`);
  await shot("1-hover");
  await page.mouse.click(g1.x, g1.y); await sleep(200);
  const on = await active();
  check(on && on.h === 1 && on.c === "rgb(76, 155, 255)" && Math.abs(on.y - g1.y) < 3, `a click makes it blue (${JSON.stringify(on)})`);
  check(await order() === start, "an active slice changes nothing in the text");
  await page.mouse.move(5, 5); await shot("2-active");

  // The arrow keys pass through it.
  await key("ArrowDown"); check(!(await active()) && await inBlock() === 2, "Down goes from the slice into the paragraph below");
  await key("ArrowUp"); check(await active(), "Up goes back onto the slice");
  await key("ArrowUp"); check(!(await active()) && await inBlock() === 1, "and Up again into the paragraph above");
  await key("ArrowRight"); let n = 0; await caret(1, true);
  await key("ArrowRight"); check(await active(), "Right at the end of a paragraph reaches the slice");
  await key("ArrowRight"); check(!(await active()) && await inBlock() === 2, "and Right again the next paragraph");
  await key("ArrowLeft"); check(await active(), "Left at its start goes back to the slice");
  await key("ArrowLeft"); check(await inBlock() === 1, "and Left again to the end of the one above");
  // All the way down the chapter and up: never stuck.
  await caret(1); let last = 0, stuck = 0, seen = 0;
  for (let i = 0; i < 60; i++) { await key("ArrowDown"); const a = await active(), b = await page.$(`${M} .ProseMirror-selectednode`) ? last : await inBlock(); if (a) seen++; if (!a && b < last) { stuck++; console.log("   back from", last, "to", b); } if (!a) last = b; }
  check(!stuck && seen >= 3, `Down goes on through text and slices (${seen} slices, block ${last})`);

  // Enter: gaps, larger each time, then the smallest again.
  await caret(1, true); await key("ArrowRight", "Enter");
  check((await order()).startsWith("p [2.5] p"), `Enter on a slice makes a gap larger than an empty line (${(await order()).slice(0, 20)})`);
  await page.evaluate(() => { document.getElementById("editor-scroll").scrollTop -= 160; }); await shot("3-gap");
  const sizes = []; for (let i = 0; i < 6; i++) { await key("Enter"); sizes.push((await order()).match(/\[(.*?)\]/)[1]); }
  check(sizes.join() === "4,0.35,1,1.5,2.5,4", `each further Enter takes the next size, round and round (${sizes})`);
  await key("ArrowDown"); check(await inBlock() === 3, "Down leaves the gap");
  await undoAll();
  await caret(1, true); await key("ArrowRight"); await page.keyboard.type("New"); await sleep(100);
  check((await page.$eval(nth(2), (e) => e.textContent)) === "New", "writing on a slice starts a paragraph there"); await undoAll();
  // Writing in a gap that is selected makes it a text block with all that was written.
  await caret(1, true); await key("ArrowRight", "Enter"); await sleep(150); { const gap = (await order()).split(" ").slice(0, 3).join(" "); await page.keyboard.type("New words"); await sleep(150);
    const b = await page.$eval(nth(2), (e) => ({ block: e.matches(".tblock"), kind: e.dataset.kind, text: e.querySelector("p")?.textContent })); check(/^p \[.+\] p$/.test(gap) && b.block && b.kind === "text" && b.text === "New words" && !(await page.$(`${M} .ed-spacer`)), `writing in a gap makes it a text block (${gap}: ${JSON.stringify(b)})`); await shot("3b-gap-to-text-block"); }
  await undoAll(); check(await order() === start, "and Undo takes it all back");
  await caret(1, true); await key("ArrowRight", "Backspace"); check(await order() === start && await inBlock() === 1, "Backspace on a slice deletes nothing");

  // One empty line at most.
  await caret(1, true); await key("Enter");
  check((await order()).startsWith("p _ p"), "Enter at the end of a paragraph makes a new one");
  await key("Enter", "Enter", "Enter", "Enter"); await page.keyboard.type("Next"); await sleep(100);
  check((await order()).startsWith("p _ p p") , `however many Enters, one empty line is left (${(await order()).slice(0, 20)})`);
  await key("ArrowUp", "ArrowUp", "ArrowUp"); await undoAll();
  await caret(1, true); await key("Enter", "Enter", "Enter"); await key("ArrowDown", "ArrowDown", "ArrowDown"); await sleep(150);
  check((await order()).startsWith("p _ p") && !(await order()).startsWith("p _ _"), `an unused second empty line goes when the caret leaves (${(await order()).slice(0, 20)})`); await undoAll();
  await caret(2); await key("Enter", "Enter", "Enter"); check((await order()).startsWith("p _ p") && !(await order()).startsWith("p _ _"), `Enter at the start of a paragraph too (${(await order()).slice(0, 20)})`); await undoAll();

  // The menu, asleep and active.
  await page.evaluate(() => document.querySelector("#editor .manuscript").scrollIntoView({ block: "start" })); await sleep(300);
  const menu = async (at) => { await page.mouse.move(at.x, at.y + 30); await page.mouse.move(at.x, at.y); await sleep(200); await page.mouse.click(at.x, at.y, { button: "right" }); await sleep(300); };
  let at = await between(1); await menu(at);
  check((await items()).join() === "Convert to gap,Convert to break,Convert to line or ornament,Convert to scene,Block", `its menu (${(await items()).join()})`);
  await page.mouse.move(at.x + 30, at.y + 100); { const h = await page.evaluateHandle(() => [...document.querySelectorAll(".smenu-item")].find((e) => e.textContent.includes("Convert to scene"))); await h.hover(); } await sleep(300);
  check(await active(), "the slice is blue while its menu is open"); await shot("4-menu");
  await pick("Convert to break", "Page break"); check((await order()).startsWith("p PAGE p"), "a page break"); await undoAll();
  await menu(await between(1)); await pick("Convert to line or ornament", "Dotted line"); check((await order()).startsWith("p --- p"), "a line"); await undoAll();
  await menu(await between(1)); await pick("Convert to line or ornament", "Three dots"); check((await order()).startsWith("p *** p"), "an ornament"); await undoAll();
  await menu(await between(1)); await pick("Convert to gap", "Large space"); check((await order()).startsWith("p [4] p"), "a gap of a chosen size");
  { const r = await rect(`${M} .ed-spacer`); await page.mouse.click(r.x + r.w / 2, r.y + r.h / 2, { button: "right" }); await sleep(300); }
  await pick("Convert to slice"); check(await order() === start && await active(), "a gap turned back into a slice is gone, and the slice is active"); await undoAll();
  await caret(1, true); await undoAll();

  // Inside a text block.
  await page.evaluate(([a, b]) => { const s = getSelection(), g = document.createRange(); g.setStart(document.querySelector(a).firstChild, 0); g.setEnd(document.querySelector(b).firstChild, 3); s.removeAllRanges(); s.addRange(g); document.querySelector("#editor .ProseMirror").focus(); }, [nth(1), nth(3)]); await sleep(150);
  await page.keyboard.down("Control"); await key("t"); await page.keyboard.up("Control"); await sleep(250);
  check((await order()).startsWith("(3) "), "a text block of three paragraphs");
  await page.evaluate((s) => { const p = document.querySelector(s).querySelectorAll("p")[0], g = document.createRange(); g.selectNodeContents(p); g.collapse(false); getSelection().removeAllRanges(); getSelection().addRange(g); }, nth(1)); await sleep(120);
  await key("ArrowDown"); check(await active(), "there is a slice between its paragraphs"); await key("Enter");
  check((await order()).startsWith("(1) [2.5] (2)"), `a gap there divides the block (${(await order()).slice(0, 24)})`); await undoAll();

  // Scene headers.
  await page.evaluate(() => document.querySelector("#editor .manuscript").scrollIntoView({ block: "start" })); await sleep(300);
  await menu(await between(1)); await pick("Convert to scene");
  check((await order()).startsWith("p {} p") && await inBlock() === 2, `an empty scene header with the caret in it (${(await order()).slice(0, 20)})`);
  const hint = await page.$eval(`${M} .tb-look-scene p`, (e) => getComputedStyle(e, "::before").content); check(/Place, time/.test(hint), `it says what to write (${hint})`); await shot("5-empty-header");
  await page.keyboard.type("London, 1987"); await key("Enter"); await sleep(100);
  check((await order()).startsWith("p {London, 1987} p") && await inBlock() === 3, "Enter goes on to the text of the scene");
  await settle(); await shot("6-header");
  await page.waitForFunction(() => [...document.querySelectorAll("iframe")].some((f) => f.contentDocument?.querySelector(".lb-tb-scene")), { timeout: 60000 }).then(() => check(true, "it is in the preview of the book"), () => check(false, "it is in the preview of the book"));
  await menu(await between(4)); await pick("Convert to scene", "Ten years later");
  check((await order()).includes("{Ten years later}"), "ready-made words");
  // From a paragraph, by the subheading menu and back.
  await undoAll(); if (!(await page.$eval("#tb-style", (e) => e.offsetWidth))) { await page.click("#tb-text"); await sleep(300); } await caret(2, true); await page.click("#tb-style"); await sleep(250); await pick("Subheading", "Scene");
  check(/^p \{.+\} p/.test(await order()), "the subheading menu makes the paragraph a scene header");
  await page.click("#tb-style"); await sleep(250); await pick("Subheading", "Subheading 1");
  check(!(await page.$(`${M} .tb-look-scene`)) && (await page.$(`${M} > h2`)), "and a subheading again"); await undoAll();
  await caret(1, true); await key("ArrowRight"); await page.keyboard.press("Escape"); await sleep(250); check(!(await active()), "Escape leaves a slice");

  // The styles tab.
  await page.evaluate(() => [...document.querySelectorAll("[role=tab], .tab")].find((e) => e.textContent.trim() === "Styles").click()); await sleep(800);
  const found = await page.evaluate(() => { const e = [...document.querySelectorAll("button, .row, a")].filter((x) => /^Scene(?! ?break)/.test(x.textContent.trim())).pop(); e?.click(); return !!e; });
  await sleep(1800); check(found, "Scene has its page in the Styles tab"); await shot("8-styles");
  check(await text() > 0, "the text is still there");
} catch (e) { failed++; console.log("FAILED -", e.stack); }
finally { await browser?.disconnect(); proc.kill(); }
console.log(failed ? `${failed} FAILED` : "all ok");
process.exit(failed ? 1 : 0);
