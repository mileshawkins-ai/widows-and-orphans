/**
 * Builds a deliberately "messy" DOCX from the sample Markdown: no heading styles,
 * chapters typed as bold centred lines, tab indents, straight quotes, "--" dashes,
 * double spaces and "***" scene breaks. This is how many real manuscripts look,
 * and the importer should still produce the same book as from the styled version.
 */
import fs from "node:fs";
import {
  AlignmentType, Document, FootnoteReferenceRun, Packer, PageBreak, Paragraph, TextRun,
} from "docx";

const [src, out] = process.argv.slice(2);
const md = fs.readFileSync(src, "utf8");
const body = md.replace(/^---[\s\S]*?---\n/, "");
const footnoteDefs = new Map<string, string>();
const lines = body.split("\n").filter((l) => {
  const m = l.match(/^\[\^(\w+)\]:\s*(.*)$/);
  if (m) { footnoteDefs.set(m[1], m[2]); return false; }
  return true;
});

const footnotes: Record<number, { children: Paragraph[] }> = {};
let fnCount = 0;
const fnIds = new Map<string, number>();

/** Turn *italic* markdown into runs; keep straight quotes, add double spaces after full stops. */
function runs(text: string, base: { bold?: boolean; italics?: boolean } = {}) {
  const parts: (TextRun | FootnoteReferenceRun)[] = [];
  const re = /\*([^*]+)\*|\[\^(\w+)\]/g;
  let last = 0, m: RegExpExecArray | null;
  const plain = (t: string) => t.replace(/---/g, "--").replace(/\\\*/g, "*").replace(/\. /g, ".  ");
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(new TextRun({ text: plain(text.slice(last, m.index)), ...base }));
    if (m[1]) parts.push(new TextRun({ text: plain(m[1]), ...base, italics: !base.italics }));
    else if (m[2]) {
      const id = ++fnCount;
      fnIds.set(m[2], id);
      footnotes[id] = { children: [new Paragraph({ children: [new TextRun(plain(footnoteDefs.get(m[2]) || ""))] })] };
      parts.push(new FootnoteReferenceRun(id));
    }
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(new TextRun({ text: plain(text.slice(last)), ...base }));
  return parts;
}

const numberWords = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"];
const children: Paragraph[] = [];
const center = (text: string, opts: { bold?: boolean; italics?: boolean; size?: number; pageBreakBefore?: boolean } = {}) =>
  new Paragraph({
    alignment: AlignmentType.CENTER,
    children: [...(opts.pageBreakBefore ? [new PageBreak()] : []), new TextRun({ text, bold: opts.bold, italics: opts.italics, size: opts.size })],
  });

// Hand-made title page
children.push(center("THE SALT ROAD", { bold: true, size: 48 }));
children.push(center("A Novella in Four Chapters", { italics: true }));
children.push(center("by Imogen Thale"));

let started = false;
for (const raw of lines) {
  const line = raw.trimEnd();
  if (!line) continue;
  let m: RegExpMatchArray | null;
  if ((m = line.match(/^# Part (\w+): (.*)$/))) {
    children.push(center(`PART ${m[1].toUpperCase()}`, { bold: true, pageBreakBefore: true }));
    children.push(center(m[2], { italics: true }));
  } else if ((m = line.match(/^# Chapter (\d+): (.*)$/))) {
    children.push(center(`Chapter ${numberWords[Number(m[1])]}`, { bold: true, pageBreakBefore: true }));
    children.push(center(m[2], { italics: true }));
    started = true;
  } else if ((m = line.match(/^# (.*)$/))) {
    children.push(center(m[1], { bold: true, pageBreakBefore: true }));
  } else if (/^\\\* \\\* \\\*$/.test(line)) {
    children.push(center("***"));
  } else if (line.startsWith(">")) {
    const t = line.replace(/^>\s?/, "");
    if (t) children.push(new Paragraph({ alignment: AlignmentType.CENTER, children: runs(t, { italics: true }) }));
  } else if (!started && line.startsWith("For ")) {
    children.push(new Paragraph({ alignment: AlignmentType.CENTER, children: [new PageBreak(), ...runs(line, { italics: true })] }));
    children.push(new Paragraph({ children: [new PageBreak()] }));
  } else {
    children.push(new Paragraph({ children: [new TextRun("\t"), ...runs(line)] }));
  }
}

const doc = new Document({
  title: "The Salt Road",
  creator: "Imogen Thale",
  footnotes,
  sections: [{ children }],
});
fs.writeFileSync(out, await Packer.toBuffer(doc));
console.log("wrote", out);
