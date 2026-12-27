// Smoke test for the page timeline over the preview: part numerals over the line, chapter numbers under it,
// and every page within reach of the thumb. Own port. Works with any length of book.
// Usage: xvfb-run -a node scripts/smoke-timeline.mjs <docx> <new empty dir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.mkdirSync(outDir, { recursive: true });
const PORT = Number(process.env.WAO_PORT ?? 9352);
const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", `--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${PORT}`, defaultViewport: null }).catch(() => undefined); }
if (!browser) throw new Error("could not connect to Electron");

try {
  let page;
  for (let i = 0; i < 20 && !page; i++) { page = (await browser.pages()).find((p) => p.url().endsWith("renderer/index.html")); if (!page) await sleep(300); }
  page.on("pageerror", (e) => check(false, `no script errors (${e.message})`));
  const size = (width) => page.setViewport({ width, height: 960, deviceScaleFactor: Number(process.env.WAO_SHOT_SCALE ?? 1) });
  await size(1600);
  const shot = async (name) => { await sleep(300); await page.screenshot({ path: `${outDir}/${name}.png` }); };
  const settle = async () => { await sleep(900); await page.waitForFunction(() => document.getElementById("preview-busy").hidden, { timeout: 180000 }); await sleep(700); };
  const live = async () => { for (const f of page.frames()) if (await f.evaluate(() => !!document.querySelector(".wao-on") && innerWidth > 100 && getComputedStyle(frameElement).visibility !== "hidden").catch(() => false)) return f; };
  await page.waitForFunction(() => document.body.classList.contains("has-book"), { timeout: 60000 });
  await settle();
  const total = Number((await page.$eval("#pg-total", (e) => e.textContent)).replace(/\D/g, ""));

  const read = () => page.evaluate(() => {
    const row = (id) => [...document.querySelectorAll(`#${id} .scrub-num`)].map((e) => { const r = e.getBoundingClientRect(); return { t: e.textContent, l: r.left, r: r.right, y: r.top, b: r.bottom, page: Number(e.title.match(/page (\d+)$/)[1]) }; });
    const q = document.querySelector(".scrub-track").getBoundingClientRect();
    return { parts: row("scrub-parts"), nums: row("scrub-nums"), marks: document.querySelectorAll("#scrub-ticks .scrub-tick").length, top: q.top, bottom: q.bottom, w: q.width };
  });
  const roomy = (row) => row.every((x, i) => !i || x.l >= row[i - 1].l + 14);
  const r = await read();
  check(r.nums.length > 1 && r.nums.every((x) => /^\d+$/.test(x.t) && x.y >= r.bottom) && roomy(r.nums), `chapter numbers are under the line (${r.nums.map((x) => x.t).join(" ")})`);
  check(r.parts.every((x) => /^[IVXLC]+$/.test(x.t) && x.b <= r.top) && roomy(r.parts), `part numerals are over it (${r.parts.map((x) => x.t).join(" ") || "no parts"})`);
  check(r.marks >= r.nums.length + r.parts.length && !(await page.$(".scrub-page")), `every section has a mark (${r.marks}), and there are no page numbers`);
  await shot("1-timeline");
  const printed = async () => (await live()).evaluate(() => [...document.querySelectorAll(".pagedjs_page.wao-on")].filter((p) => p.checkVisibility({ visibilityProperty: true }) && p.getBoundingClientRect().width > 20).map((p) => p.style.getPropertyValue("--lb-folio").replace(/"/g, "").trim()).join("-"));
  const track = await page.$eval(".scrub-track", (e) => { const q = e.getBoundingClientRect(); return { x: q.x, y: q.y, w: q.width }; });
  const pick = r.nums.at(-1);
  await page.mouse.click((pick.l + pick.r) / 2, (pick.y + pick.b) / 2); await sleep(900);
  check((await page.$eval("#pg-input", (e) => e.value)).split(/\D+/).includes(String(pick.page)), `clicking ${pick.t} turns to that chapter's first page (${pick.page})`);

  // ---- every page can be stopped at, where a page is wide enough to point at
  const px = track.w / (total - 1), missed = [];
  for (let p = 1; p <= total; p++) {
    await page.mouse.move(track.x + Math.min(track.w - 1, (p - 1) * px), track.y + 7);
    const t = await page.$eval("#scrub-tip span", (e) => e.textContent);
    if (!t.endsWith(`${p} of ${total}`)) missed.push(p);
  }
  check(px < 1 || !missed.length, `each page can be pointed at (${missed.length ? `not ${missed.slice(0, 12).join(", ")}` : `${total} of ${total}`})`);
  await page.mouse.move(track.x + track.w * 0.3, track.y + 7); await page.mouse.down(); await page.mouse.move(track.x + track.w * 0.47, track.y + 7, { steps: 8 }); await sleep(900);
  const tip = await page.$eval("#scrub-tip b", (e) => e.textContent);
  check(tip === `Page ${(await printed()).split("-")[0]}` || tip === `Page ${(await printed()).split("-").at(-1)}`, `while dragging, the page's number is under the pointer (${tip})`);
  await shot("2-dragging"); await page.mouse.up();

  // ---- a narrower panel leaves out numbers that would touch
  await size(1150); await sleep(800); const n = await read();
  check(roomy(n.nums) && n.nums.length > 0 && n.nums.length <= r.nums.length, `in a panel of ${Math.round(n.w)} px the numbers still have room (${n.nums.length} of ${r.nums.length})`);
  await shot("3-narrow");
} finally {
  await browser.disconnect();
  proc.kill();
}
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
