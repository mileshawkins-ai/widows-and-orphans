// Smoke test for the desktop app: launches Electron with remote debugging, opens a
// manuscript, and drives the three panels: navigator (move, nest, settings),
// editor (typing, formatting, caret-following preview), preview views, Book and
// Styles tabs, project save, and both exports. Takes screenshots along the way.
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
const args = [...(packaged ? [] : ["."]), "--no-sandbox", "--remote-debugging-port=9333", `--user-data-dir=${path.join(outDir, "profile")}`, docx];
const proc = spawn(electron, args, {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir, WAO_TEST_IMAGE: path.resolve("build/icon.png") },
  stdio: ["ignore", "inherit", "inherit"],
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const check = (cond, msg) => { if (!cond) throw new Error(`FAILED: ${msg}`); console.log(`ok - ${msg}`); };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9333", defaultViewport: null }).catch(() => undefined); }
if (!browser) throw new Error("could not connect to Electron");
try {
  let page;
  for (let i = 0; i < 20 && !page; i++) { page = (await browser.pages()).find((p) => p.url().endsWith("renderer/index.html")); if (!page) await sleep(300); }
  await page.setViewport({ width: 1600, height: 960, deviceScaleFactor: Number(process.env.WAO_SHOT_SCALE ?? 1) });
  const shot = async (name) => { await sleep(500); await page.screenshot({ path: `${outDir}/${name}.png` }); console.log("screenshot", name); };
  const idle = () => page.waitForFunction(() => document.getElementById("preview-busy").hidden, { timeout: 90000 });
  const nextLayout = () => page.evaluate(() => new Promise((res) => {
    const h = (e) => { if (e.data?.type === "wao-layout-done") { removeEventListener("message", h); res(e.data.pages); } };
    addEventListener("message", h);
  }));
  const pageInfo = () => page.$eval("#pg-label", (e) => e.textContent + " | " + document.getElementById("pg-side").textContent);

  // The manuscript was passed on the command line ("Open with"), so it loads by itself.
  await page.waitForFunction(() => document.body.classList.contains("has-book"), { timeout: 60000 });
  await idle();
  await sleep(800);
  console.log("stats:", await page.$eval("#stats", (e) => e.textContent));
  console.log("page:", await pageInfo());
  check((await page.$$("#nav .row")).length > 5, "navigator lists the sections");
  check(/Page \d+ of \d+/.test(await pageInfo()), "single-page preview is the default");
  await shot("1-three-panels-single-page");

  // Editor: type into the open chapter; the preview follows.
  let done = nextLayout();
  await page.click("#editor .manuscript p");
  await page.keyboard.press("End");
  await page.keyboard.type(" The tide was \"turning\" -- slowly.");
  await done; await idle();
  const blocks = await page.evaluate(() => document.querySelector("#editor .manuscript").innerText);
  check(blocks.includes("\u201Cturning\u201D"), "typing gets typographic quotes");
  // Formatting: italic via toolbar on a selection.
  await page.keyboard.down("Shift"); for (let i = 0; i < 7; i++) await page.keyboard.press("ArrowLeft"); await page.keyboard.up("Shift");
  await page.click("#tb-italic");
  check(await page.$("#editor .manuscript em"), "toolbar italic applies");

  // Navigator: hover shows the arrows; nest a chapter inside a part, then move it.
  const rows = await page.$$("#nav .row.kind-chapter");
  await rows[1].hover();
  await shot("2-navigator-hover-arrows");
  const depthOf = (i) => page.evaluate((i) => getComputedStyle(document.querySelectorAll("#nav .row.kind-chapter")[i]).getPropertyValue("--d").trim(), i);
  const before = await depthOf(1);
  done = nextLayout();
  await page.evaluate(() => document.querySelectorAll("#nav .row.kind-chapter")[1].querySelector('[aria-label^="Nest inside"]').click());
  await sleep(300);
  const after = await depthOf(1);
  check(Number(after) === Number(before) + 1, `indent nests the chapter (depth ${before} -> ${after})`);
  await page.evaluate(() => document.querySelectorAll("#nav .row.kind-chapter")[1].querySelector('[aria-label^="Move out"]').click());
  await sleep(300);
  check(Number(await depthOf(1)) === Number(before), "outdent takes it out again");
  const names = () => page.$$eval("#nav .row.kind-chapter .name", (els) => els.map((e) => e.textContent));
  const n0 = await names();
  await page.evaluate(() => document.querySelectorAll("#nav .row.kind-chapter")[1].querySelector('[aria-label="Move up"]').click());
  await sleep(300);
  const n1 = await names();
  check(n1[0] === n0[1] && n1[1] === n0[0], "move up swaps two chapters");
  await page.evaluate(() => document.querySelectorAll("#nav .row.kind-chapter")[0].querySelector('[aria-label="Move down"]').click());
  await done; await idle();

  // Entry settings: start the second chapter on a left-hand page.
  await page.evaluate(() => document.querySelectorAll("#nav .row.kind-chapter")[1].querySelector(".gear").click());
  await page.waitForSelector("#popover:not([hidden])");
  await shot("3-entry-settings");
  done = nextLayout();
  await page.evaluate(() => { const sel = [...document.querySelectorAll("#popover select")].find((s) => [...s.options].some((o) => o.value === "left")); sel.value = "left"; sel.dispatchEvent(new Event("change")); });
  console.log("pages after left start:", await done);
  await page.keyboard.press("Escape");
  await idle();

  // Preview: spread, then ebook.
  await page.click('#view [data-view="spread"]');
  await sleep(800);
  check(/Pages/.test(await pageInfo()), "spread view shows two pages");
  await page.click("#pg-next"); await sleep(300); await page.click("#pg-next"); await sleep(300);
  await shot("4-spread-view");
  done = nextLayout();
  await page.click('#view [data-view="ebook"]');
  await done; await idle();
  await shot("5-ebook-view");
  done = nextLayout();
  await page.click('#view [data-view="single"]');
  await done; await idle();

  // Book tab: trim size from the KDP list, type size.
  await page.click('#tabs [data-tab="book-tab"]');
  const trims = await page.$$eval("#book-tab select optgroup option", (o) => o.length);
  check(trims === 17, `trim list has all ${trims} KDP sizes`);
  done = nextLayout();
  await page.evaluate(() => { const sel = [...document.querySelectorAll("#book-tab select")].find((s) => [...s.options].some((o) => o.value === "6x9")); sel.value = "6x9"; sel.dispatchEvent(new Event("change")); });
  console.log("pages at 6x9:", await done);
  await idle();
  await page.evaluate(() => document.querySelector("#book-tab details:nth-of-type(3)")?.scrollIntoView());
  await shot("6-book-tab");

  // Styles tab: customise a template and change its heading component.
  await page.click('#tabs [data-tab="styles-tab"]');
  done = nextLayout();
  await page.evaluate(() => [...document.querySelectorAll(".tpl-card")].find((c) => c.textContent.includes("Linden")).click());
  console.log("pages in Linden:", await done);
  await idle();
  done = nextLayout();
  await page.evaluate(() => [...document.querySelectorAll(".tpl-card")].find((c) => c.textContent.includes("Meridian")).querySelector("button").click());
  await done; await idle();
  check(await page.$(".editor-fs"), "Customise opens the template editor");
  done = nextLayout();
  await page.evaluate(() => { const sel = [...document.querySelectorAll(".editor-fs select")].find((s) => [...s.options].some((o) => o.value === "left-modern")); sel.value = "left-modern"; sel.dispatchEvent(new Event("change")); });
  await done; await idle();
  await shot("7-styles-tab-custom-template");

  // Save the project, then export.
  await page.click('#tabs [data-tab="contents-tab"]');
  const saved = await page.evaluate(() => window.wao.saveProject(false));
  check(saved.ok && saved.value.saved && fs_exists(saved.value.path), "project saves");
  const pdf = await page.evaluate(() => window.wao.exportPdf());
  const epub = await page.evaluate(() => window.wao.exportEpub());
  console.log("export pdf:", JSON.stringify(pdf), "\nexport epub:", JSON.stringify(epub));
  check(pdf.ok && pdf.value.saved, "PDF exports");
  check(epub.ok && epub.value.saved, "EPUB exports");
  await shot("8-final");
} finally {
  await browser.disconnect();
  proc.kill();
}

function fs_exists(p) {
  return !!p && fs.existsSync(p);
}
