// Smoke test for what stays in the project and what goes into the style library: the last line of
// each section in Styles, the chapter headings shown one at a time, and the arrows on a template's
// picture. Own port. Give it a new, empty folder.
// Usage: xvfb-run -a node scripts/smoke-library.mjs <docx> <outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };

async function start(file, port, profile) {
  const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", `--remote-debugging-port=${port}`, `--user-data-dir=${path.join(outDir, profile)}`, file], { env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore" });
  let browser, page;
  for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: `http://127.0.0.1:${port}`, defaultViewport: null }).catch(() => undefined); }
  if (!browser) throw new Error("could not connect to Electron");
  for (let i = 0; i < 20 && !page; i++) { page = (await browser.pages()).find((p) => p.url().endsWith("renderer/index.html")); if (!page) await sleep(300); }
  page.on("pageerror", (e) => check(false, `no script errors (${e.message})`));
  await page.setViewport({ width: 1600, height: 960, deviceScaleFactor: Number(process.env.WAO_SHOT_SCALE ?? 1) });
  await page.waitForFunction(() => document.body.classList.contains("has-book"), { timeout: 60000 });
  await sleep(1500);
  await page.click('#tabs [data-tab="styles-tab"]'); await sleep(400);
  const $ = (fn, ...a) => page.evaluate(fn, ...a);
  return {
    page, $,
    stop: async () => { await browser.disconnect(); proc.kill(); await sleep(500); },
    shot: async (n) => { await sleep(300); await page.screenshot({ path: `${outDir}/${n}.png` }); },
    open: async (id) => { await page.click(`.so-el[data-el="${id}"]`); await sleep(300); },
    pick: async (id, label) => { await $((s, t) => [...document.querySelectorAll(`#sd-${s} .sd-tile`)].find((e) => e.querySelector(".sd-tile-label").textContent.trim() === t).click(), id, label); await sleep(300); },
    /** The save line of a type: its name, and what can be done with it. */
    line: (id) => $((x) => { const r = document.querySelector(`.sd-keep[data-save="${x}"]`); return { name: r.querySelector("input").value, off: r.querySelector("button").disabled, fixed: r.querySelector("input").disabled }; }, id),
    call: async (id, name) => { await $((x, n) => { const e = document.querySelector(`.sd-keep[data-save="${x}"] input`); e.value = n; e.dispatchEvent(new Event("input", { bubbles: true })); }, id, name); },
    save: async (id) => { await $((x) => document.querySelector(`.sd-keep[data-save="${x}"] button`).click(), id); await sleep(800); },
    title: (id) => page.$eval(`.so-el[data-el="${id}"]`, (e) => e.title),
    starred: (id) => page.$eval(`.so-el[data-el="${id}"]`, (e) => !!e.querySelector(".own-mark")),
    heading: () => page.$eval(".hc-name strong", (e) => e.textContent.trim()),
  };
}
const library = (profile) => { try { return JSON.parse(fs.readFileSync(path.join(outDir, profile, "library.json"), "utf8")); } catch { return { templates: [], components: [], looks: [] }; } };
const count = (profile) => { const l = library(profile); return [l.templates.length, l.components.length, (l.looks ?? []).length].join(); };

const a = await start(docx, 9361, "profile");
let saved;
try {
  // ---- nothing changed yet
  const off = [];
  for (const id of await a.page.$$eval(".so-el", (l) => l.map((e) => e.dataset.el))) { await a.open(id); off.push(...await a.$(() => [...document.querySelectorAll(".sd-sec")].filter((s) => { const last = s.lastElementChild; return !last.matches(".sd-keep") || !last.querySelector("button svg") || !last.querySelector("button").disabled; }).map((s) => s.id))); }
  check(!off.length, `every section ends with "Save to style library", greyed out (${off.join()})`);

  // ---- a change belongs to the project
  await a.open("quote"); await a.pick("quote", "Rule at the side");
  let l = await a.line("quote");
  check(!l.off && !l.fixed && l.name === "Quote block 1", `a change wakes it, with a name to change (${JSON.stringify(l)})`);
  await sleep(900); check(count("profile") === "0,0,0", `and the library has nothing of it (${count("profile")})`);
  await a.pick("quote", "Set in"); check((await a.line("quote")).off && !(await a.starred("template")), "changed back, it is grey again and the template is the ready-made one");
  await a.pick("quote", "Rule at the side"); await a.call("quote", "Ledger quotation"); await a.shot("1-ready"); await a.save("quote");
  check(library("profile").looks?.[0]?.name === "Ledger quotation" && library("profile").templates.length === 0, `saved under that name, and only that (${count("profile")})`);
  l = await a.line("quote"); check(l.off && !l.fixed && l.name === "Ledger quotation" && (await a.title("quote")) === "Ledger quotation" && (await a.starred("quote")), `then it is grey again (${JSON.stringify(l)})`);
  await a.call("quote", "Harbour quotation"); check(!(await a.line("quote")).off, "another name wakes it"); await a.save("quote");
  check(library("profile").looks.map((x) => x.name).join() === "Harbour quotation", "and renames the style");

  // ---- the designer: for this project, or for all
  await a.open("table"); await a.page.click("#sd-table > .sd-new"); await sleep(500);
  await a.page.click("#ds-use"); await sleep(900); check(count("profile") === "0,0,1", "a design used in this project is not in the library");

  // ---- chapter headings, one at a time
  await a.open("headings");
  const first = await a.heading();
  check(await a.$(() => { const n = document.querySelector(".hc-name").getBoundingClientRect(), c = document.querySelector(".hc .ds-canvas").getBoundingClientRect(), p = document.querySelector(".hc-prev").getBoundingClientRect(), x = document.querySelector(".hc-next").getBoundingClientRect(), m = document.querySelector(".hc-more").getBoundingClientRect(); return n.bottom <= c.top && p.right <= c.left && x.left >= c.right && m.top >= c.bottom && c.width > 450 && document.querySelector(".hc .ds-canvas").scrollWidth <= c.width; }), "one large heading, its name above, an arrow at each side, Customise below");
  check(!(await a.page.$("#sd-headings .sd-tile, #sd-headings .ds-f, #sd-headings .sd-set")), "and no settings yet");
  await a.shot("2-heading");
  await a.page.click(".hc-next"); await sleep(400); const second = await a.heading();
  check(second !== first && (await a.$(() => document.activeElement.className)).includes("hc-next") && (await a.line("headings")).off, `the arrow brings the next, which every project has already (${first}, ${second})`);
  await a.page.click(".hc-prev"); await sleep(400); check((await a.heading()) === first, "and the other goes back");
  await a.page.click(".hc-more button"); await sleep(600); check(!!(await a.page.$(".ds-canvas .sd-sample")) && !!(await a.page.$(".ds-panels fieldset")), "Customise opens the settings under the sample");
  await a.$(() => { const e = document.querySelector("#ds-name"); e.value = "Tide heading"; e.dispatchEvent(new Event("input", { bubbles: true })); }); await a.shot("3-customise");
  await a.page.click("#ds-use"); await sleep(900);
  l = await a.line("headings"); check((await a.heading()) === "Tide heading" && !l.off && l.name === "Tide heading" && count("profile") === "0,0,1", `the project has it, ready to be saved (${JSON.stringify(l)}; ${count("profile")})`);

  // ---- a template's picture turns its pages
  await a.open("template"); const using = await a.title("template");
  const card = (sel) => `.tpl-card:nth-child(2) ${sel}`;
  const op = () => a.page.$eval(card(".tour-next"), (e) => getComputedStyle(e).opacity);
  await a.page.mouse.move(5, 5); await sleep(200); check((await op()) === "0", "no arrows until the pointer comes");
  const size = () => a.page.$eval(card(".sd-tile-pv"), (e) => { const r = e.getBoundingClientRect(); return `${r.width} ${r.height}`; }), before = await size();
  await a.page.hover(card(".sd-tile-pv")); await sleep(200); check((await op()) === "1", "then one on each side");
  const seen = [], empty = [];
  for (let i = 0; i < 10; i++) { await a.page.click(card(".tour-next")); await sleep(120); if (i === 3) await a.shot("4-tour"); seen.push(await a.page.$eval(card(".tour-name"), (e) => e.textContent)); if (!(await a.page.$eval(card(".sd-sample"), (e) => e.shadowRoot.querySelector("body").innerText.trim().length > 10))) empty.push(seen.at(-1)); }
  check(new Set(seen).size === 10 && seen.at(-1) === "Chapter opening" && !empty.length, `they go through the parts of a book (${seen.join(", ")}; empty: ${empty.join()})`);
  check((await size()) === before && (await a.title("template")) === using, "the picture keeps its size, and the book its template");
  await a.page.focus(card(".tour-prev")); await a.page.keyboard.press("Enter"); await sleep(200);
  check((await a.page.$eval(card(".tour-name"), (e) => e.textContent)) === "Front and back matter" && (await a.title("template")) === using, "from the keyboard too");

  // ---- the whole template
  l = await a.line("template"); check(!l.off && /\(\* Custom\)$/.test(l.name), `the changed template can be saved too (${l.name})`);
  saved = await a.page.evaluate(() => window.wao.saveProject(false)); await sleep(500);
  const file = fs.readdirSync(outDir).find((f) => f.endsWith(".wao"));
  check(!!file, `the project is saved (${file})`); saved = file && path.join(outDir, file);
  await a.call("template", "Harbour ledger"); await a.save("template");
  const lib = library("profile"); check(lib.templates.map((t) => t.name).join() === "Harbour ledger" && lib.components.map((c) => c.name).join() === "Tide heading" && !("origin" in lib.templates[0]), `with the heading it needs (${count("profile")})`);
  check((await a.line("template")).off, "and is grey again");
  // From here, a change makes a copy for the project; the library's stays.
  const kept = JSON.stringify(library("profile")); await a.open("callout"); await a.pick("callout", "Hollow box"); await sleep(900);
  check(JSON.stringify(library("profile")) === kept && /\(\* Custom\)$/.test(await a.title("template")), `a saved template is not changed by a project that uses it (${await a.title("template")})`);
} finally { await a.stop(); }

// ---- the project elsewhere: on a computer whose library is empty
if (saved) {
  const b = await start(saved, 9362, "profile-2");
  try {
    await b.open("headings"); check((await b.heading()) === "Tide heading" && !(await b.line("headings")).off, "opened on another computer, the project has its own heading");
    await b.open("quote"); check((await b.title("quote")) !== "" && !(await b.line("quote")).off, "and its own quotations, ready to be saved there");
    await sleep(600); check(count("profile-2") === "0,0,0", "while that library stays as it was");
  } finally { await b.stop(); }
}
console.log(failed ? `${failed} checks FAILED` : "all checks passed");
process.exit(failed ? 1 : 0);
