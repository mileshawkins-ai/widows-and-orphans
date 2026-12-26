// Smoke test for the opening screen: its two buttons, and the recent projects with their favourites. Own port.
// Usage: xvfb-run -a node scripts/smoke-recent.mjs <docx> <new empty dir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
const profile = path.join(outDir, "profile"), stored = () => JSON.parse(fs.readFileSync(path.join(profile, "recent.json"), "utf8"));
fs.mkdirSync(profile, { recursive: true });
// A full list to begin with. The files only have to be there.
const old = Array.from({ length: 12 }, (_, i) => ({ path: path.join(outDir, `Book ${i + 1}.wao`), title: `Book ${i + 1}`, at: Date.now() - (i + 1) * 86_400_000 }));
for (const r of old) fs.writeFileSync(r.path, "");
fs.writeFileSync(path.join(profile, "recent.json"), JSON.stringify(old));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
async function start() {
  const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", "--remote-debugging-port=9353", `--user-data-dir=${profile}`], {
    env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore",
  });
  let browser, page;
  for (let i = 0; i < 40 && !browser; i++) { await sleep(400); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9353", defaultViewport: null }).catch(() => undefined); }
  if (!browser) throw new Error("could not connect to Electron");
  for (let i = 0; i < 20 && !page; i++) { page = (await browser.pages()).find((p) => p.url().endsWith("renderer/index.html")); if (!page) await sleep(300); }
  page.on("pageerror", (e) => check(false, `no script errors (${e.message})`));
  await page.setViewport({ width: 1600, height: 960, deviceScaleFactor: 1 });
  await page.waitForSelector(".recent-item");
  const names = () => page.$$eval(".recent-item", (l) => l.map((x) => (x.querySelector('.recent-fav[aria-pressed="true"]') ? "*" : "") + x.querySelector(".recent-title").textContent));
  const mark = async (name) => { await (await page.evaluateHandle((n) => [...document.querySelectorAll(".recent-item")].find((x) => x.querySelector(".recent-title").textContent === n).querySelector(".recent-fav"), name)).click(); await sleep(400); };
  return { page, names, mark, stop: async () => { await browser.disconnect(); const gone = new Promise((r) => proc.once("exit", r)); proc.kill(); await gone; } };
}

let app = await start();
try {
  const w = await app.page.$$eval(".drop-actions button", (l) => l.map((b) => [b.offsetWidth, b.querySelector("svg").getBoundingClientRect().width, b.textContent]));
  check(w[0][0] === w[1][0] && w[0][1] === w[1][1] && w[1][2].endsWith("Open book project"), `the two buttons and their icons are the same width (${w.map((x) => x.slice(0, 2).join("/")).join(", ")})`);
  await app.mark("Book 3"); await app.mark("Book 5");
  check((await app.names()).join() === "*Book 3,*Book 5,Book 1,Book 2,Book 4,Book 6", `the asterisk moves a project to the top (${await app.names()})`);
  check(!(await app.page.evaluate(() => document.body.classList.contains("has-book"))), "and doesn't open it");
  await app.page.screenshot({ path: `${outDir}/1-favourites.png` });
  await app.mark("Book 3");
  check((await app.names()).join() === "*Book 5,Book 1,Book 2,Book 3,Book 4,Book 6", "pressed again, it goes back to its place");

  // ---- a new project comes after the favourite, and stays one when it is saved again
  const file = await app.page.evaluate(async (d) => { await window.wao.openDocx(d); return (await window.wao.saveProject(false)).value.path; }, docx);
  await app.page.evaluate(async (f) => { await window.wao.favouriteRecent(f, true); await window.wao.saveProject(false); }, file);
  check(stored().find((r) => r.path === file)?.favourite === true, "a favourite is still one after it is saved again");
  await app.page.evaluate(async (f) => { await window.wao.favouriteRecent(f, false); await window.wao.favouriteRecent(f, false); }, file);
  await app.stop();
  // Many newer projects later the favourite is still on the list.
  fs.writeFileSync(path.join(profile, "recent.json"), JSON.stringify([...old.slice(0, 11).filter((r) => r.title !== "Book 5"), { ...old[11], title: "Book 12" }, { ...old[4], favourite: true }]));
  app = await start();
  check((await app.names())[0] === "*Book 5", "it is remembered the next time, at the top");
  await app.page.evaluate(async (d) => { await window.wao.openDocx(d); await window.wao.saveProject(false); }, docx);
  const list = stored(); check(list.length === 13 && list.some((r) => r.favourite && r.title === "Book 5"), `newer projects push out the oldest, never a favourite (${list.length} kept)`);
} finally { await app.stop(); }
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
