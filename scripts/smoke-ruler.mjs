// Smoke test for the page ruler over the preview: round numbers with room between them, the numbers
// printed in the book, and every page within reach of the thumb. Own port. Works with any length of book.
// Usage: xvfb-run -a node scripts/smoke-ruler.mjs <docx> <new empty dir>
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
    const labels = [...document.querySelectorAll(".scrub-page")].map((e) => { const r = e.getBoundingClientRect(); return { no: Number(e.textContent), l: r.left, r: r.right }; });
    const above = [...document.querySelectorAll("#scrub-ticks .scrub-tick")];
    const track = document.querySelector(".scrub-track").getBoundingClientRect();
    return { labels, every: Number(document.getElementById("scrub-ruler").dataset.every), gap: Math.min(...labels.slice(1).map((x, i) => x.l - labels[i].r)), clear: above.length > 3 && document.getElementById("scrub").innerText.split(/\s+/).filter(Boolean).every((t) => labels.some((x) => String(x.no) === t)), w: track.width };
  });
  let r = await read();
  check(r.labels[0].no === 1 && r.labels.slice(1).every((x) => x.no % r.every === 0), `a ${total}-page book is numbered every ${r.every} (${r.labels.map((x) => x.no).join(" ")})`);
  check(total > 220 || r.every <= 10, "at least every tenth page has its number");
  check(r.gap >= 4 && r.clear, `the numbers have room (${r.gap.toFixed(1)} px between), chapters are marked, and the only numbers are page numbers`);
  await shot("1-ruler");

  // ---- the numbers are the ones printed: point at one, press, and read the page's own
  const printed = async () => (await live()).evaluate(() => [...document.querySelectorAll(".pagedjs_page.wao-on")].filter((p) => p.checkVisibility({ visibilityProperty: true }) && p.getBoundingClientRect().width > 20).map((p) => p.style.getPropertyValue("--lb-folio").replace(/"/g, "").trim()).join("-"));
  const track = await page.$eval(".scrub-track", (e) => { const q = e.getBoundingClientRect(); return { x: q.x, y: q.y, w: q.width }; });
  const pick = r.labels[Math.floor(r.labels.length * 0.6)];
  await page.mouse.click((pick.l + pick.r) / 2, track.y + 20); await sleep(900);
  check((await printed()).split("-")[0] === String(pick.no), `clicking ${pick.no} opens the page printed ${pick.no} (${await printed()})`);

  // ---- every page can be stopped at, where a page is wide enough to point at
  const px = track.w / (total - 1), missed = [];
  for (let p = 1; p <= total; p++) {
    await page.mouse.move(track.x + Math.min(track.w - 1, (p - 1) * px), track.y + 10);
    const t = await page.$eval("#scrub-tip span", (e) => e.textContent);
    if (!t.endsWith(`${p} of ${total}`)) missed.push(p);
  }
  check(px < 1 || !missed.length, `each page can be pointed at (${missed.length ? `not ${missed.slice(0, 12).join(", ")}` : `${total} of ${total}`})`);
  await page.mouse.move(track.x + track.w * 0.3, track.y + 10); await page.mouse.down(); await page.mouse.move(track.x + track.w * 0.47, track.y + 10, { steps: 8 }); await sleep(900);
  const tip = await page.$eval("#scrub-tip b", (e) => e.textContent);
  check(tip === `Page ${(await printed()).split("-")[0]}` || tip === `Page ${(await printed()).split("-").at(-1)}`, `while dragging, the page's number is under the pointer (${tip})`);
  await shot("2-dragging"); await page.mouse.up();

  // ---- a narrower panel has fewer numbers, still with room
  await size(1150); await sleep(800); const n = await read();
  check(n.gap >= 4 && (n.w >= r.w || n.labels.length <= r.labels.length), `in a panel of ${Math.round(n.w)} px it is numbered every ${n.every}`);
  await shot("3-narrow");
} finally {
  await browser.disconnect();
  proc.kill();
}
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
