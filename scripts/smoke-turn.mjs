// Smoke test for the page corners of the editor: the bend under the pointer, turning page by page without moving the
// mouse, across chapters, in both editor modes. Runs on its own port, so it can run beside the other smoke tests.
// Usage: xvfb-run -a node scripts/smoke-turn.mjs samples/the-salt-road-styled.docx <new outDir>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";

const [docx, outDir] = process.argv.slice(2).map((p) => path.resolve(p));
fs.mkdirSync(outDir, { recursive: true });
const proc = spawn(path.resolve("node_modules/electron/dist/electron"), [".", "--no-sandbox", "--remote-debugging-port=9367", `--user-data-dir=${path.join(outDir, "profile")}`, docx], {
  env: { ...process.env, WAO_TEST_SAVE_DIR: outDir }, stdio: "ignore",
});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const check = (cond, msg) => { console.log(`${cond ? "ok" : "FAILED"} - ${msg}`); if (!cond) failed++; };
let browser;
for (let i = 0; i < 40 && !browser; i++) { await sleep(500); browser = await puppeteer.connect({ browserURL: "http://127.0.0.1:9367", defaultViewport: null }).catch(() => undefined); }
if (!browser) throw new Error("could not connect to Electron");

try {
  let page;
  for (let i = 0; i < 20 && !page; i++) { page = (await browser.pages()).find((p) => p.url().endsWith("renderer/index.html")); if (!page) await sleep(300); }
  page.on("pageerror", (e) => check(false, `no script errors (${e.message})`));
  await page.setViewport({ width: 1600, height: 960, deviceScaleFactor: Number(process.env.WAO_SHOT_SCALE ?? 1) });
  const ev = (fn, ...a) => page.evaluate(fn, ...a);
  const shot = async (name) => { await sleep(350); await page.screenshot({ path: `${outDir}/${name}.png`, captureBeyondViewport: false }); };
  const settle = async () => { await sleep(900); await page.waitForFunction(() => document.getElementById("preview-busy").hidden, { timeout: 90000 }); await sleep(400); };
  const open = async (id) => { await ev((x) => document.querySelector(`#nav .row[data-id="${x}"]`).click(), id); await sleep(500); };
  await page.waitForFunction(() => document.body.classList.contains("has-book"), { timeout: 60000 });
  await settle();

  /** What stands under the bent corner: section, page, and how far the page's own corner is from it. */
  const state = () => ev(() => {
    const sheet = document.querySelector("#editor-scroll > .sheet:not(.ed-peek)"), b = document.querySelector(".ed-turn");
    const left = b.classList.contains("left"), y = b.getBoundingClientRect().top, r = sheet.getBoundingClientRect();
    const tops = [{ y: r.top, n: 0 }, ...[...sheet.querySelectorAll(".pb-line, .pb-tick")].map((m, i) => ({ y: left && m.classList.contains("pb-tick") ? m.getBoundingClientRect().bottom - 1 : m.getBoundingClientRect().top, n: i + 1, page: Number(m.dataset.page) }))];
    const best = tops.reduce((a, t) => (Math.abs(t.y - y) < Math.abs(a.y - y) ? t : a));
    const row = document.querySelector("#nav .row.active[data-id]");
    const sec = row?.dataset.id;
    return { sec, n: best.n, count: tops.length, off: Math.abs(best.y - y), shown: !b.hidden, end: b.classList.contains("end"), at: b.getBoundingClientRect().left + "," + y, cursor: getComputedStyle(b).cursor.slice(0, 40), title: b.title };
  });
  const sheetBox = () => ev(() => { const r = document.querySelector("#editor-scroll > .sheet:not(.ed-peek)").getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top }; });
  const order = await page.$$eval("#nav .row[data-id]", (l) => l.map((r) => r.dataset.id));
  const chapter = await page.$eval("#nav .row.kind-chapter[data-id]", (r) => r.dataset.id);
  const previewPage = () => page.$eval("#pg-input", (e) => e.value);

  /** Click up to `max` times without moving the mouse; every page must come once, in order, and land under the pointer. */
  const walk = async (dir, max, what, quick = false) => {
    let s = await state(), worst = 0, steps = 0, moved = 0, wrong = "", crossed = 0;
    const spot = s.at;
    while (steps < max && !s.end) {
      await page.mouse.down(); await page.mouse.up(); await sleep(quick ? 15 : 60);
      const n = await state(); steps++;
      worst = Math.max(worst, n.off); if (n.at !== spot || !n.shown) moved++;
      const right = n.sec === s.sec ? n.n === s.n + dir : order.indexOf(n.sec) === order.indexOf(s.sec) + dir && (dir > 0 ? s.n === s.count - 1 && n.n === 0 : s.n === 0 && n.n === n.count - 1);
      if (n.sec !== s.sec) crossed++;
      if (!right && !wrong) wrong = `${s.sec}/${s.n} of ${s.count} to ${n.sec}/${n.n} of ${n.count}`;
      s = n;
    }
    check(steps > 0 && !wrong, `${what}: ${steps} clicks, one page each, ${crossed} chapter changes ${wrong}`);
    check(worst <= 1.01 && !moved, `${what}: each new page has its corner under the pointer (at most ${worst.toFixed(2)} px off)`);
    return s;
  };

  for (const mode of ["chapter", "continuous"]) {
    if (mode === "continuous") { await page.click("#view-continuous"); await sleep(600); }
    await open(chapter);
    let b = await sheetBox();
    await page.mouse.move((b.l + b.r) / 2, b.t + 12); await sleep(150);
    check(!(await state()).shown, `${mode}: no bent corner in the middle of the page's top`);
    await page.mouse.move(b.r - 10, b.t + 12); await sleep(250);
    let s = await state();
    check(s.shown && s.title === "Next page" && /svg/.test(s.cursor), `${mode}: the top right corner bends and the pointer is a page-turning hand`);
    if (mode === "chapter") {
      await shot("1-right-corner");
      await page.mouse.move(b.l + 10, b.t + 12); await sleep(250);
      s = await state();
      check(s.shown && s.title === "Previous page", "chapter: the top left corner goes back");
      await shot("2-left-corner");
      const cast = () => ev(() => { const x = document.querySelector(".ed-turn-shadow"), b = document.querySelector(".ed-turn"); return { on: !x.hidden && x.style.top === b.style.top && x.style.left === b.style.left, gutter: x.classList.contains("at-gutter"), want: !!document.querySelector(`.page-sides .page-side.${b.classList.contains("left") ? "right" : "left"}`) && document.querySelector(".page-sides .page-side").classList.contains(b.classList.contains("left") ? "right" : "left") }; });
      const sh = await cast();
      check(sh.on && sh.gutter === sh.want, `the flap casts a shadow, which gives way to the gutter where there is one (${JSON.stringify(sh)})`);
      await page.mouse.move(b.r - 10, b.t + 12); await sleep(250);
    } else await shot("5-continuous");
    // To the end of the book, back to the start, and on again.
    await page.mouse.down(); await page.mouse.up(); await sleep(500);
    const mid = await state();
    // A screenshot can let go of the corner: point at it again.
    if (mode === "chapter") { await shot("3-after-one-click"); await page.mouse.move(b.r - 11, b.t + 12); await sleep(200); }
    if (mode === "chapter") {
      const seen = await ev(async () => { const b = document.querySelector(".ed-turn"), out = [b.style.cursor]; const o = new MutationObserver(() => { if (out.at(-1) !== b.style.cursor) out.push(b.style.cursor); }); o.observe(b, { attributes: true }); b.click(); await new Promise((r) => setTimeout(r, 400)); o.disconnect(); return { n: out.length, back: out[0] === out.at(-1), spots: [...new Set(out.map((c) => c.match(/"\) (\d+ \d+)/)[1]))].length }; });
      check(seen.n === 6 && seen.back && seen.spots === 1, `a click flicks the hand and brings it back, its point unmoved (${JSON.stringify(seen)})`);
      await open(chapter); await page.mouse.move((b.l + b.r) / 2, 500); await page.mouse.move(b.r - 10, b.t + 12); await sleep(200);
      await page.mouse.down(); await page.mouse.up(); await sleep(500);
    }
    check(mid.n === 1, `${mode}: one click goes to the chapter's second page`);
    const pp = await previewPage(), want = await ev(() => document.querySelector("#editor .pb-line, #editor .pb-tick").dataset.page);
    check(pp.split("-").includes(want), `${mode}: the preview shows the same page (${pp}, page ${want})`);
    s = await walk(1, 60, `${mode}, to the end of the book`);
    check(s.end && s.sec === order.at(-1), `${mode}: the corner lies flat on the last page`);
    if (mode === "chapter") await shot("4-last-page");
    b = await sheetBox();
    const y = Number(s.at.split(",")[1]) + 12;
    await page.mouse.move((b.l + b.r) / 2, y); await page.mouse.move(b.l + 8, y); await sleep(250);
    s = await walk(-1, 60, `${mode}, back to the first page`);
    check(s.end && s.sec === order[0], `${mode}: the left corner lies flat on the first page`);

    // From the middle of the window: a page that begins lower down.
    await open(chapter);
    const low = await ev(() => { const sc = document.getElementById("editor-scroll"), m = document.querySelector("#editor .pb-line, #editor .pb-tick"); sc.scrollTop += m.getBoundingClientRect().top - 520; const r = m.getBoundingClientRect(), p = document.querySelector("#editor-scroll > .sheet:not(.ed-peek)").getBoundingClientRect(); return { y: r.top, x: p.right, l: p.left, b: r.bottom }; });
    await sleep(300);
    await page.mouse.move(low.x - 9, low.y + 10); await sleep(250);
    check((await state()).shown, `${mode}: a page that begins inside the chapter has a corner too`);
    if (mode === "chapter") { await shot("6-page-inside-chapter"); await page.mouse.move(low.x - 10, low.y + 10); await sleep(200); }
    await walk(1, 25, `${mode}, from the middle of the window`, true);
    if (mode === "chapter") await shot("7-chapter-start-in-the-middle");
    const lx = low.l + 8, cy = low.y + 10;
    await page.mouse.move((low.l + low.x) / 2, cy); await page.mouse.move(lx, cy); await sleep(200);
    await walk(-1, 40, `${mode}, back from the middle of the window`, true);
    // The room made for that goes away again, unseen.
    await page.mouse.move((low.l + low.x) / 2, 500); await sleep(100);
    await open(chapter);
    check((await ev(() => document.getElementById("editor-scroll").style.getPropertyValue("--turn-room"))) === "0px", `${mode}: a section opened from the sidebar has no added room`);

    // A page scrolled past its top.
    await ev(() => { document.getElementById("editor-scroll").scrollTop += 260; }); await sleep(300);
    const v = await ev(() => { const r = document.getElementById("editor-scroll").getBoundingClientRect(); return r.top; });
    await page.mouse.move(low.x - 9, v + 60); await sleep(80);
    check(!(await state()).shown, `${mode}: nothing bends further down the page's side`);
    await page.mouse.move(low.x - 9, v + 8); await sleep(250);
    check((await state()).shown, `${mode}: a page scrolled past its top bends at the top of the window`);
    await page.mouse.down(); await page.mouse.up(); await sleep(150);
    s = await state();
    check(s.n === 1 && s.off <= 1.01, `${mode}: and turns to the next page`);
    await page.mouse.wheel({ deltaY: 120 }); await sleep(300);
    check((await state()).off > 1.5 || !(await state()).shown, `${mode}: the wheel scrolls the text under the corner`);
  }

  // Continuous: a closed section's corner.
  await open(chapter);
  const c = await ev(() => { const el = document.querySelector("#ed-after .cont-item .cont-sec"), sc = document.getElementById("editor-scroll"); sc.scrollTop += el.getBoundingClientRect().top - 420; const r = el.getBoundingClientRect(); return { x: r.right, y: r.top, id: el.closest(".cont-item").dataset.id }; });
  await sleep(300);
  await page.mouse.move(c.x - 9, c.y + 10); await sleep(250);
  check((await state()).shown, "continuous: a part that is not open has a corner too");
  await page.mouse.down(); await page.mouse.up(); await sleep(300);
  const z = await state();
  check((z.sec === c.id ? z.n === 1 : order.indexOf(z.sec) === order.indexOf(c.id) + 1) && z.off <= 1.01, `continuous: and its click goes one page on (${z.n + 1} of ${z.count})`);
  // Typing after a turn still works, and the caret was left alone.
  await page.click("#view-chapter"); await sleep(400); await open(chapter);
  await page.click("#editor p"); await sleep(200);
  const b2 = await sheetBox();
  await page.mouse.move(b2.r - 9, b2.t + 10); await sleep(200); await page.mouse.down(); await page.mouse.up(); await sleep(200);
  check(await ev(() => document.activeElement?.closest("#editor") !== null), "the caret stays in the text while pages turn");
  await settle();
  check((await state()).off <= 1.01, "the page stays under the pointer after the preview settles");
} finally {
  await browser.close().catch(() => {});
  proc.kill();
}
console.log(failed ? `${failed} FAILED` : "all ok");
process.exit(failed ? 1 : 0);
