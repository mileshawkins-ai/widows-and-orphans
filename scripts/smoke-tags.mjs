// Smoke test for the author's note tags: placing them on lines, their notes and codes, keeping to the text while it
// is edited, the Notes index, the marks on the page strip, saving, and that nothing of them is ever exported.
// Usage: xvfb-run -a node scripts/smoke-tags.mjs samples/the-salt-road-styled.docx <new outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import puppeteer from "puppeteer-core";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.mkdirSync(outDir, { recursive: true });
const SCALE = Number(process.env.WAO_SHOT_SCALE ?? 1);
const start = (file) => spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", "--remote-debugging-port=9395", `--force-device-scale-factor=${SCALE}`, `--user-data-dir=${path.join(outDir, "profile")}`, file], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, proc, browser, page;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
const ev = (fn, ...a) => page.evaluate(fn, ...a);
const shot = async (name) => { await sleep(350); await page.screenshot({ path: `${outDir}/${name}.png`, captureBeyondViewport: false }); };
const settle = async () => { await sleep(900); await page.waitForFunction(() => document.getElementById("preview-busy").hidden, { timeout: 90000 }); await sleep(400); };
async function launch(file) {
  proc = start(file);
  browser = undefined; page = undefined;
  for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9395", defaultViewport: null }).catch(() => undefined); }
  for (let i = 0; i < 20 && !page; i++) { page = (await browser.pages()).find((p) => p.url().endsWith("renderer/index.html")); if (!page) await sleep(300); }
  page.on("pageerror", (e) => check(false, `no script errors (${e.message})`));
  if (SCALE === 1) await page.setViewport({ width: 1600, height: 960 });
  await page.waitForFunction(() => document.body.classList.contains("has-book"), { timeout: 60000 });
  await settle();
}
const open = async (id) => { await ev((x) => document.querySelector(`#nav .row[data-id="${x}"]`).click(), id); await sleep(500); };
/** Lines of the open section's nth paragraph: the middle of each, and the first words. */
const lines = (n) => ev((k) => {
  const p = document.querySelectorAll("#editor .manuscript > p")[k], out = [];
  const w = document.createTreeWalker(p, NodeFilter.SHOW_TEXT), r = document.createRange();
  for (let t = w.nextNode(); t; t = w.nextNode()) for (let i = 0; i < t.length; i++) {
    r.setStart(t, i); r.setEnd(t, i + 1);
    const b = r.getClientRects()[0]; if (!b || !b.width) continue;
    const l = out.at(-1); if (l && Math.abs(l.top - b.top) < 4) l.text += t.data[i]; else out.push({ top: b.top, y: (b.top + b.bottom) / 2, text: t.data[i] });
  }
  return out;
}, n);
const tags = () => ev(() => [...document.querySelectorAll("#editor-scroll > .sheet:not(.ed-peek) .note-tag[data-tag]")].map((b) => { const r = b.getBoundingClientRect(); return { id: b.dataset.tag, code: b.textContent, x: r.left + r.width / 2, y: (r.top + r.bottom) / 2, l: r.left, r: r.right, t: r.top }; }).sort((a, b) => a.y - b.y));
const edge = () => ev(() => document.querySelector("#editor-scroll > .sheet:not(.ed-peek)").getBoundingClientRect().right);
const place = async (y, dx = -4) => { await page.click("#tb-notetag"); await page.mouse.move(await edge() + dx, y + 5); await page.mouse.click(await edge() + dx, y + 5); await sleep(200); };
const near = (a, b, by = 1.5) => Math.abs(a - b) <= by;
const strip = async () => { for (const f of page.frames()) { const n = await f.evaluate(() => [...document.querySelectorAll(".wao-th")].map((t, i) => [i + 1, document.querySelectorAll(`.wao-th-tag[data-page="${i + 1}"]`).length]).filter((x) => x[1])).catch(() => []); if (n.length) return n; } return []; };

try {
  await launch(docx);
  const chapters = await page.$$eval("#nav .row.kind-chapter[data-id]", (l) => l.map((r) => r.dataset.id));
  await open(chapters[0]);

  // ---- the sidebar's asterisk: small, with a button around it that is still easy to hit
  const star = await ev(() => { const b = document.querySelector("#nav .row.active .gear"), r = b.getBoundingClientRect(), i = b.querySelector("svg").getBoundingClientRect(); return [i.width, i.height, r.width, r.height, i.left + i.width / 2 - r.left - r.width / 2, i.top + i.height / 2 - r.top - r.height / 2]; });
  check(near(star[0], 7, .1) && star[2] >= 16 && star[3] >= 16 && near(star[4], 0, .6) && near(star[5], 0, .6), `the sidebar's asterisk is half its old size, in the middle of its button (${star})`);

  // ---- the button and the tool
  const bar = await ev(() => { const l = [...document.querySelectorAll("#toolbar .tb-right > *")], i = l.findIndex((x) => x.id === "tb-notetag"); return [l[i - 1]?.className, l[i + 1]?.className, l[i + 2]?.id, l[i].hidden, document.getElementById("tb-insert").hidden]; });
  check(bar[0] === "tb-sep" && bar[1] === "tb-sep" && bar[2] === "tb-insert" && !bar[3] && !bar[4], `the note tag stands left of Insert, a divider on each side (${bar})`);
  check(await ev(() => getComputedStyle(document.querySelector('#tb-notetag svg path:last-of-type')).fill) === "rgb(245, 213, 205)", "its icon is filled light red");
  await page.click("#tb-notetag");
  let L = await lines(1);
  await page.mouse.move(await edge() - 200, L[1].y + 6); await sleep(250);
  const aimed = await ev(() => ({ on: document.body.classList.contains("note-tagging"), lit: document.getElementById("tb-notetag").classList.contains("on"), edge: getComputedStyle(document.querySelector("#editor-scroll > .sheet:not(.ed-peek) .tag-layer"), "::before").opacity, y: (() => { const r = document.querySelector(".note-tag.ghost")?.getBoundingClientRect(); return r && (r.top + r.bottom) / 2; })(), cursor: getComputedStyle(document.querySelector("#editor p")).cursor.slice(0, 8) }));
  check(aimed.on && aimed.lit && Number(aimed.edge) > 0.5 && aimed.cursor.startsWith("url("), "the pointer is a tag and the page's edge lights up");
  check(near(aimed.y, L[1].y), `the tag snaps to the middle of the line (${aimed.y} for ${L[1].y})`);
  await page.mouse.move(await edge() - 6, L[1].y - 4); await shot("1-placing");
  await page.keyboard.press("Escape"); await sleep(100);
  check(await ev(() => !document.body.classList.contains("note-tagging") && !document.querySelector(".note-tag.ghost")), "Escape puts the tool down");

  // ---- placing, codes, notes
  await place(L[1].y);
  let t = await tags();
  check(t.length === 1 && t[0].code === "1a" && near(t[0].y, L[1].y), `a click puts a tag beside the line: ${t.map((x) => x.code)}`);
  check(t[0].r > (await edge()) + 4 && t[0].l < (await edge()) - 12, "it lies over the page's edge, sticking out a little");
  check(await ev(() => document.getElementById("popover").hidden && !document.body.classList.contains("note-tagging")), "no box opens by itself, and the tool is put down");
  const L0 = await lines(0);
  await place(L0[0].y);
  t = await tags();
  check(t.map((x) => x.code).join() === "1a,1b" && near(t[0].y, L0[0].y), "one above it is 1a, and the first becomes 1b");
  await page.mouse.click(t[1].x, t[1].y); await sleep(150);
  await page.keyboard.type("Check the tide tables for this");
  await ev(() => document.querySelector('.note-dot[title="Sage"]').click());
  await shot("2-box");
  await page.click(".note-foot .primary"); await sleep(150);
  await page.mouse.move(10, 500); await page.mouse.move(t[1].x, t[1].y); await sleep(200);
  check((await ev(() => { const e = document.querySelector(".note-tip"); return !e.hidden && e.textContent; })) === "1bCheck the tide tables for this", "the note shows under the pointer");
  await shot("3-hover");
  await page.mouse.move(10, 500);

  // ---- one tag to a line, dragging along the edge
  await place(L[1].y);
  check((await tags()).length === 2 && await ev(() => !document.getElementById("popover").hidden), "a second one on the same line opens the one there");
  await page.keyboard.press("Escape");
  t = await tags();
  const to = (await lines(2))[0];
  await page.mouse.move(t[0].x, t[0].y); await page.mouse.down(); await page.mouse.move(t[0].x, t[0].y + 20); await page.mouse.move(t[0].x - 5, to.y + 4, { steps: 5 }); await shot("4-dragging"); await page.mouse.up(); await sleep(250);
  t = await tags();
  check(t.length === 2 && near(t[1].y, to.y) && t[1].code === "1b" && await ev(() => document.getElementById("popover").hidden), "a tag is dragged to another line, and its letter follows the order");

  // ---- it stays with its text
  const say = L[1].text.slice(0, 18);
  const lineOf = async (words) => { for (let k = 0; k < 8; k++) for (const l of await lines(k).catch(() => [])) if (l.text.includes(words)) return l; };
  await ev(() => { const p = document.querySelector("#editor .manuscript > p"); const r = document.createRange(); r.setStart(p, 0); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.querySelector("#editor .manuscript").focus(); });
  await page.keyboard.type("A new first paragraph."); await page.keyboard.press("Enter"); await sleep(600);
  t = await tags();
  check(near(t[0].y, (await lineOf(say)).y), "typing above moves the tag down with its line");
  await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(600);
  t = await tags();
  check(near(t[0].y, (await lineOf(say)).y), `and undoing brings both back (${JSON.stringify([t.map((x) => x.y), say, await lineOf(say), (await lines(0))[0]])})`);
  if (process.env.WAO_STOP) throw new Error("stopped here");
  await settle();

  await page.focus("#editor .manuscript"); await page.keyboard.type("Zz"); await sleep(400);
  // ---- another chapter, a front page, the heading
  await open(chapters[1]);
  const fresh = await ev(() => document.querySelector("#editor .manuscript").textContent);
  await page.focus("#editor .manuscript"); await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(300);
  check(fresh === await ev(() => document.querySelector("#editor .manuscript").textContent), "Undo in a chapter just opened does not bring in the text of the one before");
  await open(chapters[0]);
  const typed = await ev(() => document.querySelector("#editor .manuscript").textContent.includes("Zz"));
  await page.focus("#editor .manuscript"); await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(400);
  check(typed && await ev(() => !document.querySelector("#editor .manuscript").textContent.includes("Zz")), "back in the first one, Undo still takes back what was typed there");
  await open(chapters[1]);
  await place((await lines(0))[2].y);
  const title = await ev(() => { const r = document.getElementById("ed-title").getBoundingClientRect(); return (r.top + r.bottom) / 2; });
  await place(title - 3);
  t = await tags();
  check(t.map((x) => x.code).join() === "2a,2b" && near(t[0].y, title), "in chapter 2 they are 2a and 2b, the first beside the title");
  const ded = await page.$$eval("#nav .row[data-id]", (l) => l.find((r) => /kind-(copyright|title-page)/.test(r.className))?.dataset.id);
  await open(ded);
  await place(await ev(() => { const r = document.querySelector("#editor .manuscript").firstElementChild.getBoundingClientRect(); return r.top + 5; }));
  check(/^[A-Z]\d?a$/.test((await tags())[0].code), `a page without a number uses its first letter: ${(await tags())[0].code}`);

  // ---- the preview was not laid out again, and the strip shows the tags
  const count = await strip();
  check(count.reduce((n, x) => n + x[1], 0) === 5, `the page strip shows them all, on pages ${count.map((x) => x[0])}`);
  await open(chapters[0]);
  const before = await ev(() => document.querySelector("#stage iframe:not(.back)").dataset.token);
  await place((await lines(3))[0].y); await sleep(1500);
  check(before === await ev(() => document.querySelector("#stage iframe:not(.back)").dataset.token) && (await strip()).reduce((n, x) => n + x[1], 0) === 6, "a new tag reaches the strip without a new layout");
  await shot("5-strip");

  // ---- the index
  const row = await ev(() => { const l = [...document.querySelectorAll("#nav > *")], n = l.at(-1); return [n.classList.contains("notes-row"), getComputedStyle(n.querySelector(".name")).fontStyle, n.textContent]; });
  check(row[0] && row[1] === "italic" && row[2] === "Notes index6", `last in the sidebar, in italics: ${row[2]}`);
  await page.click("#nav .notes-row"); await sleep(400);
  const idx = await ev(() => ({ codes: [...document.querySelectorAll(".ni-tag")].map((x) => x.textContent), heads: [...document.querySelectorAll(".ni h3")].map((x) => x.textContent), notes: [...document.querySelectorAll(".ni-note")].map((x) => x.textContent), pages: [...document.querySelectorAll(".ni-page")].map((x) => x.textContent) }));
  check(idx.codes.slice(1).join() === "1a,1b,1c,2a,2b" && idx.notes.includes("Check the tide tables for this") && idx.pages.every(Boolean), `the index lists them in the book's order: ${idx.codes} on ${idx.pages}`);
  await shot("6-index");
  await ev(() => [...document.querySelectorAll(".ni-open")].find((x) => x.textContent.startsWith("1a")).click()); await sleep(900);
  const at = await ev(() => { const b = [...document.querySelectorAll(".note-tag[data-tag]")].find((x) => x.textContent === "1a").getBoundingClientRect(), s = document.getElementById("editor-scroll").getBoundingClientRect(); return !document.getElementById("editor-scroll").hidden && b.top > s.top && b.bottom < s.bottom; });
  check(at, "a click there goes to the line");

  // ---- on the second page of a chapter
  const br = await ev(() => { const e = document.querySelector("#editor .pb-line, #editor .pb-tick"); e.scrollIntoView({ block: "center" }); return { y: e.getBoundingClientRect().bottom, page: Number(e.dataset.page) }; });
  await place(br.y + 60); await sleep(300);
  const hang = []; for (const f of page.frames()) hang.push(...await f.evaluate(() => { const ths = [...document.querySelectorAll(".wao-th")]; return [...document.querySelectorAll(".wao-th-tag")].map((t) => { const th = ths[t.dataset.page - 1], a = t.getBoundingClientRect(), b = th.getBoundingClientRect(), r = th.classList.contains("wao-th-r"); return [r ? "r" : "l", a.width, r ? a.right - b.right : b.left - a.left]; }); }).catch(() => []));
  check(hang.every((x) => near(x[1], 8) && near(x[2], 4, 0.6)) && new Set(hang.map((x) => x[0])).size === 2, `small, half in the gap beside the spread, on left and right pages: ${hang.map((x) => x[0] + x[2].toFixed(1))}`);
  check((await strip()).some((x) => x[0] === br.page && x[1] === 1), `a tag past a page break is on the next page of the strip (${br.page}): ${JSON.stringify(await strip())}`);
  await page.keyboard.press("Escape"); t = await tags(); await page.mouse.click(t.at(-1).x, t.at(-1).y); await sleep(150); await page.click(".note-foot .danger"); await sleep(200);

  // ---- splitting a chapter takes the tags along
  await open(chapters[1]);
  const n2 = (await lines(0))[2];
  await page.mouse.click(await ev(() => document.querySelector("#editor p").getBoundingClientRect().left + 40), n2.y - 27); await sleep(200);
  await page.keyboard.down("Control"); await page.keyboard.press("Enter"); await page.keyboard.up("Control"); await sleep(900);
  check((await tags()).map((x) => x.code).join() === "3a", `a chapter split above a tag takes it along: ${(await tags()).map((x) => x.code)}`);
  await settle();

  // ---- the continuous view
  await page.click("#view-continuous"); await sleep(700);
  await open(chapters[0]);
  const other = () => ev((id) => [...document.querySelectorAll(`.cont-item[data-id="${id}"] .note-tag[data-tag]`)].map((b) => b.textContent), chapters[1]);
  check((await other()).join() === "2a", "continuous: a chapter that is not open shows its tags");
  const p = await ev((id) => { const c = document.querySelector(`.cont-item[data-id="${id}"] .cont-sec`); c.scrollIntoView({ block: "start" }); document.getElementById("editor-scroll").scrollTop -= 60; const p = c.querySelector(".manuscript > p"), r = document.createRange(); r.selectNodeContents(p); const b = [...r.getClientRects()], ys = [...new Set(b.map((x) => Math.round((x.top + x.bottom) / 2)))]; return { y: ys[1], x: c.getBoundingClientRect().right - 5 }; }, chapters[1]);
  await page.click("#tb-notetag"); await page.mouse.move(p.x, p.y + 4); await page.mouse.click(p.x, p.y + 4); await sleep(300);
  const got = await ev((id) => [...document.querySelectorAll(`.cont-item[data-id="${id}"] .note-tag[data-tag]`)].map((b) => { const r = b.getBoundingClientRect(); return [b.textContent, (r.top + r.bottom) / 2]; }), chapters[1]);
  check(got.length === 2 && near(Math.max(...got.map((x) => x[1])), p.y, 2), `continuous: a tag goes straight onto a chapter that is not open (${JSON.stringify(got)}, line at ${p.y})`);
  await shot("7-continuous");
  await open(chapters[1]);
  const opened = await tags(), first = await lines(0);
  check(near(opened.at(-1).y, first[1].y), `and it is on the same line once that is open (${opened.at(-1).y}, ${first.map((l) => l.y)})`);
  await page.click("#view-chapter"); await sleep(400);

  // ---- removing, with a way back
  t = await tags();
  await page.mouse.click(t.at(-1).x, t.at(-1).y); await sleep(150);
  await page.click(".note-foot .danger"); await sleep(200);
  check((await tags()).length === t.length - 1, "Remove takes it away");
  await page.click("#toast-undo"); await sleep(200);
  check((await tags()).length === t.length, "Undo puts it back");

  // ---- saved, and never exported
  await settle();
  await ev(() => document.getElementById("save").click()); await sleep(1500);
  const file = fs.readdirSync(outDir).find((f) => f.endsWith(".wao"));
  const saved = file && JSON.parse(fs.readFileSync(path.join(outDir, file), "utf8"));
  const total = saved?.book.sections.reduce((n, s) => n + (s.tags?.length ?? 0), 0);
  check(total === 7, `the project file keeps them (${total})`);
  await ev(() => document.getElementById("export-all").click());
  for (let i = 0; i < 90 && !fs.readdirSync(outDir).some((f) => f.endsWith(".epub")); i++) await sleep(1000);
  await sleep(1000);
  const zip = await JSZip.loadAsync(fs.readFileSync(path.join(outDir, fs.readdirSync(outDir).find((f) => f.endsWith(".epub")))));
  let leak = "";
  for (const f of Object.values(zip.files)) if (!f.dir && /tide tables for this|note-tag|wao-th-tag/.test(await f.async("string"))) leak += f.name;
  check(!leak, `nothing of them in the ebook ${leak}`);
  const pdf = path.join(outDir, fs.readdirSync(outDir).find((f) => f.endsWith(".pdf")));
  const text = await import("node:child_process").then((c) => { try { return c.execFileSync("pdftotext", [pdf, "-"]).toString(); } catch { return null; } });
  check(text === null ? fs.existsSync(pdf) : !/tide tables for this/.test(text), `nor in the PDF${text === null ? " (not read: no pdftotext here)" : ""}`);

  const want = await ev(() => [...document.querySelectorAll("#nav .notes-count")].map((x) => x.textContent).join());
  await browser.disconnect(); proc.kill(); await sleep(1500);
  await launch(path.join(outDir, file));
  check(await ev(() => document.querySelector("#nav .notes-count").textContent) === want, "opened again, they are all there");
  await open(chapters[0]);
  check((await tags()).map((x) => x.code).join() === "1a,1b,1c", "with their codes");
} catch (e) { check(false, e.stack); } finally { proc.kill(); }
console.log(failed ? `${failed} failed` : "all ok");
process.exit(failed ? 1 : 0);
