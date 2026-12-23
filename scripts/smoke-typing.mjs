// Smoke test for the preview under quick typing: it must never stall. Runs on its own port, so it can run at
// the same time as the other smoke tests.
// Usage: xvfb-run -a node scripts/smoke-typing.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";
import JSZip from "jszip";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.rmSync(path.join(outDir, "profile"), { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", "--remote-debugging-port=9338", `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9338", defaultViewport: null }).catch(() => undefined); }
if (!browser) throw new Error("could not connect to Electron");

try {
  let page;
  for (let i = 0; i < 20 && !page; i++) { page = (await browser.pages()).find((p) => p.url().endsWith("renderer/index.html")); if (!page) await sleep(300); }
  page.on("pageerror", (e) => check(false, `no script errors (${e.message})`));
  await page.setViewport({ width: 1600, height: 960, deviceScaleFactor: Number(process.env.WAO_SHOT_SCALE ?? 1) });
  const shot = async (name) => { await sleep(400); await page.screenshot({ path: `${outDir}/${name}.png` }); };
  const settle = async () => { await sleep(900); await page.waitForFunction(() => document.getElementById("preview-busy").hidden, { timeout: 90000 }); await sleep(400); };
  await page.waitForFunction(() => document.body.classList.contains("has-book"), { timeout: 60000 });
  await settle();
  await page.evaluate(() => [...document.querySelectorAll("#nav .row[data-id]")].find((r) => /The Road/.test(r.textContent)).click()); await settle();
  await page.evaluate(() => { const p = document.querySelectorAll("#editor .manuscript > p")[1]; const g = document.createRange(); g.setStart(p.firstChild, 3); g.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(g); p.closest(".manuscript").focus(); });
  // Edits at uneven intervals, so that some land just as a layout is swapped in.
  // A slower computer: each preview is still being put together when the next edit arrives.
  const slow = await page.createCDPSession();
  await slow.send("Emulation.setCPUThrottlingRate", { rate: 5 });
  const waits = [];
  for (let round = 0; round < 7; round++) {
    // Back and forth between two texts already laid out, so each new preview starts at once.
    for (let i = 0; i < 12; i++) { if (i % 2) await page.keyboard.press("Backspace"); else await page.keyboard.type("x"); await sleep(560 + (i * 11) % 60); }
    const t = Date.now();
    await sleep(700);
    const ok = await page.waitForFunction(() => document.getElementById("preview-busy").hidden, { timeout: 15000 }).then(() => true, () => false);
    waits.push(ok ? Date.now() - t : Infinity);
    if (!ok) break;
  }
  check(waits.every((w) => w < 15000), `the preview keeps up with typing (${waits.length} rounds, longest wait ${Math.max(...waits)} ms)`);
} finally {
  await browser.disconnect();
  proc.kill();
}
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
