// Smoke test for the author's own icons: import files and a folder, pick, search, remove, undo, and find them
// again in the next session. Runs on its own port, so it can run at the same time as the other smoke tests.
// Usage: xvfb-run -a node scripts/smoke-icons.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
const src = path.join(outDir, "My ornaments"), port = 9367;
fs.rmSync(path.join(outDir, "profile"), { recursive: true, force: true });
fs.mkdirSync(path.join(src, "Sea things"), { recursive: true });
// As they come from the world: a small line drawing, an old Illustrator file, an Inkscape file, a bitmap, and three that are no pictures.
const line = (d) => `<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">${d}</svg>`;
const put = (name, text) => fs.writeFileSync(path.join(src, name), text);
put("tea-cup_01.svg", line(`<path d="M4 8h12v6a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4ZM16 9h2a2 2 0 0 1 0 5h-2M3 21h14"/>`));
put("old illustrator.svg", `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.0//EN" "http://www.w3.org/TR/2001/REC-SVG-20010904/DTD/svg10.dtd" [\n\t<!ENTITY ns_svg "http://www.w3.org/2000/svg">\n\t<!ENTITY ns_ai "http://ns.adobe.com/AdobeIllustrator/10.0/">\n]>\n<svg version="1.1" xmlns="&ns_svg;" xmlns:i="&ns_ai;" i:viewOrigin="0 0" width="300px" height="200px" viewBox="0 0 300 200" onload="alert(1)"><script>alert(2)</script><i:pgf>eJzs</i:pgf><path d="M150 10 290 190H10Z"/></svg>`);
put("inkscape.svg", `<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" width="40mm" height="40mm" sodipodi:docname="x.svg"><sodipodi:namedview id="v"><inkscape:grid type="xygrid"/></sodipodi:namedview><metadata><rdf:RDF/></metadata><g inkscape:label="Layer 1"><circle cx="20" cy="20" r="18"/></g></svg>`);
put("damaged.svg", `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9"><path d="M0 0h9"></svg>`);
put("not a picture.png", "words");
put("licence.txt", "words");
fs.copyFileSync(path.resolve("build/icon.png"), path.join(src, "app mark.png"));
fs.writeFileSync(path.join(src, "Sea things", "wave.svg"), line(`<path d="M2 12q2.5-5 5 0t5 0 5 0 5 0"/>`));
fs.writeFileSync(path.join(src, "Sea things", "same wave.svg"), line(`<path d="M2 12q2.5-5 5 0t5 0 5 0 5 0"/>`));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
async function start() {
  const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
    env: { ...process.env, WAO_TEST_SAVE_DIR: outDir, WAO_TEST_ICONS: src }, stdio: "ignore",
  });
  let browser, page;
  for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null }).catch(() => undefined); }
  if (!browser) throw new Error("could not connect to Electron");
  for (let i = 0; i < 20 && !page; i++) { page = (await browser.pages()).find((p) => p.url().endsWith("renderer/index.html")); if (!page) await sleep(300); }
  page.on("pageerror", (e) => check(false, `no script errors (${e.message})`));
  await page.setViewport({ width: 1600, height: 960, deviceScaleFactor: Number(process.env.WAO_SHOT_SCALE ?? 1) });
  await page.waitForFunction(() => document.body.classList.contains("has-book"), { timeout: 60000 });
  await page.waitForFunction(() => document.getElementById("preview-busy").hidden, { timeout: 90000 }); await sleep(800);
  const ev = (fn, ...a) => page.evaluate(fn, ...a);
  return {
    page, ev, stop: async () => { await browser.disconnect(); const gone = new Promise((r) => proc.once("exit", r)); proc.kill(); await gone; },
    chapter: async (n) => { await ev((n) => document.querySelectorAll("#nav .row.kind-chapter")[n].click(), n); await sleep(500); if (!(await page.$(".sb-panel:not([hidden]) .sb-names"))) { await page.click("#sb-custom"); await sleep(400); } if (!(await page.$("#sb-icon"))) { await page.click('[data-add="icon"]'); await sleep(300); } },
    library: async () => { await page.click("#sb-icon"); await sleep(600); },
    own: () => page.click('[data-tab="Custom"]').then(() => sleep(300)),
    label: () => page.$eval('[data-tab="Custom"]', (e) => e.textContent.trim()),
    icons: () => page.$$eval(".icon-panel .ch-custom", (l) => l.map((g) => `${g.dataset.group}: ${[...g.querySelectorAll(".ch")].map((b) => b.title).join(", ")}`)),
    toast: () => page.$eval("#toast", (e) => (e.hidden ? "" : e.innerText)),
    shot: async (name) => { await sleep(300); await page.screenshot({ path: `${outDir}/${name}.png` }); },
    settle: async () => { await sleep(1200); await page.waitForFunction(() => document.getElementById("preview-busy").hidden, { timeout: 90000 }); await sleep(400); },
  };
}

let a = await start();
try {
  const { page, ev } = a;
  await a.chapter(0); await a.library();
  check(await page.$$eval(".ch-icontabs [role=tab]", (l) => l.map((b) => b.textContent.trim()).join()) === "Modern,Classic,Import own library", "the third tab invites to import a library");
  await a.own(); check((await page.$$(".ch-import [data-import]")).length === 2 && (await a.icons()).length === 0, "it offers files or a folder"); await a.shot("1-empty");
  await page.click('[data-import="files"]'); await sleep(1500);
  const one = await a.icons(), said = await a.toast();
  check(one.length === 1 && /^Imported: /.test(one[0]) && one[0].split(",").length === 4 && /Tea cup 01/.test(one[0]), `several files at once, with names made from the files (${one})`);
  check(/^4 icons imported\. .*could not be used/.test(said) && /not a picture\.png/.test(said) && /Damaged/.test(said), `what is no picture is left out and named (${said})`);
  check(await a.label() === "Custom", "the tab is now called Custom");
  await page.click('[data-import="folder"]'); await sleep(1500);
  const two = await a.icons(), again = await a.toast();
  check(two.length === 2 && two[0] === "Sea things: Same wave" && two[1] === one[0], `a folder with its subfolder as a group; nothing comes in twice (${two})`);
  check(/1 icon imported/.test(again) && /already in the library/.test(again), `and it says so (${again})`);
  check(await ev(() => [...document.querySelectorAll(".ch-custom img")].every((i) => i.complete && i.naturalWidth > 0)), "every icon can be seen"); await a.shot("2-imported");
  await page.click(".icon-panel input"); await page.keyboard.type("wave"); await sleep(300);
  check(await page.$(".ch-custom .ch") && await page.$(".ch-modern .ch"), "the search finds them along with the others");
  await page.click(".ch-custom .ch"); await sleep(600);
  check(!(await page.$(".icon-panel")) && await page.$("#ed-icon:not([hidden]) img"), "a click puts one over the chapter"); await a.settle();
  const size = async () => { for (const f of page.frames()) { const r = await f.evaluate(() => { const i = innerWidth > 100 && getComputedStyle(frameElement).visibility !== "hidden" && document.querySelector(".pagedjs_pages .lb-head-icon img"); return i ? [i.complete && i.naturalWidth, i.offsetHeight] : null; }).catch(() => null); if (r) return r; } };
  const s = await size(); check(s?.[0] > 0 && s[1] > 40, `it prints, larger than the 24 pixels it was drawn at (${s})`); await a.shot("3-chapter");
  await a.chapter(1); await a.library(); await a.own(); await page.click('.ch[title="Same wave"]'); await sleep(500);
  await a.library(); check(await page.$eval('.ch[title="Same wave"]', (b) => b.classList.contains("on") && !!b.closest(".ch-custom")), "the library opens where the chapter's icon is");
  await page.hover('.ch[title="Same wave"]'); await page.click('.ch[title="Same wave"] + .ch-out'); await sleep(500);
  check((await a.icons()).length === 1 && await page.$("#ed-icon img"), "an icon taken out of the library stays over its chapter");
  await page.click("#toast-undo"); await sleep(500); check((await a.icons()).length === 2, "and undo puts it back");
  await page.click('.ch-custom[data-group="Imported"] h4 .ch-out'); await sleep(500); check((await a.icons()).join() === "Sea things: Same wave", "a whole group can be taken out");
  await page.keyboard.press("Escape");
  for (const n of [2, 3]) { await a.chapter(n); await a.library(); await page.click('[data-tab="Custom"]'); await sleep(200); if (n === 2) { await page.click('[data-import="files"]'); await sleep(1200); } await page.click(`.ch[title="${n === 2 ? "Old illustrator" : "Inkscape"}"]`); await sleep(500); }
  await a.settle(); await ev(() => window.wao.exportAll()); check(fs.readdirSync(outDir).some((f) => f.endsWith(".epub")), "the book exports with them");
} finally { await a.stop(); }

// ---- the next session, with another book
fs.renameSync(src, `${src} moved`);
a = await start();
try {
  await a.chapter(0); await a.library(); await a.own();
  const l = await a.icons(); check(l.length === 2 && /Tea cup 01/.test(l.join()) && await a.label() === "Custom", `the icons are there in the next session, though their folder has gone (${l})`);
  check(await a.page.$("#ed-icon[hidden]"), "in a book that uses none of them");
} finally { await a.stop(); }
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
