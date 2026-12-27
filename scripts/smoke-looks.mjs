// Smoke test for the template library of the special sections. Runs on its own port, so it can run at
// the same time as the other smoke tests.
// Usage: xvfb-run -a node scripts/smoke-looks.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";
import JSZip from "jszip";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.rmSync(path.join(outDir, "profile"), { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", "--remote-debugging-port=9339", `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9339", defaultViewport: null }).catch(() => undefined); }
if (!browser) throw new Error("could not connect to Electron");

try {
  let page;
  for (let i = 0; i < 20 && !page; i++) { page = (await browser.pages()).find((p) => p.url().endsWith("renderer/index.html")); if (!page) await sleep(300); }
  page.on("pageerror", (e) => check(false, `no script errors (${e.message})`));
  await page.setViewport({ width: 1600, height: 960, deviceScaleFactor: Number(process.env.WAO_SHOT_SCALE ?? 1) });
  const shot = async (name) => { await sleep(400); await page.screenshot({ path: `${outDir}/${name}.png` }); };
  const settle = async () => { await sleep(900); await page.waitForFunction(() => document.getElementById("preview-busy").hidden, { timeout: 90000 }); await sleep(400); };
  const kinds = () => page.$$eval("#nav .row[data-id]", (l) => l.map((r) => ({ id: r.dataset.id, kind: r.className.match(/kind-(\S+)/)?.[1], name: r.querySelector(".name").textContent.trim() })));
  const openId = async (id) => { await page.evaluate((x) => document.querySelector(`#nav .row[data-id="${x}"]`).click(), id); await sleep(700); };
  /** Open the templates or the settings in the bar above the page. */
  const panel = async (which) => { if (!(await page.$(`#ed-above .sb-panel[data-panel="${which}"]:not([hidden])`))) { await page.evaluate((w) => document.getElementById(`sb-${w}`).click(), which); await sleep(500); } };
  const thumbs = () => page.$$eval("#ed-above .lk-thumb", (l) => l.map((b) => ({ id: b.dataset.layout, on: b.classList.contains("on"), text: b.querySelector(".lk-host")?.shadowRoot.querySelector(".wao-page").innerText.trim() ?? "" })));
  const pick = async (id) => { await panel("templates"); await page.evaluate((x) => document.querySelector(`#ed-above .lk-thumb[data-layout="${x}"]`).click(), id); await settle(); };
  const option = async (f, v) => { await panel("templates"); await page.click(`#ed-above [data-field="${f}"] [data-value="${v}"]`); await settle(); };
  /** Something measured in the section as the preview prints it. */
  const printed = async (id, fn) => { for (const f of page.frames()) { const r = await f.evaluate((id, src) => { const s = document.querySelector(`.pagedjs_pages section[data-id="${id}"], .pagedjs_pages section[id="${id}"]`); return s && innerWidth > 100 && getComputedStyle(frameElement).visibility !== "hidden" ? new Function("s", `return (${src})(s)`)(s) : null; }, id, fn.toString()).catch(() => null); if (r !== null) return r; } return null; };

  await page.waitForFunction(() => document.body.classList.contains("has-book"), { timeout: 60000 });
  await settle();
  const all = await kinds();
  const seen = new Set();
  for (const k of all) {
    if (seen.has(k.kind)) continue;
    seen.add(k.kind);
    await openId(k.id);
    check((await thumbs()).length === 0, `${k.name}: the templates are folded away at first`);
    if (k.kind === "chapter") { check(!(await page.$("#sb-templates")), "a chapter has no templates: it follows the chapter style of the book"); continue; }
    await panel("templates"); await settle();
    const t = await thumbs();
    check(t.length >= 5 && t[0].on && t[0].id === "classic" && t.every((x) => x.text.length > 3), `${k.name}: ${t.length} templates showing the book's text (${t.map((x) => x.id)})`);
    await shot(`k-${k.kind}`);
  }
  const id = (kind) => all.find((k) => k.kind === kind).id;

  // The editor's view buttons stand centred over the editor panel, however wide the panels are.
  const centred = () => page.evaluate(() => { const b = (q) => document.querySelector(q).getBoundingClientRect(), g = b("#view-group"), e = b(".editor-pane"); return { off: Math.round(g.left + g.width / 2 - e.left - e.width / 2), clear: g.left > b(".topbar .brand").right && g.right < b(".topbar .actions").left }; });
  const c1 = await centred();
  await page.evaluate(() => document.documentElement.style.setProperty("--sidebar-w", "250px")); await sleep(300);
  const c2 = await centred();
  await page.evaluate(() => { document.documentElement.style.setProperty("--sidebar-w", "250px"); document.documentElement.style.setProperty("--preview-w", "330px"); }); await sleep(300);
  const c3 = await centred();
  check([c1, c2, c3].every((c) => Math.abs(c.off) <= 1 && c.clear), `the view buttons stay centred over the editor (${JSON.stringify([c1, c2, c3])})`);
  await page.setViewport({ width: 1100, height: 800 }); await sleep(400);
  const c4 = await centred();
  check(c4.clear, `and clear of their neighbours in the narrowest window (${JSON.stringify(c4)})`);
  await page.setViewport({ width: 1600, height: 960, deviceScaleFactor: Number(process.env.WAO_SHOT_SCALE) || 1 });
  await page.evaluate(() => { document.documentElement.style.setProperty("--sidebar-w", "320px"); document.documentElement.style.setProperty("--preview-w", "576px"); }); await sleep(400);

  // Arrows: only when the row is wider than the editor.
  await openId(id("title-page"));
  await panel("templates"); await sleep(500);
  const arrows = () => page.$$eval("#ed-above .lk-arrow", (l) => l.map((b) => (getComputedStyle(b).display === "none" ? "gone" : b.disabled ? "off" : "on")).join());
  check(await arrows() === "off,on", `arrows appear when the templates don't fit (${await arrows()})`);
  await page.click("#ed-above .lk-arrow.next"); await sleep(700);
  check(await arrows() === "on,off" && await page.$eval("#ed-above .lk-row", (e) => { const c = e.lastElementChild.getBoundingClientRect(), r = e.getBoundingClientRect(); return c.right <= r.right + 1; }), "the right arrow brings the last one into view");
  await shot("1-arrows");
  await page.evaluate(() => { document.querySelector("#ed-above").style.maxWidth = "none"; document.querySelector("#ed-above").style.width = "860px"; }); await sleep(300);
  check(await arrows() === "gone,gone", "no arrows when they all fit");
  await page.evaluate(() => { document.querySelector("#ed-above").removeAttribute("style"); });

  // Layouts reach the printed page.
  const tid = id("title-page");
  const before = await printed(tid, (s) => [s.className.includes("lb-look"), !!s.querySelector(".lb-lk")].join());
  check(before === "false,false", "a section left on Classic prints exactly as before");
  await pick("framed");
  const fr = await printed(tid, (s) => { const w = s.querySelector(".lb-lk"), c = getComputedStyle(w), p = s.closest(".pagedjs_page_content").getBoundingClientRect(), r = w.getBoundingClientRect(); return [c.borderTopStyle, r.height / p.height > 0.95, r.bottom <= p.bottom + 1].join(); });
  check(fr === "solid,true,true", `Framed draws a frame that fills the page (${fr})`);
  await pick("ornament");
  check(await printed(tid, (s) => !!s.querySelector(".lb-lk-orn svg, .lb-lk-orn *")), "Ornament adds the style's ornament");

  await pick("framed"); await shot("4-title-framed");
  await openId(id("copyright")); await page.evaluate(() => document.querySelector("#ed-above").scrollIntoView()); await shot("5-copyright-top");
  await panel("custom"); await shot("6-copyright-below");

  // Options below: changing one makes the section Custom, starting from the layout it had.
  await openId(id("dedication")); await pick("right");
  check((await thumbs()).find((x) => x.on).id === "right", "the chosen template is marked"); await panel("templates");
  check(await page.$eval('#ed-above [data-field="align"] [data-value="right"]', (e) => e.classList.contains("on")), "the options show what the chosen template is made of");
  await option("letter", "caps");
  await panel("templates"); await settle();
  const own = await page.$eval("#ed-above .lk-thumb.on", (b) => [b.dataset.layout, b.querySelector(".lk-name").textContent, !!b.querySelector(".own-mark svg")]);
  check(/^sl/.test(own[0]) && own[1] === "Right aligned ( Custom)" && own[2] && await page.$eval("#sb-look", (e) => e.textContent) === own[1], `changing an option keeps the result as a style of its own (${own})`);
  await option("size", "large"); await panel("templates");
  check((await thumbs()).filter((x) => /^sl/.test(x.id)).length === 1, "a further change goes into the same style");
  // It is the project's own until it is put in the library; the library's then only changes when told to.
  const library = () => { try { return (JSON.parse(fs.readFileSync(path.join(outDir, "profile", "library.json"), "utf8")).looks ?? []).map((x) => x.name).join(); } catch { return ""; } };
  await sleep(900); check(library() === "", `the style library has nothing of it (${library()})`);
  await panel("templates"); await page.click("#lk-save"); await sleep(600);
  check(library() === "Right aligned (* Custom)" && await page.$eval("#lk-save", (e) => e.hidden), `"Save to style library" puts it there (${library()})`);
  await option("size", "normal"); await panel("templates"); await sleep(900);
  check(library() === "Right aligned (* Custom)" && (await page.$eval("#sb-look", (e) => e.textContent)) === "Right aligned ( Custom 2)", "a later change is the project's again");
  await pick(own[0]);
  const did = id("dedication");
  const d = await printed(did, (s) => { const c = getComputedStyle(s.querySelector("p")); return [c.textAlign, c.fontVariantCaps, c.fontStyle].join(); });
  check(d === "right,small-caps,normal", `and keeps the rest of the template (${d})`);
  await page.evaluate(() => document.querySelector("#ed-above .lk-thumb.own").scrollIntoView({ block: "nearest", inline: "end" }));
  await shot("2-dedication-custom");
  await pick("middle"); await pick(own[0]);
  check(await printed(did, (s) => getComputedStyle(s.querySelector("p")).textAlign) === "right", "the kept style remembers the arrangement while another template is tried");
  await openId(id("epigraph")); await pick("ruled"); await openId(id("part")); await pick("ruled"); await shot("7-part-ruled");
  await openId(id("toc")); await pick("dots");
  const dots = await printed(id("toc"), (s) => { const e = s.querySelector(".lb-toc-chapter .lb-toc-title"); const c = getComputedStyle(e, "::after"); return [c.borderBottomStyle, parseFloat(c.width) > 40].join(); });
  check(dots === "dotted,true", `dotted leaders run to the page numbers (${dots})`);
  await panel("custom"); check(await page.$("#ed-above #toc-options .cr-bar"), "the contents page's own options are with its settings");
  await shot("3-contents-dots");
  await openId(id("acknowledgements")); await pick("narrow");
  check(await printed(id("acknowledgements"), (s) => { const b = s.querySelector(".lb-body").getBoundingClientRect(), p = s.getBoundingClientRect(); return b.width / p.width < 0.7; }), "a narrow column is narrower than the page");
  // Too much text for one page runs on to the next.
  await openId(id("epigraph")); await page.focus("#editor .manuscript");
  await page.evaluate(() => { const p = document.querySelector("#editor .manuscript p"); const g = document.createRange(); g.setStart(p.firstChild, 3); g.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(g); for (let i = 0; i < 24; i++) { document.execCommand("insertText", false, ` line${i} the sea keeps its own count of every ship that left the harbour and of those that came home again `); } }); await sleep(400);
  await settle();
  const parts = await (async () => { for (const f of page.frames()) { const r = await f.evaluate((x) => { if (innerWidth < 100 || getComputedStyle(frameElement).visibility === "hidden") return null; const l = [...document.querySelectorAll(".pagedjs_pages section")].filter((s) => (s.dataset.id || s.id) === x && !s.closest("#wao-strip")); return l.length ? [l.length, [...Array(24).keys()].filter((i) => !l.some((s) => s.textContent.replace(/\u00AD/g, "").includes(`line${i} `))).length] : null; }, id("epigraph")).catch(() => null); if (r) return r; } return null; })();
  check(parts && parts[0] >= 2 && parts[1] === 0, `a long epigraph runs on to further pages and loses nothing (${parts})`);

  // Kinds the sample book has none of, added fresh: sample wording stands in until there is text.
  for (const [label, kind] of [["Half title", "half-title"], ["Testimonials", "testimonials"], ["Volume", "volume"], ["Section", "uncategorized"], ["Blank page", "blank"]]) {
    await page.click("#nav-add"); await sleep(250);
    const clicked = await page.evaluate((l) => { const it = [...document.querySelectorAll(".smenu .smenu-label")].find((x) => x.textContent.trim() === l); it?.closest("button, .smenu-item").click(); return !!it; }, label);
    await settle(); await sleep(400);
    if (await page.$("#sb-templates")) { await panel("templates"); await settle(); }
    const t = await thumbs();
    if (kind === "blank") { check(clicked && t.length === 0, "a blank page has no template library"); continue; }
    check(clicked && t.length >= 5 && t.every((x) => x.text.length > 3), `a new ${label}: ${t.length} templates, none of them empty`);
    await shot(`n-${kind}`);
  }

  // The ebook carries the looks.
  await page.click("#export-all");
  const file = path.join(outDir, "The Salt Road.epub");
  for (let i = 0; i < 120 && !fs.existsSync(file); i++) await sleep(500);
  await sleep(2500);
  const zip = await JSZip.loadAsync(fs.readFileSync(file));
  const css = await zip.file(/\.css$/)[0].async("string");
  const ded = (await Promise.all(zip.file(/\.xhtml$/).map((f) => f.async("string")))).find((x) => /lb-dedication-text/.test(x));
  check(/lk-align-right/.test(ded) && /lk-letter-caps/.test(css) && !/pagedjs/.test(css), "the ebook has the layouts, without print-only rules");
} finally {
  await browser.disconnect();
  proc.kill();
}
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
