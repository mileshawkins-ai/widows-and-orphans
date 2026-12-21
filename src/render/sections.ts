/**
 * Section-level rendering: chapter openers, part pages and generated front matter
 * (title page, copyright page, table of contents).
 */
import { defaultStart, type Book, type Section, type StartPage } from "../model/types.js";
import { renumber, sectionDepths } from "../model/outline.js";
import { esc, renderBlocks, renderInlines, renderNoteAsides, sectionTocTitle, type RenderContext } from "./html.js";

/**
 * Make a book ready to render. The first time (book.prepared unset) this adds the
 * title page, copyright page and contents the manuscript didn't supply, in the
 * conventional order. After that the user's order and section types are kept as
 * they are. Every time, chapters, parts and volumes are numbered in sequence.
 */
export function prepareBook(book: Book): Book {
  let sections = book.sections;
  if (!book.prepared) {
    const has = (k: Section["kind"]) => sections.some((s) => s.kind === k);
    const front = sections.filter((s) => s.matter === "front");
    const rest = sections.filter((s) => s.matter !== "front");
    const gen = (kind: Section["kind"], title: string, inToc = false): Section => ({ id: `gen-${kind}`, kind, matter: "front", title, inToc, blocks: [] });
    const ordered: Section[] = [];
    for (const k of ["half-title"] as const) ordered.push(...front.filter((s) => s.kind === k));
    ordered.push(...front.filter((s) => s.kind === "testimonials"));
    ordered.push(has("title-page") ? front.find((s) => s.kind === "title-page")! : gen("title-page", "Title Page"));
    ordered.push(has("copyright") ? front.find((s) => s.kind === "copyright")! : gen("copyright", "Copyright"));
    for (const k of ["dedication", "epigraph"] as const) ordered.push(...front.filter((s) => s.kind === k));
    ordered.push(gen("toc", "Contents"));
    const placed = new Set(ordered);
    ordered.push(...front.filter((s) => !placed.has(s) && s.kind !== "toc"));
    sections = [...ordered, ...rest];
  }
  // Sequential numbering (unless the author turned it off in the app).
  // Unlabelled prologue/epilogue/interlude chapters stay unnumbered.
  if (book.settings?.autoNumber !== false) sections = renumber(sections);
  return { ...book, sections, prepared: true };
}

/** Where a section starts in print, after applying defaults (a double-page spread always starts on the left). */
export function effectiveStart(s: Section): StartPage {
  if (s.kind === "full-page-image" && s.image?.spread) return "left";
  return s.start ?? defaultStart(s.kind);
}

export function sectionClasses(s: Section, start: StartPage = effectiveStart(s)): string {
  const edge = s.kind === "full-page-image" && (s.image?.bleed || s.image?.spread) ? " lb-edge" : "";
  return `lb-section lb-${s.kind} lb-${s.matter} lb-start-${start}${edge}`;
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
      const id = book.meta.identifier ?? "";
      const isbn = /^(97[89])?\d{9}[\dX]$/i.test(id.replace(/[-\s]|^urn:isbn:/gi, "")) ? id.replace(/^urn:isbn:/i, "") : "";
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
    case "half-title":
      return `<h1 class="lb-half-title">${esc(book.meta.title)}</h1>`;
    case "full-page-image": {
      const img = s.image && book.assets[s.image.assetId];
      if (!img || !s.image) return `<p class="lb-centered">[Full-page image: no picture chosen]</p>`;
      const tag = `<img src="images/${esc(img.fileName)}" alt="${esc(s.image.alt)}"/>`;
      if (ctx.target === "epub") return `<figure class="lb-fullpage">${tag}</figure>`;
      if (s.image.spread) return `<div class="lb-spread-half lb-spread-left">${tag}</div><div class="lb-spread-half lb-spread-right">${tag}</div>`;
      return `<div class="lb-fullpage${s.image.bleed ? " lb-bleed" : ""}">${tag}</div>`;
    }
    case "testimonials":
      return `<h1 class="lb-section-title">${esc(s.title || `Praise for ${book.meta.title}`)}</h1>
<div class="lb-testimonials-text">${renderBlocks(s.blocks, ctx).replace(/ class="lb-first lb-opening"/g, ' class="lb-first"').replace(/ class="lb-opening"/g, "")}</div>`;
    case "volume":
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
