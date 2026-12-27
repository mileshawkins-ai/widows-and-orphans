import type { Target } from "../render/html.js";
import { lookCss } from "../model/looks.js";

/**
 * Structural CSS shared by every theme. Themes override typography and openers.
 * Print values use pt/% of the page; EPUB values use em so readers can resize text.
 */
export function baseCss(target: Target): string {
  const print = target === "print";
  return `
html { -webkit-font-smoothing: antialiased; }
body { margin: 0; padding: 0; font-kerning: normal; font-variant-ligatures: common-ligatures; }
p { margin: 0; text-indent: 1.2em; text-align: justify; ${print ? "orphans: 2; widows: 2; hyphens: manual;" : "hyphens: auto; -webkit-hyphens: auto; adobe-hyphenate: auto;"} }
p.lb-first { text-indent: 0; }
p.lb-indent-1 { margin-left: 2em; } p.lb-indent-2 { margin-left: 4em; } p.lb-indent-3 { margin-left: 6em; } p.lb-indent-4 { margin-left: 8em; }
/* Sans-serif and monospaced text from the editor's font buttons (sizes matched to the serif). */
.lb-sans { font-family: "Source Sans 3", "Segoe UI", Arial, sans-serif; font-size: 0.92em; }
.lb-mono { font-family: "IBM Plex Mono", Consolas, "Courier New", monospace; font-size: 0.84em; }
.lb-nb { white-space: nowrap; }
.lb-redact { background: currentColor; hyphens: none; -webkit-hyphens: none; padding: 0.02em 0.06em; -webkit-box-decoration-break: clone; box-decoration-break: clone; }
/* Direct formatting from the editor's style menu wins over the style's defaults. */
.lb-indent-1 { margin-left: 2em !important; } .lb-indent-2 { margin-left: 4em !important; } .lb-indent-3 { margin-left: 6em !important; } .lb-indent-4 { margin-left: 8em !important; }
.lb-indent-r-1 { margin-right: 2em !important; } .lb-indent-r-2 { margin-right: 4em !important; } .lb-indent-r-3 { margin-right: 6em !important; } .lb-indent-r-4 { margin-right: 8em !important; }
.lb-align-left { text-align: left !important; } .lb-align-right { text-align: right !important; text-indent: 0; }
.lb-align-center { text-align: center !important; text-indent: 0; } .lb-align-justify { text-align: justify !important; }
.lb-align-justify-center { text-align: justify !important; text-align-last: center; text-indent: 0; } .lb-align-justify-right { text-align: justify !important; text-align-last: right; text-indent: 0; }
.lb-tblock.lb-align-left > * { text-align: left !important; } .lb-tblock.lb-align-right > * { text-align: right !important; text-indent: 0; }
.lb-tblock.lb-align-center > * { text-align: center !important; text-indent: 0; } .lb-tblock.lb-align-justify > * { text-align: justify !important; }
.lb-tblock.lb-align-justify-center > * { text-align: justify !important; text-align-last: center; text-indent: 0; } .lb-tblock.lb-align-justify-right > * { text-align: justify !important; text-align-last: right; text-indent: 0; }
.lb-tblock.lb-tb-dropcap > p:first-child::first-letter { float: left; font-size: 3.4em; line-height: 0.85; margin: 0.04em 0.06em 0 0; initial-letter: normal; -webkit-initial-letter: normal; }
.lb-tblock.lb-tb-nodropcap > p:first-child::first-letter { float: none !important; font-size: inherit !important; line-height: inherit !important; margin: 0 !important; padding: 0 !important; initial-letter: normal !important; -webkit-initial-letter: normal !important; }
.lb-tblock.lb-tb-sc > p:first-child::first-line { font-variant: small-caps; letter-spacing: 0.05em; }
.lb-tblock.lb-tb-sc-all > * { font-variant: small-caps; letter-spacing: 0.05em; }
.lb-leadin { font-variant: small-caps; letter-spacing: 0.05em; }
.lb-tblock.lb-tb-nosc > p:first-child::first-line { font-variant: normal !important; text-transform: none !important; letter-spacing: 0 !important; }
p.lb-centered { text-align: center; text-indent: 0; }
p.lb-right { text-align: right; text-indent: 0; }
p.lb-callout-title { text-indent: 0; text-align: left; font-weight: bold; hyphens: none; page-break-after: avoid; break-after: avoid; page-break-inside: avoid; break-inside: avoid; }
p.lb-signature, p.lb-attribution { text-align: right; text-indent: 0; font-style: italic; }
em { font-style: italic; }
em em { font-style: normal; }
.lb-sc { font-variant-caps: small-caps; font-variant: small-caps; letter-spacing: 0.03em; }
.lb-u { text-decoration: underline; }
sup, sub { font-size: 0.7em; line-height: 0; }
a { color: inherit; text-decoration: none; }

h1, h2, h3, h4 { font-weight: normal; margin: 0; page-break-after: avoid; break-after: avoid; hyphens: none; }
/* A drop cap never reaches into the block after a short opening paragraph. */
h2, h3, h4, .lb-scene-break, .lb-figure, figure, blockquote, .lb-verse, table, ul, ol { clear: both; }
h2.lb-h2 { font-size: 1.15em; text-align: center; margin: 1.4em 0 0.8em; }
h3.lb-h3 { font-size: 1em; font-style: italic; text-align: center; margin: 1.2em 0 0.6em; }
h4.lb-h4 { font-size: 1em; font-variant: small-caps; letter-spacing: 0.05em; margin: 1em 0 0.4em; }

.lb-scene-break { text-align: center; margin: 0.9em 0; line-height: 1; text-indent: 0; page-break-after: avoid; break-after: avoid; }
.lb-scene-break svg { display: inline-block; vertical-align: middle; }
.lb-scene-break.lb-scene-plain { height: 1.4em; margin: 0; }
.lb-spacer { margin: 0; clear: both; }
p.lb-blank { text-indent: 0; }
.lb-divider { border: 0; border-top: 0.5pt solid currentColor; opacity: 0.55; margin: 0.9em 0; clear: both; }
.lb-divider.lb-dotted { border-top: 1pt dotted currentColor; }
.lb-divider.lb-dashed { border-top: 0.6pt dashed currentColor; }
.lb-divider.lb-dashdot { border-top: 0; height: 0.6pt; background: repeating-linear-gradient(90deg, currentColor 0 5pt, transparent 5pt 7pt, currentColor 7pt 8pt, transparent 8pt 10pt); -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.lb-divider.lb-w-23 { width: 66.667%; margin-left: auto; margin-right: auto; }
.lb-divider.lb-w-half { width: 50%; margin-left: auto; margin-right: auto; }
.lb-slice { height: 0; margin: 0; }
.lb-inum { text-align: center; margin: 3.2em 0 1.6em; font-size: 1.4em; line-height: 1.2; break-after: avoid; page-break-after: avoid; text-indent: 0; }
.lb-inum span { display: inline-block; min-width: 2.2em; padding: 0.2em 0.6em; border-top: 0.75pt solid #000; border-bottom: 0.75pt solid #000; font-variant-numeric: lining-nums; letter-spacing: 0.06em; }

blockquote.lb-quote { margin: 0.9em 1.6em; font-size: 0.94em; }
blockquote.lb-quote p { text-indent: 0; }
blockquote.lb-quote p + p { text-indent: 1.2em; }
.lb-verse { margin: 0.9em 0 0.9em 2em; }
.lb-verse p.lb-line { text-indent: -1em; padding-left: 1em; text-align: left; }
.lb-verse p.lb-stanza-break { height: 0.7em; }
table.lb-table th { font-weight: 600; }
figure.lb-figure { margin: 1em 0; text-align: center; page-break-inside: avoid; break-inside: avoid; }
figure.lb-figure img { max-width: 100%; ${print ? "max-height: 70%;" : ""} }
figure.lb-fig-left, figure.lb-fig-left figcaption { text-align: left; }
figure.lb-fig-right, figure.lb-fig-right figcaption { text-align: right; }
figure.lb-figure.lb-fig-wrap { margin-top: 0.3em; margin-bottom: 0.5em; }
figure.lb-fig-wrap.lb-fig-left { float: left; margin-left: 0; margin-right: 1em; }
figure.lb-fig-wrap.lb-fig-right { float: right; margin-right: 0; margin-left: 1em; }
figure.lb-figure.lb-fig-wrap img { display: block; width: 100%; max-width: 100%; box-sizing: border-box; }
figure.lb-figure .lb-credit { display: block; font-size: 0.85em; font-style: normal; font-variant: normal; letter-spacing: 0; opacity: 0.8; }
figcaption { font-size: 0.85em; font-style: italic; margin-top: 0.4em; }

/* --- front matter --- */
.lb-title-page { text-align: center; }
.lb-title-page p, .lb-half-title p { text-align: center; text-indent: 0; }
.lb-title-page .lb-book-title { ${print ? "margin-top: 28%;" : "margin-top: 3em;"} font-size: 2.4em; line-height: 1.1; }
.lb-title-page .lb-book-subtitle { margin-top: 0.8em; font-size: 1.1em; font-style: italic; text-indent: 0; text-align: center; }
.lb-title-page .lb-book-author { margin-top: ${print ? "38%" : "4em"}; font-size: 1.2em; letter-spacing: 0.12em; text-transform: uppercase; text-indent: 0; text-align: center; }
.lb-title-page .lb-book-logo { margin-top: 3em; text-indent: 0; text-align: center; }
.lb-title-page .lb-book-logo img { max-height: 0.6in; max-width: 40%; }
.lb-title-page .lb-book-logo + .lb-book-publisher, .lb-title-page .lb-book-logo + .lb-tblock .lb-book-publisher { margin-top: 0.5em; }
.lb-title-page .lb-book-publisher { margin-top: 3em; font-size: 0.85em; text-indent: 0; text-align: center; }

.lb-copyright .lb-copyright-text { font-size: 0.78em; line-height: 1.45; }
.lb-copyright .lb-copyright-text p { text-indent: 0; text-align: left; margin-bottom: 0.7em; hyphens: none; }
.lb-dedication-text, .lb-epigraph-text { ${print ? "padding-top: 30%;" : "margin-top: 3em;"} text-align: center; font-style: italic; }
.lb-dedication-text p, .lb-epigraph-text p { text-indent: 0; text-align: center; hyphens: none; }
.lb-epigraph-text blockquote.lb-quote { margin: 0 1.5em; font-size: 1em; }
.lb-epigraph-text blockquote.lb-quote p + p { text-indent: 0; }
.lb-epigraph-text blockquote.lb-quote p.lb-attribution { margin-top: 0.6em; text-align: center; font-style: normal; font-variant: small-caps; letter-spacing: 0.04em; }

h1.lb-section-title { text-align: center; font-size: 1.4em; ${print ? "margin: 18% 0 2em;" : "margin: 2em 0 1.5em;"} }
ol.lb-toc { list-style: none; margin: 0; padding: 0; }
ol.lb-toc li { margin: 0.35em 0; text-indent: 0; }
ol.lb-toc li.lb-toc-part { margin-top: 1.1em; }
ol.lb-toc li.lb-toc-part > a { font-variant: small-caps; letter-spacing: 0.06em; }
ol.lb-toc ol { list-style: none; margin: 0.35em 0 0; padding: 0 0 0 1.2em; }
ol.lb-toc li.lb-toc-volume { margin-top: 1.3em; }
ol.lb-toc li.lb-toc-volume > a { text-transform: uppercase; letter-spacing: 0.12em; font-size: 0.9em; }
ol.lb-toc li.lb-toc-h2, ol.lb-toc li.lb-toc-h3 { font-size: 0.94em; margin: 0.2em 0; }
${print ? `/* Columns: number, title, page, in the order chosen. The page number is filled in after layout; its width is kept free. */
ol.lb-toc a { display: flex; align-items: baseline; }
ol.lb-toc .lb-toc-num { flex: none; width: var(--lb-wn, 2em); order: var(--lb-on, 1); font-variant: normal; }
/* Only titles step in with nesting, so the number columns stay flush. */
ol.lb-toc ol { padding: 0; }
ol.lb-toc ol .lb-toc-title { padding-left: 1.2em; }
ol.lb-toc ol ol .lb-toc-title { padding-left: 2.4em; }
ol.lb-toc ol ol ol .lb-toc-title { padding-left: 3.6em; }
ol.lb-toc .lb-toc-title { flex: 1; min-width: 0; order: var(--lb-ot, 2); hyphens: none; text-align: left; }
ol.lb-toc-pages a::after { content: attr(data-wao-page); flex: none; width: var(--lb-wp, 2.5em); order: var(--lb-op, 3); text-align: left; font-variant: normal; letter-spacing: 0; }
ol.lb-toc-page-last a::after { text-align: right; }` : `ol.lb-toc a { display: block; }
ol.lb-toc .lb-toc-num { display: inline-block; min-width: var(--lb-wn, 2em); }`}

/* --- half title, testimonials, full-page images --- */
h1.lb-half-title { text-align: center; font-size: 1.5em; ${print ? "margin-top: 30%;" : "margin-top: 4em;"} }
.lb-testimonials-text blockquote.lb-quote { margin: 0 0 1.3em; font-size: 0.95em; }
.lb-testimonials-text blockquote.lb-quote p.lb-attribution { margin: 0.3em 0 1.1em; }
figure.lb-fullpage { margin: 0; text-align: center; }
figure.lb-fullpage img { max-width: 100%; ${print ? "" : "max-height: 95vh;"} }

/* --- an icon over a heading, an author under it --- */
.lb-head-icon { text-indent: 0; text-align: center; margin: 0 0 1em; line-height: 1; }
.lb-head-icon img { display: inline-block; ${print ? "max-height: 0.7in; max-width: 1.6in;" : "max-height: 4em; max-width: 60%;"} }
.lb-head-author { text-indent: 0; text-align: center; margin-top: 0.9em; }

.lb-unseen { ${print ? "visibility: hidden;" : ""} }
${print ? "" : ".lb-head-icon.lb-unseen { height: 2.4em; } .lb-head-icon.lb-unseen.lb-own { height: 4em; } .lb-empty-head, .lb-empty-head *, .lb-section-title.lb-unseen { border-color: transparent !important; background: none !important; } .lb-empty-head::before, .lb-empty-head::after, .lb-empty-head *::before, .lb-empty-head *::after { visibility: hidden; }"}
.lb-no-head { margin: 0 !important; padding: 0 !important; border: 0 !important; }

/* --- part pages --- */
.lb-part-head, .lb-volume .lb-part-head { text-align: center; ${print ? "padding-top: 32%;" : "margin-top: 3em;"} }
.lb-part-head .lb-label { text-indent: 0; text-align: center; font-variant: small-caps; letter-spacing: 0.2em; }
.lb-part-head .lb-subtitle { margin-top: 0.7em; text-indent: 0; text-align: center; font-style: italic; }
.lb-dedication h1.lb-section-title, .lb-epigraph h1.lb-section-title, .lb-copyright h1.lb-section-title { margin: 0 0 1em; }
.lb-part-head .lb-title { margin-top: 0.6em; font-size: 1.8em; }
.lb-volume .lb-part-head .lb-label { font-size: 1.35em; }

${lookCss(print)}
/* --- notes --- */
.lb-noteref { font-size: 0.7em; vertical-align: super; line-height: 0; }
aside.lb-note { font-size: 0.85em; margin: 0.4em 0; }
aside.lb-note p { text-indent: 0; }
h2.lb-en-head { font-size: 1em; font-weight: normal; font-style: italic; text-align: left; margin: 1.4em 0 0.5em; ${print ? "break-after: avoid;" : ""} }
.lb-en { font-size: 0.88em; line-height: 1.4; margin: 0 0 0.35em; text-indent: 0; text-align: left; }
.lb-en-n { text-decoration: none; margin-right: 0.25em; }
.lb-en-after { margin-top: 2em; }
section.lb-notes { margin-top: 2em; border-top: 0.5pt solid currentColor; padding-top: 0.6em; }
`;
}
