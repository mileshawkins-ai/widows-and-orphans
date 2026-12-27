// Smoke test for the contents editor and endnotes. Runs on its own port, so it can run at
// the same time as smoke-app.mjs.
// Usage: xvfb-run -a node scripts/smoke-contents.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";
import JSZip from "jszip";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.rmSync(path.join(outDir, "profile"), { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", "--remote-debugging-port=9334", `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9334", defaultViewport: null }).catch(() => undefined); }
if (!browser) throw new Error("could not connect to Electron");

try {
  let page;
  for (let i = 0; i < 20 && !page; i++) { page = (await browser.pages()).find((p) => p.url().endsWith("renderer/index.html")); if (!page) await sleep(300); }
  page.on("pageerror", (e) => check(false, `no script errors (${e.message})`));
  await page.setViewport({ width: 1600, height: 960, deviceScaleFactor: Number(process.env.WAO_SHOT_SCALE ?? 1) });
  const shot = async (name) => { await sleep(400); await page.screenshot({ path: `${outDir}/${name}.png` }); };
  const settle = async () => { await sleep(900); await page.waitForFunction(() => document.getElementById("preview-busy").hidden, { timeout: 90000 }); await sleep(400); };
  const rows = () => page.$$eval("#toc-pane .toc-row", (l) => l.map((r) => ({ key: r.dataset.key, d: r.style.getPropertyValue("--d"), out: r.classList.contains("out"), kind: r.className.match(/kind-(\S+)/)[1], title: r.querySelector(".toc-title").value, no: r.querySelector(".toc-c-number")?.textContent, page: r.querySelector(".toc-c-page")?.textContent })));
  const nav = () => page.$$eval("#nav .row .name", (l) => l.map((x) => x.textContent));
  const openNav = async (name) => { await page.evaluate((n) => [...document.querySelectorAll("#nav .row[data-id]")].find((r) => r.querySelector(".name").textContent === n).click(), name); await sleep(500); };
  /** The contents page as the preview prints it. */
  const printed = async () => { for (const f of page.frames()) { const r = await f.evaluate(() => [...document.querySelectorAll("ol.lb-toc a")].map((a) => ({ text: a.textContent.trim().replace(/\s+/g, " ").replace(/\u00AD/g, ""), page: a.dataset.waoPage }))).catch(() => []); if (r.length && await f.evaluate(() => innerWidth > 100 && getComputedStyle(frameElement).visibility !== "hidden").catch(() => false)) return r; } return []; };
  const item = async (label) => { const el = await page.evaluateHandle((t) => [...document.querySelectorAll(".smenu .smenu-item")].find((e) => e.querySelector(".smenu-label").textContent.trim() === t), label); await el.asElement().click(); await sleep(300); };

  await page.waitForFunction(() => document.body.classList.contains("has-book"), { timeout: 60000 });
  await settle();
  await openNav("Contents"); await settle();
  let r = await rows();
  console.log(r);
  check(r.length >= 6 && r.some((x) => x.kind === "part") && r.some((x) => x.kind === "chapter" && x.no === "1"), "the contents page opens as a table with parts, chapters and their numbers");
  const heads = () => page.$$eval("#toc-pane .toc-cols .toc-c", (l) => l.map((x) => x.dataset.col).join());
  check(await heads() === "number,title,page", "columns: number, title, page");
  let p = await printed();
  console.log(p);
  const by = (list, t) => list.find((x) => x.text.includes(t));
  check(r.filter((x) => !x.out).every((x) => by(p, x.title)?.page === x.page), "the table shows the same page numbers as the printed contents");
  await page.evaluate(() => document.querySelector('#toc-pane .toc-row.kind-chapter .toc-title').focus());
  await shot("1-contents-editor");

  // The printed numbers are the folios on the pages themselves.
  const folio = await (async () => { for (const f of page.frames()) { const v = await f.evaluate(() => { const a = document.querySelector("ol.lb-toc li.lb-toc-chapter a"); const t = a && document.getElementById(a.getAttribute("href").slice(1)); return t ? [a.dataset.waoPage, t.closest(".pagedjs_page").style.getPropertyValue("--lb-folio").replace(/"/g, "")] : null; }).catch(() => null); if (v) return v; } })();
  check(folio && folio[0] === folio[1] && folio[0] !== "", `contents numbers match the page numbers printed in the book (${folio})`);
  check(Number(folio[0]) % 2 === 1, "the first chapter, on a right-hand page, has an odd page number");

  // Rename, arrows, Enter, Tab, Shift+Tab, Backspace.
  const chapters = r.filter((x) => x.kind === "chapter");
  const focus = (k) => page.evaluate((key) => { const i = document.querySelector(`#toc-pane .toc-row[data-key="${key}"] .toc-title`); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, k);
  await focus(chapters[0].key);
  await page.keyboard.type(" X"); await sleep(200);
  check((await nav()).includes(`${chapters[0].title} X`), "typing a title renames the chapter in the navigator");
  await page.keyboard.press("Backspace"); await page.keyboard.press("Backspace");
  await page.keyboard.press("ArrowDown");
  check(await page.evaluate(() => document.activeElement.closest(".toc-row")?.dataset.key) === chapters[1].key, "Down moves to the next title");
  await page.keyboard.press("Enter"); await sleep(200);
  await page.keyboard.type("The Harbour Wall"); await sleep(200);
  r = await rows();
  let k = r.findIndex((x) => x.title === "The Harbour Wall");
  check(r[k - 1]?.key === chapters[1].key && r[k].no === "3" && r[k].d === r[k - 1].d && (await nav()).includes("The Harbour Wall"), "Enter adds the next chapter, numbered, and it appears in the navigator");
  await page.keyboard.down("Shift"); await page.keyboard.press("Tab"); await page.keyboard.up("Shift"); await sleep(200);
  r = await rows();
  check(r.find((x) => x.title === "The Harbour Wall").d === "0", "Shift+Tab takes the chapter out of its part");
  await page.keyboard.press("Tab"); await sleep(200);
  r = await rows();
  check(r.find((x) => x.title === "The Harbour Wall").d === "1" && await page.evaluate(() => document.activeElement.value) === "The Harbour Wall", "Tab puts it back inside the part above, caret kept");
  await page.keyboard.press("Tab"); await sleep(200);
  check((await rows()).find((x) => x.title === "The Harbour Wall").d === "1", "a chapter can't go inside another chapter");
  await settle();
  p = await printed();
  check(by(p, "The Harbour Wall")?.text.startsWith("3") && by(p, "The Harbour Wall").page, "the new chapter is in the printed contents with its number and page");
  await page.keyboard.press("Enter"); await sleep(200);
  const n = (await rows()).length;
  await page.keyboard.press("Backspace"); await sleep(200);
  check((await rows()).length === n - 1, "Backspace takes an empty new chapter away");

  // Right-click: leave out, unnumber.
  const hw = (await rows()).find((x) => x.title === "The Harbour Wall").key;
  await page.click(`#toc-pane .toc-row[data-key="${hw}"] .toc-title`, { button: "right" }); await sleep(250);
  await shot("2-contents-right-click");
  await item("Numbered");
  check((await rows()).find((x) => x.key === hw).no === "", "right-click makes a chapter unnumbered");
  await item("Numbered"); await item("Include in Table of Contents");
  check((await rows()).find((x) => x.key === hw).out, "right-click leaves an entry out; it stays in the table, struck through");
  await page.keyboard.press("Escape"); await settle();
  check(!by(await printed(), "The Harbour Wall"), "an entry left out isn't printed in the contents");

  // Subheadings and columns.
  await openNav(chapters[0].title);
  await page.evaluate(() => { const el = document.querySelector("#editor .manuscript > p:nth-of-type(3)"); const s = getSelection(); const g = document.createRange(); g.setStart(el.firstChild, 0); g.collapse(true); s.removeAllRanges(); s.addRange(g); el.closest(".manuscript").focus(); });
  await sleep(200); await page.keyboard.type("Oilcloth"); await page.keyboard.press("Enter"); await page.keyboard.press("ArrowUp"); await page.keyboard.press("ArrowUp"); await sleep(100);
  await page.keyboard.down("Control"); await page.keyboard.down("Alt"); await page.keyboard.press("2"); await page.keyboard.up("Alt"); await page.keyboard.up("Control"); await sleep(500);
  check(await page.$$eval("#editor h2", (l) => l.some((x) => x.textContent === "Oilcloth")), "a subheading was made in the chapter");
  await openNav("Contents");
  await page.click("#sb-custom"); await sleep(300);
  await page.click('[data-toc="subheadings"]'); await settle();
  r = await rows(); p = await printed();
  const sub = r.find((x) => x.title === "Oilcloth");
  check(sub?.kind === "heading" && by(p, "Oilcloth")?.page === sub.page && sub.page !== "", `subheadings can be listed, with their page (${sub?.page})`);
  await focus(sub.key); await page.keyboard.type(" and Twine"); await sleep(200);
  await page.click(`#toc-pane .toc-row[data-key="${sub.key}"] .toc-title`, { button: "right" }); await sleep(250); await item("Include in Table of Contents"); await page.keyboard.press("Escape");
  await openNav(chapters[0].title);
  check(await page.$$eval("#editor h2", (l) => l.some((x) => x.textContent === "Oilcloth and Twine" && x.hasAttribute("data-no-toc"))), "a subheading renamed or left out in the table changes in its chapter");
  await openNav("Contents");
  await page.click(`#toc-pane .toc-row[data-key="${sub.key}"] .toc-title`, { button: "right" }); await sleep(250); await item("Include in Table of Contents"); await page.keyboard.press("Escape");
  const box = async (c) => (await page.$(`#toc-pane .toc-cols [data-col="${c}"]`)).boundingBox();
  const a = await box("page"), b = await box("number");
  await page.mouse.move(a.x + 20, a.y + 5); await page.mouse.down(); await page.mouse.move(b.x + 40, b.y + 5, { steps: 4 }); await page.mouse.move(b.x + 5, b.y + 5, { steps: 4 }); await page.mouse.up(); await sleep(300);
  check(await heads() === "page,number,title", "dragging a column heading moves the column");
  await settle();
  await shot("3-contents-columns-subheadings");
  const a2 = await box("page"), b2 = await box("title");
  await page.mouse.move(a2.x + 5, a2.y + 5); await page.mouse.down(); await page.mouse.move(b2.x + 60, b2.y + 5, { steps: 6 }); await page.mouse.up(); await sleep(300);
  check(await heads() === "number,title,page", `and back (${await heads()})`);
  const g = await (await page.$("#toc-pane .toc-grip.left")).boundingBox();
  const w0 = (await box("page")).width;
  await page.mouse.move(g.x + 3, g.y + 5); await page.mouse.down(); await page.mouse.move(g.x - 40, g.y + 5, { steps: 5 }); await page.mouse.up(); await sleep(300);
  check((await box("page")).width > w0 + 25, "dragging a column's edge resizes it");

  // Endnotes.
  await openNav(chapters[0].title);
  const note = async (kind, sel, text) => {
    await page.evaluate((s) => { const el = document.querySelector(s); const g = document.createRange(); g.selectNodeContents(el); g.collapse(false); const x = getSelection(); x.removeAllRanges(); x.addRange(g); el.closest(".manuscript").focus(); }, sel);
    await sleep(150); await page.click("#tb-insert"); await sleep(250); await item(kind); await sleep(300);
    await page.keyboard.type(text); await sleep(100);
  };
  await note("Endnote", "#editor .manuscript > p:nth-of-type(1)", "Harbour records, vol. 3.");
  await shot("4-endnote-popover");
  await page.click("#popover .primary"); await sleep(300);
  await note("Footnote", "#editor .manuscript > p:nth-of-type(2)", "A footnote."); await page.click("#popover .primary"); await sleep(300);
  const refs = await page.$$eval("#editor .fn-ref", (l) => l.map((x) => x.textContent).join());
  check(refs === "1,a,b", `(${refs}) with endnotes in the chapter, its footnotes are lettered`);
  await settle();
  const marks = await (async () => { for (const f of page.frames()) { const m = await f.evaluate(() => { const c = document.querySelector(".pagedjs_pages [data-footnote-call]"); const k = document.querySelector(".pagedjs_pages [data-footnote-marker]"); return c && k ? getComputedStyle(c, "::after").content + getComputedStyle(k, "::marker").content + getComputedStyle(k, "::before").content : ""; }).catch(() => ""); if (m) return m; } return ""; })();
  check(/lower-alpha/.test(marks), `and in print (${marks})`);
  await openNav(chapters[1].title);
  await note("Endnote", "#editor .manuscript > p:nth-of-type(1)", "Aldwick parish map, 1871."); await page.click("#popover .primary"); await sleep(300);
  check((await nav()).filter((x) => x === "Notes").length === 1, "the first endnote adds one Notes page to the back matter");
  await openNav("Notes"); await settle();
  const notes = async () => { for (const f of page.frames()) { const t = await f.evaluate(() => { const e = document.querySelector(".lb-kind-x, .lb-endnotes"); return e ? e.innerText.replace(/\u00AD/g, "") : ""; }).catch(() => ""); if (t) return t; } return ""; };
  const nt = await notes();
  console.log(JSON.stringify(nt));
  check(/1\.\s*Harbour records/.test(nt) && /1\.\s*Aldwick parish/.test(nt) && nt.includes(chapters[0].title) && !nt.includes("A footnote"), "the Notes page gathers the endnotes by chapter, numbered from 1");
  await shot("5-notes-page");

  await page.click("#export-all");
  await page.waitForFunction(() => !document.getElementById("toast").hidden && /Saved|failed/.test(document.getElementById("toast").textContent), { timeout: 40000 });
  const epub = fs.readdirSync(outDir).filter((f) => f.endsWith(".epub")).map((f) => path.join(outDir, f))[0];
  const zip = await JSZip.loadAsync(fs.readFileSync(epub));
  const navx = await zip.file("OEBPS/nav.xhtml").async("string");
  check(/lb-toc-num">1</.test(navx) && /xhtml#[^"]+-h\d+/.test(navx) && /notes\.xhtml/.test(navx), "the ebook's contents have chapter numbers, subheadings and the Notes page");
  const nx = await zip.file("OEBPS/notes.xhtml").async("string");
  check(/epub:type="endnotes"/.test(nx) && /Harbour records/.test(nx) && /xhtml#ref-fn/.test(nx), "the ebook's endnotes link back to the text");

  // Without a Notes page, notes follow each chapter.
  await openNav("Notes");
  await page.evaluate(() => [...document.querySelectorAll("#nav .row[data-id]")].find((x) => x.querySelector(".name").textContent === "Notes").focus()); await page.keyboard.press("Delete"); await settle();
  const after = await (async () => { for (const f of page.frames()) { const c = await f.evaluate(() => [...document.querySelectorAll(".pagedjs_pages .lb-en-after")].map((x) => x.innerText.replace(/\s+/g, " ").replace(/\u00AD/g, "").trim()).filter(Boolean)).catch(() => []); if (c.length) return c; } return []; })();
  await openNav(chapters[0].title); await settle(); await shot("7-notes-after-chapter");
  check(new Set(after).size === 2 && after.some((t) => /1\. Harbour records/.test(t)), `with the Notes page deleted, each chapter's notes follow its text (${after.join(" | ")})`);

  // The next page's sliver runs off the bottom edge, plain and unlabelled.
  await page.$eval("#editor-scroll", (e) => { e.scrollTop = e.scrollHeight; }); await sleep(300);
  await page.hover("#ed-peek-next");
  await shot("8-next-page-sliver");
  const gap = await page.evaluate(() => { const c = document.getElementById("editor-scroll"); return Math.round(c.getBoundingClientRect().top + c.clientHeight - document.getElementById("ed-peek-next").getBoundingClientRect().bottom); });
  check(Math.abs(gap) <= 1 && await page.$eval("#ed-peek-next", (b) => b.title === "Chapter 2: Aldwick" && !b.textContent), `the next page's sliver sits on the bottom edge, its name only a tooltip (gap ${gap})`);

  // Insert, Spacer: above or below first, with a line in the page, then the size.
  {
    const caret = (k, sel = "#editor .manuscript > p") => page.evaluate(([s, i]) => { const el = document.querySelectorAll(s)[i]; el.scrollIntoView({ block: "center" }); const g = document.createRange(); g.setStart(el.firstChild, 3); g.collapse(true); const x = getSelection(); x.removeAllRanges(); x.addRange(g); el.closest(".manuscript").focus(); }, [sel, k]);
    const spacers = () => page.$$eval("#editor .manuscript > .ed-spacer", (l) => l.map((x) => x.dataset.size + (x.nextElementSibling?.dataset.t ?? "") + "|" + (x.previousElementSibling?.textContent ?? "").slice(0, 12) + "|" + (x.nextElementSibling?.textContent ?? "").slice(0, 12)));
    await caret(4); await sleep(200);
    const [prev, self, next] = await page.evaluate(() => { const e = document.querySelectorAll("#editor .manuscript > p")[4]; return [e.previousElementSibling, e, e.nextElementSibling].map((x) => { const r = x.getBoundingClientRect(); return { t: r.top, b: r.bottom, s: x.textContent.slice(0, 12) }; }); });
    const line = () => page.evaluate(() => { const l = document.querySelector(".spacer-line"); return l ? { side: l.dataset.side, y: l.getBoundingClientRect().top } : null; });
    await page.click("#tb-insert"); await sleep(250); await page.evaluate(() => [...document.querySelectorAll('.smenu[data-level="0"] .smenu-item')].find((e) => e.textContent.trim().startsWith("Spacer")).dispatchEvent(new MouseEvent("mouseenter"))); await sleep(350);
    const first = await page.$$eval('.smenu[data-level="1"] .smenu-label', (l) => l.map((x) => x.textContent.trim()));
    check(first.join() === "Above this paragraph,Below this paragraph" && (await spacers()).length === 0, `Insert > Spacer first asks above or below (${first.join(", ")})`);
    await page.hover('.smenu[data-level="1"] .smenu-item:nth-child(2)'); await sleep(350);
    const lb = await line();
    check(lb?.side === "below" && lb.y >= self.b - 3 && lb.y <= next.t + 3, "pointing at Below draws a line under the paragraph");
    await page.hover('.smenu[data-level="1"] .smenu-item:nth-child(1)'); await sleep(350);
    const la = await line();
    check(la?.side === "above" && la.y >= prev.b - 3 && la.y <= self.t + 3, "pointing at Above draws it over the paragraph");
    await page.hover('.smenu[data-level="2"] .smenu-item:nth-child(3)'); await sleep(200);
    check((await line())?.side === "above", "the line stays while the size is picked");
    await shot("9-spacer-above-or-below");
    await page.click('.smenu[data-level="2"] .smenu-item:nth-child(3)'); await sleep(300);
    let sp = await spacers();
    check(sp.length === 1 && sp[0] === `1.5|${prev.s}|${self.s}` && !(await line()), `the spacer goes above the paragraph and the line disappears (${sp})`);
    await page.keyboard.type("Q"); await sleep(150);
    check((await page.$$eval("#editor .manuscript > p", (l) => l[4].textContent)).startsWith(self.s.slice(0, 3) + "Q"), "the caret stays in the paragraph");
    await page.keyboard.press("Backspace");
    const custom = async () => { await page.click("#tb-insert"); await sleep(250); await page.evaluate(() => [...document.querySelectorAll('.smenu[data-level="0"] .smenu-item')].find((e) => e.textContent.trim().startsWith("Spacer")).dispatchEvent(new MouseEvent("mouseenter"))); await sleep(350); await page.hover('.smenu[data-level="1"] .smenu-item:nth-child(2)'); await sleep(350); await item("Custom\u2026"); };
    await custom();
    check((await line())?.side === "below", "Custom keeps the line while the height is typed");
    await page.keyboard.press("Escape"); await sleep(200);
    check((await spacers()).length === 1 && !(await line()), "Esc adds nothing");
    await custom(); await page.keyboard.type("3.25"); await page.keyboard.press("Enter"); await sleep(250);
    sp = await spacers();
    check(sp.length === 2 && sp[1] === `3.25|${self.s}|${next.s}`, `a custom height goes below the paragraph (${sp})`);
    await page.click("#tb-insert"); await sleep(250); await page.evaluate(() => [...document.querySelectorAll('.smenu[data-level="0"] .smenu-item')].find((e) => e.textContent.trim().startsWith("Spacer")).dispatchEvent(new MouseEvent("mouseenter"))); await sleep(350); await page.hover('.smenu[data-level="1"] .smenu-item:nth-child(1)'); await sleep(250); await page.keyboard.press("Escape"); await sleep(150);
    check(!(await line()), "closing the menu takes the line away");
    // Inside a text block the spacer goes outside the whole block.
    await caret(8); await sleep(150); await page.keyboard.down("Control"); await page.keyboard.press("t"); await page.keyboard.up("Control"); await sleep(300);
    await page.click("#tb-insert"); await sleep(250); await page.evaluate(() => [...document.querySelectorAll('.smenu[data-level="0"] .smenu-item')].find((e) => e.textContent.trim().startsWith("Spacer")).dispatchEvent(new MouseEvent("mouseenter"))); await sleep(350);
    const inBlock = await page.$$eval('.smenu[data-level="1"] .smenu-label', (l) => l[0].textContent.trim());
    await page.hover('.smenu[data-level="1"] .smenu-item:nth-child(1)'); await sleep(350); await page.click('.smenu[data-level="2"] .smenu-item:nth-child(1)'); await sleep(250);
    check(inBlock === "Above this block" && !!(await page.$("#editor .manuscript > .ed-spacer + .tblock")), "inside a text block, the spacer goes above the whole block");
  }

  // Dotted line between stacked text blocks.
  await openNav(chapters[1].title);
  for (const i of [3, 4]) { await page.evaluate((k) => { const el = document.querySelectorAll("#editor .manuscript > *")[k]; const g = document.createRange(); g.selectNodeContents(el); g.collapse(true); const x = getSelection(); x.removeAllRanges(); x.addRange(g); el.closest(".manuscript").focus(); }, i); await sleep(150); await page.keyboard.down("Control"); await page.keyboard.press("t"); await page.keyboard.up("Control"); await sleep(250); }
  const line = () => page.evaluate(() => { const e = document.querySelector("#editor .tblock + .tblock"); return e ? getComputedStyle(e).borderTopStyle : "no stacked blocks"; });
  const off = await line();
  await page.click("#view-marks"); await sleep(200);
  check(off === "none" && await line() === "dotted", `the brackets button shows one dotted line between stacked text blocks (${off} -> ${await line()})`);
  await shot("6-dotted-line");
  await page.click("#view-marks");
} finally {
  await browser.disconnect();
  proc.kill();
}
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
