/**
 * Section-level rendering: chapter openers, part pages and generated front matter
 * (title page, copyright page, table of contents).
 */
import type { Book, Section } from "../model/types.js";
import { applyOutline, sectionDepths } from "../model/outline.js";
import { esc, renderBlocks, renderInlines, renderNoteAsides, sectionTocTitle, type RenderContext } from "./html.js";

/** Insert generated front matter the manuscript didn't supply, in conventional order. */
export function prepareBook(input: Book): Book {
  const book = applyOutline(input);
  // A book arranged in the app keeps the author's outline exactly as it is.
  if (book.prepared) return book;
  const has = (k: Section["kind"]) => book.sections.some((s) => s.kind === k);
  const front = book.sections.filter((s) => s.matter === "front");
  const rest = book.sections.filter((s) => s.matter !== "front");
  const gen = (kind: Section["kind"], title: string, inToc = false): Section => ({ id: `gen-${kind}`, kind, matter: "front", title, inToc, blocks: [] });

  const ordered: Section[] = [];
  ordered.push(has("title-page") ? front.find((s) => s.kind === "title-page")! : gen("title-page", "Title Page"));
  ordered.push(has("copyright") ? front.find((s) => s.kind === "copyright")! : gen("copyright", "Copyright"));
  for (const k of ["dedication", "epigraph"] as const) ordered.push(...front.filter((s) => s.kind === k));
  ordered.push(gen("toc", "Contents"));
  ordered.push(...front.filter((s) => !["title-page", "copyright", "dedication", "epigraph", "toc"].includes(s.kind)));
  return { ...book, sections: [...ordered, ...rest] };
}

export function sectionClasses(s: Section): string {
  return `lb-section lb-${s.kind} lb-${s.matter}`;
}

/** Inner HTML for one section (without the outer <section> element). */
export function renderSectionContent(s: Section, ctx: RenderContext): string {
  ctx.notes = [];
  ctx.trace = ctx.traceBlocks ? s.id : undefined;
  const { book, theme } = ctx;
  switch (s.kind) {
    case "title-page":
      return [
        `<h1 class="lb-book-title">${esc(book.meta.title)}</h1>`,
        book.meta.subtitle ? `<p class="lb-book-subtitle">${esc(book.meta.subtitle)}</p>` : "",
        `<p class="lb-book-author">${esc(book.meta.author)}</p>`,
        book.meta.publisherLogo && book.assets[book.meta.publisherLogo]
          ? `<p class="lb-book-logo"><img src="images/${esc(book.assets[book.meta.publisherLogo].fileName)}" alt="${esc(book.meta.publisher ?? "Publisher")}"/></p>`
          : "",
        book.meta.publisher ? `<p class="lb-book-publisher">${esc(book.meta.publisher)}</p>` : "",
      ].join("\n");
    case "copyright": {
      if (s.blocks.length) return `<div class="lb-copyright-text">${renderBlocks(s.blocks, ctx)}</div>`;
      const year = (book.meta.date ?? new Date().toISOString()).slice(0, 4);
      const isbn = /^(97[89])?\d{9}[\dX]$/i.test(book.meta.identifier.replace(/[-\s]|^urn:isbn:/gi, "")) ? book.meta.identifier.replace(/^urn:isbn:/i, "") : "";
      return `<div class="lb-copyright-text">
<p>${esc(book.meta.rights ?? `Copyright \u00A9 ${year} ${book.meta.author}`)}</p>
<p>All rights reserved. No part of this book may be reproduced in any form without written permission from the author, except for brief quotations in a review.</p>
<p>This is a work of fiction. Names, characters, places and incidents are products of the author\u2019s imagination.</p>
${isbn ? `<p>ISBN ${esc(isbn)}</p>` : ""}
</div>`;
    }
    case "toc": {
      const depths = sectionDepths(book.sections);
      const items = book.sections.map((x, i) => ({ x, d: depths[i] })).filter(({ x }) => x.inToc && x.kind !== "title-page" && x.kind !== "toc");
      // Nested lists follow the outline: chapters inside parts, parts inside volumes.
      let html = "";
      let level = -1;
      for (const { x, d } of items) {
        const target = Math.min(d, level + 1);
        if (target > level) { html += "<ol" + (level < 0 ? ' class="lb-toc"' : "") + ">"; level = target; }
        else { html += "</li>"; while (level > target) { html += "</ol></li>"; level--; } }
        const label = theme.formatLabel(x);
        // Chapters list their title (or their label when untitled); parts show both.
        const text = x.kind === "part" || x.kind === "volume"
          ? `<span class="lb-toc-label">${esc(label)}</span>${x.title ? `<span class="lb-toc-sep">: </span><span class="lb-toc-title">${esc(x.title)}</span>` : ""}`
          : `<span class="lb-toc-title">${esc(x.title || label)}</span>`;
        const href = ctx.target === "epub" ? `${x.id}.xhtml` : `#${x.id}`;
        html += `\n<li class="lb-toc-${x.kind}"><a href="${href}">${text}</a>`;
      }
      if (level >= 0) { html += "</li>"; while (level > 0) { html += "</ol></li>"; level--; } html += "</ol>"; }
      return `<h1 class="lb-section-title">${esc(s.title ?? "Contents")}</h1>\n${html}`;
    }
    case "part":
      return `<header class="lb-part-head">
<p class="lb-label">${esc(theme.formatLabel(s))}</p>
${s.title ? `<h1 class="lb-title">${esc(s.title)}</h1>` : ""}
</header>
${renderBlocks(s.blocks, ctx)}`;
    case "dedication":
    case "epigraph":
      return `<div class="lb-${s.kind}-text">${renderBlocks(s.blocks, ctx).replace(/ class="lb-first lb-opening"/g, "")}</div>`;
    case "chapter": {
      const label = theme.formatLabel(s);
      const head = `<header class="lb-chapter-head">
${label ? `<p class="lb-label">${esc(label)}</p>` : ""}
${s.title ? `<h1 class="lb-title">${esc(s.title)}</h1>` : `<h1 class="lb-title lb-title-empty">${esc(label)}</h1>`}
${s.subtitle ? `<p class="lb-subtitle">${esc(s.subtitle)}</p>` : ""}
</header>`;
      return `${head}\n<div class="lb-body">\n${renderBlocks(s.blocks, ctx)}\n</div>\n${renderNoteAsides(ctx)}`;
    }
    default:
      return `<header class="lb-chapter-head">${s.title ? `<h1 class="lb-title">${esc(s.title)}</h1>` : ""}</header>
<div class="lb-body">\n${renderBlocks(s.blocks, ctx)}\n</div>\n${renderNoteAsides(ctx)}`;
  }
}

/** Plain text used for the running head on a chapter's pages. */
export function runningTitle(s: Section, ctx: RenderContext): string {
  return s.title || sectionTocTitle(s, ctx.theme);
}

export { renderInlines };
