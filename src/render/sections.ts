/**
 * Section-level rendering: chapter openers, part pages and generated front matter
 * (title page, copyright page, table of contents).
 */
import { defaultStart, type Book, type HeadPart, type Section, type StartPage } from "../model/types.js";
import { renumber } from "../model/outline.js";
import { isPlaced, lookClasses, lookOf } from "../model/looks.js";
import { chapterIcon, iconNamed } from "../model/chapter-icons.js";
import { headingAnchor, tocColumns, tocEntries, tocSettings } from "../model/toc.js";
import { headingShown, partHidden } from "../model/change-kind.js";
import { titleBlocks } from "../model/title-blocks.js";
import { addNotesPage, endnoteGroups, notesPage } from "../model/endnotes.js";
import { COPYRIGHT_PRESETS, withoutEmptyFields } from "../model/copyright.js";
import { esc, plainText, renderBlocks, renderEndnote, renderInlines, renderNoteAsides, sectionTocTitle, type RenderContext } from "./html.js";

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
    // Word's endnotes stay endnotes, gathered on a Notes page.
    const ends = Object.values(book.footnotes).filter((n) => /^endnote-/.test(n.id));
    if (ends.length) {
      const footnotes = { ...book.footnotes };
      for (const n of ends) footnotes[n.id] = { ...n, end: true };
      book = { ...book, footnotes };
      if (endnoteGroups({ sections, footnotes }).length) addNotesPage({ sections });
    }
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
  return [`lb-section lb-${s.kind} lb-${s.matter} lb-start-${start}${edge}`, ...(s.kind === "chapter" && s.ownHeading ? [`lb-oh-${s.id}`] : []), ...lookClasses(s)].join(" ");
}

/** Inner HTML for one section (without the outer <section> element). */
export function renderSectionContent(s: Section, ctx: RenderContext): string {
  ctx.notes = [];
  ctx.trace = ctx.traceBlocks ? s.id : undefined;
  ctx.sectionId = s.id;
  const page = notesPage(ctx.book);
  const groups = endnoteGroups(ctx.book);
  ctx.endnotes = new Map(groups.flatMap((g) => g.notes.map((n) => [n.id, { n: n.n, file: (page ?? g.section).id, from: g.section.id }] as const)));
  // Where a section has both kinds of note, its footnotes are lettered, so no mark is used twice.
  ctx.letterNotes = groups.some((g) => g.section.id === s.id);
  const inner = sectionHtml(s, ctx);
  const html = isPlaced(s) ? `<div class="lb-lk"><div class="lb-lk-in">${withOrnament(inner, s, ctx)}</div></div>` : inner;
  // Without a Notes page, a section's endnotes follow its text.
  const own = page ? undefined : groups.find((g) => g.section.id === s.id);
  const tag = ctx.target === "epub" ? "section" : "div";
  const ends = own ? `<${tag} class="lb-endnotes lb-en-after"${ctx.target === "epub" ? ` epub:type="endnotes" role="doc-endnotes"` : ""}>\n<h2 class="lb-en-head">Notes</h2>\n${own.notes.map((n) => renderEndnote(n.id, ctx)).join("\n")}\n</${tag}>` : "";
  return [html, renderNoteAsides(ctx), ends].filter(Boolean).join("\n");
}

/**
 * The contents list, nested as the outline is (chapters inside parts, parts inside volumes,
 * subheadings inside chapters). Page numbers are filled in once the pages are laid out.
 */
export function tocList(ctx: RenderContext, s?: Section): string {
  const { book, theme } = ctx;
  const t = tocSettings(book);
  const cols = tocColumns(t);
  const entries = tocEntries(book);
  const chapterNo = (x: Section) => (x.kind === "chapter" && x.title && x.label ? x.label : "");
  const hasNums = cols.includes("number") && entries.some((e) => !e.heading && chapterNo(e.section));
  const at = (c: "number" | "title" | "page") => cols.indexOf(c) + 1;
  const epub = ctx.target === "epub";
  const dots = !epub && !!s && lookOf(s).leaders === "dots"; // the title is one item beside its dots
  const style = `--lb-on:${at("number")};--lb-ot:${at("title")};--lb-op:${at("page")};--lb-wn:${t.numberWidth}em;--lb-wp:${t.pageWidth}em`;
  const cls = ["lb-toc", !epub && cols.includes("page") ? "lb-toc-pages" : "", cols[cols.length - 1] === "page" ? "lb-toc-page-last" : ""].filter(Boolean).join(" ");
  let html = "";
  let level = -1;
  for (const { section: x, depth, heading, block } of entries) {
    const target = Math.min(depth, level + 1);
    if (target > level) { html += level < 0 ? `<ol class="${cls}" style="${style}">` : "<ol>"; level = target; }
    else { html += "</li>"; while (level > target) { html += "</ol></li>"; level--; } }
    const label = theme.formatLabel(x);
    const isPart = x.kind === "part" || x.kind === "volume";
    // Chapters list their title (or their label when untitled); parts show both.
    const text = heading ? esc(plainText(heading.content))
      : isPart ? `<span class="lb-toc-label">${esc(label)}</span>${x.title ? `<span class="lb-toc-sep">: </span>${esc(x.title)}` : ""}`
      : esc(x.title || label);
    const no = heading ? "" : chapterNo(x);
    // In print an empty number still holds its column; ebook navigation allows no empty spans.
    const num = hasNums && !isPart && (no || !epub) ? `<span class="lb-toc-num">${esc(no)}</span>` : "";
    const title = `<span class="lb-toc-title">${dots ? `<span class="lb-toc-text">${text}</span>` : text}</span>`;
    const id = heading ? headingAnchor(x.id, block!) : x.id;
    const href = epub ? `${x.id}.xhtml${heading ? `#${id}` : ""}` : `#${id}`;
    const inner = at("title") < at("number") ? `${title} ${num}` : `${num} ${title}`;
    html += `\n<li class="lb-toc-${heading ? `h${heading.level}` : x.kind}"><a href="${esc(href)}">${inner.trim()}</a>`;
  }
  if (level >= 0) { html += "</li>"; while (level > 0) { html += "</ol></li>"; level--; } html += "</ol>"; }
  return html;
}

/** A title or half title page: the book's details as blocks, and whatever else was put there. */
function titlePageHtml(s: Section, ctx: RenderContext): string {
  const { book } = ctx;
  const blocks = s.blocks.length ? s.blocks : titleBlocks(s.kind, book.meta);
  let html = renderBlocks(blocks, ctx).replace(/ class="lb-first lb-opening"/g, "").replace(/ class="lb-opening"/g, "");
  if (s.kind === "half-title") return html.replace(/\blb-book-title\b/g, "lb-half-title");
  const img = book.meta.publisherLogo ? book.assets[book.meta.publisherLogo] : undefined;
  if (img) {
    // The logo stands above the publisher's name, wherever that is.
    const logo = `<p class="lb-book-logo"><img src="images/${esc(img.fileName)}" alt="${esc(book.meta.publisher ?? "Publisher")}"/></p>`;
    const at = html.search(fieldStart("publisher"));
    html = at < 0 ? `${html}\n${logo}` : `${html.slice(0, at)}${logo}\n${html.slice(at)}`;
  }
  return html;
}
/** Where a book detail's element starts. */
const fieldStart = (field: string) => new RegExp(`<\\w+(?: data-wb="[^"]*")? class="[^"]*\\blb-bf-${field}\\b`);

/** The name of a page that prints none by itself, once its author shows it. */
const shownName = (s: Section) => (headingShown(s) && s.title ? `<h1 class="lb-section-title">${esc(s.title)}</h1>\n` : "");

/**
 * One part of a heading. A hidden one leaves its space: in print exactly the room its words take;
 * in an ebook, where lines break anew on every screen, one blank line in its style, without the words.
 */
function headPart(s: Section, ctx: RenderContext, part: HeadPart, tag: string, cls: string, html: string, room = ""): string {
  if (!html) return "";
  if (!partHidden(s, part)) return `<${tag} class="${cls}">${html}</${tag}>`;
  return ctx.target === "print" ? `<${tag} class="${cls} lb-unseen">${html}</${tag}>` : `<div class="${cls} lb-unseen${s.icon && "assetId" in s.icon ? " lb-own" : ""}"${room && ` style="height: ${room}"`} aria-hidden="true">\u00A0</div>`;
}
const headIcon = (s: Section, ctx: RenderContext) => headPart(s, ctx, "icon", "p", "lb-head-icon", chapterIcon(s, (id) => { const a = ctx.book.assets[id]; return a && `images/${esc(a.fileName)}`; }), s.icon && "name" in s.icon ? `${iconNamed(s.icon.name)?.height ?? 2.4}em` : "");
/** The title, and what stands under it. */
const headWords = (s: Section, ctx: RenderContext, untitled = "") => [
  s.title ? headPart(s, ctx, "title", "h1", "lb-title", esc(s.title)) : untitled,
  headPart(s, ctx, "subtitle", "p", "lb-subtitle", esc(s.subtitle ?? "")),
  headPart(s, ctx, "author", "p", "lb-head-author", esc(s.author ?? "")),
].filter(Boolean).join("\n");
/** Where a heading is left out altogether: the text starts at the top of the page. */
const noHead = (cls: string) => `<header class="${cls} lb-no-head"></header>`;

/** A heading that keeps its place but shows nothing: in print it is there unseen, in an ebook blank lines take its room. */
function emptied(html: string, ctx: RenderContext): string {
  if (ctx.target === "print") return html.replace(/<(header|h1) class="(lb-chapter-head|lb-part-head|lb-section-title)"/, '<$1 class="$2 lb-unseen"');
  const blank = (x: string) => x.replace(/<(h1|p) class="([^"]*)">[\s\S]*?<\/\1>/g, '<div class="$2 lb-unseen" aria-hidden="true">\u00A0</div>');
  return html.replace(/<header class="lb-(?:chapter|part)-head">[\s\S]*?<\/header>|<h1 class="lb-section-title">[\s\S]*?<\/h1>/, (x) => blank(x).replace(/^<header class="/, '<header class="lb-empty-head '));
}
const sectionHtml = (s: Section, ctx: RenderContext) => (s.emptyHeading && headingShown(s) ? emptied(sectionPage(s, ctx), ctx) : sectionPage(s, ctx));

function sectionPage(s: Section, ctx: RenderContext): string {
  const { book, theme } = ctx;
  switch (s.kind) {
    case "title-page":
    case "half-title":
      return titlePageHtml(s, ctx);
    case "copyright": {
      const blocks = s.blocks.length ? s.blocks : COPYRIGHT_PRESETS[0].blocks();
      return `${shownName(s)}<div class="lb-copyright-text">${renderBlocks(withoutEmptyFields(book, blocks), ctx)}</div>`;
    }
    case "toc":
      return `${s.hideHeading ? "" : `<h1 class="lb-section-title">${esc(s.title ?? "Contents")}</h1>\n`}${tocList(ctx, s)}`;
    case "endnotes":
      return `${s.hideHeading ? noHead("lb-chapter-head") : `<header class="lb-chapter-head"><h1 class="lb-title">${esc(s.title || "Notes")}</h1></header>`}
<div class="lb-body lb-endnotes">\n${endnoteGroups(book).map((g) => `<h2 class="lb-en-head">${esc(g.section.title || sectionTocTitle(g.section, theme) || "Notes")}</h2>\n${g.notes.map((n) => renderEndnote(n.id, ctx)).join("\n")}`).join("\n")}\n</div>`;
    case "full-page-image": {
      const img = s.image && book.assets[s.image.assetId];
      if (!img || !s.image) return `<p class="lb-centered">[Full-page image: no picture chosen]</p>`;
      const tag = `<img src="images/${esc(img.fileName)}" alt="${esc(s.image.alt)}"/>`;
      if (ctx.target === "epub") return `<figure class="lb-fullpage">${tag}</figure>`;
      if (s.image.spread) return `<div class="lb-spread-half lb-spread-left">${tag}</div><div class="lb-spread-half lb-spread-right">${tag}</div>`;
      return `<div class="lb-fullpage${s.image.bleed ? " lb-bleed" : ""}">${tag}</div>`;
    }
    case "testimonials":
      return `${s.hideHeading ? "" : `<h1 class="lb-section-title">${esc(s.title || `Praise for ${book.meta.title}`)}</h1>`}
<div class="lb-testimonials-text">${renderBlocks(s.blocks, ctx).replace(/ class="lb-first lb-opening"/g, ' class="lb-first"').replace(/ class="lb-opening"/g, "")}</div>`;
    case "volume":
    case "part":
      if (s.hideHeading) return `${noHead("lb-part-head")}\n${renderBlocks(s.blocks, ctx)}`;
      return `<header class="lb-part-head">
${headIcon(s, ctx)}
${s.hideLabel || !(theme.openingLabel ?? theme.formatLabel).call(theme, s) ? "" : `<p class="lb-label">${esc((theme.openingLabel ?? theme.formatLabel).call(theme, s))}</p>`}
${headWords(s, ctx)}
</header>
${renderBlocks(s.blocks, ctx)}`;
    case "dedication":
    case "epigraph":
      return `${shownName(s)}<div class="lb-${s.kind}-text">${renderBlocks(s.blocks, ctx).replace(/ class="lb-first lb-opening"/g, "")}</div>`;
    case "chapter": {
      const label = s.hideLabel ? "" : (theme.openingLabel ?? theme.formatLabel).call(theme, s);
      const head = s.hideHeading ? "" : `<header class="lb-chapter-head">
${headIcon(s, ctx)}
${label ? `<p class="lb-label">${esc(label)}</p>` : ""}
${headWords(s, ctx, label ? `<h1 class="lb-title lb-title-empty">${esc(label)}</h1>` : "")}
</header>`;
      return `${head}\n<div class="lb-body">\n${renderBlocks(s.blocks, ctx)}\n</div>`;
    }
    default:
      return `${s.hideHeading ? noHead("lb-chapter-head") : `<header class="lb-chapter-head">${headIcon(s, ctx)}${headWords(s, ctx)}</header>`}
<div class="lb-body">\n${renderBlocks(s.blocks, ctx)}\n</div>`;
  }
}

/** The style's ornament, where the look asks for it: under the title of a title page or part, above other texts. */
function withOrnament(html: string, s: Section, ctx: RenderContext): string {
  if (lookOf(s).ornament !== "show") return html;
  const orn = `<div class="lb-lk-orn" aria-hidden="true">${ctx.theme.sceneBreak(ctx.target)}</div>`;
  if (s.kind === "title-page") {
    const at = html.search(fieldStart("author"));
    return at < 0 ? `${html}\n${orn}` : `${html.slice(0, at)}${orn}\n${html.slice(at)}`;
  }
  if (s.kind === "part" || s.kind === "volume") return html.replace("</header>", `</header>\n${orn}`);
  return s.kind === "half-title" ? `${html}\n${orn}` : `${orn}\n${html}`;
}

/** Plain text used for the running head on a chapter's pages. */
export function runningTitle(s: Section, ctx: RenderContext): string {
  return s.title || sectionTocTitle(s, ctx.theme);
}

export { renderInlines };
