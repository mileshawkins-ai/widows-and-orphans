/**
 * Print PDF exporter for the command line: lays out the paged HTML in headless
 * Chrome/Chromium/Edge via puppeteer. The desktop app uses Electron's Chromium instead.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import puppeteer from "puppeteer-core";
import type { Book } from "../model/types.js";
import type { Theme } from "../themes/theme.js";
import { buildPrintHtml, setPdfMetadata, TRIM_SIZES, type TrimSize } from "./print-html.js";
import { editionOf } from "../model/editions.js";
import { prepareBook } from "../render/sections.js";

export { TRIM_SIZES, type TrimSize };

export interface PdfOptions {
  theme: Theme;
  trim: TrimSize;
  /** Path to Chrome/Chromium/Edge. Defaults to a search of common install locations. */
  browserPath?: string;
  /** Keep the intermediate HTML (for debugging) in this directory. */
  keepHtmlDir?: string;
}

export interface PdfResult {
  pdf: Uint8Array;
  pageCount: number;
}

export async function exportPdf(input: Book, opts: PdfOptions): Promise<PdfResult> {
  const { theme, trim } = opts;
  const dir = opts.keepHtmlDir ?? fs.mkdtempSync(path.join(os.tmpdir(), "widows-and-orphans-pdf-"));
  const htmlPath = await buildPrintHtml(input, { theme, trim, dir });
  const book = prepareBook(editionOf(input, "print"));

  const browser = await puppeteer.launch({
    executablePath: opts.browserPath ?? findBrowser(),
    headless: true,
    args: ["--allow-file-access-from-files", "--no-sandbox", "--font-render-hinting=none"],
  });
  try {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(pathToFileURL(htmlPath).href, { waitUntil: "load" });
    await page.waitForFunction("window.__lbDone === true", { timeout: 180_000 }).catch(() => {
      throw new Error(`Page layout did not finish. ${errors.join("; ")}`);
    });
    const pageCount = await page.evaluate("document.querySelectorAll('.pagedjs_page').length") as number;
    const raw = await page.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true });
    const pdf = await setPdfMetadata(raw, book);
    return { pdf, pageCount };
  } finally {
    await browser.close();
    if (!opts.keepHtmlDir) fs.rmSync(dir, { recursive: true, force: true });
  }
}

export function findBrowser(): string {
  const env = process.env.WIDOWS_ORPHANS_BROWSER;
  const candidates = [
    env,
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser", "/usr/bin/microsoft-edge",
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ].filter(Boolean) as string[];
  const found = candidates.find((p) => fs.existsSync(p));
  if (!found) throw new Error("No Chrome, Chromium or Edge found. Set WIDOWS_ORPHANS_BROWSER to its path.");
  return found;
}

