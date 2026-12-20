/**
 * DOCX -> Book importer.
 *
 * Step 1: mammoth turns the DOCX into clean semantic HTML. A style map plus a
 *         small document transform keep the signals we need (titles, quotes,
 *         verse, centred lines, page breaks, small caps).
 * Step 2: we walk that HTML and build the Book model, detecting chapters,
 *         parts, scene breaks and front/back matter. Detection works both for
 *         well-styled manuscripts (Heading 1 etc.) and for "manual" ones where
 *         the author typed "Chapter One" in bold, centred Normal text.
 */
import mammoth from "mammoth";
import JSZip from "jszip";
import { parseHTML } from "linkedom";
import { randomUUID } from "node:crypto";
import type {
  Asset, Block, Book, BookMeta, Footnote, Inline, Mark, Section, SectionKind, Matter, Text,
} from "../model/types.js";
import { plainText } from "../model/types.js";
import { smartQuotes, smartenText } from "./typography.js";

export interface ImportOptions {
  /** Convert straight quotes, -- and ... to typographic forms. Default true. */
  smartTypography?: boolean;
  /** Override metadata found in the document. */
  meta?: Partial<BookMeta>;
}

export interface ImportReport {
  warnings: string[];
  detected: { chapters: number; parts: number; sceneBreaks: number; footnotes: number; images: number; tables: number };
}

const STYLE_MAP = [
  "p[style-name='Title'] => p.lb-title:fresh",
  "p[style-name='Subtitle'] => p.lb-subtitle:fresh",
  "p[style-name='Author'] => p.lb-author:fresh",
  "p[style-name='Quote'] => blockquote > p:fresh",
  "p[style-name='Intense Quote'] => blockquote > p:fresh",
  "p[style-name='Block Text'] => blockquote > p:fresh",
  "p[style-name='Verse'] => p.lb-verse:fresh",
  "p[style-name='Poem'] => p.lb-verse:fresh",
  "p[style-name='Epigraph'] => p.lb-epigraph:fresh",
  "p[style-name='Dedication'] => p.lb-dedication:fresh",
  "p[style-name='LB Center'] => p.lb-center:fresh",
  "p[style-name='Image Caption'] => p.lb-caption:fresh",
  "p[style-name='Caption'] => p.lb-caption:fresh",
  "p[style-name='LB Right'] => p.lb-right:fresh",
  "small-caps => span.lb-sc",
  "u => span.lb-u",
  "strike => s",
];

const CHAPTER_RE = /^(chapter|ch\.)\s+([0-9ivxlcdm]+|[a-z-]+(?:[\s-][a-z]+)?)\s*(?:[:.\u2013\u2014-]\s*(.*))?$/i;
const PART_RE = /^(part|book|volume|vol\.)\s+([0-9ivxlcdm]+|[a-z-]+)\s*(?:[:.\u2013\u2014-]\s*(.*))?$/i;
const STANDALONE_RE = /^(prologue|epilogue|interlude|introduction|preface|foreword|afterword|postscript)\b\s*(?:[:.\u2013\u2014-]\s*(.*))?$/i;
const SCENE_BREAK_RE = /^[\s*#~•·⁂§◆◇❦❧✦+=_-]+$/u;
const NUMBER_WORDS = /^(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty)([\s-](one|two|three|four|five|six|seven|eight|nine))?$/i;

const FRONT_TITLES: Record<string, SectionKind> = {
  dedication: "dedication", epigraph: "epigraph", copyright: "copyright",
  contents: "toc", "table of contents": "toc",
};
const BACK_TITLES: Array<[RegExp, SectionKind]> = [
  [/^acknowledge?ments?$/i, "acknowledgements"],
  [/^about the author$/i, "about-author"],
  [/^(also by|books by|other books by)\b/i, "also-by"],
  [/^index$/i, "index"],
];
const TESTIMONIALS_RE = /^(praise( for\b.*)?|advance praise( for\b.*)?|testimonials|reviews|what (readers|people) are saying.*)$/i;
const BODY_STANDALONE = /^(prologue|epilogue|interlude)$/i;

export async function importDocx(input: Uint8Array, opts: ImportOptions = {}): Promise<{ book: Book; report: ImportReport }> {
  const smart = opts.smartTypography !== false;
  const warnings: string[] = [];
  const assets: Record<string, Asset> = {};
  let imageCount = 0;

  const buffer = Buffer.from(input);
  const result = await mammoth.convertToHtml(
    { buffer },
    {
      styleMap: STYLE_MAP,
      includeDefaultStyleMap: true,
      transformDocument: (doc: any) => paragraphTransform(markPageBreaks(doc)),
      convertImage: mammoth.images.imgElement(async (image: any) => {
        const data = await image.read();
        imageCount++;
        const ext = (image.contentType.split("/")[1] || "png").replace("jpeg", "jpg");
        const id = `img${imageCount}`;
        assets[id] = { id, mediaType: image.contentType, fileName: `${id}.${ext}`, data: new Uint8Array(data) };
        return { src: `asset:${id}` };
      }),
    },
  );
  for (const m of result.messages) {
    // Unmapped custom styles are common and harmless; keep the list short and readable.
    if (m.type === "warning" && !/Unrecognised (paragraph|run) style/.test(m.message)) warnings.push(m.message);
  }

  const meta = await readCoreProps(buffer);
  const { document } = parseHTML(`<!doctype html><html><body>${result.value}</body></html>`);
  const body = document.body;

  // ---- footnotes: mammoth appends <ol><li id="footnote-N"> ... </li></ol>
  const footnotes: Record<string, Footnote> = {};
  for (const li of Array.from(body.querySelectorAll('li[id^="footnote-"], li[id^="endnote-"]')) as any[]) {
    li.querySelectorAll('a[href^="#footnote-ref-"], a[href^="#endnote-ref-"]').forEach((a: any) => a.remove());
    const id = li.getAttribute("id");
    footnotes[id] = { id, blocks: blocksFrom(Array.from(li.childNodes), smart) };
    const ol = li.parentNode;
    li.remove();
    if (ol && ol.children.length === 0) ol.remove();
  }

  // ---- flatten top-level nodes into a stream of "items" we can classify
  const stream: Item[] = [];
  for (const node of Array.from(body.childNodes) as any[]) {
    if (node.nodeType !== 1) continue;
    const tag = node.tagName.toLowerCase();
    const raw: string = node.textContent || "";
    if (raw.includes(PAGE_BREAK)) {
      // Break before or after the paragraph's text?
      const before = raw.slice(0, raw.indexOf(PAGE_BREAK)).trim();
      const breakFirst = before === "";
      stripPageBreaks(node);
      if (breakFirst) stream.push({ kind: "pagebreak" });
      if ((node.textContent || "").trim() || node.querySelector("img")) stream.push({ kind: "node", node, tag });
      if (!breakFirst) stream.push({ kind: "pagebreak" });
      continue;
    }
    stream.push({ kind: "node", node, tag });
  }

  // ---- walk the stream, building sections
  const sections: Section[] = [];
  let current: Section | null = null;
  let pendingTitleFor: Section | null = null; // "Chapter 3" heading waiting for an optional title line
  let afterPageBreak = true;
  let prevWasTitle = false;
  const implicitSections = new Set<Section>(); // front-matter sections started without a heading
  let sceneBreaks = 0;
  let tables = 0;
  let sectionCounter = 0;
  const newId = () => `s${++sectionCounter}`;

  const startSection = (kind: SectionKind, matter: Matter, title?: string, label?: string): Section => {
    const s: Section = { id: newId(), kind, matter, title, label, inToc: kind !== "toc" && kind !== "copyright", blocks: [] };
    sections.push(s);
    current = s;
    return s;
  };

  for (const item of stream) {
    if (item.kind === "pagebreak") { afterPageBreak = true; continue; }
    const { node, tag } = item;
    const cls = node.getAttribute("class") || "";
    const text = normalizeSpace(node.textContent || "");
    const wasAfterBreak = afterPageBreak;
    afterPageBreak = false;

    // Document title block
    if (cls.includes("lb-title")) { meta.title = smart ? smartQuotes(text) : text; continue; }
    if (cls.includes("lb-subtitle")) { meta.subtitle = smart ? smartQuotes(text) : text; continue; }
    if (cls.includes("lb-author")) { meta.author = text.replace(/^by\s+/i, ""); continue; }

    const isHeading = /^h[1-6]$/.test(tag);
    const level = isHeading ? Number(tag[1]) : 0;
    const shortLine = text.length > 0 && text.length <= 70 && tag === "p";
    const looksEmphasised = shortLine && (cls.includes("lb-center") || isAllStrong(node) || wasAfterBreak);

    // ----- section-level headings (styled H1, or manual "Chapter One" lines)
    const lowerText = text.toLowerCase().replace(/[:.]$/, "");
    const candidate = level === 1 || (looksEmphasised && (CHAPTER_RE.test(text) || PART_RE.test(text) || STANDALONE_RE.test(text)
      || BODY_STANDALONE.test(text) || (!sections.some((x) => x.matter === "body") && TESTIMONIALS_RE.test(text)) || BACK_TITLES.some(([re]) => re.test(text)) || (!current && FRONT_TITLES[lowerText] !== undefined)));
    if (candidate) {
      const lower = text.toLowerCase().replace(/[:.]$/, "");
      const back = BACK_TITLES.find(([re]) => re.test(text));
      const bodyStarted = sections.some((s) => s.matter === "body");
      let m: RegExpMatchArray | null;
      if (!bodyStarted && TESTIMONIALS_RE.test(text)) {
        startSection("testimonials", "front", text).inToc = false;
        pendingTitleFor = null;
      } else if (!bodyStarted && FRONT_TITLES[lower]) {
        const kind = FRONT_TITLES[lower];
        startSection(kind, "front", kind === "toc" ? "Contents" : titleCase(text));
        pendingTitleFor = null;
      } else if (back && bodyStarted) {
        startSection(back[1], "back", text);
        pendingTitleFor = null;
      } else if ((m = text.match(PART_RE))) {
        const s = startSection(/^vol/i.test(m[1]) ? "volume" : "part", "body", m[3] ? tidy(m[3], smart) : undefined, normalizeLabel(m[2]));
        pendingTitleFor = m[3] ? null : s;
      } else if ((m = text.match(CHAPTER_RE))) {
        const s = startSection("chapter", "body", m[3] ? tidy(m[3], smart) : undefined, normalizeLabel(m[2]));
        pendingTitleFor = m[3] ? null : s;
      } else if ((m = text.match(STANDALONE_RE))) {
        const isBody = BODY_STANDALONE.test(m[1]);
        const kind: SectionKind = isBody ? "chapter" : "uncategorized";
        startSection(kind, isBody || bodyStarted ? "body" : "front", titleCase(m[1]), undefined);
        if (m[2]) current!.subtitle = tidy(m[2], smart);
        pendingTitleFor = null;
      } else if (level === 1) {
        // A styled Heading 1 with a plain title ("The Long Road") or a bare number ("7").
        if (/^\d+$/.test(text) || NUMBER_WORDS.test(text)) {
          const s = startSection("chapter", "body", undefined, normalizeLabel(text));
          pendingTitleFor = s;
        } else {
          startSection(bodyStarted || !back ? "chapter" : back[1], back && bodyStarted ? "back" : "body", tidy(text, smart));
          pendingTitleFor = null;
        }
      }
      continue;
    }

    // A chapter heading like "Chapter 3" may be followed by its title on the next line (H2 or short centred line).
    if (pendingTitleFor && text && (level === 2 || (shortLine && (cls.includes("lb-center") || isAllStrong(node))))) {
      pendingTitleFor.title = tidy(text, smart);
      pendingTitleFor = null;
      continue;
    }
    pendingTitleFor = null;

    // ----- content before any heading: implicit front matter
    // Implicit (un-headed) front matter: a change of kind (e.g. dedication line, then a quote) starts a new section.
    const implicit = current && implicitSections.has(current as Section) && !sections.some((s) => s.matter === "body");
    if (implicit && text && wasAfterBreak) current = null; // a page break separates dedication / epigraph / copyright
    if (implicit && text && current) {
      const cur = current as unknown as Section;
      const wantsEpigraph = tag === "blockquote" || cls.includes("lb-epigraph");
      const wantsCopyright = /©|copyright|all rights reserved/i.test(text);
      if ((wantsEpigraph && cur.kind !== "epigraph") || (wantsCopyright && cur.kind !== "copyright")) current = null;
    }
    if (!current) {
      if (!text && !node.querySelector("img")) continue;
      // Manually typed title page (no Title style): title, optional subtitle, "by Author".
      if (sections.length === 0 && shortLine && (cls.includes("lb-center") || isAllStrong(node))) {
        const t = text.toLowerCase();
        if (/^by\s+\S/i.test(text)) { meta.author ||= text.replace(/^by\s+/i, ""); prevWasTitle = false; continue; }
        if (!meta.title || meta.title.toLowerCase() === t) { meta.title ||= titleCase(text); prevWasTitle = true; continue; }
        if (prevWasTitle && !meta.subtitle) { meta.subtitle = tidy(text, smart); continue; }
        if (meta.subtitle?.toLowerCase() === t || meta.author?.toLowerCase() === t) continue;
      }
      prevWasTitle = false;
      const implicitSoFar = implicitSections.size;
      // Copyright-looking text, otherwise dedication (short) or epigraph (quote).
      if (/©|copyright|all rights reserved/i.test(text)) startSection("copyright", "front", "Copyright");
      else if (tag === "blockquote" || cls.includes("lb-epigraph")) startSection("epigraph", "front", "Epigraph");
      else if (cls.includes("lb-dedication") || (text.length < 120 && implicitSoFar === 0)) startSection("dedication", "front", "Dedication");
      else if (text.length < 300 && implicitSoFar >= 1 && !sections.some((s) => s.kind === "epigraph")) startSection("epigraph", "front", "Epigraph");
      else startSection("uncategorized", "front");
      current!.inToc = false;
      implicitSections.add(current!);
    }
    const sec = current!;
    if (sec.kind === "toc") continue; // we generate our own table of contents

    // ----- scene breaks
    if (tag === "p" && text && SCENE_BREAK_RE.test(text) && text.replace(/\s/g, "").length <= 12) {
      if (sec.blocks.length && sec.blocks[sec.blocks.length - 1].type !== "scene-break") {
        sec.blocks.push({ type: "scene-break" });
        sceneBreaks++;
      }
      continue;
    }
    if (tag === "hr") { sec.blocks.push({ type: "scene-break" }); sceneBreaks++; continue; }

    // Captions (Word "Caption" style) attach to the picture just before them.
    const lastBlock = sec.blocks[sec.blocks.length - 1];
    if (cls.includes("lb-caption") && lastBlock?.type === "figure") {
      lastBlock.caption = inlinesFrom(Array.from(node.childNodes), smart);
      continue;
    }
    if (tag === "table") tables++;
    const blocks = blocksFrom([node], smart);
    sec.blocks.push(...blocks);
  }

  // Group consecutive verse paragraphs into a Verse block happened in blocksFrom per node; merge neighbours here.
  for (const s of sections) s.blocks = mergeVerse(s.blocks);

  // Drop trailing scene breaks
  for (const s of sections) {
    while (s.blocks.length && s.blocks[s.blocks.length - 1].type === "scene-break") s.blocks.pop();
  }

  const finalMeta: BookMeta = {
    title: meta.title || "Untitled",
    subtitle: meta.subtitle,
    author: meta.author || "Unknown Author",
    language: meta.language || "en",
    identifier: meta.identifier || `urn:uuid:${randomUUID()}`,
    description: meta.description,
    date: meta.date,
    ...opts.meta,
  };

  const chapters = sections.filter((s) => s.kind === "chapter").length;
  if (chapters === 0) warnings.push("No chapters detected: use Heading 1 for chapter titles, or lines like \"Chapter One\".");

  return {
    book: { meta: finalMeta, sections, footnotes, assets },
    report: {
      warnings,
      detected: {
        chapters,
        parts: sections.filter((s) => s.kind === "part").length,
        sceneBreaks,
        footnotes: Object.keys(footnotes).length,
        images: Object.keys(assets).length,
        tables,
      },
    },
  };
}

// ======================================================================= helpers

/** Private-use character standing in for a Word page break while text passes through mammoth. */
const PAGE_BREAK = "\uE000";

function markPageBreaks(el: any): any {
  if (el && Array.isArray(el.children)) {
    el.children = el.children.map((c: any) =>
      c.type === "break" && c.breakType === "page" ? { type: "text", value: PAGE_BREAK, children: [] } : markPageBreaks(c));
  }
  return el;
}

const paragraphTransform = (mammoth as any).transforms.paragraph((p: any) => {
  if (!p.styleName || /^(normal|body text|first paragraph|default)/i.test(p.styleName)) {
    if (p.alignment === "center") return { ...p, styleName: "LB Center", styleId: "LBCenter" };
    if (p.alignment === "right") return { ...p, styleName: "LB Right", styleId: "LBRight" };
  }
  return p;
});

function stripPageBreaks(node: any) {
  const walker = (n: any) => {
    if (n.nodeType === 3) { if (n.textContent.includes(PAGE_BREAK)) n.textContent = n.textContent.split(PAGE_BREAK).join(""); return; }
    for (const c of Array.from(n.childNodes)) walker(c);
  };
  walker(node);
}

type Item = { kind: "pagebreak" } | { kind: "node"; node: any; tag: string };

function normalizeSpace(s: string) {
  return s.replace(/[\s\u00a0]+/g, " ").trim();
}

function tidy(s: string, smart: boolean) {
  const t = normalizeSpace(s);
  return smart ? smartQuotes(smartenText(t)) : t;
}

function titleCase(s: string) {
  return s.replace(/[:.]$/, "").toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

function normalizeLabel(l: string) {
  return /^\d+$/.test(l) ? l : /^[ivxlcdm]+$/i.test(l) ? l.toUpperCase() : titleCase(l);
}

function isAllStrong(node: any): boolean {
  const text = normalizeSpace(node.textContent || "");
  if (!text) return false;
  const strong = Array.from(node.querySelectorAll("strong") as any[]).map((n: any) => n.textContent).join("");
  return normalizeSpace(strong) === text;
}

/** Convert a list of HTML nodes to model blocks. */
function blocksFrom(nodes: any[], smart: boolean): Block[] {
  const out: Block[] = [];
  for (const node of nodes) {
    if (node.nodeType === 3) {
      if (node.textContent.trim()) out.push({ type: "paragraph", content: inlinesFrom([node], smart) });
      continue;
    }
    if (node.nodeType !== 1) continue;
    const tag = node.tagName.toLowerCase();
    const cls = node.getAttribute("class") || "";
    switch (tag) {
      case "p": {
        const img = node.querySelector("img");
        const content = inlinesFrom(Array.from(node.childNodes), smart);
        const text = plainText(content);
        if (img && !text) {
          const src = img.getAttribute("src") || "";
          out.push({ type: "figure", assetId: src.replace(/^asset:/, ""), alt: img.getAttribute("alt") || "" });
          break;
        }
        if (!text && !content.some((i) => i.type === "footnote-ref")) break;
        if (cls.includes("lb-verse")) { out.push({ type: "verse", lines: splitLines(content) }); break; }
        const role = cls.includes("lb-center") ? "centered" : cls.includes("lb-right") ? "right" : undefined;
        out.push(role ? { type: "paragraph", content, role } : { type: "paragraph", content });
        break;
      }
      case "h2": case "h3": case "h4": case "h5": case "h6": {
        const level = Math.min(4, Math.max(2, Number(tag[1]))) as 2 | 3 | 4;
        out.push({ type: "heading", level, content: inlinesFrom(Array.from(node.childNodes), smart) });
        break;
      }
      case "h1":
        out.push({ type: "heading", level: 2, content: inlinesFrom(Array.from(node.childNodes), smart) });
        break;
      case "blockquote": {
        // Lines starting with a dash are attributions ("— Harbour saying").
        const inner = blocksFrom(Array.from(node.childNodes), smart).map((b) =>
          b.type === "paragraph" && !b.role && /^[\u2014\u2013-]/.test(plainText(b.content)) ? { ...b, role: "attribution" as const } : b);
        out.push({ type: "blockquote", blocks: inner });
        break;
      }
      case "ul": case "ol":
        out.push({
          type: "list", ordered: tag === "ol",
          items: (Array.from(node.children) as any[]).filter((li) => li.tagName.toLowerCase() === "li")
            .map((li) => {
              const hasBlocks = Array.from(li.children as any[]).some((c: any) => /^(p|ul|ol|blockquote|table)$/i.test(c.tagName));
              return hasBlocks ? blocksFrom(Array.from(li.childNodes), smart) : [{ type: "paragraph", content: inlinesFrom(Array.from(li.childNodes), smart) } as Block];
            }),
        });
        break;
      case "table": {
        const rows = (Array.from(node.querySelectorAll("tr")) as any[]).map((tr) =>
          (Array.from(tr.children) as any[]).map((td) => ({
            blocks: td.querySelector("p") ? blocksFrom(Array.from(td.childNodes), smart) : [{ type: "paragraph", content: inlinesFrom(Array.from(td.childNodes), smart) } as Block],
            colSpan: Number(td.getAttribute("colspan")) || undefined,
            rowSpan: Number(td.getAttribute("rowspan")) || undefined,
          })));
        const headerRows = node.querySelectorAll("thead tr").length || (node.querySelector("tr th") ? 1 : 0);
        out.push({ type: "table", rows, headerRows });
        break;
      }
      case "hr":
        out.push({ type: "scene-break" });
        break;
      default:
        out.push(...blocksFrom(Array.from(node.childNodes), smart));
    }
  }
  return out;
}

function splitLines(content: Inline[]): Inline[][] {
  const lines: Inline[][] = [[]];
  for (const i of content) {
    if (i.type === "line-break") lines.push([]);
    else lines[lines.length - 1].push(i);
  }
  return lines;
}

function mergeVerse(blocks: Block[]): Block[] {
  const out: Block[] = [];
  for (const b of blocks) {
    const prev = out[out.length - 1];
    if (b.type === "verse" && prev?.type === "verse") prev.lines.push([], ...b.lines); // empty line = stanza break
    else out.push(b);
  }
  return out;
}

/** Convert inline HTML to model inlines, carrying marks down the tree. */
function inlinesFrom(nodes: any[], smart: boolean): Inline[] {
  const out: Inline[] = [];
  const walk = (n: any, marks: Mark[], href?: string) => {
    if (n.nodeType === 3) {
      const t = (n.textContent as string).replace(/[\t\n\r]+/g, " ");
      if (t) out.push({ type: "text", text: t, ...(marks.length ? { marks: [...marks] } : {}), ...(href ? { href } : {}) });
      return;
    }
    if (n.nodeType !== 1) return;
    const tag = n.tagName.toLowerCase();
    const cls = n.getAttribute("class") || "";
    if (tag === "br") { out.push({ type: "line-break" }); return; }
    if (tag === "img") return;
    if (tag === "sup") {
      const a = n.querySelector('a[href^="#footnote-"], a[href^="#endnote-"]');
      if (a) { out.push({ type: "footnote-ref", id: a.getAttribute("href").slice(1) }); return; }
    }
    if (tag === "a" && (n.getAttribute("id") || "").startsWith("_")) {
      // bookmark anchors from Word: keep the text, drop the anchor
    }
    const add: Mark[] = [];
    if (tag === "em" || tag === "i") add.push("italic");
    if (tag === "strong" || tag === "b") add.push("bold");
    if (tag === "sup") add.push("superscript");
    if (tag === "sub") add.push("subscript");
    if (tag === "s") add.push("strike");
    if (cls.includes("lb-sc")) add.push("small-caps");
    if (cls.includes("lb-u")) add.push("underline");
    const link = tag === "a" && /^(https?:|mailto:)/.test(n.getAttribute("href") || "") ? n.getAttribute("href") : href;
    for (const c of Array.from(n.childNodes)) walk(c, [...marks, ...add.filter((m) => !marks.includes(m))], link);
  };
  for (const n of nodes) walk(n, []);

  // trim leading/trailing whitespace of the paragraph (tabs/spaces used as manual indents)
  const firstText = out.find((i) => i.type === "text") as Text | undefined;
  if (firstText) firstText.text = firstText.text.replace(/^\s+/, "");
  const lastText = [...out].reverse().find((i) => i.type === "text") as Text | undefined;
  if (lastText) lastText.text = lastText.text.replace(/\s+$/, "");
  // collapse runs of spaces (double spaces after full stops etc.)
  for (const i of out) if (i.type === "text") i.text = i.text.replace(/ {2,}/g, " ");

  if (smart) {
    let prev = "";
    for (const i of out) {
      if (i.type !== "text") continue;
      i.text = smartQuotes(smartenText(i.text), prev);
      prev = i.text.slice(-1);
    }
  }
  return out.filter((i) => i.type !== "text" || i.text.length > 0);
}

async function readCoreProps(buffer: Buffer): Promise<Partial<BookMeta>> {
  try {
    const zip = await JSZip.loadAsync(buffer);
    const xml = await zip.file("docProps/core.xml")?.async("string");
    if (!xml) return {};
    const get = (tag: string) => {
      const m = xml.match(new RegExp(`<${tag}[^>]*>([^<]*)</${tag}>`));
      return m ? decodeXml(m[1]).trim() || undefined : undefined;
    };
    return { title: get("dc:title"), author: get("dc:creator"), language: get("dc:language"), description: get("dc:description") };
  } catch {
    return {};
  }
}

function decodeXml(s: string) {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
}
