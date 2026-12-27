# Widows and Orphans

A book-formatting app for authors: import a Word manuscript, choose a book style,
and export a print-ready PDF and a valid EPUB 3 ebook from the same source.
Windows first, macOS and Linux too.

## Download (Windows)

Every push to `main` builds a Windows installer with GitHub Actions. Open the
repository's **Actions** tab, pick the latest green "Windows app" run, and download
**Widows-and-Orphans-Windows-installer** under *Artifacts* (a .zip holding the
`Setup .exe`). The app is not code-signed yet, so Windows SmartScreen may say
"Windows protected your PC": click **More info**, then **Run anyway**.

## The desktop app (`app/`)

Three panels, left to right:

- **Sidebar** with three tabs.
  - *Book*: title, subtitle, author, publisher and logo, language, ISBNs, copyright line;
    the project file (Save, Save as, Open project); print settings: every Amazon KDP trim
    size (17, grouped, with cm and hardcover availability), type size, line spacing,
    margins with a KDP minimum-margin check; chapter openings (all right, next page,
    first right then next, all left, alternate) and automatic numbering.
  - *Contents*: the navigator. Front matter, body and back matter as collapsible
    groups; volumes, parts and chapters nested; subheadings under chapters. Hover an
    entry for up/down (reorder) and left/right (outdent/indent: nest a chapter inside
    the part above it) arrows, and a settings button: type, title, subtitle, placement,
    numbering, include in contents, start page, picture/bleed/spread for image pages,
    delete. "+" adds pages to each group.
  - *Styles*: a template library (Harbour, Meridian, Linden, Ashby, Fieldbook);
    "Customise" makes your own copy (fonts, chapter heading, scene break, drop cap,
    small-caps lead-in, paragraph style, running heads, page numbers). Components
    (chapter headings and scene breaks) can be duplicated and edited and are reusable
    across templates. Custom templates are saved in the user's library and inside the
    book's project file.
- **Manuscript editor** (one section at a time) with a formatting toolbar: paragraph
  styles (body, headings, block quotation, verse, signature, attribution), bold, italic,
  underline, strikethrough, small caps, superscript, subscript, centre/right, lists,
  scene break, page break, footnotes, pictures with captions, tables, links, undo/redo.
  Typing gets typographic quotes and dashes.
- **Live preview**: one print page at a time by default, with a soft spine shadow on
  the inside edge and a "Left page / Right page" label; two-page spreads; or the ebook.
  It follows the caret, refreshes after a pause in typing, and clicking a paragraph in
  the preview jumps the editor there.

Projects are saved as `.wao` files (book, pictures and settings in one file); the Word
manuscript is never changed. Export PDF (Ctrl+P) and EPUB (Ctrl+E) as before.

Develop: `npm run app` (build and launch). Package: `npm run dist:win` (or `dist:mac`,
`dist:linux`). Smoke test (drives all three panels and both exports):
`xvfb-run node scripts/smoke-app.mjs samples/the-salt-road-styled.docx out/smoke`.

## The engine

The engine the app is built on:

```
DOCX ──► book model ──► HTML renderer ──┬─► print PDF  (Paged.js in Chromium)
         (one source)   + book style    └─► EPUB 3     (own writer, EPUBCheck-clean)
```

## What works today

- **Word import** (`src/import/docx.ts`): chapters, parts, prologue/epilogue,
  dedication, epigraph, copyright, acknowledgements, about the author; scene breaks
  (`***`, `* * *`, `#`, ornaments); italics, bold, small caps; footnotes; tables;
  lists; pictures with captions; verse. Works on well-styled manuscripts (Heading 1,
  Title, Quote...) and on hand-formatted ones (bold centred "Chapter One", tab indents,
  page breaks). Straight quotes, `--` and `...` become typographic quotes, dashes and
  ellipses.
- **Book model** (`src/model/types.ts`): format-independent; already has places for
  footnotes, tables, images, index terms and front/back matter.
- **Print PDF** (`src/export/pdf.ts`): all 17 Amazon KDP trim sizes (`src/export/trims.ts`);
  mirrored margins with gutter; running heads (author / title / chapter); page
  numbers starting at 1 with the first body page; chapter openers without heads;
  chapters on right-hand pages (per style); footnotes at the page foot; fonts
  embedded and subset; hyphenation (UK/US patterns); widow and orphan control;
  PDF title/author metadata.
- **EPUB 3** (`src/export/epub.ts`): one file per section, navigation document and
  landmarks, NCX for older readers, pop-up footnotes, embedded fonts, accessibility
  metadata. Validated with EPUBCheck 5.3 (0 errors, 0 warnings on all samples).
- **Two original styles** (`src/themes/`): *Harbour* (classic: Garamond, spelled-out
  chapter numbers, drop caps) and *Meridian* (contemporary: large numerals, tracked
  capitals, folios in the outer corner).

## Try it

Requires Node.js 20+, Google Chrome / Chromium / Microsoft Edge (for PDF), and
optionally Java + [EPUBCheck](https://github.com/w3c/epubcheck/releases) for validation.

```sh
npm install
npx tsx src/cli.ts samples/the-salt-road-styled.docx --style meridian --trim 5x8 --out out
EPUBCHECK_JAR=/path/to/epubcheck.jar npm run samples   # builds and checks every sample
```

For the command line, set `WIDOWS_ORPHANS_BROWSER` if Chrome/Edge is installed somewhere unusual.

## Samples

`samples/source/` holds an original sample novella (*The Salt Road*) and a feature
test (*Field Notes from Aldwick*). `npm run samples` turns them into a well-styled
DOCX, a deliberately messy DOCX and a feature DOCX, then builds PDFs and EPUBs
in both styles and several trim sizes.

## Roadmap

1. ~~Desktop shell with live preview~~ (done in 0.2).
2. ~~Three-panel editor: navigator, manuscript editor, live preview; templates~~ (done in 0.4).
   Next: drag-and-drop in the navigator, per-section undo history, picture scene breaks.
3. Print polish: facing-page balancing, baseline grid, bleed and images, roman
   folios for long front matter, KDP/IngramSpark presets, PDF/X output.
4. More: endnotes, index generation (model already has index terms), more styles,
   cover image in EPUB, DOCX re-export, Windows installer and code signing.

## Fonts

Bundled through `@fontsource` under the SIL Open Font License 1.1 (EB Garamond,
Crimson Pro, Cormorant Garamond), which allows embedding in commercial books and
software.

## Chapter icons

Most drawings in the icon library come from Lucide, under the ISC licence (some from
Feather, MIT), which allow commercial use. Their notice is in
`assets/icons/lucide-licence.txt` and goes into the app. To change the choice, edit and run
`scripts/make-icon-library.mjs`.

## Licence

Proprietary. All rights reserved.
