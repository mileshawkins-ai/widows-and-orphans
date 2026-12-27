// Times the print preview: building the HTML, then Paged.js layout in Chromium. Usage: tsx scripts/profile-preview.ts <docx> [copies]
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { importDocx } from "../src/import/docx.js";
import { buildPrintHtml } from "../src/export/print-html.js";
import { TRIM_SIZES } from "../src/export/trims.js";
import { prepareBook } from "../src/render/sections.js";
import { fixDepths } from "../src/model/outline.js";
import { themeForSettings } from "../src/themes/index.js";
const { chromium } = createRequire(import.meta.url)("playwright");

const file = process.argv[2];
const copies = Number(process.argv[3] ?? 1);
const r = await importDocx(fs.readFileSync(file));
let book: any = { ...prepareBook(r.book), prepared: true };
book.settings = { style: "harbour", trim: "5.5x8.5", chapterStart: "right", autoNumber: true };
if (copies > 1) {
  const body = book.sections.filter((s: any) => s.matter === "body");
  const extra = [];
  for (let c = 1; c < copies; c++) extra.push(...body.map((s: any) => ({ ...s, id: s.id + "-c" + c })));
  const at = book.sections.findIndex((s: any) => s.matter === "back");
  book.sections.splice(at, 0, ...extra);
}
book.sections = fixDepths(book.sections);
const theme = themeForSettings(book.settings, { templates: [], components: [], textStyles: [] } as any);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wao-prof-"));
let t = performance.now();
const html = await buildPrintHtml(book, { theme, trim: TRIM_SIZES["5.5x8.5"], dir, preview: true });
const tBuild = performance.now() - t;
const b = await chromium.launch();
const p = await b.newPage({ viewport: { width: 700, height: 900 } });
const host = path.join(dir, "host.html");
fs.writeFileSync(host, `<iframe id=f style="width:680px;height:880px"></iframe><script>window.T={};addEventListener("message",e=>{const d=e.data||{};if(!T[d.type])T[d.type]=performance.now()-T.start;if(d.type==="wao-layout-done"){setTimeout(()=>{const w=document.getElementById("f").contentWindow;void w.document.body.getBoundingClientRect();void w.document.documentElement.scrollHeight;T.painted=performance.now()-T.start;},0);}});</script>`);
await p.goto(pathToFileURL(host).href);
const cdp = await p.context().newCDPSession(p);
await cdp.send("Profiler.enable"); await cdp.send("Profiler.start");
await p.evaluate((u: string) => { (window as any).T.start = performance.now(); (document.getElementById("f") as HTMLIFrameElement).src = u; }, pathToFileURL(html).href);
await p.waitForFunction(() => (window as any).T["wao-layout-done"], null, { timeout: 60000 }).catch(async () => console.log("TIMEOUT", JSON.stringify(await p.evaluate(() => (window as any).T))));
await new Promise((res) => setTimeout(res, 1500));
const T = await p.evaluate(() => (window as any).T);
const { profile } = await cdp.send("Profiler.stop");
// Self time by function.
const self = new Map<string, number>();
const dt = profile.timeDeltas; const byId = new Map(profile.nodes.map((n: any) => [n.id, n]));
profile.samples.forEach((id: number, i: number) => { const n: any = byId.get(id); const k = `${n.callFrame.functionName || "(anon)"} ${path.basename(n.callFrame.url)}:${n.callFrame.lineNumber}`; self.set(k, (self.get(k) ?? 0) + (dt[i] ?? 0) / 1000); });
const pages = await p.frames()[1].evaluate(() => document.querySelectorAll(".pagedjs_page").length);
console.log(JSON.stringify({ copies, pages, buildMs: Math.round(tBuild), events: Object.fromEntries(Object.entries(T).map(([k, v]: any) => [k, Math.round(v)])) }));
console.log([...self].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, v]) => `${Math.round(v)}ms  ${k}`).join("\n"));
await b.close();
