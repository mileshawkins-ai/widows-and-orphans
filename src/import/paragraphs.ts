/**
 * Reads what mammoth leaves out of a DOCX: for every paragraph its text, outline level,
 * look (size, bold, centred...), page and section breaks, automatic numbers and indents,
 * with Word's styles resolved. The recogniser (recognise.ts) works on this list.
 *
 * Each paragraph also gets an invisible bookmark ("wao-p-12") in a copy of the file, which
 * mammoth carries into its HTML, so both views of the manuscript can be matched up.
 */
import JSZip from "jszip";
import { DOMParser } from "linkedom";

export interface Para {
  /** Position in the document; also the number in its bookmark. */
  index: number;
  /** Text with Word's automatic number in front, if it has one; line breaks are "\n". */
  text: string;
  /** Automatic number or bullet, e.g. "Chapter 1" or "2."; also at the start of `text`. */
  autoNumber: string;
  /** Style name, lower case ("heading 1", "chapter title"). */
  style: string;
  /** Style names it builds on, nearest first. */
  basedOn: string[];
  /** Outline level, 1 = top; undefined for body text. */
  level?: number;
  /** Type size (pt) of most of its text. */
  size: number;
  bold: boolean;
  italic: boolean;
  /** All capitals, typed or formatted. */
  caps: boolean;
  align: "left" | "center" | "right";
  /** Indented from both margins (inches of the smaller indent). */
  inset: number;
  /** Starts on a new page (page break, section break, or "page break before"). */
  newPage: boolean;
  /** Blank paragraphs directly above. */
  blanksAbove: number;
  empty: boolean;
  inTable: boolean;
  /** Part of a bulleted or numbered list. */
  list: boolean;
  /** Belongs to a contents list made by Word. */
  toc: boolean;
  /** Largest picture, in inches. */
  picture?: { width: number; height: number };
}

export const MARK = "wao-p-";

interface Props {
  size?: number; bold?: boolean; italic?: boolean; caps?: boolean;
  align?: string; left?: number; right?: number; pageBreakBefore?: boolean;
  level?: number; numId?: string; ilvl?: number;
}
interface Style extends Props { name: string; basedOn?: string }
interface NumLevel { fmt: string; text: string; start: number }

const kids = (el: any, tag?: string): any[] => (el ? Array.from(el.children as any[]).filter((c: any) => !tag || c.tagName === tag) : []);
const kid = (el: any, tag: string): any => kids(el, tag)[0];
const val = (el: any): string | undefined => el?.getAttribute("w:val") ?? undefined;
const on = (el: any): boolean | undefined => (el ? !/^(0|false|off|none)$/i.test(val(el) ?? "") : undefined);
const inches = (v: string | null | undefined) => (v && /^-?\d+$/.test(v) ? Number(v) / 1440 : undefined);
const defined = (p: Props): Props => Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined));

function runProps(rPr: any): Props {
  const sz = Number(val(kid(rPr, "w:sz")));
  return defined({ size: sz ? sz / 2 : undefined, bold: on(kid(rPr, "w:b")), italic: on(kid(rPr, "w:i")), caps: on(kid(rPr, "w:caps")) });
}

function paraProps(pPr: any): Props {
  const ind = kid(pPr, "w:ind"), num = kid(pPr, "w:numPr"), lvl = val(kid(pPr, "w:outlineLvl"));
  return defined({
    align: val(kid(pPr, "w:jc")),
    left: inches(ind?.getAttribute("w:left") ?? ind?.getAttribute("w:start")),
    right: inches(ind?.getAttribute("w:right") ?? ind?.getAttribute("w:end")),
    pageBreakBefore: on(kid(pPr, "w:pageBreakBefore")),
    level: lvl === undefined ? undefined : Number(lvl) + 1,
    numId: val(kid(num, "w:numId")),
    ilvl: num ? Number(val(kid(num, "w:ilvl")) ?? 0) : undefined,
  });
}

export async function readParagraphs(input: Uint8Array): Promise<{ marked: Uint8Array; paras: Para[] }> {
  const zip = await JSZip.loadAsync(input);
  const text = async (path: string) => (await zip.file(path)?.async("string")) ?? "";
  const rels = await text("_rels/.rels");
  const target = rels.match(/<Relationship\b[^>]*officeDocument"[^>]*>/)?.[0].match(/Target="\/?([^"]+)"/)?.[1];
  const docPath = target && zip.file(target) ? target : "word/document.xml";
  const dir = docPath.slice(0, docPath.lastIndexOf("/") + 1);

  let n = 0;
  const xml = (await text(docPath)).replace(/<w:p(\s[^>]*)?\/?>/g, (tag) => {
    const mark = `<w:bookmarkStart w:id="${900000 + n}" w:name="${MARK}${n++}"/>`;
    return tag.endsWith("/>") ? `${tag.slice(0, -2)}>${mark}</w:p>` : tag + mark;
  });
  zip.file(docPath, xml);

  const parse = (s: string): any => new DOMParser().parseFromString(s || "<none/>", "text/xml").documentElement;
  const { styles, defaults, normal } = readStyles(parse(await text(`${dir}styles.xml`)));
  const numbering = readNumbering(parse(await text(`${dir}numbering.xml`)));
  const paras = walkBody(kid(parse(xml), "w:body"), styles, defaults, normal, numbering);
  return { marked: await zip.generateAsync({ type: "uint8array" }), paras };
}

function readStyles(root: any) {
  const styles = new Map<string, Style>();
  let normal = "";
  for (const s of kids(root, "w:style")) {
    if (s.getAttribute("w:type") !== "paragraph") continue;
    const id = s.getAttribute("w:styleId") ?? "";
    if (/^(1|true|on)$/.test(s.getAttribute("w:default") ?? "")) normal = id;
    const name = (val(kid(s, "w:name")) ?? id).toLowerCase();
    const props = { ...paraProps(kid(s, "w:pPr")), ...runProps(kid(s, "w:rPr")) };
    const h = name.match(/^heading (\d)$/);
    if (h && props.level === undefined) props.level = Number(h[1]);
    styles.set(id, { ...props, name, basedOn: val(kid(s, "w:basedOn")) });
  }
  const defaults = runProps(kid(kid(kid(root, "w:docDefaults"), "w:rPrDefault"), "w:rPr"));
  return { styles, defaults, normal };
}

function readNumbering(root: any) {
  const abstract = new Map<string, Map<number, NumLevel>>();
  for (const a of kids(root, "w:abstractNum")) {
    abstract.set(a.getAttribute("w:abstractNumId"), new Map(kids(a, "w:lvl").map((l) => [
      Number(l.getAttribute("w:ilvl")),
      { fmt: val(kid(l, "w:numFmt")) ?? "decimal", text: val(kid(l, "w:lvlText")) ?? "", start: Number(val(kid(l, "w:start")) ?? 1) },
    ])));
  }
  const nums = new Map<string, { id: string; levels: Map<number, NumLevel> }>();
  for (const x of kids(root, "w:num")) {
    const id = val(kid(x, "w:abstractNumId")) ?? "";
    nums.set(x.getAttribute("w:numId"), { id, levels: abstract.get(id) ?? new Map() });
  }
  return nums;
}

const ROMAN: [number, string][] = [[1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]];
export function toRoman(n: number): string {
  let out = "";
  for (const [v, r] of ROMAN) while (n >= v) { out += r; n -= v; }
  return out;
}
const ONES = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

function formatNumber(n: number, fmt: string): string {
  switch (fmt) {
    case "upperRoman": return toRoman(n);
    case "lowerRoman": return toRoman(n).toLowerCase();
    case "upperLetter": return String.fromCharCode(64 + ((n - 1) % 26) + 1);
    case "lowerLetter": return String.fromCharCode(96 + ((n - 1) % 26) + 1);
    case "cardinalText": return n < 20 ? ONES[n] : n < 100 ? TENS[Math.floor(n / 10)] + (n % 10 ? `-${ONES[n % 10]}` : "") : String(n);
    default: return String(n);
  }
}

function walkBody(body: any, styles: Map<string, Style>, defaults: Props, normal: string, numbering: ReturnType<typeof readNumbering>): Para[] {
  const out: Para[] = [];
  const counters = new Map<string, number[]>();
  let breakPending = true; // the document itself starts a page
  let blanks = 0;
  let index = 0;
  const sectionTypes = (Array.from(body?.querySelectorAll("w\\:sectPr") ?? []) as any[]).map((x) => val(kid(x, "w:type")) ?? "nextPage");
  let section = 0;
  let tocField = 0; // depth inside Word's TOC field

  const styleChain = (id: string): Style[] => {
    const chain: Style[] = [];
    for (let s = styles.get(id); s && !chain.includes(s); s = styles.get(s.basedOn ?? "")) chain.push(s);
    return chain;
  };

  const autoNumber = (numId: string | undefined, ilvl: number): string => {
    const num = numId && numId !== "0" ? numbering.get(numId) : undefined;
    const level = num?.levels.get(ilvl);
    if (!num || !level) return "";
    const c = counters.get(num.id) ?? [];
    counters.set(num.id, c);
    c[ilvl] = (c[ilvl] ?? level.start - 1) + 1;
    c.length = ilvl + 1; // deeper levels start again
    if (level.fmt === "bullet") return "\u2022";
    if (level.fmt === "none") return level.text.replace(/%\d/g, "").trim();
    return level.text.replace(/%(\d)/g, (_, d) => {
      const l = Number(d) - 1;
      return formatNumber(c[l] ?? num.levels.get(l)?.start ?? 1, num.levels.get(l)?.fmt ?? "decimal");
    }).trim();
  };

  const paragraph = (p: any, inTable: boolean, inTocBox: boolean) => {
    const me = index++;
    const pPr = kid(p, "w:pPr");
    const chain = styleChain(val(kid(pPr, "w:pStyle")) ?? normal);
    const base: Props = Object.assign({ size: 10 }, defaults, ...[...chain].reverse().map(defined as (s: Style) => Props));
    const props: Props = { ...base, ...paraProps(pPr) };

    let str = "";
    let breakBefore = false, breakAfter = false;
    let toc = inTocBox || tocField > 0;
    let picture: Para["picture"];
    const sizes = new Map<number, number>();
    let chars = 0, bold = 0, italic = 0, caps = 0;

    const run = (r: any) => {
      const rp = { ...base, ...runProps(kid(r, "w:rPr")) };
      let t = "";
      for (const c of kids(r)) {
        switch (c.tagName) {
          case "w:t": t += c.textContent; break;
          case "w:tab": t += "\t"; break;
          case "w:noBreakHyphen": t += "-"; break;
          case "w:cr": t += "\n"; break;
          case "w:br":
            if (c.getAttribute("w:type") === "page") { if ((str + t).trim() || picture) breakAfter = true; else breakBefore = true; }
            else if (c.getAttribute("w:type") !== "column") t += "\n";
            break;
          case "w:fldChar": if (tocField && c.getAttribute("w:fldCharType") === "begin") tocField++; else if (tocField && c.getAttribute("w:fldCharType") === "end") tocField--; break;
          case "w:instrText": if (!tocField && /^\s*TOC\b/.test(c.textContent)) { tocField = 1; toc = true; } break;
          case "w:drawing": case "w:pict": case "w:object": case "mc:AlternateContent": {
            const e = c.querySelector("wp\\:extent");
            const style = c.querySelector("v\\:shape")?.getAttribute("style") ?? "";
            const pt = (k: string) => Number(style.match(new RegExp(`(?:^|;)\\s*${k}:([\\d.]+)pt`))?.[1] ?? 0) / 72;
            if (!c.querySelector("a\\:blip, v\\:imagedata")) break; // a drawn shape or text box
            const size = e ? { width: Number(e.getAttribute("cx")) / 914400, height: Number(e.getAttribute("cy")) / 914400 } : { width: pt("width"), height: pt("height") };
            if (!picture || size.height > picture.height) picture = size;
            break;
          }
        }
      }
      str += t;
      const len = t.replace(/\s/g, "").length;
      if (!len) return;
      chars += len;
      if (rp.bold) bold += len;
      if (rp.italic) italic += len;
      if (rp.caps) caps += len;
      sizes.set(rp.size!, (sizes.get(rp.size!) ?? 0) + len);
    };
    const inline = (el: any) => {
      for (const c of kids(el)) {
        if (c.tagName === "w:r") run(c);
        else if (/^w:(hyperlink|ins|moveTo|smartTag|sdt|sdtContent|fldSimple|bdo|dir|customXml)$/.test(c.tagName)) inline(c);
      }
    };
    inline(p);

    const own = str.replace(/[^\S\n]+/g, (s) => (s.includes("\t") ? "\t" : " ")).trim();
    const number = own ? autoNumber(props.numId, props.ilvl ?? 0) : "";
    const text = number && number !== "\u2022" ? `${number} ${own}` : own;
    const empty = !own && !picture;
    if (props.pageBreakBefore) breakBefore = true;
    if (breakBefore) breakPending = true;
    const names = chain.map((s) => s.name);
    out.push({
      index: me, text, autoNumber: number, style: names[0] ?? "", basedOn: names.slice(1),
      level: props.level && props.level <= 9 ? props.level : undefined,
      size: [...sizes].sort((a, b) => b[1] - a[1])[0]?.[0] ?? props.size!,
      bold: chars > 0 && bold >= chars * 0.95, italic: chars > 0 && italic >= chars * 0.95,
      caps: chars > 0 && (caps >= chars * 0.95 || (/\p{Lu}/u.test(own) && own === own.toUpperCase() && own !== own.toLowerCase())),
      align: props.align === "center" ? "center" : props.align === "right" || props.align === "end" ? "right" : "left",
      inset: Math.min(props.left ?? 0, props.right ?? 0),
      newPage: !empty && !inTable && breakPending, blanksAbove: blanks,
      empty, inTable, list: !!number, toc: toc || names.some((s) => /^toc( |$)/.test(s)), picture,
    });
    if (empty) blanks++; else { blanks = 0; if (!inTable) breakPending = false; }
    if (breakAfter) breakPending = true;
    const sect = kid(pPr, "w:sectPr");
    // How a section begins is stored with that section, i.e. in the next "section properties".
    if (sect && sectionTypes[++section] !== "continuous") breakPending = true;
  };

  const blocks = (el: any, inTable: boolean, inToc: boolean) => {
    for (const c of kids(el)) {
      if (c.tagName === "w:p") {
        paragraph(c, inTable, inToc);
        // Paragraphs inside text boxes have bookmarks too: keep the count in step.
        index += c.querySelectorAll("w\\:p").length;
      } else if (c.tagName === "w:tbl") {
        for (const cell of Array.from(c.querySelectorAll("w\\:tr > w\\:tc")) as any[]) if (cell.closest("w\\:tbl") === c) blocks(cell, true, inToc);
        blanks = 0; breakPending = false;
      } else if (c.tagName === "w:sdt") {
        const gallery = c.querySelector("w\\:docPartGallery");
        blocks(kid(c, "w:sdtContent"), inTable, inToc || /table of contents/i.test(val(gallery) ?? ""));
      } else if (/^w:(ins|moveTo|customXml)$/.test(c.tagName)) blocks(c, inTable, inToc);
      else index += c.querySelectorAll?.("w\\:p").length ?? 0;
    }
  };
  blocks(body, false, false);
  return out;
}
