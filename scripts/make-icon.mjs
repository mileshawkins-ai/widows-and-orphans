// Draws the app icon (build/icon.png): a red italic ampersand on an off-white rounded square.
// Run: npx tsx scripts/make-icon.mjs
import puppeteer from "puppeteer-core";
import { findBrowser } from "../src/export/pdf.ts";
import { readFileSync } from "node:fs";
import path from "node:path";
const font = readFileSync(path.resolve("node_modules/@fontsource/eb-garamond/files/eb-garamond-latin-500-italic.woff2")).toString("base64");
const html = `<!doctype html><html><head><style>
@font-face { font-family: G; src: url(data:font/woff2;base64,${font}) format("woff2"); font-style: italic; font-weight: 500; }
html, body { margin: 0; background: transparent; }
.sq { position: absolute; left: 40px; top: 40px; width: 944px; height: 944px; border-radius: 200px; background: #f4f1ea;
  box-shadow: inset 0 0 0 6px rgba(60, 40, 30, 0.10); display: flex; align-items: center; justify-content: center; }
.amp { font: italic 500 700px/1 G; color: #b5332a; transform: translate(-58px, 0px); }
</style></head><body><div class="sq"><span class="amp">&amp;</span></div></body></html>`;
const browser = await puppeteer.launch({ executablePath: findBrowser(), args: ["--no-sandbox"] });
const page = await browser.newPage();
await page.setViewport({ width: 1024, height: 1024 });
await page.setContent(html);
await page.evaluate(() => document.fonts.ready);
await page.screenshot({ path: "build/icon.png", omitBackground: true });
await browser.close();
console.log("wrote build/icon.png");
