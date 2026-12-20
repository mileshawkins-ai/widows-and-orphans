// Smoke test for the desktop app: launches Electron with remote debugging, opens a
// manuscript, waits for the preview, takes screenshots, switches style/mode, exports.
// Usage (Linux CI/dev): xvfb-run node scripts/smoke-app.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.mkdirSync(outDir, { recursive: true });
// WAO_APP_BIN tests a packaged build instead of the development copy.
const packaged = process.env.WAO_APP_BIN;
const electron = packaged ?? path.resolve("node_modules/electron/dist/electron" + (process.platform === "win32" ? ".exe" : ""));
const args = [...(packaged ? [] : ["."]), "--no-sandbox", "--remote-debugging-port=9333", docx];
const proc = spawn(electron, args, { env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "inherit" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9333", defaultViewport: null }).catch(() => undefined); }
if (!browser) throw new Error("could not connect to Electron");
try {
  let page;
  for (let i = 0; i < 20 && !page; i++) { page = (await browser.pages()).find((p) => p.url().endsWith("renderer/index.html")); if (!page) await sleep(300); }
  await page.waitForSelector("#open-big");
  const waitLayout = () => page.evaluate(() => new Promise((res) => {
    const h = (e) => { if (e.data?.type === "wao-layout-done") { removeEventListener("message", h); res(e.data.pages); } };
    addEventListener("message", h);
  }));
  // The manuscript was passed on the command line ("Open with"), so it loads by itself.
  await page.waitForFunction(() => !document.getElementById("preview").hidden, { timeout: 60000 });
  await page.waitForFunction(() => document.getElementById("busy").hidden, { timeout: 60000 });
  console.log("stats:", await page.$eval("#stats", (e) => e.textContent));
  let done;
  await sleep(800);
  await page.screenshot({ path: `${outDir}/2-print-harbour.png` });

  done = waitLayout();
  await page.evaluate(() => document.querySelectorAll(".style-card")[1].click());
  console.log("meridian pages:", await done);
  await sleep(600);
  await page.evaluate(() => document.querySelectorAll(".section-list button")[6]?.click());
  await sleep(1200);
  await page.screenshot({ path: `${outDir}/3-print-meridian.png` });

  done = waitLayout();
  await page.evaluate(() => document.querySelectorAll("#mode button")[1].click());
  await done; await sleep(600);
  await page.screenshot({ path: `${outDir}/4-ebook.png` });

  // Section settings: add a half title, select the second chapter and start it on a left page.
  done = waitLayout();
  await page.evaluate(() => document.querySelectorAll("#mode button")[0].click());
  await done;
  done = waitLayout();
  await page.click("#add-half-title");
  await done;
  const chapters = await page.$$(".section-list li.sec-chapter button");
  await chapters[chapters.length - 1].click();
  done = waitLayout();
  await page.select("#sec-start", "left");
  console.log("pages after left start:", await done);
  await sleep(800);
  await page.screenshot({ path: `${outDir}/5-section-settings.png` });

  const pdf = await page.evaluate(() => window.wao.exportPdf({ style: "harbour", trim: "6x9", mode: "print" }));
  const epub = await page.evaluate(() => window.wao.exportEpub({ style: "harbour", trim: "6x9", mode: "print" }));
  console.log("export pdf:", JSON.stringify(pdf), "\nexport epub:", JSON.stringify(epub));
} finally {
  await browser.disconnect();
  proc.kill();
}
