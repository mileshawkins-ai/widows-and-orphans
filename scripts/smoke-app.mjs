// Smoke test for the desktop app: launches Electron with remote debugging, opens a
// manuscript, and drives the three panels: navigator (move, nest, settings),
// editor (typing, formatting, caret-following preview), preview views, Book and
// Styles tabs, project save, and both exports. Takes screenshots along the way.
// Usage (Linux CI/dev): xvfb-run node scripts/smoke-app.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";
import JSZip from "jszip";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.mkdirSync(outDir, { recursive: true });
// WAO_APP_BIN tests a packaged build instead of the development copy.
const packaged = process.env.WAO_APP_BIN;
const electron = packaged ?? path.resolve("node_modules/electron/dist/electron" + (process.platform === "win32" ? ".exe" : ""));
const args = [...(packaged ? [] : ["."]), "--no-sandbox", "--remote-debugging-port=9333", `--user-data-dir=${path.join(outDir, "profile")}`, docx];
const proc = spawn(electron, args, {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir, WAO_TEST_IMAGE: path.resolve("build/icon.png") },
  stdio: ["ignore", "inherit", "inherit"],
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (cond, msg) => { if (!cond) throw new Error(`FAILED: ${msg}`); console.log(`ok - ${msg}`); };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9333", defaultViewport: null }).catch(() => undefined); }
if (!browser) throw new Error("could not connect to Electron");

try {
  let page;
  for (let i = 0; i < 20 && !page; i++) { page = (await browser.pages()).find((p) => p.url().endsWith("renderer/index.html")); if (!page) await sleep(300); }
  await page.setViewport({ width: 1600, height: 960, deviceScaleFactor: Number(process.env.WAO_SHOT_SCALE ?? 1) });
  const shot = async (name) => { await sleep(500); await page.screenshot({ path: `${outDir}/${name}.png` }); console.log("screenshot", name); };
  const idle = () => page.waitForFunction(() => document.getElementById("preview-busy").hidden, { timeout: 90000 });
  const nextLayout = () => page.evaluate(() => new Promise((res) => {
    const h = (e) => { if (e.data?.type === "wao-layout-done") { removeEventListener("message", h); res(e.data.pages); } };
    addEventListener("message", h);
    // An edit that leaves the printed book unchanged lays nothing out.
    setTimeout(() => { removeEventListener("message", h); res("unchanged"); }, 30000);
  }));
  const pageInfo = () => page.$eval("#pg-label", (e) => e.dataset.info);

  // The manuscript was passed on the command line ("Open with"), so it loads by itself.
  await page.waitForFunction(() => document.body.classList.contains("has-book"), { timeout: 60000 });
  await idle();
  await sleep(800);
  console.log("stats:", await page.$eval("#stats", (e) => e.textContent));
  console.log("status bar:", await page.$eval("#sb-book", (e) => e.textContent), "|", await page.$eval("#sb-section", (e) => e.textContent));
  check(/\d words/.test(await page.$eval("#sb-book", (e) => e.textContent)) && /\d words/.test(await page.$eval("#sb-section", (e) => e.textContent)), "status bar shows book and section word counts");
  check(await page.$("#editor-scroll .page-tag:not([hidden]) svg"), "a left/right page icon sits beside the editor sheet");
  check(await page.$eval("#editor-scroll .page-tag svg", (e) => e.querySelectorAll('rect[fill="#fff"]').length === 1 && e.querySelectorAll('rect.target[stroke-dasharray]').length === 1), "the editor's start icon has a white start page and a dotted other page");
  {
    const seen = () => page.$eval("#editor-scroll .page-tag .swap", (e) => getComputedStyle(e).opacity);
    await page.mouse.move(5, 5); await sleep(250);
    const rest = await seen();
    await shot("1b-page-side-icon");
    await page.hover("#editor-scroll .page-tag"); await sleep(250);
    check(rest === "0" && await seen() === "1", "the blue arrow for switching the start page appears only on hover");
    await shot("1c-page-side-icon-hover");
  }
  {
    const tag = () => page.$eval("#editor-scroll .page-tag", (e) => { const r = e.getBoundingClientRect(); return { cls: e.className, x: Math.round(r.x), y: Math.round(r.y) }; });
    const before = await tag();
    await page.click("#editor-scroll .page-tag");
    await page.waitForFunction((c) => document.querySelector("#editor-scroll .page-tag").className !== c, { timeout: 60000 }, before.cls).catch(() => {});
    await idle(); await sleep(400);
    const after = await tag();
    console.log("page tag:", before, "->", after);
    check(after.cls !== before.cls && after.x === before.x && after.y === before.y, "clicking the editor page icon switches left/right start without moving the icon");
    await page.click("#editor-scroll .page-tag");
    await page.waitForFunction((c) => document.querySelector("#editor-scroll .page-tag").className === c, { timeout: 60000 }, before.cls).catch(() => {});
    await idle(); await sleep(400);
  }
  const pframe0 = async () => (await page.$("#stage iframe:not(.back)")).contentFrame();
  {
    await idle(); await sleep(800);
    const para = await page.$("#editor .manuscript > p:nth-child(3)");
    const bb = await para.boundingBox();
    await page.keyboard.down("Control"); await page.mouse.click(bb.x + 40, bb.y + 8); await page.keyboard.up("Control");
    await sleep(350);
    check(await (await pframe0()).evaluate(() => document.querySelector(".wao-flash") !== null), "Ctrl+click in the editor flashes that spot in the preview");
    await (await pframe0()).evaluate(() => { const el = [...document.querySelectorAll(".wao-on [data-wb]")].find((e) => e.tagName === "P"); el.click(); });
    await sleep(400);
    check(await page.$("#editor-scroll .flash-box"), "clicking text in the preview flashes it in the editor");
  }
  const pframe = async () => { for (const fr of page.frames().filter((f) => /book\.html|shell-/.test(f.url()))) if (await Promise.race([fr.evaluate(() => document.querySelector(".wao-on") !== null).catch(() => false), sleep(3000).then(() => false)])) return fr; };
  check(!(await (await pframe()).$("#wao-side")) && (await page.$eval("#scrub-thumb", (e) => e.textContent + e.title)) === "", "the scrubber's position marker is plain, without L or R");
  await page.click('#view [data-view="single"]', { button: "right" }); await sleep(200);
  await (await page.evaluateHandle(() => [...document.querySelectorAll(".smenu .smenu-item")].find((r) => r.textContent.includes("Cream")))).click(); await sleep(300);
  check(await (await pframe()).evaluate(() => getComputedStyle(document.querySelector(".pagedjs_page.wao-on")).backgroundColor) === "rgb(247, 240, 222)", "cream paper tints the preview page");
  await shot("1a-cream-paper");
  // Find and replace: whole book by default, highlights in the editor.
  await page.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { key: "h", ctrlKey: true })));
  await page.type("#find-input", "Mara"); await sleep(300);
  const fc = await page.$eval("#find-count", (e) => e.textContent);
  console.log("find:", fc);
  check(/in the book/.test(fc) && (await page.$$("#editor .find-hit")).length > 0, "find counts matches in the whole book and highlights them");
  check(await page.$eval("#find-scope", (e) => e.textContent) === "Whole book", "the find bar says it searches the whole book");
  await shot("1d-find-replace");
  await page.click("#find-scope");
  check(await page.$eval("#find-scope", (e) => e.textContent) === "This section" && !/in the book/.test(await page.$eval("#find-count", (e) => e.textContent)), "the scope chip switches to this section");
  await page.click("#find-scope");
  await page.focus("#find-input"); await page.keyboard.press("Escape");
  check(await page.$eval("#find-bar", (e) => e.hidden) && !(await page.$("#editor .find-hit")), "Esc closes the find bar and clears highlights");
  // Zen mode.
  const zenBox = async () => page.evaluate(() => JSON.stringify([document.getElementById("zen").getBoundingClientRect(), document.querySelector(".editor-pane").getBoundingClientRect()].map((r) => [r.x, r.y, r.width, r.height].map(Math.round))));
  const zb0 = await zenBox();
  await page.click("#zen"); await sleep(400);
  check(await page.$eval(".sidebar", (e) => getComputedStyle(e).visibility === "hidden") && await page.$eval(".preview-pane", (e) => getComputedStyle(e).visibility === "hidden"), "Zen mode hides the sidebar and preview");
  check(await zenBox() === zb0, "Zen mode moves neither its button nor the editor");
  await shot("1e-zen-mode");
  await page.keyboard.press("F9"); await sleep(400);
  check(await page.$eval(".preview-pane", (e) => getComputedStyle(e).visibility === "visible"), "F9 leaves Zen mode");
  console.log("page:", await pageInfo());
  check((await page.$$("#nav .row")).length > 5, "navigator lists the sections");
  // Editor view buttons in the top bar: brackets on/off, Chapter or Continuous, Zen.
  {
    check(await page.$eval("#view-group", (g) => ["view-marks", "view-chapter", "view-continuous", "zen"].every((id) => g.querySelector("#" + id))), "the top bar has the editor view buttons: brackets, Chapter/Continuous, Zen");
    const startTitle = await page.$eval("#ed-title", (i) => i.value);
    await page.click("#view-marks"); await sleep(150);
    check(await page.evaluate(() => document.body.classList.contains("show-marks")), "the brackets button shows every text block and slice");
    // Chapter mode: slivers of the previous and next pages go there.
    {
      check(!(await page.$eval("#ed-peek-next", (b) => b.hidden)) && await page.$eval("#ed-peek-next", (b) => !!b.title && !b.textContent && !!b.querySelector(".page-side") && !!b.querySelector(".page-edge")), "a blank sliver of the next page, with its gutter and outer edge, shows below the chapter; its name is a tooltip");
      const nextName = (await page.$eval("#ed-peek-next", (b) => b.title));
      await page.$eval("#ed-peek-next", (b) => b.scrollIntoView({ block: "center" })); await sleep(150);
      await page.hover("#ed-peek-next"); await sleep(250);
      await shot("1h2-next-page-sliver");
      await page.click("#ed-peek-next"); await sleep(700);
      check(!(await page.$eval("#ed-peek-prev", (b) => b.hidden)) && (await page.$eval("#ed-peek-prev", (b) => !!b.title && !b.textContent)), `clicking it opens the next part (${nextName}), which has a sliver of the previous page above`);
      await page.click("#ed-peek-prev"); await sleep(700);
      check(await page.$eval("#ed-title", (i) => i.value) === startTitle, "the previous-page sliver goes back");
    }
    await page.click("#view-continuous"); await sleep(600);
    const parts = await page.$$eval(".cont-sec", (p) => p.length);
    await shot("1i-continuous-mode");
    check(parts > 3 && !(await page.$eval("#ed-after", (e) => e.hidden)), `Continuous mode draws the rest of the book around the chapter being edited (${parts} parts)`);
    const target = await page.$eval("#ed-after .cont-sec .cont-title", (t) => t.textContent);
    const p = await page.$("#ed-after .cont-sec .manuscript > p");
    await p.evaluate((e) => e.scrollIntoView({ block: "center" })); await sleep(200);
    const pb = await p.boundingBox();
    await page.mouse.click(pb.x + 40, pb.y + 6); await sleep(700);
    check(await page.$eval("#ed-title", (i) => i.value) === target, `clicking a part in Continuous mode opens it for editing (${target})`);
    await page.click("#view-chapter"); await sleep(300);
    await page.click("#view-marks"); await sleep(150);
    check(await page.$eval("#ed-before", (e) => e.hidden) && !(await page.evaluate(() => document.body.classList.contains("show-marks"))), "Chapter mode and brackets off go back to one chapter");
    await page.evaluate((t) => { const r = [...document.querySelectorAll("#nav .row")].find((x) => x.textContent.includes(t)); r?.click(); }, startTitle); await sleep(600);
  }
  // The editor toolbar starts with the text block toggle, then the T, then subheading, then the scalpel; no undo or redo.
  {
    const firstIds = await page.$$eval("#toolbar .tb-left > button.tb", (b) => b.map((x) => x.id));
    check(firstIds[0] === "tb-textblock" && firstIds[1] === "tb-text" && firstIds[2] === "tb-subheading" && firstIds[3] === "tb-slice" && !(await page.$("#tb-blocktype")) && !(await page.$("#tb-undo")) && !(await page.$("#tb-redo")),
      `the toolbar starts with the [ ] button, then T, subheading and scalpel, with no undo/redo (${firstIds.slice(0, 4).join(", ")})`);
    {
      const p3 = await page.$("#editor .manuscript > p:nth-of-type(3)");
      const b3 = await p3.boundingBox();
      await page.mouse.click(b3.x + 30, b3.y + 6); await sleep(150);
      await page.hover("#tb-textblock"); await sleep(150);
      check(await page.$eval(".tb-would-block", (e) => !e.hidden && e.getBoundingClientRect().height > 10), "hovering the text block button outlines the paragraph it would make a block");
      await shot("1g-text-block-hover");
      check(await page.$eval("#tb-textblock svg path", (e) => getComputedStyle(e).stroke) === "rgb(76, 155, 255)", "its brackets are blue");
      await page.mouse.move(5, 300);
    }
    await page.click("#tb-insert"); await sleep(250);
    const ins = await page.$$eval(".smenu .smenu-label", (l) => l.map((x) => x.textContent.trim()));
    await shot("1f-insert-menu");
    check(ins[0] === "Block" && ["Break", "Spacer", "Picture\u2026", "Table", "Link\u2026", "Footnote", "Endnote"].every((t) => ins.includes(t)), `the Insert button lists breaks, spacer, picture, table, link, footnote and endnote (${ins.join(", ")})`);
    await page.hover('.smenu[data-level="0"] .smenu-item:nth-child(2)'); await sleep(350);
    const brk = await page.$$eval('.smenu[data-level="1"] .smenu-label', (l) => l.map((x) => x.textContent.trim()));
    check(["Ornamental break", "Scene break", "Page break", "Horizontal line"].every((t) => brk.includes(t)), `Insert > Break holds the scene, page and ornamental breaks (${brk.join(", ")})`);
    await page.evaluate(() => { const it = [...document.querySelectorAll('.smenu[data-level="0"] .smenu-item')].find((e) => e.querySelector(".smenu-label")?.textContent.trim() === "Spacer"); it.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); it.dispatchEvent(new MouseEvent("mouseenter")); });
    const spItem = await page.evaluateHandle(() => [...document.querySelectorAll('.smenu[data-level="0"] .smenu-item')].find((e) => e.querySelector(".smenu-label")?.textContent.trim() === "Spacer"));
    await spItem.asElement().hover(); await sleep(350);
    const sides = await page.$$eval('.smenu[data-level="1"] .smenu-label', (l) => l.map((x) => x.textContent.trim()));
    check(/^Above this /.test(sides[0]) && /^Below this /.test(sides[1]) && sides.length === 2, `Insert > Spacer first asks above or below (${sides.join(", ")})`);
    await page.hover('.smenu[data-level="1"] .smenu-item:nth-child(2)'); await sleep(350);
    const sps = await page.$$eval('.smenu[data-level="2"] .smenu-label', (l) => l.map((x) => x.textContent.trim()));
    await shot("1f2-insert-spacer-sizes");
    check(["Slight space", "Line space", "Paragraph space", "Scene space"].every((t) => sps.includes(t)), `Insert > Spacer > Below lists the main gap sizes (${sps.join(", ")})`);
    await page.keyboard.press("Escape"); await sleep(150);
    // The navigator's single Add button.
    check(!(await page.$("#nav .acc-head .icon-btn")) && await page.$("#nav-add"), "the navigator has one Add button instead of a + on each group");
    await page.click("#nav-add"); await sleep(250);
    const adds = await page.$$eval(".smenu .smenu-label", (l) => l.map((x) => x.textContent.trim()));
    await shot("2e-navigator-add-menu");
    check(adds.includes("Chapter") && adds.includes("Dedication") && adds.includes("Acknowledgements"), `Add lists the kinds of page for front matter, body and back matter (${adds.length})`);
    check(adds.filter((a) => a === "Full-page image").length === 1 && adds.indexOf("Anywhere") > adds.indexOf("Acknowledgements") && ["Blank page", "Double blank page"].every((a) => adds.includes(a)), `Add lists section, full-page image, blank and double blank page once, at the bottom under Anywhere (${adds.slice(-5).join(", ")})`);
    await page.keyboard.press("Escape"); await sleep(150);
    // Drag Add by its handle to after the first chapter: new chapters go there, one after another.
    {
      const rowsBefore = await page.$$eval("#nav .tree .row:not(.sub)", (r) => r.map((x) => x.dataset.id));
      const firstCh = await page.$eval('#nav .tree[data-matter="body"] .row:not(.sub)', (r) => r.dataset.id);
      const g = await (await page.$("#nav-add .nav-add-grip")).boundingBox();
      const tr = await (await page.$(`#nav .row[data-id="${firstCh}"]`)).boundingBox();
      await page.mouse.move(g.x + 3, g.y + 5); await page.mouse.down();
      await page.mouse.move(g.x + 40, tr.y + tr.height / 2, { steps: 8 }); await sleep(100);
      await page.mouse.move(g.x + 40, tr.y + tr.height / 2 + 1, { steps: 2 }); await sleep(100);
      await shot("2f-add-dragging");
      await page.mouse.up(); await sleep(300);
      check(await page.$(".tree .nav-add-dock #nav-add.docked"), "dragging Add by its handle docks it inside the contents");
      await shot("2g-add-docked");
      for (let k = 0; k < 2; k++) {
        await page.click("#nav-add"); await sleep(250);
        await page.evaluate(() => [...document.querySelectorAll(".smenu .smenu-item")].find((e) => e.querySelector(".smenu-label")?.textContent.trim() === "Chapter").click()); await sleep(500);
      }
      const ids = await page.$$eval("#nav .tree .row:not(.sub)", (r) => r.map((x) => x.dataset.id));
      const i0 = ids.indexOf(firstCh);
      const fresh = ids.filter((x) => !rowsBefore.includes(x));
      const prevOfDock = await page.$eval(".nav-add-dock", (li) => { let p = li.previousElementSibling; while (p && p.classList.contains("sub")) p = p.previousElementSibling; return p?.dataset.id; });
      const j = ids.indexOf(fresh[0]);
      check(fresh.length === 2 && ids[j + 1] === fresh[1] && prevOfDock === fresh[1] && j > i0 && j < ids.length - 3, `new chapters go where Add was dropped, one after another, with Add following them (${fresh.length} new, at ${j} after the part at ${i0})`);
      await shot("2h-add-docked-new-chapters");
      await page.click("#nav-add .nav-add-home"); await sleep(250);
      check(!(await page.$(".nav-add-dock")) && await page.$("#nav > #nav-add"), "the docked Add's x puts it back at the bottom");
      // Remove the two test chapters.
      for (const id of fresh) {
        if (!(await page.$(`#nav .row[data-id="${id}"]`))) continue;
        await page.click(`#nav .row[data-id="${id}"] .name`); await sleep(300);
        await page.keyboard.press("Delete"); await sleep(400);
      }
      await page.click("#nav .row.kind-chapter .name"); await sleep(600);
      check((await page.$$eval("#nav .tree .row:not(.sub)", (r) => r.length)) === rowsBefore.length, `the two test chapters are deleted again (${await page.$$eval("#nav .tree .row:not(.sub)", (r) => r.length)} rows, was ${rowsBefore.length}; left: ${(await page.$$eval("#nav .tree .row:not(.sub)", (r) => r.map((x) => x.dataset.id))).filter((x) => !rowsBefore.includes(x)).join(",")})`);
    }
    // Chapter numbers along the scrubber jump the preview to their chapter.
    const nums = await page.$$eval("#scrub-nums .scrub-num", (b) => b.map((x) => x.textContent));
    check(nums.length >= 3 && nums[0] === "1", `the scrubber shows chapter numbers (${nums.join(" ")})`);
    const parts = await page.$$eval("#scrub-parts .scrub-num", (b) => b.map((x) => ({ t: x.textContent, y: x.getBoundingClientRect().bottom, p: Number(x.title.match(/page (\d+)/)[1]) })));
    const [trackTop, trackBottom, numTop] = await page.evaluate(() => [document.querySelector(".scrub-track").getBoundingClientRect().top, document.querySelector(".scrub-track").getBoundingClientRect().bottom, document.querySelector("#scrub-nums .scrub-num").getBoundingClientRect().top]);
    check(parts.map((x) => x.t).join() === "I,II" && parts.every((x) => x.y <= trackTop) && numTop >= trackBottom, `part numbers run above the line as Roman numerals, chapters below (${parts.map((x) => x.t)})`);
    if (nums.length >= 3) {
      await page.evaluate(() => document.querySelectorAll("#scrub-parts .scrub-num")[1].click()); await sleep(600);
      const at2 = await page.$eval("#pg-input", (e) => e.value);
      const off = await page.evaluate(() => { const c = (e) => { const r = e.getBoundingClientRect(); return r.x + r.width / 2; }; return Math.abs(c(document.querySelector("#scrub-thumb")) - c(document.querySelectorAll("#scrub-parts .scrub-num")[1])); });
      check(off < 2, `the position marker moves to the page shown (${off.toFixed(1)} px off)`);
      check(at2.split(/[-\u2013 ]/).includes(String(parts[1].p)), `clicking II turns the preview to Part 2 (${parts[1].p}, showing ${at2})`);
      await shot("3c0-scrubber-part-two");
      await page.evaluate(() => document.querySelectorAll("#scrub-nums .scrub-num")[2].click()); await sleep(600);
      const want = await page.$$eval("#scrub-nums .scrub-num", (b) => b[2].title.match(/page (\d+)/)[1]);
      await shot("3c-scrubber-chapter-numbers");
      const shownNow = await page.$eval("#pg-input", (e) => e.value);
      check(shownNow.split(/[-– ]/).includes(want), `clicking chapter 3's number turns the preview to its first page (${want}, showing ${shownNow})`);
    }
  }

  check(/^Page \d+\/\d+$/.test(await pageInfo()), "single-page preview is the default, shown as Page n/total");
  await shot("1-three-panels-single-page");
  const marks = await page.evaluate(() => ({ lines: document.querySelectorAll("#editor .pb-line").length, ticks: document.querySelectorAll("#editor .pb-tick").length }));
  for (const fr of page.frames().filter((f) => /book\.html|shell-/.test(f.url()))) {
    console.log("split fragments:", await fr.evaluate(() => [...document.querySelectorAll(".pagedjs_page_content")].map((a) => { const el = a.querySelector("[data-wb]"); return el ? el.dataset.wb + (el.hasAttribute("data-split-from") ? "*" : "") : "-"; }).join(" ")).catch((e) => String(e)));
  }
  check(marks.lines + marks.ticks > 0, `editor marks print page breaks (${marks.ticks} mid-paragraph, ${marks.lines} between paragraphs)`);

  // Editor: type into the open chapter; the preview follows.
  let done = nextLayout();
  await page.click("#editor .manuscript p");
  await page.keyboard.press("End");
  await page.keyboard.type(" The tide was \"turning\" -- slowly.");
  await done; await idle();
  const blocks = await page.evaluate(() => document.querySelector("#editor .manuscript").innerText);
  check(blocks.includes("\u201Cturning\u201D"), "typing gets typographic quotes");
  // Formatting: italic via toolbar on a selection.
  await page.keyboard.down("Shift"); for (let i = 0; i < 7; i++) await page.keyboard.press("ArrowLeft"); await page.keyboard.up("Shift");
  const rowShown = () => page.$eval("#toolbar-text", (e) => e.getClientRects().length > 0);
  const row0 = await rowShown(); await page.click("#tb-text"); await sleep(150); const row1 = await rowShown(); await page.click("#tb-text"); await sleep(150); const row2 = await rowShown(); await page.click("#tb-text"); await sleep(150);
  check(!row0 && row1 && !row2 && await rowShown() && !(await page.$("#toolbar #tb-style")) && !(await page.$(".smenu")), "the T switches a second row on and off, and the style list is in that row");
  await page.click("#tb-italic"); await sleep(100);
  check(await page.$("#editor .manuscript em") && await page.$eval("#tb-italic", (e) => e.classList.contains("on")), "toolbar italic applies, and its button shows it");
  const pickFont = async (name) => { await page.click(name === "Monospaced" ? "#tb-mono" : "#tb-sans"); await sleep(100); };
  check(!(await page.$("#toolbar #tb-sans")) && await page.$("#toolbar-text #tb-sans"), "the typefaces are in the second row");
  await pickFont("Sans serif");
  check(await page.$("#editor .manuscript .ff-sans"), "toolbar sans serif applies");
  await pickFont("Monospaced");
  check(await page.$("#editor .manuscript .ff-mono") && !(await page.$("#editor .manuscript .ff-sans")), "monospaced replaces sans serif");
  await page.click("#tb-align");
  check(await page.$('#editor .manuscript p[data-align="left"]'), "the one alignment button starts with left");
  await page.click("#tb-align"); await page.click("#tb-align"); await page.click("#tb-align");
  check(await page.$('#editor .manuscript p[data-align="justify"]'), "clicking it steps through centred and right to justified");
  await page.click("#tb-align");
  check(!(await page.$('#editor .manuscript p[data-align="justify"]')), "and once more goes back to the style's own");
  await page.click("#tb-indent");
  check(await page.$('#editor .manuscript p[data-indent="1"]'), "toolbar indent indents the paragraph");
  await page.click("#tb-outdent");
  check(!(await page.$('#editor .manuscript p[data-indent]')), "toolbar unindent takes it back");

  // Style menu (centre of the formatting bar): kinds replace each other, alignment and indents add up.
  const item = async (level, label) => {
    const el = await page.evaluateHandle((lv, lb) => [...document.querySelectorAll(`.smenu[data-level="${lv}"] .smenu-item`)].find((r) => r.querySelector(".smenu-label").textContent.trim() === lb), level, label);
    if (!el.asElement()) throw new Error(`menu item not found: ${label}`);
    return el.asElement();
  };
  const openMenu = async () => { if (!(await page.$(".smenu"))) await page.click("#tb-style"); await sleep(150); };
  await openMenu();
  await (await item(0, "Subheading")).hover(); await sleep(400);
  check((await page.$$('.smenu[data-level="1"] .smenu-item')).length >= 5, "hovering Subheading opens its submenu with previews");
  check((await page.$$('.smenu[data-level="1"] .smenu-lead svg')).length >= 4, "each subheading shows an alignment icon");
  await shot("1b-style-menu-subheadings");
  await (await item(1, "Subheading 3, centred")).click();
  check(await page.$('#editor .manuscript h4[data-align="center"]'), "Subheading 3, centred applies a centred subheading");
  await page.evaluate(() => { const h4 = document.querySelector('#editor .manuscript h4[data-align="center"]'); const r = document.createRange(); r.selectNodeContents(h4); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); });
  await sleep(150); await page.keyboard.press("Enter"); await page.keyboard.type("x");
  check(await page.evaluate(() => { const p = window.getSelection().anchorNode.parentElement.closest("p, h2, h3, h4"); return p && p.tagName === "P" && !p.dataset.align; }), "Enter after a centred subheading starts a plain body paragraph");
  await page.keyboard.press("Backspace"); await page.keyboard.press("Backspace");
  await openMenu();
  await (await item(0, "Subheading")).hover(); await sleep(400);
  await (await item(1, "Subheading 2")).click();
  check(await page.$("#editor .manuscript h3"), "Subheading 2 turns the paragraph into a subheading");
  await openMenu();
  await (await item(0, "Body")).click();
  check(!(await page.$("#editor .manuscript h3")), "clicking Body applies the default body style");
  await openMenu();
  await (await item(0, "Alignment")).hover(); await sleep(400);
  await (await item(1, "Justify")).click(); await sleep(200);
  await (await item(0, "Indent")).hover(); await sleep(400);
  await (await item(1, "Left")).click(); await sleep(300);
  await (await item(1, "Right")).click(); await sleep(300);
  check(await page.$('#editor .manuscript p[data-align="justify"][data-indent="1"][data-indent-r="1"]'), "alignment and indents combine on one paragraph");
  check(/Justify/.test(await page.$eval("#sp-extra", (e) => e.textContent)), "the picker shows what is added to the style");
  check((await page.$$('.smenu[data-level="1"] .smenu-lead svg')).length >= 5, "indent options carry their own icons");
  await shot("1c-style-menu-combined");
  await page.keyboard.press("Escape");
  await openMenu();
  await (await item(0, "New custom style\u2026")).click(); await sleep(200);
  await page.type("#popover .pop-input", "Letter");
  await page.evaluate(() => [...document.querySelectorAll("#popover .ts-toggle")].find((b) => b.textContent === "Italic").click());
  await page.evaluate(() => { const i = document.querySelector("#popover .ts-indents input"); i.value = "3"; i.dispatchEvent(new Event("input")); });
  await shot("1d-new-custom-style");
  done = nextLayout();
  await page.click("#ts-save");
  check(await page.$("#editor .manuscript p[data-ts]"), "a new custom style is created and applied");
  await done; await idle();
  let tsInPreview = false;
  for (const fr of page.frames().filter((f) => /book\.html|shell-/.test(f.url()))) tsInPreview ||= await fr.evaluate(() => !!document.querySelector("[class*='lb-ts-']")).catch(() => false);
  check(tsInPreview, "the custom style reaches the print preview");
  let monoInPreview = false;
  for (const fr of page.frames().filter((f) => /book\.html|shell-/.test(f.url()))) monoInPreview ||= await fr.evaluate(() => { const el = document.querySelector(".lb-mono"); return !!el && document.fonts.check("12px 'IBM Plex Mono'"); }).catch(() => false);
  check(monoInPreview, "monospaced text reaches the print preview with its font");
  check(await page.$eval("#editor .manuscript p[data-ts]", (p) => getComputedStyle(p).marginLeft) !== "0px", "the custom style's indent shows in the editor");
  await openMenu();
  await (await item(0, "Body")).hover(); await sleep(400);
  check(!!(await item(1, "Letter")), "the custom style is offered in the Body submenu");
  await page.keyboard.press("Escape");

  // Previous/next bars on the preview and the page strip.
  const pageNo = async () => Number((await pageInfo()).match(/\d+/)[0]);
  const p0 = await pageNo();
  const navFrame = async () => { for (const fr of page.frames().filter((f) => /book\.html|shell-/.test(f.url()))) if (await fr.$("#wao-nav-next").catch(() => null) && await fr.evaluate(() => document.querySelector(".wao-on") !== null)) return fr; };
  let nf = await navFrame();
  await (await nf.$("#wao-nav-next")).click(); await sleep(300);
  check(await pageNo() === p0 + 1, "the right-hand bar on the preview goes to the next page");
  await nf.evaluate(() => dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft" }))); await sleep(300);
  check(await pageNo() === p0, "the Left arrow key goes back a page");
  {
    const before = await pageNo();
    await page.click("#pg-next-ch"); await sleep(500);
    const after = await pageNo();
    const opens = await page.evaluate(() => Object.values(window.__waoSectionPages ?? {}).length);
    check(after > before, `the next-chapter arrow jumps ahead to a chapter opening (page ${before} -> ${after})`);
    await page.click("#pg-prev-ch"); await sleep(500);
    check(await pageNo() < after, "the previous-chapter arrow jumps back");
    void opens;
  }
  check(!(await nf.$("#wao-sp-prev")) && !(await nf.$("#wao-sp-next")), "the page strip has no arrow buttons (it scrolls instead)");

  // Page strip under the preview: a thumbnail per page, the shown page marked.
  const strip = async () => {
    for (const fr of page.frames().filter((f) => /book\.html|shell-/.test(f.url()))) {
      const r = await fr.evaluate(() => { const s = document.getElementById("wao-strip"); return s ? { thumbs: s.querySelectorAll(".wao-th").length, on: s.querySelectorAll(".wao-th-on").length, shown: s.style.display } : null; }).catch(() => null);
      if (r && r.thumbs) return r;
    }
    return null;
  };
  const st1 = await strip();
  check(st1 && st1.thumbs > 10 && st1.on >= 1 && st1.shown !== "none", `page strip shows ${st1?.thumbs} thumbnails with the current page marked`);
  const icons = await page.$$eval("#nav .row[data-id]", (rows) => rows.map((r) => r.querySelector(".start-ico").getAttribute("title")));
  check(icons.length > 5 && icons.some((t) => /no page before/.test(t)) && icons.some((t) => /blank page faces|previous text ends/.test(t)), "navigator page icons show what faces each opening page");
  {
    const pills = () => page.$$eval("#nav .row.kind-chapter .num-pill", (els) => els.map((e) => (e.querySelector(".no-number") ? "-" : e.querySelector("svg") ? "eye" : e.textContent)).join(","));
    const before = await pills();
    check(before === "1,2,3,4" && !(await page.$("#nav .row .tag")), `chapter numbers sit in pills before the titles (${before})`);
    const second = (await page.$$("#nav .row.kind-chapter .num-pill"))[1];
    await second.click(); await sleep(400);
    const after = await pills();
    check(after === "1,-,2,3", `unnumbering a chapter renumbers the ones after it (${after})`);
    await sleep(400);
    await page.$$eval("#nav .row.kind-chapter .num-pill", (els) => els[1].click()); await sleep(400);
    check(await pills() === "1,eye,2,3" && await page.$$eval("#nav .row.kind-chapter", (r) => r[1].classList.contains("draft")), "a second click hides it");
    await page.$$eval("#nav .row.kind-chapter .num-pill", (els) => els[1].click()); await sleep(400);
    check(await pills() === "1,2,3,4", "a third click numbers it again");
  }

  // Navigator: hover shows the arrows; nest a chapter inside a part, then move it.
  const rows = await page.$$("#nav .row.kind-chapter");
  await rows[1].hover();
  await shot("2-navigator-hover-arrows");
  const depthOf = (i) => page.evaluate((i) => getComputedStyle(document.querySelectorAll("#nav .row.kind-chapter")[i]).getPropertyValue("--d").trim(), i);
  const before = await depthOf(1);
  done = nextLayout();
  const alt = async (key) => { await idle(); await page.evaluate(() => document.querySelectorAll("#nav .row.kind-chapter")[1].focus()); await page.keyboard.down("Alt"); await page.keyboard.press(key); await page.keyboard.up("Alt"); };
  check(!(await page.$('#nav .row [aria-label^="Nest inside"]')), "the contents rows have no nest/unnest arrows (drag to nest)");
  await alt("ArrowRight");
  await sleep(300);
  const after = await depthOf(1);
  check(Number(after) === Number(before) + 1, `indent nests the chapter (depth ${before} -> ${after})`);
  await alt("ArrowLeft");
  await sleep(300);
  check(Number(await depthOf(1)) === Number(before), "outdent takes it out again");
  const names = () => page.$$eval("#nav .row.kind-chapter .name", (els) => els.map((e) => e.textContent));
  const n0 = await names();
  // Drag the second chapter by its handle above the first.
  const grip = await page.$$("#nav .row.kind-chapter");
  await grip[1].hover();
  const gb = await (await grip[1].$(".grip")).boundingBox();
  const tb = await grip[0].boundingBox();
  await page.mouse.move(gb.x + gb.width / 2, gb.y + gb.height / 2);
  await page.mouse.down();
  await page.mouse.move(gb.x + 40, tb.y + 6, { steps: 8 });
  await shot("2b-navigator-dragging");
  await page.mouse.up();
  await sleep(300);
  const n1 = await names();
  check(n1[0] === n0[1] && n1[1] === n0[0], "dragging the handle moves a chapter up");
  // Drag by the title, across groups: the dedication from front matter into the body, then back.
  {
    await idle(); await sleep(500);
    const ded = await page.$('#nav .acc[data-matter="front"] .row.kind-dedication .name');
    if (ded) {
      const db = await ded.boundingBox();
      const body = await page.$$('#nav .acc[data-matter="body"] .row[data-id]');
      const lb = await body[body.length - 1].boundingBox();
      await page.mouse.move(db.x + 20, db.y + db.height / 2); await page.mouse.down();
      await page.mouse.move(db.x + 30, lb.y + lb.height - 2, { steps: 12 }); await sleep(100);
      await shot("2c-navigator-drag-across-groups");
      await page.mouse.up(); await sleep(400);
      check(await page.$('#nav .acc[data-matter="body"] .row.kind-dedication') && !(await page.$('#nav .acc[data-matter="front"] .row.kind-dedication')), "dragging an entry by its title moves it from front matter into the body");
      await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(400);
      if (!(await page.$('#nav .acc[data-matter="front"] .row.kind-dedication'))) {
        await sleep(600);
        await page.$eval('#nav .row.kind-dedication', (e) => e.scrollIntoView({ block: "center" }));
        const d2 = await (await page.waitForSelector('#nav .row.kind-dedication .name', { visible: true })).boundingBox();
        const fr = await page.$$('#nav .acc[data-matter="front"] .row[data-id]');
        const fb = await fr[fr.length - 1].boundingBox();
        await page.mouse.move(d2.x + 20, d2.y + d2.height / 2); await page.mouse.down();
        await page.mouse.move(d2.x + 30, fb.y + fb.height - 2, { steps: 12 }); await page.mouse.up(); await sleep(400);
      }
      check(await page.$('#nav .acc[data-matter="front"] .row.kind-dedication'), "and it can be dragged back to front matter");
    } else check(false, "the sample has a dedication to drag");
  }
  // Keyboard alternative: Alt+Down moves it back.
  await page.focus("#nav .row.kind-chapter");
  await page.keyboard.down("Alt"); await page.keyboard.press("ArrowDown"); await page.keyboard.up("Alt");
  await sleep(300);
  const n2 = await names();
  check(n2[0] === n0[0] && n2[1] === n0[1], "Alt+Down moves it back");

  // Right-click an entry: start page, contents, numbering, which part it sits in.
  const rowNamed = async (name) => (await page.evaluateHandle((n) => [...document.querySelectorAll("#nav .row[data-id]")].find((r) => r.querySelector(".name").textContent === n), name)).asElement();
  const target = n0[2];
  let r3 = await rowNamed(target);
  const rb = await r3.boundingBox();
  await page.mouse.click(rb.x + 60, rb.y + rb.height / 2, { button: "right" }); await sleep(300);
  check(await page.$(".smenu .smenu-item"), "right-clicking an entry opens its menu");
  await shot("2c-entry-right-click-menu");
  check(!(await page.$$eval(".smenu-label", (l) => l.map((x) => x.textContent.trim()))).some((x) => /Move up|Move down|nside|out a level/.test(x)), "the menu has no moving or nesting: that is done by dragging");
  const side0 = await page.$$eval(".smenu .smenu-label", (l) => l.map((x) => x.textContent.trim()).find((x) => /^Begins on/.test(x)));
  await (await item(0, side0)).click(); await sleep(300);
  const side1 = await page.$$eval(".smenu .smenu-label", (l) => l.map((x) => x.textContent.trim()).find((x) => /^Begins on/.test(x)));
  check(side0 !== side1 && await page.evaluate((n) => [...document.querySelectorAll("#nav .row[data-id]")].find((r) => r.querySelector(".name").textContent === n).querySelector(".start-ico.overridden") !== null, target), `the menu switches the start page (${side0} to ${side1})`);
  await (await item(0, "Convert to")).hover(); await sleep(400);
  const typeTop = await page.$$eval('.smenu[data-level="1"] .smenu-item .smenu-label', (l) => l.map((x) => x.textContent.trim()));
  check(["Chapter", "Uncategorised", "Dedication", "Acknowledgements"].every((x) => typeTop.includes(x)) && !["Section", "Contents", "Notes", "Full-page image"].some((x) => typeTop.includes(x)) && (await page.$$('.smenu[data-level="1"] .smenu-sep')).length >= 2 && !(await page.$('.smenu[data-level="1"] [aria-haspopup="menu"]')), `Convert to lists every type in one menu (${typeTop.join(", ")})`);
  await shot("2d-type-menu");
  await (await item(0, "Include in Table of Contents")).hover(); await sleep(300);
  await (await item(0, "Include in Table of Contents")).click(); await sleep(200);
  check(await page.evaluate((n) => [...document.querySelectorAll("#nav .row[data-id]")].find((r) => r.querySelector(".name").textContent === n).classList.contains("not-in-toc"), target), "the menu takes it out of the contents");
  await page.keyboard.press("Escape");
  await idle();
  await done; await idle();

  // The page icon beside an entry: a click starts the second chapter on the other side.
  done = nextLayout();
  check(/^Switch to start on a left-hand page/.test(await page.evaluate(() => document.querySelectorAll("#nav .row.kind-chapter")[1].querySelector(".start-ico").title)), "the page icon offers to switch left and right");
  await page.evaluate(() => document.querySelectorAll("#nav .row.kind-chapter")[1].querySelector(".start-ico").click());
  console.log("pages after left start:", await done);
  await idle();

  // Preview: spread, then ebook.
  check(await page.$('#view [data-view="ebook"]') && await page.$('#view [data-view="single"][aria-selected="true"]') && await page.$('#view [data-view="spread"]'), "the preview bar offers the ebook, and the book with one page or two");
  check(await (await pframe()).evaluate(() => { const v = document.querySelector(".lb-part-verso"); if (!v) return false; const lp = v.closest(".pagedjs_page"); const rp = lp.nextElementSibling; return lp.classList.contains("pagedjs_left_page") && !lp.querySelector(".pagedjs_page_content")?.textContent.replace("The Coast", "").trim() && rp && rp.classList.contains("pagedjs_right_page") && /The Coast/.test(rp.textContent); }), "a part opens on two pages: a left-hand page facing its title on the right");
  check(await page.evaluate(() => { const r = [...document.querySelectorAll("#nav .row")].find((x) => /Part 1/.test(x.textContent)); return r && r.querySelectorAll('.start-svg rect[fill="#fff"]').length === 2; }), "a part's start icon shows two white pages");
  check(await page.evaluate(() => { const v = [...document.querySelectorAll("#view [data-view]")].map((b) => b.dataset.view).join(","); return v === "ebook,single,spread"; }), "the icons read ebook, one page, spread");
  // The scrubber: a line for the whole book with a mark per section.
  check((await page.$$("#scrub .scrub-tick")).length >= 4 && (await page.$$("#scrub .scrub-tick.chapter")).length >= 1, "the scrubber marks where chapters and sections begin");
  {
    const tr = await (await page.$("#scrub .scrub-track")).boundingBox();
    await page.mouse.move(tr.x + tr.width * 0.1, tr.y + tr.height / 2); await page.mouse.down();
    await page.mouse.move(tr.x + tr.width * 0.75, tr.y + tr.height / 2, { steps: 8 }); await sleep(150);
    await shot("3b-scrubber");
    await page.mouse.up(); await sleep(600);
    const pn = parseInt((await pageInfo()).replace(/^\S+ /, ""));
    check(pn > 12, `dragging the scrubber moves through the book (now page ${pn})`);
    const tk = await page.$$eval("#scrub .scrub-tick.chapter", (e) => e.map((x) => ({ p: Number(x.dataset.page), x: x.getBoundingClientRect().x + 1 })));
    const target = tk[Math.min(1, tk.length - 1)];
    await page.mouse.click(target.x + 3, tr.y + tr.height / 2); await sleep(600);
    check(parseInt((await pageInfo()).replace(/^\S+ /, "")) === target.p, "clicking near a chapter mark snaps to that chapter's first page");
  }
  await page.click('#view [data-view="spread"]'); check(await page.$('#view [data-view="spread"][aria-selected="true"]'), "the spread icon switches to two pages");
  await sleep(800);
  check(/Pages/.test(await pageInfo()), "spread view shows two pages");
  {
    await page.click("#pg-input", { clickCount: 3 }); await sleep(100); await page.keyboard.type("6"); await sleep(100);
    await page.keyboard.press("Enter"); await sleep(700);
    check(/^Pages 6-7\//.test(await pageInfo()), `typing 6 in spread view shows the spread 6-7 (${await pageInfo()})`);
  }
  await page.click("#pg-next"); await sleep(300); await page.click("#pg-next"); await sleep(300);
  await shot("4-spread-view");
  done = nextLayout();
  await page.click('#view [data-view="ebook"]');
  await done; await idle();
  await shot("5-ebook-view");
  check(await page.evaluate(() => getComputedStyle(document.getElementById("view-pages")).visibility === "hidden" && document.getElementById("view-book").getAttribute("aria-selected") === "false"), "with the ebook there is no choice of one page or two");
  const at = () => page.evaluate(() => [...document.querySelectorAll("#view .at")].map((b) => b.dataset.view).join() + (getComputedStyle(document.getElementById("view-pages")).visibility === "visible" ? " open" : ""));
  const steps = [await at()];
  for (const q of ["#view-book", '#view [data-view="spread"]', "#view-book"]) { await page.hover(q); steps.push(await at()); }
  await page.mouse.move(700, 600); steps.push(await at());
  check(steps.join(" / ") === "ebook / single open / spread open / single open / ebook", `pointing at the book opens one page and two pages and moves the brackets there (${steps.join(" / ")})`);
  check(await page.$('#view [data-view="ebook"][aria-selected="true"]'), "pointing alone leaves the ebook in view");
  done = nextLayout();
  await page.click("#view-book");
  await done; await idle();
  check(await page.$('#view-book[aria-selected="true"]:not(.at)') && await page.$('#view [data-view="single"].at[aria-selected="true"]'), "a click on the book icon shows the book with one page");
  await page.click('#view [data-view="single"]'); await sleep(500);
  check(await page.$('#view [data-view="single"][aria-selected="true"]'), "and its one-page icon shows one page");
  await shot("4b-page-button-single");
  await page.click("#pg-input", { clickCount: 3 }); await sleep(100); await page.keyboard.type("4-5"); await sleep(100); await page.keyboard.press("Enter"); await sleep(700);
  check(/^Pages 4-5\//.test(await pageInfo()) && await page.$('#view [data-view="spread"][aria-selected="true"]'), `typing 4-5 in page view switches to that spread (${await pageInfo()})`);
  await page.click('#view [data-view="single"]'); await sleep(500);
  await page.click("#zoom-label"); await page.keyboard.type("150"); await page.keyboard.press("Enter"); await sleep(1200);
  const zl = await page.$eval("#zoom-label", (e) => e.value);
  check(Math.abs(parseInt(zl) - 150) <= 3, `the zoom box takes a typed percentage (${zl})`);
  check(await page.evaluate(() => { const b = document.querySelector(".preview-bar"); return b.scrollHeight <= 44 && b.scrollWidth <= b.clientWidth; }), "the preview bar fits on one line");
  await page.click("#zoom-fit"); await sleep(800);

  // Book tab: trim size from the KDP list, type size.
  await page.click('#tabs [data-tab="book-tab"]');
  const trims = await page.$$eval("#book-tab select optgroup option", (o) => o.length);
  check(trims === 17, `trim list has all ${trims} KDP sizes`);
  check(await page.$("#book-tab .trim-pick .tp-icons svg"), "the trim picker shows paperback/hardcover icons");
  await page.click("#book-tab .trim-pick"); await sleep(200);
  check((await page.$$(".smenu .smenu-item")).length === 17, "the trim picker lists every size");
  check(await page.$$eval(".smenu .smenu-lead", (els) => els.every((e) => e.children.length === 2)), "every trim row has a Pb icon and a Hc icon or an empty slot, so they line up");
  await shot("6b-trim-picker");
  await page.keyboard.press("Escape");
  check(await page.$("#margin-check .kdp-ico svg"), "the KDP margin check carries a tick or warning icon");
  const bookTabOrder = await page.$$eval("#book-tab details.fs > summary", (s) => s.map((x) => x.textContent.trim()));
  check(bookTabOrder[0].startsWith("File"), `File comes first in the Book tab (${bookTabOrder.slice(0, 2).join(", ")})`);
  done = nextLayout();
  await page.evaluate(() => { const sel = [...document.querySelectorAll("#book-tab select")].find((s) => [...s.options].some((o) => o.value === "6x9")); sel.value = "6x9"; sel.dispatchEvent(new Event("change")); });
  console.log("pages at 6x9:", await done);
  await idle();
  await sleep(500);
  done = nextLayout();
  await page.evaluate(() => { const n = document.querySelector("#book-tab .mslider input[type=number]"); n.value = "12"; n.dispatchEvent(new Event("change")); });
  console.log("pages at 12 pt:", await done);
  await idle();
  check(await page.$eval("#book-tab .mslider input[type=range]", (r) => r.value) === "12", "type size slider follows the typed size");
  await page.evaluate(() => document.querySelector("#book-tab details:nth-of-type(3)")?.scrollIntoView());
  await page.evaluate(() => document.getElementById("book-tab").scrollBy(0, -40));
  check((await page.$$("#book-tab .info")).length >= 8, "Book tab explanations sit behind (i) icons");
  const inf = (await page.$$("#book-tab .info"))[6];
  await inf.hover(); await sleep(200);
  check(await page.$eval(".tip", (t) => !t.hidden && t.textContent.length > 10), "hovering an (i) icon shows its explanation");
  check(await page.$("#margin-diagram svg .md-text"), "a margin diagram shows the spread");
  await page.hover("#book-tab .pf-row.four label:nth-child(3)"); await sleep(150);
  check(await page.$('#margin-diagram .md-m.on[data-m="inside"]'), "pointing at the inside margin lights it up on the diagram");
  await shot("6-book-tab");

  // Styles tab: the middle panel becomes the style designer; the preview stays on the right.
  await page.click('#tabs [data-tab="styles-tab"]');
  check(await page.$eval("#style-designer", (e) => !e.hidden && e.offsetHeight > 200) && await page.$eval("#editor-scroll", (e) => e.offsetHeight === 0), "Styles opens the designer in the middle panel");
  const pickTpl = async (name) => { const d = nextLayout(); await page.evaluate((n) => [...document.querySelectorAll("#style-designer .tpl-card")].find((c) => c.textContent.includes(n)).click(), name); const n = await d; await idle(); return n; };
  const loose = await pickTpl("Light & Loose");
  const compact = await pickTpl("Compact");
  console.log("pages: Light & Loose", loose, "Compact", compact);
  check(loose > compact, `Light & Loose makes more pages than Compact (${loose} vs ${compact})`);
  done = nextLayout();
  await page.evaluate(() => [...document.querySelectorAll("#style-designer .tpl-card")].find((c) => c.textContent.includes("Linden")).click());
  console.log("pages in Linden:", await done);
  await idle();
  const typeOf = async (id) => { await page.click(`#styles-tab .so-el[data-el="${id}"]`); await sleep(200); };
  const setTo = (key, label) => page.evaluate((k, l) => [...document.querySelectorAll(`#style-designer .sd-set[data-key="${k}"] .seg button`)].find((b) => (b.title || b.textContent) === l).click(), key, label);
  const tile = (secId, label) => page.evaluate((s, l) => [...document.querySelectorAll(`#sd-${s} .sd-tile`)].find((t) => t.querySelector(".sd-tile-label").textContent.trim() === l).click(), secId, label);
  await typeOf("headings");
  done = nextLayout();
  await setTo("dropCap", "3 lines");
  await done; await idle();
  await typeOf("template");
  check(await page.$eval("#style-designer .tpl-card.selected", (c) => !!c.querySelector(".own-mark svg") && !c.querySelector(".badge") && !/my version|mine/i.test(c.textContent)), "changing a built-in template makes the user's own copy");
  await typeOf("headings");
  done = nextLayout();
  // The headings are seen one at a time: its arrow goes on to the one asked for.
  for (let i = 0; i < 12 && !(await page.$eval(".hc-name strong", (e) => e.textContent.startsWith("Flush left, modern"))); i++) { await page.click(".hc-next"); await sleep(150); }
  await done; await idle();
  await typeOf("images");
  done = nextLayout();
  await tile("images", "Line with a gap");
  await done; await idle();
  check(await page.$eval('#sd-images .sd-tile.on .sd-tile-label', (e) => e.textContent) === "Line with a gap", "picture border option applies");
  check((await page.$$("#styles-tab .so-el")).length >= 7, "the sidebar lists the types");
  await typeOf("template");
  await shot("7-style-designer");
  await typeOf("headings");
  await shot("7b-style-designer-headings");
  await page.click('#tabs [data-tab="contents-tab"]');
  check(await page.$eval("#editor-scroll", (e) => e.offsetHeight > 200), "leaving Styles brings the manuscript back");

  // Save the project, then export.
  // Copyright page: editable text, ready-made texts, ISBN from the Book tab.
  {
    const pf = async () => { for (const fr of page.frames().filter((f) => /book\.html|shell-/.test(f.url()))) if (await Promise.race([fr.evaluate(() => document.querySelector(".wao-on") !== null).catch(() => false), sleep(3000).then(() => false)])) return fr; };
    await page.click('#tabs [data-tab="book-tab"]'); await sleep(200);
    let d = nextLayout();
    const fill = async (key, v) => { await page.click(`#book-tab [data-key="${key}"]`); await page.keyboard.down("Control"); await page.keyboard.press("a"); await page.keyboard.up("Control"); await page.keyboard.press("Backspace"); if (v) await page.keyboard.type(v); };
    await fill("identifier", "978-1-23456-789-7");
    await fill("ebookIsbn", "");
    await page.click('#tabs [data-tab="contents-tab"]'); await sleep(200);
    const row = await page.evaluateHandle(() => [...document.querySelectorAll("#nav .row[data-id]")].find((r) => r.querySelector(".name").textContent.trim() === "Copyright"));
    await row.asElement().click(); await sleep(500);
    check(await page.$eval("#editor", (e) => !e.hidden) && await page.$("#sb-custom"), "the copyright page opens as editable text")
    await page.click("#sb-custom"); await sleep(400);
    check(await page.$eval('#editor .ed-field[data-field="isbn"]', (e) => e.textContent.includes("978-1-23456-789-7")), "the ISBN on the copyright page comes from the Book tab");
    await d.catch(() => {}); await idle(); await sleep(400);
    d = nextLayout();
    await page.click('#ed-above .chip[data-preset="memoir"]'); await sleep(300);
    check(await page.$eval("#editor", (e) => /recollections/.test(e.textContent)) && (await page.$$("#ed-above .chip[data-preset]")).length === 3, "the copyright texts are Fiction (the default), Nonfiction and Memoir");
    await page.click('#ed-above .chip[data-preset="fiction"]'); await sleep(300);
    check(await page.$eval("#editor", (e) => /work of fiction/.test(e.textContent)), "choosing the Fiction text replaces the copyright page");
    await d; await idle(); await sleep(400);
    const text = (await (await pf()).evaluate(() => document.querySelector(".lb-copyright-text")?.textContent ?? "")).replace(/\u00AD/g, "");
    check(/ISBN 978-1-23456-789-7/.test(text) && /Also available as an ebook\./.test(text) && !/ebook: ISBN/.test(text), `the preview shows the print ISBN and the plain ebook line (${text.slice(-160)})`);
    await shot("12-copyright-page");
    d = nextLayout();
    await page.click('#sb-templates'); await sleep(400); await page.click('#ed-above [data-field="place"] [data-value="middle"]');
    await d; await idle(); await sleep(300);
    check(await (await pf()).evaluate(() => !!document.querySelector(".lk-place-middle .lb-copyright-text")), "the copyright text can sit at the top, centre or bottom of its page");
    await shot("12b-copyright-centred");
  }
  // Cover: the entry above front matter opens the cover page; the EPUB carries the picture.
  await page.click('#tabs [data-tab="contents-tab"]').catch(() => {});
  await page.click("#nav .cover-row"); await sleep(300);
  check(await page.$eval("#cover-pane", (e) => !e.hidden) && await page.$eval("#editor-scroll", (e) => e.offsetHeight === 0), "the Cover entry opens the cover page in the middle panel");
  check(await page.$("#cover-pane .cover-frame.empty .cover-add svg circle[stroke-dasharray]"), "an empty cover shows a dotted outline with a plus to click");
  await shot("11a-cover-empty");
  await page.click("#cover-pane .cover-frame"); await sleep(600);
  check(await page.$("#cover-pane .cover-frame img") && await page.$("#nav .cover-row .cover-thumb:not(.no-cover)"), "choosing a cover shows it on the page and in Contents");
  await page.click("#nav .print-cover-row"); await sleep(300);
  check(await page.evaluate(() => { const t = document.querySelector("#cover-pane").textContent; return /Print cover/.test(t) && /KDP spine width/.test(t) && /IngramSpark template generator/.test(t); }), "the Print cover page lists the details for the KDP and IngramSpark templates");
  await shot("8b-print-cover");
  await page.click("#nav .cover-row:not(.print-cover-row)"); await sleep(200);
  await shot("11-cover");
  await (await page.$("#nav .row[data-id]")).click(); await sleep(400);
  check(await page.$eval("#cover-pane", (e) => e.hidden), "choosing another entry goes back to the manuscript");
  const saved = await page.evaluate(() => window.wao.saveProject(false));
  check(saved.ok && saved.value.saved && fs_exists(saved.value.path), "project saves");
  await page.click("#export-menu");
  check((await page.$$('.smenu .smenu-item')).length === 3, "Export caret opens a three-item menu");
  await shot("8a-export-menu");
  await page.keyboard.press("Escape");
  const all = await page.evaluate(() => window.wao.exportAll());
  console.log("export all:", JSON.stringify(all));
  check(all.ok && all.value.length === 2 && all.value.every((r) => r.saved && true), "Export all writes the PDF and the EPUB");
  for (const r of all.value) check(fs_exists(r.path), `exported ${path.basename(r.path)}`);
  const pdf = await page.evaluate(() => window.wao.exportPdf());
  const epub = await page.evaluate(() => window.wao.exportEpub());
  console.log("export pdf:", JSON.stringify(pdf), "\nexport epub:", JSON.stringify(epub));
  check(pdf.ok && pdf.value.saved, "PDF exports");
  check(epub.ok && epub.value.saved, "EPUB exports");
  {
    const zip = await JSZip.loadAsync(fs.readFileSync(epub.value.path));
    const opf = await zip.file("OEBPS/content.opf").async("string");
    check(/properties="cover-image"/.test(opf) && zip.file("OEBPS/cover.xhtml"), "the EPUB has the cover image and a cover page");
  }
  await shot("8-final");
  // A paragraph that runs over a page break gets a small inline tick at the break.
  let ticked = false;
  for (const row of await page.$$("#nav .row.kind-chapter")) {
    await row.click(); await sleep(700);
    const t = await page.$("#editor .pb-tick");
    if (t) { await t.evaluate((e) => e.scrollIntoView({ block: "center" })); ticked = true; break; }
  }
  check(ticked, "a page break inside a paragraph is marked in the text");
  const sides = await page.$$eval(".page-side", (els) => els.map((e) => e.classList.contains("left") ? "L" : "R").join(""));
  check(/LR|RL/.test(sides), `editor shows left/right page bands (${sides})`);
  await shot("9-page-break-markers");
  // Text blocks (Ctrl+T), selection toolbar, editor right-click menu.
  {
    const item = async (text) => { const el = await page.evaluateHandle((t) => [...document.querySelectorAll(".smenu .smenu-item")].find((r) => r.querySelector(".smenu-label")?.textContent.trim().startsWith(t)), text); if (el.asElement()) { await el.asElement().click(); await sleep(250); return true; } return false; };
    const para = await page.$("#editor .manuscript > p:nth-of-type(4)");
    await para.evaluate((e) => e.scrollIntoView({ block: "center" }));
    const bb = await para.boundingBox();
    await page.mouse.click(bb.x + 60, bb.y + 8); await sleep(200);
    let done = nextLayout();
    await page.keyboard.down("Control"); await page.keyboard.press("t"); await page.keyboard.up("Control");
    await sleep(300);
    check(await page.$("#editor .manuscript > .tblock.tb-active"), "Ctrl+T turns the caret's paragraph into a text block with blue brackets");
    check(await page.$("#tb-textblock.on"), "the toolbar's text block button shows it is on");
    await page.keyboard.down("Control"); await page.keyboard.press("a"); await page.keyboard.up("Control");
    await sleep(200);
    const selOk = await page.evaluate(() => { const b = document.querySelector("#editor .tblock .tb-body"); return window.getSelection().toString().trim() === b.textContent.trim(); });
    check(selOk, "Ctrl+A inside a text block selects just that block");
    check(await page.$eval(".bubble", (e) => !e.hidden && e.querySelector(".bb").title.startsWith("Toggle text block on/off")), "a toolbar floats above the selection, text block toggle first");
    await shot("10a-text-block-selected");
    await done; await idle();
    // Right-click the block: its settings.
    const tb = await page.$("#editor .tblock .tb-body p");
    const tbb = await tb.boundingBox();
    await page.mouse.click(tbb.x + 30, tbb.y + 6, { button: "right" }); await sleep(250);
    check(await page.evaluate(() => [...document.querySelectorAll(".smenu .smenu-item")].some((r) => r.textContent.includes("Paragraph begins"))), "right-clicking a text block shows its settings");
    await item("Alignment");
    done = nextLayout();
    await item("Centred");
    await shot("10b-text-block-menu");
    await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
    await done; await idle(); await sleep(300);
    const pf = async () => { for (const fr of page.frames().filter((f) => /book\.html|shell-/.test(f.url()))) if (await Promise.race([fr.evaluate(() => document.querySelector(".wao-on") !== null).catch(() => false), sleep(3000).then(() => false)])) return fr; };
    check(await (await pf()).evaluate(() => document.querySelector(".lb-tblock.lb-align-center") !== null), "a centred text block is centred in the preview");
    check(await page.$('#editor .tblock[data-align="center"]'), "the editor shows the block centred too");
    await page.mouse.click(tbb.x + 30, tbb.y + 6, { button: "right" }); await sleep(250);
    await item("Paragraph begins"); await item("Small caps");
    done = nextLayout();
    await item("First clause");
    await page.keyboard.press("Escape"); await page.keyboard.press("Escape");
    await done; await idle(); await sleep(300);
    check(await (await pf()).evaluate(() => { const l = document.querySelector(".lb-tblock .lb-leadin"); return !!l && l.textContent.length > 3 && !/[,.]/.test(l.textContent); }), "small caps can run to the end of the first clause");
    await shot("10b2-small-caps-clause");
    // Hide it: gone from the preview, still in the editor.
    done = nextLayout();
    await page.hover("#editor .tblock"); await sleep(150);
    await page.click("#editor .tblock .tb-eye");
    await done; await idle(); await sleep(300);
    check(await (await pf()).evaluate(() => document.querySelector(".lb-tblock") === null) && await page.$("#editor .tblock.tb-hidden"), `a hidden text block stays in the editor but leaves the preview (${await (await pf()).evaluate(() => document.querySelectorAll(".lb-tblock").length)} in preview, ${await page.$$eval("#editor .tblock", (b) => b.map((x) => x.className).join("; "))}, x: ${await page.$eval(".ed-close-x", (x) => x.hidden + " " + x.style.left + "," + x.style.top)}, eye: ${JSON.stringify(await (await page.$("#editor .tblock .tb-eye"))?.boundingBox())})`);
    await shot("10c-text-block-hidden");
    await page.click("#editor .tblock .tb-eye"); await sleep(200);
    // Ctrl+T again takes the block away.
    await page.mouse.click(tbb.x + 30, tbb.y + 6); await sleep(150);
    await page.keyboard.down("Control"); await page.keyboard.press("t"); await page.keyboard.up("Control"); await sleep(250);
    check(!(await page.$("#editor .tblock")) && await page.evaluate(() => { const p = document.querySelectorAll("#editor .manuscript > p")[3]; return p && !p.dataset.align && !p.dataset.indent && !p.dataset.ts; }), "Ctrl+T inside a text block removes it and returns its text to body text");
    // The selection toolbar's block options make a text block when there isn't one yet.
    await page.evaluate(() => {
      const p = document.querySelectorAll("#editor .manuscript > p")[2];
      const r = document.createRange(); r.selectNodeContents(p);
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    });
    await sleep(300);
    const bbs = await page.$$(".bubble .bb");
    const bbTitles = await page.$$eval(".bubble .bb", (bs) => bs.map((b) => b.title.split(" (")[0]));
    check(bbs.length === 5 && /^Toggle text block/.test(bbTitles[0]) && /^Subheading/.test(bbTitles[1]) && /^Bold/.test(bbTitles[2]) && /^Italic/.test(bbTitles[3]) && /^Alignment/.test(bbTitles[4]),
      `the selection toolbar has text block, subheading, bold, italic and alignment (${bbTitles.join(" | ")})`);
    // Hovering the alignment tool opens all six alignments; one click makes a text block aligned so.
    await bbs[4].hover(); await sleep(250);
    const flyN = await page.$$eval(".bubble .bb-fly .bb-fly-item", (x) => x.length);
    await shot("10e0a-toolbar-alignment-hover");
    await page.evaluate(() => [...document.querySelectorAll(".bubble .bb-fly .bb-fly-item")].find((x) => x.textContent.includes("last line centred")).click()); await sleep(300);
    check(flyN === 6 && await page.$('#editor .manuscript > .tblock[data-align="justify-center"]'), `hovering alignment offers six (left, centred, right, each ragged or justified) and a click makes an aligned text block (${flyN})`);
    // The block's label lists its effects; the minus beside one takes it off.
    await page.click("#editor .manuscript > .tblock .tb-body p"); await sleep(200);
    await shot("10e0b-block-label-effects");
    check(await page.$('#editor .manuscript > .tblock .tb-label .tb-fx[data-fx="align"]'), "the block's label lists the alignment under its type");
    await page.click('#editor .manuscript > .tblock .tb-label [data-rm="align"]'); await sleep(250);
    check(await page.$eval("#editor .manuscript > .tblock", (e) => !e.dataset.align), "the minus beside an effect removes it");
    // The type in the label opens the list of block types.
    await page.click('#editor .manuscript > .tblock .tb-type'); await sleep(250);
    const types = await page.$$eval(".smenu .smenu-label", (l) => l.map((x) => x.textContent.trim()));
    await shot("10e0c-block-type-menu");
    await item("Callout"); await sleep(300);
    check(types.includes("Text block") && types.includes("Callout") && await page.$("#editor .manuscript > .tblock.tb-callout") && await page.$("#editor .manuscript > .ed-spacer + .tblock.tb-callout + .ed-spacer"),
      `clicking the block type in its label changes it; a callout gets a spacer above and below (${types.join(", ")})`);
    for (let i = 0; i < 3; i++) { await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(150); }
    await sleep(150);
    // Space above in the right-click menu: one click adds a slight Spacer above the block (never space inside it).
    const count = (sel) => page.$$eval(sel, (e) => e.length);
    const sp0 = await count("#editor .manuscript > .ed-spacer");
    const tbx = await (await page.$("#editor .manuscript > .tblock .tb-body p")).boundingBox();
    await page.mouse.click(tbx.x + 30, tbx.y + 6, { button: "right" }); await sleep(250);
    const ctx = await page.$$eval('.smenu[data-level="0"] .smenu-item .smenu-label', (l) => l.map((x) => x.textContent.trim()));
    await shot("10d0-block-right-click");
    check(ctx[0] === "Unblock" && ctx[1] === "Block type" && ctx[2] === "Block style" && ctx.includes("Slice above") && ctx.includes("Slice below") && ctx.includes("Insert break") && !ctx.some((t) => /Insert spacer|Insert slice/.test(t)),
      `the block's menu starts Unblock, Block type, Block style, and offers Slice above and below (${ctx.slice(0, 4).join(" | ")})`);
    await page.evaluate(() => [...document.querySelectorAll('.smenu[data-level="0"] .smenu-item')].find((e) => e.querySelector(".smenu-label").textContent.trim() === "Space above").click()); await sleep(300);
    check(await count("#editor .manuscript > .ed-spacer") === sp0 + 1 && await page.$('#editor .manuscript > .ed-spacer[data-size="0.35"] + .tblock'), "clicking Space above adds a slight Spacer above the block");
    // Hovering the block shows the plus in a grey L at its bottom corner; it adds a Spacer below.
    await page.hover("#editor .manuscript > .tblock .tb-body"); await sleep(200);
    await shot("10e0-spacer-and-toolbar");
    await page.click("#editor .manuscript > .tblock .tb-add.below"); await sleep(250);
    check(await page.$("#editor .manuscript > .tblock + .ed-spacer"), "the plus at the block's bottom corner adds a Spacer below it");
    // A spacer's plus and minus, on its right, step through the sizes; the height flashes.
    await page.hover("#editor .manuscript > .tblock + .ed-spacer"); await sleep(150);
    await page.click("#editor .manuscript > .tblock + .ed-spacer .sp-step.plus"); await sleep(120);
    await shot("10e0d-spacer-plus-flash");
    check(await page.$eval("#editor .manuscript > .tblock + .ed-spacer", (e) => e.dataset.size === "1" && !!e.querySelector(".sp-val.flash")), "the spacer's plus goes to the next size and flashes it");
    {
      const nsp = await count("#editor .manuscript > .ed-spacer");
      await page.hover("#editor .manuscript > .tblock + .ed-spacer"); await sleep(150);
      check(await page.$eval(".ed-close-x", (x) => !x.hidden && x.title === "Delete"), "an X shows at the top right of a hovered spacer");
      await shot("10e0e-spacer-close-x");
      await page.click(".ed-close-x"); await sleep(250);
      check(await count("#editor .manuscript > .ed-spacer") === nsp - 1, "the X deletes the spacer");
      const tb = await page.$("#editor .manuscript > .tblock");
      const r = await tb.boundingBox();
      await page.mouse.move(r.x + r.width / 2, r.y + 8); await sleep(150);
      check(await page.$eval(".ed-close-x", (x) => !x.hidden && x.title.startsWith("Turn the text block off")), "a text block shows an X that turns the block off");
    }
    await page.keyboard.press("Escape");
    await page.keyboard.down("Control"); for (let i = 0; i < 8; i++) await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(300);
    // A line divider between paragraphs, which right-click turns into an ornamental break.
    {
      const p2 = await (await page.$$("#editor .manuscript > p"))[1].boundingBox();
      await page.mouse.click(p2.x + 40, p2.y + 6, { button: "right" }); await sleep(250);
      await page.evaluate(() => [...document.querySelectorAll('.smenu[data-level="0"] .smenu-item')].find((e) => e.querySelector(".smenu-label").textContent.trim() === "Slice below").click()); await sleep(250);
      check(await page.$('#editor .manuscript > .ed-divider[data-look="slice"]'), "right-click Slice below inserts a slice (an invisible placeholder) between paragraphs");
      // Arrow keys stop on the slice (selected, in blue), then go on into the next paragraph at the same place across.
      {
        const before = await page.evaluate(() => { const d = document.querySelector('#editor .manuscript > .ed-divider[data-look="slice"]'); let p = d.previousElementSibling; while (p && p.tagName !== "P") p = p.previousElementSibling; const r = p.getBoundingClientRect(); return { x: r.x + r.width * 0.4, y: r.bottom - 6 }; });
        await page.mouse.click(before.x, before.y); await sleep(150);
        const x0 = await page.evaluate(() => window.getSelection().getRangeAt(0).getBoundingClientRect().x);
        await page.keyboard.press("ArrowDown"); await sleep(150);
        const onSlice = await page.$('#editor .manuscript > .ed-divider[data-look="slice"].ProseMirror-selectednode');
        await shot("10d1-arrow-onto-slice");
        await page.keyboard.press("ArrowDown"); await sleep(150);
        const after = await page.evaluate(() => { const s = window.getSelection(); const r = s.getRangeAt(0).getBoundingClientRect(); const d = document.querySelector('#editor .manuscript > .ed-divider[data-look="slice"]'); let p = d.nextElementSibling; while (p && p.tagName !== "P") p = p.nextElementSibling; return { x: r.x, inNext: p.contains(s.anchorNode) }; });
        check(onSlice && after.inNext && Math.abs(after.x - x0) < 30, `the down arrow stops on a slice, then goes into the next paragraph at the same place (${Math.round(x0)} -> ${Math.round(after.x)})`);
      }
      // A copied divider pasted at the end of a later paragraph goes below it.
      const pasted = await page.evaluate(() => {
        const p = document.querySelectorAll("#editor .manuscript > p")[4];
        const r = document.createRange(); r.selectNodeContents(p); r.collapse(false);
        const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
        return new Promise((res) => setTimeout(() => {
          const dt = new DataTransfer();
          dt.setData("text/html", '<div class="ed-divider" contenteditable="false"><hr></div>');
          dt.setData("text/plain", "");
          document.querySelector("#editor .ProseMirror").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
          setTimeout(() => { const d = document.querySelectorAll("#editor .manuscript > .ed-divider"); const prevReal = (x) => { let y = x.previousElementSibling; while (y && y.classList.contains("ProseMirror-widget")) y = y.previousElementSibling; return y; };
          const ok = d.length === 2 && [...d].some((x) => prevReal(x) === p); res(ok ? true : `${d.length}: ${[...document.querySelectorAll("#editor .manuscript > *")].slice(0, 9).map((x) => x.className || x.tagName).join(",")}`); }, 200);
        }, 150));
      });
      check(pasted === true, `a divider pasted at the end of a paragraph goes below it (${pasted})`);
      await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(250);
      const scenes = (await page.$$("#editor .manuscript > .scene-break")).length;
      const dv = await (await page.$("#editor .manuscript > .ed-divider")).boundingBox();
      await page.mouse.click(dv.x + dv.width / 2, dv.y + dv.height / 2, { button: "right" }); await sleep(250);
      const labels = await page.$$eval(".smenu .smenu-label", (els) => els.map((e) => e.textContent.trim()));
      check(["Unslice", "Convert to spacer", "Convert to break", "Convert to divider", "Block"].every((l) => labels.includes(l)), "right-clicking a slice offers spacer, break, divider and insert element");
      await page.evaluate(() => { const r = [...document.querySelectorAll(".smenu .smenu-item")].find((e) => e.textContent.includes("Convert to break")); r.dispatchEvent(new MouseEvent("mouseenter")); });
      await sleep(400);
      const subLabels = await page.$$eval('.smenu[data-level="1"] .smenu-label', (els) => els.map((e) => e.textContent.trim()));
      check(["Line break", "Paragraph break", "Scene break", "Page break", "Chapter break"].every((l) => subLabels.includes(l)), "Convert to break holds line, paragraph, scene, page and chapter breaks");
      await shot("10e1-divider-menu");
      await page.evaluate(() => { const r = [...document.querySelectorAll('.smenu[data-level="0"] .smenu-item')].find((e) => e.textContent.includes("Convert to divider")); r.dispatchEvent(new MouseEvent("mouseenter")); });
      await sleep(400);
      const divLabels = await page.$$eval('.smenu[data-level="1"] .smenu-label', (els) => els.map((e) => e.textContent.trim()));
      check(["Ornament", "Horizontal line"].every((l) => divLabels.includes(l)) && !divLabels.includes("Ornamental line") && !divLabels.includes("Dotted line"), "Divider holds ornament and horizontal line (dotted and dashed are inside it)");
      await shot("10e1b-slice-divider-menu");
      await page.evaluate(() => { const r = [...document.querySelectorAll('.smenu[data-level="1"] .smenu-item')].find((e) => e.textContent.includes("Ornament")); r.dispatchEvent(new MouseEvent("mouseenter")); }); await sleep(400);
      await page.evaluate(() => [...document.querySelectorAll('.smenu[data-level="2"] .smenu-item')].find((e) => e.textContent.includes("template")).click()); await sleep(250);
      check(!(await page.$("#editor .manuscript > .ed-divider")) && (await page.$$("#editor .manuscript > .scene-break")).length === scenes + 1, "the slice becomes an ornamental break");
      await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(300);
      {
        // Divider › Dashed line › Half width.
        const s0b = await (await page.$('#editor .manuscript > .ed-divider[data-look="slice"]')).boundingBox();
        await page.mouse.click(s0b.x + s0b.width / 2, s0b.y + s0b.height / 2, { button: "right" }); await sleep(250);
        const hover = async (lvl, text) => { await page.evaluate(([lvl, text]) => { const r = [...document.querySelectorAll(`.smenu[data-level="${lvl}"] .smenu-item`)].find((e) => e.textContent.includes(text)); r.dispatchEvent(new MouseEvent("mouseenter")); }, [lvl, text]); await sleep(400); };
        await hover(0, "Convert to divider"); await hover(1, "Horizontal line");
        const hl = await page.$$eval('.smenu[data-level="2"] .smenu-label', (els) => els.map((e) => e.textContent.trim()));
        check(["Solid line", "Dotted line", "Dashed line", "Dash-dot line"].every((l) => hl.includes(l)), "Horizontal line holds solid, dotted, dashed and dash-dot lines");
        await page.evaluate(() => { const r = [...document.querySelectorAll('.smenu[data-level="2"] .smenu-item')].find((e) => e.textContent.includes("Dashed line")); r.dispatchEvent(new MouseEvent("mouseenter")); }); await sleep(400);
        await shot("10e1e-dashed-line-widths");
        await page.evaluate(() => [...document.querySelectorAll('.smenu[data-level="3"] .smenu-item')].find((e) => e.textContent.includes("Half width")).click()); await sleep(250);
        check(await page.$('#editor .manuscript > .ed-divider[data-look="dashed"][data-width="half"]'), "Divider › Dashed line › Half width makes a half-width dashed line");
        await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(300);
      }
      {
        const sl = await (await page.$('#editor .manuscript > .ed-divider[data-look="slice"]')).boundingBox();
        await page.mouse.click(sl.x + sl.width / 2, sl.y + sl.height / 2, { button: "right" }); await sleep(250);
        await page.evaluate(() => { const r = [...document.querySelectorAll('.smenu[data-level="0"] .smenu-item')].find((e) => /^\s*Block/.test(e.textContent)); r.dispatchEvent(new MouseEvent("mouseenter")); });
        await sleep(400);
        await shot("10e1c-slice-insert-element");
        const ib = await page.$$eval('.smenu[data-level="1"] .smenu-label', (els) => els.map((e) => e.textContent.trim()));
        check(["Text block", "Subheading", "Quote block", "Verse block", "Table block"].every((l) => ib.includes(l)) && !ib.includes("Paragraph") && !ib.includes("Page break"), "Insert block offers text, subheading, quote, verse and table blocks (no paragraph or page break)");
        // Table block: a grid that grows from 1 x 1; pick 2 x 3.
        await page.evaluate(() => [...document.querySelectorAll('.smenu[data-level="1"] .smenu-item')].find((e) => e.textContent.includes("Table block")).click()); await sleep(250);
        const c11 = await page.$('.table-grid .tg-cell[data-r="1"][data-c="1"]');
        const b11 = await c11.boundingBox(); await page.mouse.move(b11.x + 8, b11.y + 8); await sleep(80);
        const b22 = await (await page.$('.table-grid .tg-cell[data-r="2"][data-c="2"]')).boundingBox(); await page.mouse.move(b22.x + 8, b22.y + 8); await sleep(80);
        const b23 = await (await page.$('.table-grid .tg-cell[data-r="2"][data-c="3"]')).boundingBox(); await page.mouse.move(b23.x + 8, b23.y + 8); await sleep(120);
        await shot("10e1d-table-grid");
        const tables0 = (await page.$$("#editor .manuscript table")).length;
        await page.mouse.click(b23.x + 8, b23.y + 8); await sleep(300);
        const dims = await page.evaluate(() => { const t = [...document.querySelectorAll("#editor .manuscript table")].pop(); return t ? `${t.rows.length}x${t.rows[0].cells.length}` : ""; });
        check((await page.$$("#editor .manuscript table")).length === tables0 + 1 && dims === "2x3", `the table grid inserts a 2 x 3 table in place of the slice (${dims})`);
        await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(300);
        if (!(await page.$('#editor .manuscript > .ed-divider[data-look="slice"]'))) { await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(300); }
        {
          const sl2 = await (await page.$('#editor .manuscript > .ed-divider[data-look="slice"]')).boundingBox();
          await page.mouse.click(sl2.x + sl2.width / 2, sl2.y + sl2.height / 2, { button: "right" }); await sleep(250);
          await page.evaluate(() => { const r = [...document.querySelectorAll('.smenu[data-level="0"] .smenu-item')].find((e) => /^\s*Block/.test(e.textContent)); r.dispatchEvent(new MouseEvent("mouseenter")); });
          await sleep(400);
        }
        check(ib.includes("Internal number"), "Insert block offers an internal number");
        await page.evaluate(() => [...document.querySelectorAll('.smenu[data-level="1"] .smenu-item')].find((e) => e.textContent.includes("Internal number")).click()); await sleep(250);
        const inum = await page.$eval("#editor .manuscript > .ed-inum span", (e) => getComputedStyle(e, "::before").content).catch(() => "");
        await page.$eval("#editor .manuscript > .ed-inum", (e) => e.scrollIntoView({ block: "center" })); await sleep(150);
        await shot("10e1f-internal-number");
        check(inum === "counter(inum)" || /1/.test(inum), `the internal number shows its count (${inum})`);
        await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(300);
        {
          const sl3 = await (await page.$('#editor .manuscript > .ed-divider[data-look="slice"]')).boundingBox();
          await page.mouse.click(sl3.x + sl3.width / 2, sl3.y + sl3.height / 2, { button: "right" }); await sleep(250);
          await page.evaluate(() => { const r = [...document.querySelectorAll('.smenu[data-level="0"] .smenu-item')].find((e) => /^\s*Block/.test(e.textContent)); r.dispatchEvent(new MouseEvent("mouseenter")); });
          await sleep(400);
        }
        {
          const ib2 = await page.$$eval('.smenu[data-level="1"] .smenu-item', (e) => e.map((x) => x.textContent.trim()));
          check(/Callout/.test(ib2[1] ?? ""), `Callout is the second Block option (${ib2.slice(0, 3).join(" | ")})`);
          await page.evaluate(() => [...document.querySelectorAll('.smenu[data-level="1"] .smenu-item')].find((e) => e.textContent.includes("Callout")).click()); await sleep(250);
          await page.keyboard.type("Pop-out: the tide turns twice a day."); await sleep(300);
          const co = await page.$eval("#editor .manuscript > .tblock.tb-callout", (e) => ({ bg: getComputedStyle(e).backgroundColor, mt: parseFloat(getComputedStyle(e).marginTop) })).catch(() => null);
          await page.$eval("#editor .manuscript > .tblock.tb-callout", (e) => e.scrollIntoView({ block: "center" })).catch(() => {}); await sleep(1500);
          await shot("10e1g-callout-block");
          check(co && co.bg !== "rgba(0, 0, 0, 0)" && co.mt > 0, `a callout block is grey with space above (${JSON.stringify(co)})`);
          for (let k = 0; k < 8 && (await page.$("#editor .manuscript > .tblock.tb-callout") || !(await page.$('#editor .manuscript > .ed-divider[data-look="slice"]'))); k++) { await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(250); }
          const sl4 = await (await page.$('#editor .manuscript > .ed-divider[data-look="slice"]')).boundingBox();
          await page.mouse.click(sl4.x + sl4.width / 2, sl4.y + sl4.height / 2, { button: "right" }); await sleep(250);
          await page.evaluate(() => { const r = [...document.querySelectorAll('.smenu[data-level="0"] .smenu-item')].find((e) => /^\s*Block/.test(e.textContent)); r.dispatchEvent(new MouseEvent("mouseenter")); });
          await sleep(400);
        }
        const h0 = (await page.$$("#editor .manuscript > h2")).length;
        await page.evaluate(() => [...document.querySelectorAll('.smenu[data-level="1"] .smenu-item')].find((e) => e.textContent.includes("Subheading")).click()); await sleep(250);
        check((await page.$$("#editor .manuscript > h2")).length === h0 + 1 && !(await page.$('#editor .manuscript > .ed-divider[data-look="slice"]')), "Insert element turns the slice into a subheading");
        await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(300);
      }
      await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(300);
      // A divider converted to a spacer: a block with size icons inside.
      await page.mouse.click(p2.x + 40, p2.y + 6, { button: "right" }); await sleep(250);
      await page.evaluate(() => [...document.querySelectorAll('.smenu[data-level="0"] .smenu-item')].find((e) => e.querySelector(".smenu-label").textContent.trim() === "Slice below").click()); await sleep(250);
      const dv2 = await (await page.$("#editor .manuscript > .ed-divider")).boundingBox();
      await page.mouse.click(dv2.x + dv2.width / 2, dv2.y + dv2.height / 2, { button: "right" }); await sleep(250);
      await page.evaluate(() => [...document.querySelectorAll('.smenu[data-level="0"] .smenu-item')].find((e) => e.textContent.includes("Convert to spacer")).click()); await sleep(250);
      check(await page.$eval("#editor .manuscript > .ed-spacer", (e) => e.dataset.size === "0.35"), "a divider converts to a spacer block, a slight space by default");
      await page.click("#editor .manuscript > .ed-spacer .sp-size:nth-child(2)"); await sleep(250);
      check(await page.$eval("#editor .manuscript > .ed-spacer", (e) => e.dataset.size === "1" && e.querySelectorAll(".sp-size").length === 5), "the spacer's icons switch sizes (slight, line, paragraph, scene, exact)");
      await page.hover("#editor .manuscript > .ed-spacer"); await sleep(150);
      await shot("10e2-spacer-block");
      // Paste with the spacer selected stacks a second one under it; select both and merge them.
      await page.click("#editor .manuscript > .ed-spacer .sp-val"); await sleep(150);
      await page.evaluate(() => {
        const dt = new DataTransfer(); dt.setData("text/html", '<div class="ed-spacer" data-size="1"></div>'); dt.setData("text/plain", "");
        document.querySelector("#editor .ProseMirror").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
      });
      await sleep(250);
      check((await page.$$("#editor .manuscript > .ed-spacer")).length === 2, "pasting onto a selected spacer stacks a copy under it");
      await page.evaluate(() => {
        const sp = document.querySelectorAll("#editor .manuscript > .ed-spacer");
        let a = sp[0].previousElementSibling; while (a && a.tagName !== "P") a = a.previousElementSibling;
        let b = sp[1].nextElementSibling; while (b && b.tagName !== "P") b = b.nextElementSibling;
        const r = document.createRange(); r.setStart(a.firstChild, Math.max(0, a.firstChild.length - 3)); r.setEnd(b.firstChild, 3);
        const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
      });
      await sleep(250);
      const sb = await (await page.$$("#editor .manuscript > .ed-spacer"))[0].boundingBox();
      await page.mouse.click(sb.x + sb.width / 2, sb.y + sb.height / 2, { button: "right" }); await sleep(250);
      await shot("10e3-merge-spacers");
      const merged = await page.evaluate(() => { const it = [...document.querySelectorAll(".smenu .smenu-item")].find((e) => e.textContent.includes("Merge 2 spacers")); if (!it) return false; it.click(); return true; });
      await sleep(250);
      check(merged && (await page.$$("#editor .manuscript > .ed-spacer")).length === 1 && await page.$eval("#editor .manuscript > .ed-spacer", (e) => e.dataset.size === "2"), "two selected spacers merge into one of their combined height");
      await page.keyboard.down("Control"); for (let i = 0; i < 5; i++) await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(300);
      // Toolbar tools drag into the document.
      const count = (sel) => page.$$eval(sel, (e) => e.length);
      const dragTo = async (btn, target, midShot) => {
        const b = await page.$eval(btn, (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
        await page.mouse.move(b.x, b.y); await page.mouse.down();
        await page.mouse.move(b.x + 20, b.y + 30, { steps: 4 });
        await page.mouse.move(target.x, target.y, { steps: 8 }); await sleep(120);
        if (midShot) await shot(midShot);
        await page.mouse.up(); await sleep(250);
      };
      const gapBelow = (n) => page.evaluate((n) => { const ps = [...document.querySelectorAll("#editor .manuscript > p")]; const a = ps[n].getBoundingClientRect(), b = ps[n + 1].getBoundingClientRect(); return { x: a.x + a.width / 2, y: (a.bottom + b.top) / 2, okIdx: n }; }, n);
      const d0 = await count("#editor .manuscript > .ed-divider");
      await dragTo("#tb-slice", await gapBelow(1), "10f-drag-divider");
      const dAfter = await page.evaluate(() => { const ps = [...document.querySelectorAll("#editor .manuscript > p")]; let n = ps[1].nextElementSibling; while (n && n.classList.contains("ProseMirror-widget")) n = n.nextElementSibling; return n && n.classList.contains("ed-divider"); });
      check((await count("#editor .manuscript > .ed-divider")) === d0 + 1 && dAfter, "a slice dragged from the toolbar drops into the gap under the line");
      // The slice tool stays on: each click in a gap slices there; a second click in the same gap removes it.
      await page.click("#tb-slice"); await sleep(150);
      check(await page.$eval("#tb-slice", (e) => e.classList.contains("tool-on")), "clicking the scalpel turns the slice tool on");
      const s0 = await count('#editor .manuscript > .ed-divider[data-look="slice"]');
      const g1 = await gapBelow(2), g2 = await gapBelow(4);
      await page.mouse.move(g1.x, g1.y); await sleep(120);
      await shot("10f2-slice-tool-hover");
      await page.mouse.click(g1.x, g1.y); await sleep(200);
      await page.mouse.click(g2.x, g2.y + 2); await sleep(200);
      check((await count('#editor .manuscript > .ed-divider[data-look="slice"]')) === s0 + 2, "with the slice tool on, two clicks make two slices");
      const sl1 = await page.evaluate(() => { const r = document.querySelectorAll('#editor .manuscript > .ed-divider[data-look="slice"]')[0].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y - 1 }; });
      await page.mouse.move(sl1.x, sl1.y); await sleep(120);
      await shot("10f3-slice-tool-remove");
      await page.mouse.click(sl1.x, sl1.y); await sleep(200);
      check((await count('#editor .manuscript > .ed-divider[data-look="slice"]')) === s0 + 1, "slicing the same gap again removes the slice");
      // Slicing between two paragraphs of a text block cuts it into two blocks.
      await page.keyboard.press("Escape"); await sleep(100);
      await page.evaluate(() => {
        const ps = document.querySelectorAll("#editor .manuscript > p");
        const a = ps[6], b = ps[7];
        const txt = (el) => document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
        const r = document.createRange(); r.setStart(txt(a), 2); r.setEnd(txt(b), 2);
        const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(r);
      });
      await sleep(150);
      await page.keyboard.down("Control"); await page.keyboard.press("t"); await page.keyboard.up("Control"); await sleep(250);
      const tb0 = await count("#editor .manuscript > .tblock");
      const inner = await page.evaluate(() => { const blocks = [...document.querySelectorAll("#editor .manuscript > .tblock")].filter((b) => b.querySelectorAll(".tb-body > p").length >= 2); if (!blocks.length) return null; const ps = blocks[0].querySelectorAll(".tb-body > p"); const r1 = ps[0].getBoundingClientRect(), r2 = ps[1].getBoundingClientRect(); return { x: r1.x + r1.width / 2, y: (r1.bottom + r2.top) / 2 }; });
      if (inner) {
        await page.click("#tb-slice"); await sleep(150);
        await page.mouse.move(inner.x, inner.y); await sleep(120);
        await shot("10f4-slice-inside-text-block");
        await page.mouse.click(inner.x, inner.y); await sleep(250);
        const split = await page.evaluate(() => { const sl = [...document.querySelectorAll('#editor .manuscript > .ed-divider[data-look="slice"]')]; return sl.some((d) => { let p = d.previousElementSibling, n = d.nextElementSibling; while (p && p.classList.contains("ProseMirror-widget")) p = p.previousElementSibling; while (n && n.classList.contains("ProseMirror-widget")) n = n.nextElementSibling; return p?.classList.contains("tblock") && n?.classList.contains("tblock"); }); });
        check(split && (await count("#editor .manuscript > .tblock")) === tb0 + 1, "a slice between two paragraphs of a text block cuts it into two text blocks");
        await page.keyboard.press("Escape"); await sleep(100);
        await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(250);
      } else check(false, "a text block holding two paragraphs was made for the slice test");
      await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(250);
      check(!(await page.$eval("#tb-slice", (e) => e.classList.contains("tool-on"))), "Esc turns the slice tool off");
      await page.keyboard.down("Control"); for (let i = 0; i < 3; i++) await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(250);
      // Long press the spacer tool: the spinner fills, then its sizes open.
      const sbx = await page.$eval("#tb-spacer", (e) => { const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
      await page.mouse.move(sbx.x, sbx.y); await page.mouse.down(); await sleep(250);
      check(await page.$eval("#tb-spacer", (e) => e.classList.contains("holding")), "holding the spacer tool shows the spinning ring");
      await shot("10g-hold-spinner");
      await sleep(500); await page.mouse.up(); await sleep(150);
      await shot("10h-hold-spacer-sizes");
      const picked = await page.evaluate(() => { const it = [...document.querySelectorAll(".smenu .smenu-item")].find((e) => e.textContent.includes("Paragraph break")); if (!it) return false; it.click(); return true; });
      await sleep(150);
      check(picked && (await page.$eval("#tb-spacer", (e) => e.title)).includes("paragraph break") && !(await page.$("#tb-spacer .tb-badge")), "a long press on the spacer tool picks its size");
      await dragTo("#tb-spacer", await gapBelow(3), "10i-drag-spacer");
      // Custom size from the same menu: type a height in lines.
      await page.mouse.move(sbx.x, sbx.y); await page.mouse.down(); await sleep(750); await page.mouse.up(); await sleep(150);
      await page.evaluate(() => [...document.querySelectorAll(".smenu .smenu-item")].find((e) => e.textContent.includes("Custom"))?.click());
      await sleep(150);
      await shot("10i2-custom-spacer");
      await page.keyboard.type("3.25"); await page.keyboard.press("Enter"); await sleep(150);
      check((await page.$eval("#tb-spacer", (e) => e.title)).includes("3.25 lines"), "Custom… in the spacer tool's menu sets an exact height");
      check((await count('#editor .manuscript > .ed-spacer[data-size="1.5"]')) === 1, "the spacer dragged in has the size picked");
      const t0 = await count("#editor .manuscript > .tblock");
      const p5 = await page.evaluate(() => { const r = document.querySelectorAll("#editor .manuscript > p")[5].getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
      await dragTo("#tb-textblock", p5, "10j-drag-text-block");
      check((await count("#editor .manuscript > .tblock")) === t0 + 1, "the text block tool dropped on a paragraph makes it a text block");
      await page.keyboard.down("Control"); for (let i = 0; i < 4; i++) await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(300);
      await page.$eval("#editor-scroll", (e) => { e.scrollTop = 0; });
      // Widows, orphans and runts get a thin grey underline; a click shows them in the preview; right-click ignores one.
      let nf = 0;
      for (let i = 0; i < 120 && !nf; i++) { await sleep(300); nf = await count("#editor .wo-flag"); }
      console.log(`layout flags in this chapter: ${nf}`, await page.$eval("#ed-title", (e) => e.value), await page.$$eval("#editor .wo-flag", (e) => e.map((x) => x.textContent).join(" | ")), await page.evaluate(() => JSON.stringify((window.__waoFlags ?? "none").slice?.(0, 4) ?? "none") + " of " + (window.__waoFlags?.length ?? "?")));
      check(nf > 0, "the sample chapter has a flagged line to test");
      if (nf) {
        await page.$eval("#editor .wo-flag", (e) => e.scrollIntoView({ block: "center" })); await sleep(200);
        const fb = await page.$eval("#editor .wo-flag", (e) => { const r = e.getBoundingClientRect(); return { x: r.x + Math.min(8, r.width / 2), y: r.y + r.height / 2 }; });
        await shot("10k0-widow-orphan-underline");
        check(await page.$eval("#editor .wo-flag", (e) => { const cs = getComputedStyle(e); return cs.textDecorationLine === "underline" && cs.textDecorationStyle === "solid" && cs.color === getComputedStyle(e.parentElement).color; }), "flagged words get a thin grey underline in the text's own colour");
        await page.mouse.click(fb.x, fb.y); await sleep(450);
        let ring = false;
        for (const fr of page.frames().filter((f) => /book\.html|shell-/.test(f.url()))) if (await Promise.race([fr.evaluate(() => !!document.querySelector(".wao-on .wao-ring")).catch(() => false), sleep(3000).then(() => false)])) ring = true;
        await shot("10k1-widow-shown-in-preview");
        check(ring, "clicking a flagged word turns the preview to it and rings the line");
        await sleep(2200);
        await page.mouse.click(fb.x, fb.y, { button: "right" }); await sleep(250);
        await shot("10k-widow-orphan-menu");
        check(await page.$eval(".smenu .smenu-info", (e) => /page \d+/i.test(e.textContent) && /^(Widow|Orphan|Runt)$/.test(e.querySelector(".smenu-info-tag")?.textContent ?? "") && !e.closest(".smenu-item") && !e.closest(".smenu-col")), "the right-click menu's info box names the warning (widow, orphan or runt), beside the options");
        check(await page.$$eval(".smenu .smenu-col .smenu-item", (els) => els.map((e) => e.textContent.trim()).join("|")).then((t) => /^Show in Previewer\|Ignore\|Ignore all/.test(t)), "the options are Show in Previewer, Ignore, Ignore all, in that order");
        const ig = await page.evaluate(() => { const it = [...document.querySelectorAll(".smenu .smenu-item")].find((e) => (e.querySelector(".smenu-label")?.textContent ?? e.textContent).trim() === "Ignore"); if (!it) return false; it.click(); return true; });
        await sleep(250);
        check(ig && (await count("#editor .wo-flag")) === nf - 1, "Ignore on a flagged line removes its underline");
      }
    }
    // The chapter heading block's asterisk opens the heading styles.
    await page.hover("#ed-head"); await sleep(150);
    check(await page.$eval("#ed-head-star", (e) => getComputedStyle(e).opacity === "1"), "the chapter heading block shows its asterisk on hover");
    // Selecting a few words and Ctrl+T splits them into their own paragraph.
    const before = await page.$$eval("#editor .manuscript > *", (els) => els.length);
    await page.evaluate(() => {
      const p = document.querySelectorAll("#editor .manuscript > p")[4];
      const t = p.firstChild; const r = document.createRange(); r.setStart(t, 10); r.setEnd(t, 30);
      const s = window.getSelection(); s.removeAllRanges(); s.addRange(r);
    });
    await sleep(200);
    await page.keyboard.down("Control"); await page.keyboard.press("t"); await page.keyboard.up("Control"); await sleep(300);
    const after = await page.$$eval("#editor .manuscript > *", (els) => els.length);
    check(after === before + 2 && await page.$("#editor .manuscript > .tblock"), `a selection inside a paragraph becomes its own text block (${before} -> ${after} blocks)`);
    await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(300);
    // Split the chapter at the caret from the right-click menu.
    const rows = (await page.$$("#nav .row")).length;
    const p2 = await page.$("#editor .manuscript > p:nth-of-type(6)");
    await p2.evaluate((e) => e.scrollIntoView({ block: "center" }));
    const pb = await p2.boundingBox();
    await page.mouse.click(pb.x + 2, pb.y + 6, { button: "right" }); await sleep(250);
    await shot("10d-editor-right-click");
    await item("Split chapter here"); await sleep(800);
    check((await page.$$("#nav .row")).length === rows + 1, "Split chapter here makes a new chapter from the caret on");
  }
} finally {
  await browser.disconnect();
  proc.kill();
}

function fs_exists(p) {
  return !!p && fs.existsSync(p);
}
