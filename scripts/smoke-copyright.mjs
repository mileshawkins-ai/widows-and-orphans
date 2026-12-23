// Smoke test for the copyright page: layouts and tick-box builder. Runs on its own port, so it can run at
// the same time as the other smoke tests.
// Usage: xvfb-run -a node scripts/smoke-copyright.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";
import JSZip from "jszip";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.rmSync(path.join(outDir, "profile"), { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", "--remote-debugging-port=9336", `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9336", defaultViewport: null }).catch(() => undefined); }
if (!browser) throw new Error("could not connect to Electron");

try {
  let page;
  for (let i = 0; i < 20 && !page; i++) { page = (await browser.pages()).find((p) => p.url().endsWith("renderer/index.html")); if (!page) await sleep(300); }
  page.on("pageerror", (e) => check(false, `no script errors (${e.message})`));
  await page.setViewport({ width: 1600, height: 960, deviceScaleFactor: Number(process.env.WAO_SHOT_SCALE ?? 1) });
  const shot = async (name) => { await sleep(400); await page.screenshot({ path: `${outDir}/${name}.png` }); };
  const settle = async () => { await sleep(900); await page.waitForFunction(() => document.getElementById("preview-busy").hidden, { timeout: 90000 }); await sleep(400); };
  const book = async (fn, ...a) => { for (const f of page.frames()) { const r = await f.evaluate((src, a) => { const t = document.querySelector(".lb-copyright-text"); return t && innerWidth > 100 && getComputedStyle(frameElement).visibility !== "hidden" ? new Function("t", "a", `return (${src})(t, ...a)`)(t, a) : null; }, fn.toString(), a).catch(() => null); if (r !== null) return r; } return null; };
  const text = () => page.$$eval("#editor .manuscript > p", (l) => l.map((x) => x.textContent));
  const row = (id) => `#ed-below [data-part="${id}"]`;
  const ticked = () => page.$$eval("#ed-below .cb-row", (l) => l.filter((x) => x.querySelector("input").checked).map((x) => x.dataset.part));
  const undo = async () => { await page.focus("#editor .manuscript"); await page.keyboard.down("Control"); await page.keyboard.press("z"); await page.keyboard.up("Control"); await sleep(200); };

  await page.waitForFunction(() => document.body.classList.contains("has-book"), { timeout: 60000 });
  await settle();
  await page.evaluate(() => [...document.querySelectorAll("#nav .row[data-id]")].find((r) => r.querySelector(".name").textContent.trim() === "Copyright").click()); await sleep(500);

  // Layouts.
  await page.click(".cr-template"); await sleep(300);
  const thumbs = await page.$$eval(".cr-thumb", (l) => l.map((x) => x.dataset.cr + (x.classList.contains("on") ? "*" : "")));
  check(thumbs.length === 6 && thumbs[0] === "classic*" && await page.$eval(".cr-thumb .cr-in", (e) => /Copyright \u00A9 20\d\d \S/.test(e.textContent)), `Template opens a gallery of small pages with this book's text (${thumbs})`);
  await shot("1-template-gallery");
  const place = await book((t) => { const p = t.closest(".pagedjs_page").querySelector(".pagedjs_page_content").getBoundingClientRect(), r = t.querySelector(".lb-cr-in").getBoundingClientRect(); return [p.top, p.bottom, r.top, r.bottom].map(Math.round); });
  check(place && place[1] - place[3] >= 0 && place[1] - place[3] < 20, `the text ends at the foot of the page (${place})`);
  await page.click('.cr-thumb[data-cr="ruled"]'); await settle();
  const ruled = await book((t) => { const i = t.querySelector(".lb-cr-in"), c = getComputedStyle(i); return [c.borderTopStyle, getComputedStyle(i.querySelector("p")).textAlign, new Set([...document.querySelectorAll(".lb-copyright-text")].map((x) => x.closest(".pagedjs_page")?.id)).size]; });
  check(ruled?.join() === "solid,center,1", `the Ruled layout reaches the printed page (${ruled})`);
  check(await page.$eval("#editor .manuscript", (e) => getComputedStyle(e).borderTopStyle === "solid" && getComputedStyle(e.querySelector("p")).textAlign === "center"), "and the editor");
  await shot("2-ruled");

  // The builder follows the text.
  const t0 = await ticked();
  check(["copyright", "rights", "fiction", "isbn", "ebook", "publisher"].every((x) => t0.includes(x)) && !t0.includes("cover"), `the boxes show what is on the page (${t0})`);
  await page.click(`${row("cover")} .cb-tick`); await sleep(150);
  check(!(await text()).some((x) => /Cover design/.test(x)) && (await page.evaluate(() => document.activeElement.className)) === "cb-value", "ticking Cover design by waits for a name");
  await page.keyboard.type("Jane Doe"); await sleep(200);
  let t = await text();
  let i = t.indexOf("Cover design by Jane Doe");
  check(i > 0 && /work of fiction/.test(t[i - 1]) && /^ISBN/.test(t[i + 1]), "the credit lands between the notice and the ISBN");
  await page.click(`${row("edition")} .cb-tick`); await sleep(200);
  t = await text(); i = t.indexOf("Cover design by Jane Doe");
  check(/^First edition, 20\d\d$/.test(t[i + 1]), `Edition starts as "${t[i + 1]}"`);
  await page.click(`${row("isbn")} .cb-value`); await page.keyboard.type("978-1-23456-789-7"); await sleep(200);
  check((await text()).includes("ISBN 978-1-23456-789-7") && await page.$eval('#book-tab [data-key="identifier"]', (e) => e.value) === "978-1-23456-789-7", "an ISBN typed here is the book's ISBN, on the Book tab too");
  await page.click(`${row("lccn")} .cb-value`); await page.keyboard.type("2027012345"); await sleep(200);
  check((await text()).includes("Library of Congress Control Number: 2027012345") && (await ticked()).includes("lccn"), "typing a value ticks its box");
  await page.click(`${row("website")} .cb-value`); await page.keyboard.type("www.example.com"); await sleep(200);
  await page.click(`${row("printed")} .cb-value`); await page.keyboard.type("Germany"); await sleep(200);
  t = await text();
  check(t.slice(-2).join() === "www.example.com,Printed in Germany", `website and country close the page (${t.slice(-3)})`);
  await page.click(`${row("ebook")} .cb-tick`); await sleep(200);
  check(!(await text()).some((x) => /Also available/.test(x)), "unticking takes a line off");
  await undo();
  check((await ticked()).includes("ebook") || (await text()).some((x) => /Also available/.test(x)), "Ctrl+Z brings it back and the box follows");
  // Typing over a line on the page itself.
  await page.evaluate(() => { const el = [...document.querySelectorAll("#editor .manuscript > p")].find((x) => x.textContent.startsWith("Cover design")); const g = document.createRange(); g.selectNodeContents(el); g.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(g); });
  await page.focus("#editor .manuscript"); await page.keyboard.type(" and Co"); await sleep(200);
  check(await page.$eval(`${row("cover")} .cb-value`, (e) => e.value) === "Jane Doe and Co", "a name changed on the page shows in its box");
  await settle();
  const pr = await book((t) => [t.textContent, new Set([...document.querySelectorAll(".lb-copyright-text")].map((x) => x.closest(".pagedjs_page")?.id)).size]);
  check(pr && /Cover design by Jane Doe and Co/.test(pr[0].replace(/\u00AD/g, "")) && /Printed in Germany/.test(pr[0].replace(/\u00AD/g, "")) && pr[1] === 1, `the printed page has the new lines and stays one page (${pr?.[1]})`);
  await page.evaluate(() => document.querySelector("#ed-below").scrollIntoView({ block: "end" }));
  await shot("3-builder");
  // Everything at once in the narrowest layout: runs on to a second page, loses nothing.
  await page.click('.cr-thumb[data-cr="narrow"]');
  for (const id of ["accuracy", "memoir"]) await page.click(`${row(id)} .cb-tick`);
  for (const id of ["editor", "interior", "illustrations", "photo"]) { await page.click(`${row(id)} .cb-value`); await page.keyboard.type("Alex Roe"); }
  await page.click(`${row("publisher")} .cb-value`); await page.keyboard.type("Salt House"); await sleep(300);
  await settle();
  const flat = (x) => x.replace(/[\s\u00AD]+/g, "");
  const want = flat((await text()).filter((x) => !/\[/.test(x)).join(""));
  const got = flat(await book(() => { const seen = new Set(), out = []; for (const x of document.querySelectorAll(".lb-copyright-text")) { const id = x.closest(".pagedjs_page").id; if (!seen.has(id)) { seen.add(id); out.push(x.textContent); } } return out.join(""); }));
  check(got === want, `a very full page prints every word (${got.length} of ${want.length} letters)`);
  await shot("4-full-narrow");
  await page.evaluate(() => [...document.querySelectorAll("#nav .row[data-id]")].find((r) => /Low Water/.test(r.textContent)).click()); await sleep(400);
  check(await page.$eval("#ed-below", (e) => e.hidden), "other sections do not show the builder");
} finally {
  await browser.disconnect();
  proc.kill();
}
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
