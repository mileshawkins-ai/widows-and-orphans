/**
 * DOCX -> Book importer.
 *
 * Step 1: paragraphs.ts reads every paragraph's look, breaks and numbering from the DOCX,
 *         and recognise.ts works out the structure from them: chapters, parts, front and
 *         back matter, subheadings, scene breaks.
 * Step 2: mammoth turns the DOCX into clean semantic HTML. A style map plus a small document
 *         transform keep the signals we need (quotes, verse, centred lines, small caps).
 * Step 3: we walk that HTML and pour it into the sections that were found.
 */
import mammoth from "mammoth";
import JSZip from "jszip";
import { parseHTML } from "linkedom";
import { randomUUID } from "node:crypto";
import type {
  Asset, Block, Book, BookMeta, Footnote, Inline, Mark, Section, Text,
} from "../model/types.js";
import { plainText } from "../model/types.js";
import { MARK, readParagraphs, type Para } from "./paragraphs.js";
import { recognise, type Plan } from "./recognise.js";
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
  "p[style-name='LB Quote'] => blockquote > p:fresh",
  "p[style-name='LB Attribution'] => blockquote > p.lb-attribution:fresh",
  "p[style-name='LB Verse'] => p.lb-verse:fresh",
  "p[style-name='LB Center'] => p.lb-center:fresh",
  "p[style-name='LB Right'] => p.lb-right:fresh",
  "p[style-name='LB Caption'] => p.lb-caption:fresh",
  "r[style-name='Vellum Small Caps'] => span.lb-sc",
  "small-caps => span.lb-sc",
  "u => span.lb-u",
  "strike => s",
];

/** Word, publisher and Vellum style names for the kinds of text we keep apart. */
const TEXT_STYLES: [RegExp, string][] = [
  [/attribution|^quote source$/, "LB Attribution"],
  [/verse|^poem|^poetry|^lyrics?$/, "LB Verse"],
  [/quote|quotation|^block text$|^extract$|^epigraph/, "LB Quote"],
  [/caption/, "LB Caption"],
  [/centered text|centred text/, "LB Center"],
];

export async function importDocx(input: Uint8Array, opts: ImportOptions = {}): Promise<{ book: Book; report: ImportReport }> {
  const smart = opts.smartTypography !== false;
  const warnings: string[] = [];
  const assets: Record<string, Asset> = {};
  let imageCount = 0;

  const { marked, paras } = await readParagraphs(input);
  const meta = await readCoreProps(Buffer.from(input));
  const plan = recognise(paras, meta);
  warnings.push(...plan.warnings);

  const buffer = Buffer.from(marked);
  const result = await mammoth.convertToHtml(
    { buffer },
    {
      styleMap: STYLE_MAP,
      includeDefaultStyleMap: true,
      transformDocument: (doc: any) => paragraphTransform(doc, paras, plan),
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

  // ---- pour the text into the sections
  const sections: Section[] = plan.sections.map((p, i) => ({
    id: `s${i + 1}`, kind: p.kind, matter: p.matter,
    title: p.title === undefined ? undefined : tidy(p.title, smart),
    label: p.label,
    ...(p.subtitle ? { subtitle: tidy(p.subtitle, smart) } : {}),
    ...(p.numbered === undefined ? {} : { numbered: p.numbered }),
    inToc: p.inToc ?? true,
    blocks: [],
  }));
  const sectionAt = (index: number) => { let k = -1; while (k + 1 < plan.sections.length && plan.sections[k + 1].start <= index) k++; return k; };
  let sceneBreaks = 0;
  let tables = 0;
  let last = 0; // paragraph reached so far, for nodes without a mark
  const sceneBreak = (s: Section, plain?: boolean) => {
    if (!s.blocks.length || s.blocks[s.blocks.length - 1].type === "scene-break") return;
    s.blocks.push(plain ? { type: "scene-break", plain } : { type: "scene-break" });
    sceneBreaks++;
  };

  for (const { node, index } of units(body)) {
    last = index ?? last;
    const role = index === undefined ? undefined : plan.roles.get(index);
    let k = sectionAt(last);
    const picture = plan.sections[k]?.picture;
    const img = node.querySelector("img");
    if (index !== undefined && index === plan.cover && img) { meta.cover = assetOf(img); continue; }
    if (picture !== undefined && picture === index && img) {
      sections[k].image = { assetId: assetOf(img), alt: img.getAttribute("alt") || "", bleed: false, spread: false };
      continue;
    }
    if (role?.as === "skip") continue;
    if (k < 0) {
      // Text before the first section found.
      if (!normalizeSpace(node.textContent || "") && !img) continue;
      if (sections[0]?.id !== "s0") {
        sections.unshift({ id: "s0", kind: "uncategorized", matter: "front", inToc: false, blocks: [] });
        plan.sections.unshift({ start: last, kind: "uncategorized", matter: "front" });
      }
      k = 0;
    }
    const sec = sections[k];
    if (role?.as === "internal-number") { sec.blocks.push({ type: "internal-number" }); continue; }
    if (role?.as === "scene-break") {
      sceneBreak(sec, role.plain);
      if (!role.plain) continue;
    }
    if (node.tagName.toLowerCase() === "hr") { sceneBreak(sec); continue; }

    // Captions (Word "Caption" style) attach to the picture just before them.
    const lastBlock = sec.blocks[sec.blocks.length - 1];
    if ((node.getAttribute("class") || "").includes("lb-caption") && lastBlock?.type === "figure") {
      lastBlock.caption = inlinesFrom(Array.from(node.childNodes), smart);
      continue;
    }
    if (node.tagName.toLowerCase() === "table") tables++;
    sec.blocks.push(...blocksFrom([node], smart));
  }

  // Group consecutive verse paragraphs into a Verse block happened in blocksFrom per node; merge neighbours here.
  for (const s of sections) s.blocks = mergeQuotes(mergeVerse(s.blocks));

  // Drop trailing scene breaks
  for (const s of sections) {
    while (s.blocks.length && s.blocks[s.blocks.length - 1].type === "scene-break") s.blocks.pop();
  }

  const finalMeta: BookMeta = {
    title: plan.title ? tidy(plan.title, smart) : "Untitled",
    subtitle: plan.subtitle ? tidy(plan.subtitle, smart) : undefined,
    author: plan.author || "Unknown Author",
    language: meta.language || "en",
    identifier: meta.identifier || `urn:uuid:${randomUUID()}`,
    description: meta.description,
    date: meta.date,
    ...(meta.cover ? { cover: meta.cover } : {}),
    ...opts.meta,
  };

  const chapters = sections.filter((s) => s.kind === "chapter").length;
  if (chapters === 0) warnings.push("No chapters were found. Give chapter titles the Heading 1 style in Word, or type them as \"Chapter One\", then import again.");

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

/** The paragraph number in a node's first bookmark (see paragraphs.ts). */
function markOf(node: any): number | undefined {
  const a = node.querySelector(`a[id^="${MARK}"]`);
  return a ? Number(a.getAttribute("id").slice(MARK.length)) : undefined;
}

/** Top-level nodes with their paragraph numbers; quotes and lists are cut up so each piece belongs to one paragraph. */
function units(body: any): { node: any; index?: number }[] {
  const out: { node: any; index?: number }[] = [];
  for (const node of Array.from(body.children) as any[]) {
    if (/^blockquote$/i.test(node.tagName) && node.children.length > 1) {
      for (const child of Array.from(node.children) as any[]) {
        const shell = node.cloneNode(false);
        const index = markOf(child);
        shell.appendChild(child);
        out.push({ node: shell, index });
      }
    } else out.push({ node, index: markOf(node) });
  }
  for (const a of Array.from(body.querySelectorAll(`a[id^="${MARK}"]`)) as any[]) a.remove();
  for (const { node } of out) for (const a of Array.from(node.querySelectorAll(`a[id^="${MARK}"]`)) as any[]) a.remove();
  return out;
}

const assetOf = (img: any): string => (img.getAttribute("src") || "").replace(/^asset:/, "");

/** Give each paragraph the style our style map knows, following the plan. */
function paragraphTransform(doc: any, paras: Para[], plan: Plan): any {
  const info = new Map(paras.map((p) => [p.index, p]));
  return (mammoth as any).transforms.paragraph((p: any) => {
    const name: string | undefined = p.children.find((c: any) => c.type === "bookmarkStart" && c.name?.startsWith(MARK))?.name;
    const para = name ? info.get(Number(name.slice(MARK.length))) : undefined;
    if (!para) return p; // footnotes
    const as = (styleName: string | null, extra: object = {}) => ({ ...p, styleName, styleId: styleName && styleName.replace(/ /g, ""), ...extra });
    const role = plan.roles.get(para.index);
    if (role?.as === "subheading") {
      const plain = (c: any): any => (c.type === "run" ? { ...c, isBold: false } : c.children ? { ...c, children: c.children.map(plain) } : c);
      return as(`Heading ${role.level}`, { numbering: null, children: p.children.map(plain) });
    }
    if (role?.as === "quote") return as("LB Quote", { numbering: null });
    if (role && !(role.as === "scene-break" && role.plain)) return as(null, { numbering: null });
    if (p.numbering) return as(null);
    const style = TEXT_STYLES.find(([re]) => re.test(para.style))?.[1];
    if (style) return as(style);
    return as(para.align === "center" ? "LB Center" : para.align === "right" ? "LB Right" : null);
  })(doc);
}

function normalizeSpace(s: string) {
  return s.replace(/[\s\u00a0]+/g, " ").trim();
}

function tidy(s: string, smart: boolean) {
  const t = normalizeSpace(s);
  return smart ? smartQuotes(smartenText(t)) : t;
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
        const role = cls.includes("lb-attribution") ? "attribution" : cls.includes("lb-center") ? "centered" : cls.includes("lb-right") ? "right" : undefined;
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

/** Quoted paragraphs that follow each other are one quotation. */
function mergeQuotes(blocks: Block[]): Block[] {
  const out: Block[] = [];
  for (const b of blocks) {
    const prev = out[out.length - 1];
    if (b.type === "blockquote" && prev?.type === "blockquote") prev.blocks.push(...b.blocks);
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
