/**
 * Samples for the Styles tab, drawn by the same rendering and the same style sheet as the printed
 * book. Each stands in a document of its own (a shadow root), so the app's styles and the book's
 * never meet.
 */
import { blockStyles } from "../../src/themes/block-styles.js";
import { baseCss } from "../../src/themes/base.js";
import { themeFromTemplate } from "../../src/themes/template-theme.js";
import type { Component, TemplateSpec } from "../../src/themes/templates.js";
import type { Theme } from "../../src/themes/theme.js";
import type { Book } from "../../src/model/types.js";
import { renderBlocks, type RenderContext } from "../../src/render/html.js";
import { renderSectionContent, sectionClasses } from "../../src/render/sections.js";
import { S, esc, h } from "./state.js";
import type { Sample } from "./style-types.js";
import { ownComponents } from "./project-styles.js";

const PICTURE = `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 150" width="600" height="300"><rect width="300" height="150" fill="#cfd8da"/><path d="M0 92h300v58H0Z" fill="#8fa3a8"/><path d="M0 104c60-10 110-34 170-30s90 22 130 18v58H0Z" fill="#6f7f80"/><path d="M212 74V38h9v36Z" fill="#4f5b5e"/><path d="M209 38h15l-7.5-9Z" fill="#394245"/></svg>`)}`;

const base = new CSSStyleSheet();
let ready = false;
const EXTRA = `
body { display: block; box-sizing: border-box; color: #1d1d1d; background: #fff; overflow: hidden; }
body.page { height: 100%; padding: 0.55in 0.6in 0; }
body.piece { padding: 12px 14px; }
body.piece > .lb-body > :first-child { margin-top: 0; } body.piece > .lb-body > :last-child { margin-bottom: 0; }
/* No page to be pushed down on: an opening starts near the top of its sample. */
body.page.near .lb-chapter-head { padding-top: 4%; }
.spread { display: grid; grid-template-columns: 1fr 1fr; gap: 3px; background: #ddd6c8; height: 100%; }
.spread.one { grid-template-columns: 1fr; } .spread.one .leaf { padding: 0.95in 0.6in 0; } .spread.one .leaf :is(.head, .no) { left: 0.6in; right: 0.6in; top: 0.5in; } .spread.one .leaf .no.below { top: auto; bottom: 0.35in; } .spread.one .leaf .text { height: calc(100% - 0.8in); }
.leaf { position: relative; background: #fff; padding: 0.62in 0.3in 0; }
.leaf p { font-size: 0.94em; }
/* As in the book: 8.5 pt, before what the style says of it. */
.leaf .head, .leaf .no { position: absolute; top: 0.24in; left: 0.3in; right: 0.3in; text-align: center; font-size: 8.5pt; }
.leaf .no { font-variant-numeric: lining-nums; }
.leaf .no.below { top: auto; bottom: 0.16in; }
.leaf:first-child .no:not(.below) { text-align: left; } .leaf:last-child .no:not(.below) { text-align: right; }
.leaf .text { height: calc(100% - 0.5in); overflow: hidden; }`;

function spread(theme: Theme, one = false): string {
  const words = { author: S.book?.meta.author || "The Author", title: S.book?.meta.title || "The Book", chapter: "Low Water", none: "" }, r = theme.runningHeads;
  const text = "The road ran out of the town and down to the flats, where the tide came in faster than a man could walk. Nobody walked it after dark, and nobody said why. ".repeat(one ? 12 : 5);
  const leaf = (what: keyof typeof words, no: number) => `<div class="leaf"><div class="head"><div class="lb-runhead">${esc(words[what])}</div></div><div class="no${r.folio === "bottom-center" ? " below" : ""}"><div class="lb-folio">${no}</div></div><div class="text"><p class="lb-first">${text}</p></div></div>`;
  return `<div class="spread${one ? " one" : ""}">${one ? "" : leaf(r.verso, 26)}${leaf(r.recto, 27)}</div>`;
}

/** The sample's class says how much is seen of it: "page", "near" (no space above an opening) or "piece". */
export function sampleView(spec: TemplateSpec, what: Sample, zoom: number, near = false, text: { size?: number; line?: number } = {}, components: Component[] = ownComponents()): HTMLElement {
  if (!ready) { base.replaceSync(`${baseCss("print")}`); ready = true; }
  const theme = themeFromTemplate(spec, components);
  const host = h("div", { class: "sd-sample", "aria-hidden": "true" });
  const root = host.attachShadow({ mode: "open" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(`${theme.css("print")}\n${EXTRA}`);
  root.adoptedStyleSheets = [base, sheet];
  const book = { meta: { title: "", author: "", language: "en-GB", identifier: "" }, sections: "page" in what ? [what.page] : [], footnotes: {}, assets: { sample: { id: "sample", fileName: "sample.svg", mediaType: "image/svg+xml", data: new Uint8Array() } } } as Book;
  const ctx: RenderContext = { book, theme, target: "print", notes: [] };
  const html = "page" in what ? `<section class="${sectionClasses(what.page)}">${renderSectionContent(what.page, ctx)}</section>` : "blocks" in what ? `<div class="lb-body">${renderBlocks(what.blocks, ctx)}</div>` : spread(theme, what.one);
  const body = document.createElement("body");
  body.className = "page" in what ? `page${near ? " near" : ""}` : "blocks" in what ? "piece" : "";
  if ("spread" in what) body.style.height = "100%";
  body.style.fontSize = `${text.size ?? theme.bodySize(5.5)}pt`;
  if (text.line) body.style.lineHeight = String(text.line);
  body.style.zoom = String(zoom);
  body.innerHTML = html.replaceAll("images/sample.svg", PICTURE);
  // The title of a sample callout, only where the style has titles.
  if (blockStyles(spec.blocks).callout.title === "none") body.querySelectorAll(".lb-callout > .lb-callout-title").forEach((e) => e.remove());
  root.append(body);
  return host;
}
