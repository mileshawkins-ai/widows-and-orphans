// Smoke test for dragging a spacer between blocks. Runs on its own port, so it can run at
// the same time as the other smoke tests.
// Usage: xvfb-run -a node scripts/smoke-spacers.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";
import JSZip from "jszip";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.rmSync(path.join(outDir, "profile"), { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", "--remote-debugging-port=9340", `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9340", defaultViewport: null }).catch(() => undefined); }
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
  /** The order of the top-level blocks: a spacer's size, or the start of the text. */
  const order = () => page.$$eval("#editor .manuscript > *", (l) => l.map((e) => (e.matches(".ed-spacer") ? `[${e.dataset.size}]` : e.textContent.trim().slice(0, 12))));
  const spots = async () => (await order()).map((t, i) => (t[0] === "[" ? t + i : "")).filter(Boolean).join(" ");
  const box = async (sel) => (await page.$(sel)).boundingBox();
  const nth = (n) => `#editor .manuscript > :nth-child(${n})`;
  const spacer = "#editor .manuscript > .ed-spacer";
  const line = () => page.evaluate(() => { const l = document.querySelector(".drop-line"); return l ? Math.round(l.getBoundingClientRect().top) : null; });
  // A spacer above the third paragraph.
  await page.evaluate(() => { const p = document.querySelector("#editor .manuscript > :nth-child(3)"); const g = document.createRange(); g.selectNodeContents(p); g.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(g); p.closest(".manuscript").focus(); }); await sleep(200);
  await page.click("#tb-insert"); await sleep(250); await page.evaluate(() => [...document.querySelectorAll('.smenu[data-level="0"] .smenu-item')].find((e) => e.textContent.trim().startsWith("Spacer")).dispatchEvent(new MouseEvent("mouseenter"))); await sleep(350); await page.hover('.smenu[data-level="1"] .smenu-item:nth-child(1)'); await sleep(250);
  await page.evaluate(() => [...document.querySelectorAll('.smenu[data-level="2"] .smenu-item')].find((e) => e.textContent.includes("Line space")).click()); await sleep(400);
  const words = async () => (await order()).filter((t) => t[0] !== "[").join("|");
  const text = await words();
  check(await spots() === "[1]2", `a spacer stands above the third paragraph (${await spots()})`);
  const seen = () => page.$eval(spacer, (e) => [".sp-sizes", ".sp-steps", ".sp-star"].map((s) => getComputedStyle(e.querySelector(s)).opacity).join());
  const away = async () => { await page.mouse.move(5, 5); await sleep(200); };
  await away(); const rest = await seen(); await shot("1-gap-at-rest"); const g0 = await box(spacer); await page.mouse.move(g0.x + g0.width / 2, g0.y + g0.height / 2); await sleep(200);
  check(rest === "0,0,0" && await seen() === "1,1,1", `a gap's options show only while the pointer is over it (${rest}; ${await seen()})`); await shot("2-gap-on-hover");

  // By its left bracket, down past two paragraphs.
  let b = await box(`${spacer} .sp-grip.left`), to = await box(nth(5));
  await page.mouse.move(b.x + 5, b.y + b.height / 2); await page.mouse.down();
  await page.mouse.move(b.x + 30, b.y + 60, { steps: 4 }); await page.mouse.move(to.x + 80, to.y + to.height - 3, { steps: 6 }); await sleep(120);
  const gap = (to.y + to.height + (await box(nth(6))).y) / 2;
  check(Math.abs((await line()) + 1 - gap) < 2, "a line shows the gap that it will snap into");
  await shot("1-spacer-moving"); await page.mouse.up(); await sleep(300);
  check(await spots() === "[1]4" && await words() === text, `dragging it by the bracket moves it there (${await spots()})`);
  check(await page.$(`${spacer}.ProseMirror-selectednode`) && !(await line()) && !(await page.$(".tool-ghost")), "the moved spacer is selected, and the marks are gone");
  await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(250);
  check(await spots() === "[1]2", "one undo puts it back");

  // Ctrl leaves the original and drops a copy; the key can be pressed after the drag has begun.
  b = await box(`${spacer} .sp-grip.right`); to = await box(nth(6));
  await page.mouse.move(b.x + 9, b.y + b.height / 2); await page.mouse.down(); await page.mouse.move(to.x + 300, to.y + to.height - 3, { steps: 8 });
  check(!(await page.$(".tool-ghost.copy")) && await page.$(`${spacer}.moving`), "without the key it is a move");
  await page.keyboard.down("Control"); await sleep(100);
  check(await page.$(".tool-ghost.copy") && !(await page.$(`${spacer}.moving`)), "holding Ctrl shows a plus: a copy");
  await shot("2-spacer-copying"); await page.mouse.up(); await page.keyboard.up("Control"); await sleep(300);
  check(await spots() === "[1]2 [1]6" && await words() === text, `Ctrl while dropping leaves the original and adds a copy (${await spots()})`);

  // Esc gives up; dropping beside itself, or a plain click, changes nothing.
  b = await box(`${spacer} .sp-grip.left`); to = await box(nth(5));
  await page.mouse.move(b.x + 5, b.y + 12); await page.mouse.down(); await page.mouse.move(to.x + 40, to.y + to.height, { steps: 6 }); await page.keyboard.press("Escape"); await sleep(80);
  const gone = !(await line()); await page.mouse.up(); await sleep(200);
  check(gone && await spots() === "[1]2 [1]6", "Esc gives up");
  await page.mouse.move(b.x + 5, b.y + 12); await page.mouse.down(); await page.mouse.move(b.x + 60, b.y + 18, { steps: 4 });
  const none = !(await line()); await page.mouse.up(); await sleep(200);
  check(none && await spots() === "[1]2 [1]6", "dropped where it was, it stays");
  const mid = await box(spacer);
  await page.mouse.click(mid.x + mid.width / 2, mid.y + mid.height / 2); await sleep(200);
  check(await page.$eval(spacer, (e) => e.classList.contains("ProseMirror-selectednode")), "a click selects it");
  await away(); check(await seen() === "0,0,0", "selected, it still hides them once the pointer has left"); await page.mouse.move(mid.x + mid.width / 2, mid.y + mid.height / 2); await sleep(150);
  await page.click(`${spacer} .sp-step.plus`); await sleep(200);
  check((await order())[2] !== "[1]", "its buttons still work");
  // Held at the foot of the panel, the page scrolls.
  const sc = await box("#editor-scroll"), top0 = await page.$eval("#editor-scroll", (e) => e.scrollTop);
  b = await box(`${spacer} .sp-grip.left`);
  await page.mouse.move(b.x + 5, b.y + 12); await page.mouse.down(); await page.mouse.move(b.x + 60, sc.y + sc.height - 8, { steps: 8 }); await sleep(900);
  const top1 = await page.$eval("#editor-scroll", (e) => e.scrollTop); await page.mouse.up(); await sleep(300);
  check(top1 > top0 + 100 && await words() === text, `held at the foot of the panel, the page scrolls (${top0} to ${top1})`);
} finally {
  await browser.disconnect();
  proc.kill();
}
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
