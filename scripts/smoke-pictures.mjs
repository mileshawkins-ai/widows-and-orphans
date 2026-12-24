// Smoke test for pictures: handles, right-click menu, print and ebook. Runs on its own port, so
// it can run at the same time as the other smoke tests. Give it a new, empty folder each time.
// Usage: xvfb-run -a node scripts/smoke-pictures.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";
import JSZip from "jszip";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.mkdirSync(outDir, { recursive: true });
const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", "--remote-debugging-port=9341", `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir, WAO_TEST_IMAGE: path.resolve("samples/source/salt-road-map.png") }, stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9341", defaultViewport: null }).catch(() => undefined); }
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

  const fig = "#editor .manuscript > figure.fig";
  const box = async (sel) => (await page.$(sel)).boundingBox();
  /** Clicks a menu item, or one in its submenu. */
  const item = async (label, sub) => {
    const find = (l, lv) => page.evaluateHandle((l, lv) => [...document.querySelectorAll(`.smenu[data-level="${lv}"] .smenu-item`)].find((e) => e.querySelector(".smenu-label")?.textContent.trim().startsWith(l)), l, lv);
    const a = await find(label, 0);
    if (!sub) { await a.click(); await sleep(250); return; }
    await a.hover(); await sleep(350); await (await find(sub, 1)).click(); await sleep(300);
  };
  const esc = async () => { for (let i = 0; i < 2; i++) { await page.keyboard.press("Escape"); await sleep(80); } };
  const menu = async () => { await esc(); await page.click(`${fig} img`, { button: "right" }); await sleep(300); };
  const ctrl = async (key) => { await page.keyboard.down("Control"); await page.keyboard.press(key); await page.keyboard.up("Control"); await sleep(250); };
  /** The picture as the print preview lays it out. */
  const printed = async () => {
    for (const f of page.frames()) {
      const r = await f.evaluate(() => {
        if (innerWidth < 100 || !frameElement || getComputedStyle(frameElement).visibility === "hidden") return null;
        const im = document.querySelector(".pagedjs_pages figure.lb-figure img");
        if (!im) return null;
        const pg = im.closest(".pagedjs_page"), was = pg.style.display;
        pg.style.display = "block";
        const r = im.getBoundingClientRect(), a = pg.querySelector(".pagedjs_page_content").getBoundingClientRect(), p = pg.getBoundingClientRect(), k = p.width / pg.offsetWidth;
        pg.style.display = was;
        return {
          share: Math.round((r.width / a.width) * 100), left: Math.round((r.left - a.left) / k), right: Math.round((a.right - r.right) / k), ratio: +(r.width / r.height).toFixed(2),
          full: r.left <= p.left + 1 && r.right >= p.right - 1 && r.top <= p.top + 1 && r.bottom >= p.bottom - 2,
          cap: im.closest("figure").querySelector("figcaption")?.innerText ?? "",
          alone: pg.querySelector(".pagedjs_page_content").textContent.trim() === "",
          pages: document.querySelectorAll(".pagedjs_pages > .pagedjs_page").length,
        };
      }).catch(() => null);
      if (r) return r;
    }
    return null;
  };

  await page.evaluate(() => { const p = document.querySelector("#editor .manuscript > :nth-child(2)"); const g = document.createRange(); g.selectNodeContents(p); g.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(g); p.closest(".manuscript").focus(); }); await sleep(200);
  await page.click("#tb-insert"); await sleep(250); await item("Picture"); await sleep(600); await settle();
  const p0 = await printed();
  check(await page.$(fig) && p0, `a picture goes in (${JSON.stringify(p0)})`);
  await page.click(`${fig} img`); await sleep(200);
  check((await page.$$eval(`${fig} .fig-grip`, (l) => l.filter((g) => g.offsetParent).length)) === 4, "a click shows four handles");

  // Resize in proportion, by a corner; one undo step.
  const ratio = () => page.$eval(`${fig} img`, (i) => +(i.clientWidth / i.clientHeight).toFixed(2));
  const r0 = await ratio(), b0 = await box(`${fig} .fig-box`), g = await box(`${fig} .fig-grip.se`), room = (await box(fig)).width;
  await page.mouse.move(g.x + 5, g.y + 5); await page.mouse.down();
  await page.mouse.move(g.x + 5 + (room * 0.6 - b0.width) / 2, g.y + 20, { steps: 6 }); await sleep(120);
  const tag = await page.$eval(`${fig} .fig-size`, (e) => (e.hidden ? "" : e.textContent));
  await shot("1-resizing"); await page.mouse.up(); await settle();
  const b1 = await box(`${fig} .fig-box`);
  check(/^60%/.test(tag) && Math.abs(b1.width / room - 0.6) < 0.01 && Math.abs((await ratio()) - r0) < 0.03, `dragging a corner resizes it in proportion (${tag})`);
  let p = await printed();
  check(p.share === 60 && Math.abs(p.left - p.right) < 2 && Math.abs(p.ratio - p0.ratio) < 0.03, `print follows: ${p.share}%, centred`);
  await ctrl("z");
  check(await page.$(fig) && Math.abs((await box(`${fig} .fig-box`)).width - b0.width) < 1, "one undo takes the resize back, not the picture");
  await ctrl("y");

  // The menu: alignment, caption, attribution, full width.
  await menu(); await shot("2-menu");
  await item("Align left"); await esc(); await settle(); p = await printed();
  check(p.left < 2 && p.right > 50, `Align left (${p.left}, ${p.right})`);
  await menu(); await item("Align right"); await esc(); await settle(); p = await printed();
  check(p.right < 2 && p.left > 50, `Align right (${p.left}, ${p.right})`);
  await menu(); await item("Attribution"); await sleep(150); await page.keyboard.type("Map: A. Thale"); await page.keyboard.press("Enter"); await sleep(200);
  await page.click(`${fig} .fig-caption`); await page.keyboard.type("The road north"); await page.keyboard.press("Enter"); await settle(); p = await printed();
  check(/The road north\s+Map: A\. Thale/.test(p.cap), `caption and attribution print under it (${JSON.stringify(p.cap)})`);
  await shot("3-caption-attribution");
  await menu(); await item("Caption"); await settle(); p = await printed();
  check(p.cap.trim() === "Map: A. Thale" && !(await page.$eval(`${fig} .fig-caption`, (e) => !!e.offsetParent)), "Caption off hides the caption");
  await menu(); await item("Caption"); await settle();
  check(/The road north/.test((await printed()).cap), "and on again brings the same words back");
  await menu(); await item("Size", "Full width"); await esc(); await settle(); p = await printed();
  check(p.share === 100, `Full width reaches both margins (${p.share}%)`);

  // A page of its own, to the edges.
  const before = p.pages;
  await menu(); await page.hover('.smenu[data-level="0"] .smenu-item'); await sleep(350); await shot("4-size-menu");
  await item("Size", "Full page"); await esc(); await settle(); p = await printed();
  check(p.full && p.alone, `Full page fills a page of its own, edge to edge (${JSON.stringify(p)}, ${before} pages before)`);
  await page.click(`${fig} img`); await sleep(300); await shot("5-full-page");
  await page.click("#export-all");
  const pdf = path.join(outDir, "The Salt Road.pdf"), epub = path.join(outDir, "The Salt Road.epub");
  for (let i = 0; i < 120 && !(fs.existsSync(epub) && fs.existsSync(pdf)); i++) await sleep(500);
  await sleep(2500);
  const zip = await JSZip.loadAsync(fs.readFileSync(epub));
  const x = (await Promise.all(zip.file(/\.xhtml$/).map((f) => f.async("string")))).find((t) => /Map: A\. Thale/.test(t)) ?? "";
  check(/<figure class="lb-figure lb-fig-right"><img [^>]*width: 100%/.test(x) && /The road north<span class="lb-credit">Map: A\. Thale/.test(x), "the ebook shows it full width, with its caption and attribution");

  // It can be moved as a spacer can, and deleted.
  const at = () => page.$$eval("#editor .manuscript > *", (l) => l.findIndex((e) => e.matches("figure")));
  await menu(); await item("Size", "Small"); await esc();
  await page.$eval("#editor-scroll", (e) => { e.scrollTop = 0; }); await sleep(200);
  const was = await at(), f0 = await box(`${fig} img`), to = await box("#editor .manuscript > :nth-child(1)");
  await page.mouse.move(f0.x + 60, f0.y + 40); await page.mouse.down(); await page.mouse.move(to.x + 90, to.y + 3, { steps: 8 }); await page.mouse.up(); await sleep(400);
  check(was >= 2 && (await at()) === 0 && (await page.$$(fig)).length === 1, `it can be dragged between other blocks (${was} to ${await at()})`);
  await menu(); await item("Delete");
  check(!(await page.$(fig)), "Delete takes it out");
} finally {
  await browser.disconnect();
  proc.kill();
}
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
