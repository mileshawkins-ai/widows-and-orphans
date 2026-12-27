/**
 * Book model -> semantic HTML, shared by the print and EPUB exporters.
 * Styles (themes) only add CSS and a few layout choices; the markup is the same,
 * so what you see in print and in the ebook always comes from one rendering.
 */
import type { Block, BlockFormat, Book, Inline, List, Paragraph, Section, Table, TextBlock } from "../model/types.js";
import { blockStyles, ownKind, ownLook } from "../themes/block-styles.js";
import { roman as toRoman } from "../themes/templates.js";
import { blackOut, plainText } from "../model/types.js";
import { headingAnchor } from "../model/toc.js";
import { fieldValue } from "../model/copyright.js";
import { fieldInlines } from "../model/title-blocks.js";
import type { Theme } from "../themes/theme.js";
import { BUILT_IN_COMPONENTS, type SceneBreakComponent } from "../themes/templates.js";

export type Target = "print" | "epub";

export interface RenderContext {
  book: Book;
  theme: Theme;
  target: Target;
  /** Optional text transform for print (e.g. soft hyphenation). */
  hyphenate?: (text: string) => string;
  /** Footnote numbering restarts per section; collected for EPUB endnote asides. */
  notes: { id: string; n: number }[];
  /** Previews: tag each top-level block with data-wb="sectionId:index" so the app can find it. */
  traceBlocks?: boolean;
  /** Set while rendering a section's own blocks (internal). */
  trace?: string;
  /** The section being rendered: its subheadings get ids the contents page can point to. */
  sectionId?: string;
  /** Footnotes marked a, b, c instead of 1, 2, 3 (the section also has endnotes). */
  letterNotes?: boolean;
  /** Endnote numbers by note id, and the file their text is in (EPUB). */
  endnotes?: Map<string, { n: number; file: string; from: string }>;
}

export function esc(s: string | undefined | null): string {
  return String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

// ------------------------------------------------------------------ inlines

export function renderInlines(inlines: Inline[], ctx: RenderContext): string {
  let html = "";
  for (const i of inlines) {
    if (i.type === "line-break") html += "<br/>";
    else if (i.type === "index-term") html += `<span class="lb-ix" data-term="${esc(i.term)}"></span>`;
    else if (i.type === "footnote-ref") html += renderNoteRef(i.id, ctx);
    else if (i.type === "field") html += esc(fieldValue(ctx.book, i.name));
    else {
      const secret = i.marks?.includes("redact");
      let t = esc(secret ? blackOut(i.text) : i.text);
      if (ctx.hyphenate && !i.href && !secret) t = ctx.hyphenate(t);
      // Few typefaces have the non-breaking hyphen: an ordinary one, in a word kept on one line.
      if (t.includes("\u2011")) t = t.replace(/[^\s<>]*\u2011[^\s<>]*/g, (w) => `<span class="lb-nb">${w.replaceAll("\u2011", "-").replaceAll("\u00AD", "")}</span>`);
      // In print an emoji is always black, so the mark that asks for the coloured one goes.
      if (ctx.target === "print") t = t.replaceAll("\uFE0F", "");
      for (const m of i.marks ?? []) {
        if (m === "italic") t = `<em>${t}</em>`;
        else if (m === "bold") t = `<strong>${t}</strong>`;
        else if (m === "small-caps") t = `<span class="lb-sc">${t}</span>`;
        else if (m === "underline") t = `<span class="lb-u">${t}</span>`;
        else if (m === "superscript") t = `<sup>${t}</sup>`;
        else if (m === "subscript") t = `<sub>${t}</sub>`;
        else if (m === "strike") t = `<s>${t}</s>`;
        else if (m === "sans") t = `<span class="lb-sans">${t}</span>`;
        else if (m === "redact") t = `<span class="lb-redact">${t}</span>`;
        else if (m === "mono") t = `<span class="lb-mono">${t}</span>`;
      }
      if (i.href) t = `<a href="${esc(i.href)}">${t}</a>`;
      html += t;
    }
  }
  return html;
}

function renderNoteRef(id: string, ctx: RenderContext): string {
  const note = ctx.book.footnotes[id];
  if (!note) return "";
  if (note.end) {
    const e = ctx.endnotes?.get(id);
    if (!e) return "";
    const href = ctx.target === "epub" && e.file !== e.from ? `${e.file}.xhtml#${id}` : `#${id}`;
    return `<a class="lb-noteref lb-endref"${ctx.target === "epub" ? ` epub:type="noteref" role="doc-noteref"` : ""} id="ref-${esc(id)}" href="${esc(href)}">${e.n}</a>`;
  }
  const n = ctx.notes.length + 1;
  ctx.notes.push({ id, n });
  if (ctx.target === "print") {
    // Paged.js moves elements with `float: footnote` to the bottom of the page and numbers them.
    const inner = note.blocks.map((b) => (b.type === "paragraph" ? renderInlines(b.content, ctx) : renderBlock(b, ctx))).join(" ");
    return `<span class="lb-footnote${ctx.letterNotes ? " lb-fn-letters" : ""}">${inner}</span>`;
  }
  return `<a class="lb-noteref" epub:type="noteref" role="doc-noteref" id="ref-${esc(id)}" href="#${esc(id)}">${ctx.letterNotes ? noteLetter(n) : n}</a>`;
}

/** 1, 2, 3... as a, b, c... z, aa, ab... */
export function noteLetter(n: number): string {
  return (n > 26 ? noteLetter(Math.floor((n - 1) / 26)) : "") + String.fromCharCode(97 + ((n - 1) % 26));
}

/** EPUB: footnote bodies as <aside> at the end of the section (pop-up notes in most readers). */
export function renderNoteAsides(ctx: RenderContext): string {
  if (ctx.target !== "epub" || ctx.notes.length === 0) return "";
  const items = ctx.notes.map(({ id, n }) => {
    const note = ctx.book.footnotes[id];
    const body = note.blocks.map((b, idx) => {
      if (b.type === "paragraph" && idx === 0) return `<p><a href="#ref-${esc(id)}">${ctx.letterNotes ? noteLetter(n) : n}.</a> ${renderInlines(b.content, ctx)}</p>`;
      return renderBlock(b, ctx);
    }).join("\n");
    return `<aside class="lb-note" epub:type="footnote" role="doc-footnote" id="${esc(id)}">\n${body}\n</aside>`;
  });
  return `<section class="lb-notes" epub:type="footnotes">\n${items.join("\n")}\n</section>`;
}

/** One endnote's text, numbered, linking back to its place in the text (EPUB). */
export function renderEndnote(id: string, ctx: RenderContext): string {
  const e = ctx.endnotes?.get(id);
  const note = ctx.book.footnotes[id];
  if (!e || !note) return "";
  const back = ctx.target === "epub" ? (e.file !== e.from ? `${e.from}.xhtml#ref-${id}` : `#ref-${id}`) : "";
  const num = back ? `<a class="lb-en-n" href="${esc(back)}">${e.n}.</a>` : `<span class="lb-en-n">${e.n}.</span>`;
  const paras = note.blocks.length ? note.blocks : [{ type: "paragraph", content: [] } as Block];
  return paras.map((b, i) => {
    const inner = b.type === "paragraph" ? renderInlines(b.content, ctx) : "";
    if (i === 0) return `<div class="lb-en" id="${esc(id)}"${ctx.target === "epub" ? ` epub:type="endnote"` : ""}>${num} ${inner}</div>`;
    return b.type === "paragraph" ? `<div class="lb-en">${inner}</div>` : renderBlock(b, ctx);
  }).join("\n");
}

// ------------------------------------------------------------------ blocks

/** Classes for a block's combinable formatting (alignment, indents, custom text style). */
export function formatClasses(b: BlockFormat): string[] {
  return [
    b.align ? `lb-align-${b.align}` : "",
    b.indent ? `lb-indent-${b.indent}` : "",
    b.indentRight ? `lb-indent-r-${b.indentRight}` : "",
    b.textStyle ? `lb-ts-${cssId(b.textStyle)}` : "",
  ].filter(Boolean);
}

/** A text-style id made safe for a class name. */
export function cssId(id: string | undefined): string {
  return String(id ?? "").replace(/[^A-Za-z0-9_-]/g, "_");
}

export function renderBlocks(blocks: Block[], ctx: RenderContext): string {
  const trace = ctx.trace;
  const sid = ctx.sectionId;
  ctx.trace = undefined; // nested blocks (quotes, lists) are not traced
  ctx.sectionId = undefined;
  const out: string[] = [];
  const push = (html: string, i: number) => html && out.push(trace ? html.replace(/^<(\w+)/, `<$1 data-wb="${trace}:${i}"`) : html);
  let inum = 0; // internal numbers count up within the section
  let scenes = 0; // so do the scene headers that show a number
  let first = true; // first paragraph after a heading or scene break: no indent
  let broke = false; // straight after a scene break or an internal number
  let opening = true; // first paragraph of the section: drop cap / small-caps lead-in
  const blank = (b?: Block) => b?.type === "paragraph" && !b.content.length;
  const written = blocks.map((b, i) => (blank(b) ? -1 : i)).filter((i) => i >= 0);
  blocks.forEach((b, i) => {
    // An empty line between two blocks is one blank line in the book, however many there are; before and after everything it is nothing.
    if (blank(b)) {
      if (!blank(blocks[i - 1]) && i > written[0] && i < written[written.length - 1]) push(`<p class="lb-blank"><br/></p>`, i);
      return;
    }
    if (b.type === "paragraph" && !b.role) {
      const cls = [first ? "lb-first" : "", broke ? "lb-after-break" : "", opening ? "lb-opening" : "", ...formatClasses(b)].filter(Boolean).join(" ");
      push(`<p${cls ? ` class="${cls}"` : ""}>${renderInlines(b.content, ctx)}</p>`, i);
      first = broke = false;
      opening = false;
      return;
    }
    if (b.type === "text-block") {
      if (b.hidden || !b.blocks.length) return;
      if (b.look === "scene") {
        const { figures } = blockStyles({ ...ctx.theme.blocks, ...ownLook(b)?.own }).scene;
        const html = renderSceneHeader(b, ctx, figures === "none" ? "" : FIGURES[figures](++scenes));
        if (!html) return;
        push(html, i);
        first = broke = true;
        return;
      }
      broke = false;
      push(renderTextBlock(b, ctx, first, opening), i);
      const lead = b.blocks[0];
      if (lead.type === "paragraph") { first = false; opening = false; }
      const last = b.blocks[b.blocks.length - 1];
      if (last.type === "heading") first = true;
      return;
    }
    if (b.type === "internal-number") {
      const figures = blockStyles({ ...ctx.theme.blocks, ...ownLook(b)?.own }).number.figures;
      push(`<div class="lb-inum${ownClass(b)}" role="heading" aria-level="3"><span>${FIGURES[figures](++inum)}</span></div>`, i);
      first = broke = true;
      return;
    }
    if (b.type !== "spacer" && b.type !== "page-break") broke = b.type === "scene-break";
    const html = renderBlock(b, ctx);
    push(b.type === "heading" && sid ? html.replace(/^<(\w+)/, `<$1 id="${esc(headingAnchor(sid, i))}"`) : html, i);
    // Text runs straight on past an image that takes a later page.
    if (b.type === "figure" && b.page && b.page !== "here" && ctx.target === "print") return;
    if (b.type === "scene-break" || b.type === "heading" || b.type === "blockquote" || b.type === "verse" || b.type === "figure" || b.type === "table" || b.type === "list") first = true;
    if (b.type === "paragraph" || b.type === "blockquote") opening = false;
  });
  ctx.trace = trace;
  ctx.sectionId = sid;
  return out.join("\n");
}

/** The extra class of a block with a look of its own. */
const ownClass = (b: Block) => { const mine = ownLook(b); return mine ? ` lb-own-${mine.key}` : ""; };

/** A list's or table's class: the book's look, or its own when it is unlinked. */
const listClass = (b: List | Table) => { const mine = ownLook(b); return mine ? `lb-own-${mine.key}` : `lb-${b.type}`; };

/**
 * A book detail on a title page: one element, set by the book's style. It only gets a wrapper
 * when the block has formatting of its own.
 */
function renderFieldBlock(b: TextBlock, ctx: RenderContext): string {
  const line = fieldInlines(b);
  if (!plainText(line)) return "";
  const mine = ownLook(b), mark = `lb-bf-${b.field}`;
  const tag = b.field === "title" ? "h1" : "p";
  const inside = b.blocks.length === 1 ? formatClasses(b.blocks[0] as BlockFormat) : [];
  const el = (extra: string[]) => `<${tag} class="${[`lb-book-${b.field}`, ...extra, ...inside].join(" ")}">${renderInlines(line, ctx)}</${tag}>`;
  const cls = [b.callout && mine?.kind !== "callout" ? "lb-callout" : "", mine ? `lb-own-${mine.key}` : "", ...formatClasses(b), b.smallCaps ? "lb-tb-sc-all" : ""].filter(Boolean);
  // Padding, not a margin: it adds to the space the style leaves above a title.
  const style = [b.spaceAbove ? `padding-top:${b.spaceAbove}em` : "", b.spaceBelow ? `padding-bottom:${b.spaceBelow}em` : ""].filter(Boolean).join(";");
  if (!cls.length && !style) return el([mark]);
  return `<div class="${["lb-tblock", mark, ...cls].join(" ")}"${style ? ` style="${style}"` : ""}>${el([])}</div>`;
}

export const FIGURES: Record<"arabic" | "roman" | "words", (n: number) => string> = { arabic: (n) => String(n), roman: (n) => toRoman(n), words: (n) => numberToWords(n) };

/** A scene header: its number, if its style has one, over or before its words. Without either there is nothing to print. */
function renderSceneHeader(b: TextBlock, ctx: RenderContext, no: string): string {
  const lines = b.blocks.filter((x): x is Paragraph => x.type === "paragraph" && (x.content.length > 1 || !!plainText(x.content).trim()));
  if (!lines.length && !no) return "";
  const mine = ownLook(b), { numberAt } = blockStyles({ ...ctx.theme.blocks, ...mine?.own }).scene;
  const beside = !!no && numberAt === "beside" && lines.length > 0;
  const cls = ["lb-tblock", "lb-tb-scene", mine ? `lb-own-${mine.key}` : "", ...formatClasses(b)].filter(Boolean).join(" ");
  const inner = lines.map((x, i) => {
    const c = [i ? "" : "lb-scene-1", ...formatClasses(x)].filter(Boolean).join(" ");
    return `<p${c ? ` class="${c}"` : ""}>${beside && !i ? `<span class="lb-scene-no">${esc(no)}.</span>\u00A0` : ""}${renderInlines(x.content, ctx)}</p>`;
  }).join("");
  return `<div class="${cls}" role="heading" aria-level="3"><div class="lb-scene-in">${no && !beside ? `<div class="lb-scene-no">${esc(no)}</div>` : ""}${inner}</div></div>`;
}

/**
 * A text block: its paragraphs inside a div carrying the block's own formatting. The first
 * paragraph begins as the text flow says (no indent after a heading, drop cap at the opening)
 * unless the block sets its own indent, drop cap or small-caps lead-in.
 */
function renderTextBlock(b: TextBlock, ctx: RenderContext, first: boolean, opening: boolean): string {
  if (b.field) return renderFieldBlock(b, ctx);
  const mine = ownLook(b);
  const kind = ownKind(b);
  const cls = ["lb-tblock", kind === "text" || kind === "inset" || kind === "aligned" ? `lb-tb-${kind}` : "", b.callout && mine?.kind !== "callout" ? "lb-callout" : "", b.look && !mine ? `lb-look-${b.look}` : "", mine ? `lb-own-${mine.key}` : "", ...formatClasses(b),
    b.dropCap === true ? "lb-tb-dropcap" : b.dropCap === false ? "lb-tb-nodropcap" : "",
    b.smallCaps === true || b.smallCaps === "line" ? "lb-tb-sc" : b.smallCaps === undefined ? "" : "lb-tb-nosc"].filter(Boolean).join(" ");
  const style = [b.spaceAbove ? `margin-top:${b.spaceAbove}em` : "", b.spaceBelow ? `margin-bottom:${b.spaceBelow}em` : ""].filter(Boolean).join(";");
  // The row for a callout's title may still be empty: then there is none.
  const blocks = b.blocks.filter((x) => !(x.type === "paragraph" && x.role === "callout-title" && !x.content.length));
  const inner = blocks.map((x, j) => {
    if (b.look === "chat" && x.type === "paragraph") {
      const c = ["lb-msg", x.align === "right" ? "lb-msg-out" : "", x.role === "attribution" ? "lb-msg-name" : ""].filter(Boolean).join(" ");
      return `<p class="${c}">${renderInlines(x.content, ctx)}</p>`;
    }
    if (x.type !== "paragraph" || x.role) return renderBlock(x, ctx);
    const prev = blocks[j - 1];
    const isFirst = j === 0 ? (b.firstIndent === undefined ? first : !b.firstIndent) : prev?.type === "heading";
    const c = [isFirst ? "lb-first" : "", j === 0 && opening && b.dropCap !== false && !b.look ? "lb-opening" : "", ...formatClasses(x)].filter(Boolean).join(" ");
    const content = j === 0 && (b.smallCaps === "clause" || b.smallCaps === "words") ? leadIn(x.content, b.smallCaps, ctx) : renderInlines(x.content, ctx);
    return `<p${c ? ` class="${c}"` : ""}>${content}</p>`;
  }).join("\n");
  return `<div class="${cls}"${style ? ` style="${style}"` : ""}>\n${inner}\n</div>`;
}

/**
 * A paragraph's inlines with its opening in small capitals: up to the first comma, colon,
 * stop or dash ("clause"), or the first four words ("words").
 */
function leadIn(inlines: Inline[], mode: "clause" | "words", ctx: RenderContext): string {
  const text = inlines.map((i) => (i.type === "text" ? i.text : i.type === "line-break" ? "\n" : "")).join("");
  let end: number;
  if (mode === "clause") {
    const m = text.slice(1).search(/[,;:.!?\u2014\u2013\n]/);
    end = m < 0 ? text.length : m + 1;
  } else {
    const re = /\S+/g;
    let n = 0, m: RegExpExecArray | null;
    end = text.length;
    while ((m = re.exec(text))) if (++n === 4) { end = m.index + m[0].length; break; }
  }
  if (end <= 0) return renderInlines(inlines, ctx);
  // Split the inlines at `end` characters.
  const head: Inline[] = [], tail: Inline[] = [];
  let left = end;
  for (const i of inlines) {
    if (left <= 0) { tail.push(i); continue; }
    if (i.type === "text") {
      if (i.text.length <= left) { head.push(i); left -= i.text.length; }
      else { head.push({ ...i, text: i.text.slice(0, left) }); tail.push({ ...i, text: i.text.slice(left) }); left = 0; }
    } else { head.push(i); if (i.type === "line-break") left -= 1; }
  }
  return `<span class="lb-leadin">${renderInlines(head, ctx)}</span>${renderInlines(tail, ctx)}`;
}

export function renderBlock(b: Block, ctx: RenderContext): string {
  switch (b.type) {
    case "paragraph": {
      const names = [b.role ? `lb-${b.role}` : "", ...formatClasses(b)].filter(Boolean).join(" ");
      const cls = names ? ` class="${names}"` : "";
      return `<p${cls}>${renderInlines(b.content, ctx)}</p>`;
    }
    case "heading":
      return `<h${b.level} class="${[`lb-h${b.level}`, ...formatClasses(b)].join(" ")}${ownClass(b)}">${renderInlines(b.content, ctx)}</h${b.level}>`;
    case "scene-break":
      return b.plain
        ? `<div class="lb-scene-break lb-scene-plain" role="separator" aria-label="Scene break"></div>`
        : `<div class="lb-scene-break${ownClass(b)}" role="separator" aria-label="Scene break">${b.ornament ? ornamentMarkup(b.ornament) ?? ctx.theme.sceneBreak(ctx.target) : ctx.theme.sceneBreak(ctx.target)}</div>`;
    case "divider":
      // A slice is only a placeholder in the editor: nothing at all goes into the book, so
      // the paragraphs either side keep their usual spacing and indents.
      if (b.look === "slice") return "";
      {
        const w = b.width === "half" ? " lb-w-half" : b.width === "two-thirds" ? " lb-w-23" : "";
        const k = b.look === "dotted" || b.look === "dashed" || b.look === "dashdot" ? ` lb-${b.look}` : "";
        return `<hr class="lb-divider${k}${w}${ownClass(b)}" />`;
      }
    case "internal-number":
      return `<div class="lb-inum"><span>#</span></div>`;
    case "spacer":
      // Extra space is a print matter: on a reader's screen it is left out unless the author wants it.
      if (ctx.target === "epub" && !b.ebook) return "";
      return `<div class="lb-spacer" style="height: ${Math.max(0, Number(b.size) || 0)}em" aria-hidden="true"></div>`;
    case "blockquote":
      return `<blockquote class="${["lb-quote", ...formatClasses(b)].join(" ")}${ownClass(b)}">\n${renderBlocks(b.blocks, ctx).replace(/class="lb-first lb-opening"|class="lb-opening"/g, 'class="lb-first"')}\n</blockquote>`;
    case "verse":
      return `<div class="${["lb-verse", ...formatClasses(b)].join(" ")}${ownClass(b)}">${b.lines.map((l) => (l.length ? `<p class="lb-line">${renderInlines(l, ctx)}</p>` : `<p class="lb-stanza-break"></p>`)).join("")}</div>`;
    case "list": {
      const tag = b.ordered ? "ol" : "ul";
      return `<${tag} class="${listClass(b)}">${b.items.map((it) => `<li>${it.map((x) => (x.type === "paragraph" ? renderInlines(x.content, ctx) : renderBlock(x, ctx))).join("")}</li>`).join("")}</${tag}>`;
    }
    case "table": {
      const rows = b.rows.map((r, ri) => {
        const cellTag = ri < b.headerRows ? "th" : "td";
        return `<tr>${r.map((c) => `<${cellTag}${c.colSpan ? ` colspan="${c.colSpan}"` : ""}${c.rowSpan ? ` rowspan="${c.rowSpan}"` : ""}>${c.blocks.map((x) => (x.type === "paragraph" ? renderInlines(x.content, ctx) : renderBlock(x, ctx))).join("<br/>")}</${cellTag}>`).join("")}</tr>`;
      });
      const head = rows.slice(0, b.headerRows), body = rows.slice(b.headerRows);
      return `<table class="${listClass(b)}">${head.length ? `<thead>${head.join("")}</thead>` : ""}<tbody>${body.join("")}</tbody></table>`;
    }
    case "figure": {
      const asset = ctx.book.assets[b.assetId];
      if (!asset) return "";
      const src = `images/${asset.fileName}`;
      const page = b.page && ctx.target === "print";
      const wrap = !b.page && b.align ? b.wrap : undefined;
      const cls = ["lb-figure", page ? `lb-fig-page ${b.page === "here" ? "lb-fig-stop" : "lb-fig-float"}` : b.align ? `lb-fig-${b.align}` : "", wrap ? "lb-fig-wrap" : "", page ? "" : ownClass(b).trim()].filter(Boolean).join(" ");
      const lines = page ? "" : (b.caption && !b.noCaption ? renderInlines(b.caption, ctx) : "") + (b.credit ? `<span class="lb-credit">${esc(b.credit)}</span>` : "");
      const width = b.page ? 100 : b.width;
      if (wrap) {
        // Beside text the width is the whole figure's, so the caption keeps to it. How far a picture
        // may hang depends on the side of the spread: see --lb-hang in the print document.
        const w = width ?? 33;
        const hang = wrap === "out" && ctx.target === "print" ? ` margin-${b.align}: calc(-1 * min(${w / 2}%, var(--lb-hang-${b.align}, 0in)));` : "";
        return `<figure class="${cls}" style="width: ${w}%;${hang}"><img src="${esc(src)}" alt="${esc(b.alt)}"/>${lines ? `<figcaption>${lines}</figcaption>` : ""}</figure>`;
      }
      return `<figure class="${cls}"${page && b.page !== "here" ? ` data-float="${b.page}"` : ""}><img src="${esc(src)}" alt="${esc(b.alt)}"${width && !page ? ` style="width: ${width}%; max-width: 100%;"` : ""}/>${lines ? `<figcaption>${lines}</figcaption>` : ""}</figure>`;
    }
    case "page-break":
      return `<div class="lb-page-break"></div>`;
    case "text-block":
      return b.hidden ? "" : b.look === "scene" ? renderSceneHeader(b, ctx, "") : renderTextBlock(b, ctx, false, false);
  }
}

// ------------------------------------------------------------------ numbers & labels

const ONES = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

export function numberToWords(n: number): string {
  if (n < 20) return ONES[n];
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? "-" + ONES[n % 10] : "");
  if (n < 1000) return ONES[Math.floor(n / 100)] + " Hundred" + (n % 100 ? " and " + numberToWords(n % 100) : "");
  return String(n);
}

export function labelToNumber(label?: string): number | undefined {
  if (!label) return undefined;
  if (/^\d+$/.test(label)) return Number(label);
  if (/^[IVXLCDM]+$/i.test(label)) {
    const map: Record<string, number> = { I: 1, V: 5, X: 10, L: 50, C: 100, D: 500, M: 1000 };
    let total = 0;
    const s = label.toUpperCase();
    for (let i = 0; i < s.length; i++) {
      const v = map[s[i]], next = map[s[i + 1]] ?? 0;
      total += v < next ? -v : v;
    }
    return total;
  }
  const norm = label.toLowerCase().replace(/[\s-]+/g, " ").trim();
  for (let n = 1; n < 200; n++) if (numberToWords(n).toLowerCase().replace(/[\s-]+/g, " ") === norm) return n;
  return undefined;
}

export function sectionTocTitle(s: Section, theme: Theme): string {
  if (s.kind === "chapter" || s.kind === "part" || s.kind === "volume") {
    const label = theme.formatLabel(s);
    if (label && s.title) return `${label}: ${s.title}`;
    return label || s.title || "";
  }
  return s.title || "";
}

export { plainText };

/** A chosen ornament for one scene break, from the built-in scene-break components. */
function ornamentMarkup(id: string): string | undefined {
  const c = BUILT_IN_COMPONENTS.find((x) => x.kind === "scene-break" && x.id === id) as SceneBreakComponent | undefined;
  if (!c) return undefined;
  if (c.svg) return c.svg;
  if (!c.glyph.trim()) return `<span class="lb-blank-break">\u00A0</span>`;
  return `<span class="lb-glyph-break" style="font-size: ${c.size}em">${c.glyph.replace(/&/g, "&amp;").replace(/</g, "&lt;")}</span>`;
}
