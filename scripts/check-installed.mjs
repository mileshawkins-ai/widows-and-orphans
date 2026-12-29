// Opens the installed Windows app, imports a manuscript, and exports it, on the machine that built the installer.
// Usage: node scripts/check-installed.mjs <installed .exe> <manuscript.docx> <outDir> <expected version>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const [exe, docx, outDir] = process.argv.slice(2, 5).map((p) => path.resolve(p));
const version = process.argv[5];
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };

async function launch(args) {
  const proc = spawn(exe, ["--remote-debugging-port=9399", ...args], { env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore" });
  let browser, page;
  for (let i = 0; i < 120 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9399", defaultViewport: null }).catch(() => undefined); }
  if (!browser) throw new Error("the app did not start");
  for (let i = 0; i < 60 && !page; i++) { page = (await browser.pages()).find((p) => p.url().endsWith("renderer/index.html")); if (!page) await sleep(500); }
  if (!page) throw new Error("the app has no window");
  page.on("pageerror", (e) => check(false, `no script errors (${e.message})`));
  return { browser, page, close: async () => { const gone = new Promise((r) => proc.once("exit", r)); proc.kill(); browser.disconnect(); await Promise.race([gone, sleep(10000)]); await sleep(1500); } };
}

let app;
try {
  app = await launch([]);
  await sleep(3000);
  check(await app.page.evaluate(() => { const r = document.getElementById("welcome").getBoundingClientRect(); return r.width > 300 && r.height > 300; }), "the opening screen shows");
  const agent = await app.page.evaluate(() => navigator.userAgent);
  check(agent.includes(version), `the installed app is version ${version} (${agent})`);
  await app.page.screenshot({ path: path.join(outDir, "1-opening-screen.png") });
  await app.close();

  app = await launch([docx]);
  await app.page.waitForFunction(() => document.body.classList.contains("has-book"), { timeout: 90000 });
  await sleep(1500);
  await app.page.waitForFunction(() => document.getElementById("preview-busy").hidden, { timeout: 120000 });
  await sleep(1500);
  const rows = await app.page.$$eval("#nav .row.kind-chapter[data-id]", (l) => l.length);
  check(rows > 0, `the manuscript opens with its chapters (${rows})`);
  await app.page.click("#nav .row.kind-chapter[data-id]");
  await sleep(3000);
  await app.page.screenshot({ path: path.join(outDir, "2-manuscript.png") });
  const all = await app.page.evaluate(() => window.wao.exportAll());
  check(all.ok && all.value.length === 2 && all.value.every((r) => r.saved && fs.statSync(r.path).size > 5000), "PDF and EPUB are written");
  await app.close();
} catch (e) {
  check(false, e.stack ?? String(e));
}
console.log(failed ? `${failed} FAILED` : "all ok");
process.exit(failed ? 1 : 0);
