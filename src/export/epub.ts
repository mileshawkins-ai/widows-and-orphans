/**
 * EPUB 3 exporter. One XHTML file per section, embedded theme fonts, a navigation
 * document that doubles as the in-book Contents page, landmarks, and an NCX for
 * older readers. Output is checked with EPUBCheck in the sample build.
 */
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import JSZip from "jszip";
import type { Book, Section } from "../model/types.js";
import { esc, plainText, type RenderContext } from "../render/html.js";
import { tocEntries, headingAnchor, type TocEntry } from "../model/toc.js";
import { editionOf } from "../model/editions.js";
import { prepareBook, renderSectionContent, sectionClasses, tocList } from "../render/sections.js";
import { baseCss } from "../themes/base.js";
import { withBookFonts } from "../themes/extra-fonts.js";
import { withExtraFamilies } from "../themes/book-fonts.js";
import { fontFaceCss, fontFileName, type Theme } from "../themes/theme.js";

export interface EpubOptions {
  theme: Theme;
  /** Embed the theme's fonts (readers may still let the user override). Default true. */
  embedFonts?: boolean;
  /** Fixed modification time (for reproducible builds/tests). */
  modified?: Date;
}

const EPUB_TYPE: Partial<Record<Section["kind"], { epub: string; role?: string }>> = {
  "half-title": { epub: "halftitlepage" },
  "title-page": { epub: "titlepage" },
  volume: { epub: "volume", role: "doc-part" },
  copyright: { epub: "copyright-page" },
  dedication: { epub: "dedication", role: "doc-dedication" },
  epigraph: { epub: "epigraph", role: "doc-epigraph" },
  part: { epub: "part", role: "doc-part" },
  chapter: { epub: "chapter", role: "doc-chapter" },
  acknowledgements: { epub: "acknowledgments", role: "doc-acknowledgments" },
  "about-author": { epub: "backmatter" },
  "also-by": { epub: "backmatter" },
  endnotes: { epub: "endnotes", role: "doc-endnotes" },
  index: { epub: "index", role: "doc-index" },
};

export async function exportEpub(input: Book, opts: EpubOptions): Promise<Uint8Array> {
  const book = prepareBook(editionOf(input, "ebook"));
  // An ebook must have an identifier, even when the ISBN box was emptied.
  if (!book.meta.identifier) book.meta = { ...book.meta, identifier: `urn:uuid:${randomUUID()}` };
  const theme = withBookFonts(opts.theme, book);
  const embed = opts.embedFonts !== false;
  const lang = book.meta.language;
  const ctx: RenderContext = { book, theme, target: "epub", notes: [] };
  const zip = new JSZip();

  zip.file("mimetype", "application/epub+zip", { compression: "STORE" });
  zip.file("META-INF/container.xml", `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`);

  const css = `${embed ? fontFaceCss(theme.fonts, (f) => `../fonts/${fontFileName(f)}`) : ""}
${withExtraFamilies(`${baseCss("epub")}
${theme.css("epub")}`, theme.after)}
/* Ebook-specific: let the reader's margins rule; avoid forced page heights. */
body { margin: 0 0.4em; }
section.lb-title-page, section.lb-part { text-align: center; }
nav#toc ol { list-style: none; padding: 0; margin: 0; }
nav#toc li { margin: 0.35em 0; }
nav#landmarks { display: none; }
`;
  zip.file("OEBPS/styles/book.css", css);

  const manifest: string[] = [];
  const spine: string[] = [];
  manifest.push(`<item id="css" href="styles/book.css" media-type="text/css"/>`);
  if (embed) {
    // One file can serve two families: as the book's own type and to fill gaps in another.
    theme.fonts.filter((f, i, all) => all.findIndex((x) => x.file === f.file) === i).forEach((f, i) => {
      zip.file(`OEBPS/fonts/${fontFileName(f)}`, fs.readFileSync(f.file));
      manifest.push(`<item id="font${i}" href="fonts/${fontFileName(f)}" media-type="font/woff2"/>`);
    });
  }
  const cover = book.meta.cover ? book.assets[book.meta.cover] : undefined;
  Object.values(book.assets).forEach((a) => {
    zip.file(`OEBPS/images/${a.fileName}`, a.data);
    manifest.push(`<item id="${esc(a.id)}" href="images/${esc(a.fileName)}" media-type="${esc(a.mediaType)}"${a === cover ? ` properties="cover-image"` : ""}/>`);
  });
  if (cover) {
    // The cover as the book's first page, as well as its cover-image.
    zip.file("OEBPS/cover.xhtml", xhtml(lang, "Cover", `<body class="lb-cover" epub:type="cover">
<section epub:type="cover" style="margin:0;padding:0;text-align:center;">
<img role="doc-cover" src="images/${esc(cover.fileName)}" alt="${esc(`Cover of ${book.meta.title}`)}" style="max-width:100%;max-height:100vh;"/>
</section>
</body>`));
    manifest.push(`<item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>`);
    spine.push(`<itemref idref="cover"/>`);
  }

  let tocItems = tocEntries(book);
  const firstChapter = book.sections.find((s) => s.matter === "body");
  // Readers need at least one entry to move by.
  if (!tocItems.length) tocItems = [{ section: firstChapter ?? book.sections[0], depth: 0, included: true }];

  for (const s of book.sections) {
    if (s.kind === "toc") {
      manifest.push(`<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`);
      spine.push(`<itemref idref="nav"/>`);
      zip.file("OEBPS/nav.xhtml", navDoc(book, ctx, firstChapter, s.title ?? "Contents"));
      continue;
    }
    const body = renderSectionContent(s, ctx);
    const t = EPUB_TYPE[s.kind];
    const matterType = s.matter === "front" ? "frontmatter" : s.matter === "back" ? "backmatter" : "bodymatter";
    const doc = xhtml(lang, s.title ?? book.meta.title, `<body class="lb-${s.matter}" epub:type="${matterType}">
<section id="${s.id}" class="${sectionClasses(s)}"${t ? ` epub:type="${t.epub}"` : ""}${t?.role ? ` role="${t.role}"` : ""}${s.title ? ` aria-label="${esc(s.title)}"` : ""}>
${body}
</section>
</body>`);
    zip.file(`OEBPS/${s.id}.xhtml`, doc);
    const props = doc.includes("<svg") ? ` properties="svg"` : "";
    manifest.push(`<item id="${s.id}" href="${s.id}.xhtml" media-type="application/xhtml+xml"${props}/>`);
    spine.push(`<itemref idref="${s.id}"${s.kind === "title-page" ? ` linear="yes"` : ""}/>`);
  }

  if (!book.sections.some((s) => s.kind === "toc")) {
    // No contents page in the book: readers still need the navigation file.
    manifest.push(`<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>`);
    zip.file("OEBPS/nav.xhtml", navDoc(book, ctx, firstChapter, "Contents"));
  }
  manifest.push(`<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>`);
  zip.file("OEBPS/toc.ncx", ncx(book, theme, tocItems));

  const modified = (opts.modified ?? new Date()).toISOString().replace(/\.\d+Z$/, "Z");
  const m = book.meta;
  const isIsbn = /^urn:isbn:/i.test(m.identifier);
  zip.file("OEBPS/content.opf", `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="${esc(lang)}">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${esc(m.identifier)}</dc:identifier>
    ${isIsbn ? `<meta refines="#bookid" property="identifier-type" scheme="onix:codelist5">15</meta>` : ""}
    <dc:title id="title">${esc(m.title)}</dc:title>
    <meta refines="#title" property="title-type">main</meta>
    ${m.subtitle ? `<dc:title id="subtitle">${esc(m.subtitle)}</dc:title>\n    <meta refines="#subtitle" property="title-type">subtitle</meta>` : ""}
    <dc:creator id="author">${esc(m.author)}</dc:creator>
    <meta refines="#author" property="role" scheme="marc:relators">aut</meta>
    <dc:language>${esc(lang)}</dc:language>
    ${m.publisher ? `<dc:publisher>${esc(m.publisher)}</dc:publisher>` : ""}
    ${m.description ? `<dc:description>${esc(m.description)}</dc:description>` : ""}
    ${m.date ? `<dc:date>${esc(m.date)}</dc:date>` : ""}
    <dc:rights>${esc(m.rights ?? `Copyright \u00A9 ${new Date().getFullYear()} ${m.author}. All rights reserved.`)}</dc:rights>
    <meta property="dcterms:modified">${modified}</meta>
    <meta property="schema:accessMode">textual</meta>
    <meta property="schema:accessModeSufficient">textual</meta>
    <meta property="schema:accessibilityFeature">structuralNavigation</meta>
    <meta property="schema:accessibilityFeature">tableOfContents</meta>
    <meta property="schema:accessibilityFeature">readingOrder</meta>
    <meta property="schema:accessibilityHazard">none</meta>
    <meta property="schema:accessibilitySummary">Reflowable text with a structured table of contents and semantic chapter markup.</meta>
    <meta name="generator" content="Widows and Orphans"/>
    ${cover ? `<meta name="cover" content="${esc(cover.id)}"/>` : ""}
  </metadata>
  <manifest>
    ${manifest.join("\n    ")}
  </manifest>
  <spine toc="ncx">
    ${spine.join("\n    ")}
  </spine>
</package>`);

  return zip.generateAsync({ type: "uint8array", mimeType: "application/epub+zip", compression: "DEFLATE" });
}

function xhtml(lang: string, title: string, body: string): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${esc(lang)}" xml:lang="${esc(lang)}">
<head>
<meta charset="utf-8"/>
<title>${esc(title)}</title>
<link rel="stylesheet" type="text/css" href="styles/book.css"/>
</head>
${body}
</html>`;
}

function tocLabel(s: Section, theme: Theme): string {
  const label = theme.formatLabel(s);
  if (s.kind === "part" || s.kind === "volume") return s.title ? `${label}: ${s.title}` : label;
  return s.title || label;
}

function navDoc(book: Book, ctx: RenderContext, firstBody: Section | undefined, heading: string): string {
  const first = firstBody ?? book.sections[0];
  const list = tocList(ctx) || `<ol class="lb-toc"><li><a href="${first.id}.xhtml">${esc(first.title || book.meta.title)}</a></li></ol>`;
  const titlePage = book.sections.find((s) => s.kind === "title-page");
  return xhtml(book.meta.language, heading, `<body class="lb-front" epub:type="frontmatter">
<section class="lb-section lb-toc lb-front">
<nav epub:type="toc" role="doc-toc" id="toc" aria-labelledby="toc-heading">
<h1 class="lb-section-title" id="toc-heading">${esc(heading)}</h1>
${list}
</nav>
<nav epub:type="landmarks" id="landmarks" hidden="hidden">
<h2>Landmarks</h2>
<ol>
${titlePage ? `<li><a epub:type="titlepage" href="${titlePage.id}.xhtml">Title Page</a></li>` : ""}
${book.sections.some((s) => s.kind === "toc") ? `<li><a epub:type="toc" href="nav.xhtml">${esc(heading)}</a></li>` : ""}
${firstBody ? `<li><a epub:type="bodymatter" href="${firstBody.id}.xhtml">Start Reading</a></li>` : ""}
</ol>
</nav>
</section>
</body>`);
}

function ncx(book: Book, theme: Theme, items: TocEntry[]): string {
  const points = items.map(({ section: s, heading, block }, i) => `<navPoint id="np${i + 1}" playOrder="${i + 1}"><navLabel><text>${esc(heading ? plainText(heading.content) : tocLabel(s, theme))}</text></navLabel><content src="${s.id}.xhtml${heading ? `#${headingAnchor(s.id, block!)}` : ""}"/></navPoint>`);
  return `<?xml version="1.0" encoding="UTF-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1" xml:lang="${esc(book.meta.language)}">
<head><meta name="dtb:uid" content="${esc(book.meta.identifier)}"/><meta name="dtb:depth" content="1"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head>
<docTitle><text>${esc(book.meta.title)}</text></docTitle>
<navMap>
${points.join("\n")}
</navMap>
</ncx>`;
}
