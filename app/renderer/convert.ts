/**
 * Book model blocks <-> editor documents (TipTap/ProseMirror JSON).
 * Every top-level block becomes exactly one top-level editor node and back, so a
 * block's index is the same in both: the preview uses it to follow the caret.
 */
import type { JSONContent } from "@tiptap/core";
import type { Block, BlockFormat, Inline, Mark, TableCell } from "../../src/model/types.js";

const MARK_TO_PM: Record<Mark, string> = {
  italic: "italic", bold: "bold", "small-caps": "smallCaps", underline: "underline",
  superscript: "superscript", subscript: "subscript", strike: "strike", sans: "fontSans", mono: "fontMono", redact: "redact",
};
const PM_TO_MARK: Record<string, Mark> = Object.fromEntries(Object.entries(MARK_TO_PM).map(([k, v]) => [v, k as Mark]));

// ------------------------------------------------------------------ model -> editor

function inlinesToPm(inlines: Inline[]): JSONContent[] {
  const out: JSONContent[] = [];
  for (const i of inlines) {
    if (i.type === "text") {
      if (!i.text) continue;
      const marks: JSONContent["marks"] = (i.marks ?? []).map((m) => ({ type: MARK_TO_PM[m] }));
      if (i.href) marks.push({ type: "link", attrs: { href: i.href } });
      out.push(marks.length ? { type: "text", text: i.text, marks } : { type: "text", text: i.text });
    } else if (i.type === "line-break") out.push({ type: "hardBreak" });
    else if (i.type === "footnote-ref") out.push({ type: "footnoteRef", attrs: { id: i.id } });
    else if (i.type === "index-term") out.push({ type: "indexTerm", attrs: { term: i.term, subterm: i.subterm ?? null } });
    else if (i.type === "field") out.push({ type: "field", attrs: { name: i.name } });
  }
  return out;
}

/** Editor attributes for a block's combinable formatting. */
function fmtAttrs(b: BlockFormat) {
  return { align: b.align ?? null, indent: b.indent ?? 0, indentRight: b.indentRight ?? 0, textStyle: b.textStyle ?? null };
}

function para(content: Inline[], role?: string | null, fmt: BlockFormat = {}): JSONContent {
  const c = inlinesToPm(content);
  // Older files kept alignment in the role.
  let align = fmt.align;
  if (role === "centered") { align = "center"; role = null; }
  else if (role === "right") { align = "right"; role = null; }
  return { type: "paragraph", attrs: { role: role ?? null, ...fmtAttrs({ ...fmt, align }) }, ...(c.length ? { content: c } : {}) };
}

/** Read the editor's formatting attributes back into the model (only what is set). */
function readFmt(attrs: Record<string, unknown> | undefined, into: BlockFormat) {
  if (!attrs) return;
  if (attrs.align) into.align = attrs.align as BlockFormat["align"];
  if (attrs.indent) into.indent = Math.min(4, Number(attrs.indent)) as 1 | 2 | 3 | 4;
  if (attrs.indentRight) into.indentRight = Math.min(4, Number(attrs.indentRight)) as 1 | 2 | 3 | 4;
  if (attrs.textStyle) into.textStyle = String(attrs.textStyle);
}

/** Blocks inside a list item or table cell: the editor needs a paragraph first. */
function nested(blocks: Block[]): JSONContent[] {
  const out = blocks.map(blockToPm);
  if (!out.length || out[0].type !== "paragraph") out.unshift(para([]));
  return out;
}

export function blockToPm(b: Block): JSONContent {
  switch (b.type) {
    case "paragraph": return para(b.content, b.role, b);
    case "heading": {
      const c = inlinesToPm(b.content);
      return { type: "heading", attrs: { level: b.level, noToc: !!b.noToc, own: b.own ?? null, ...fmtAttrs(b) }, ...(c.length ? { content: c } : {}) };
    }
    case "scene-break": return { type: "sceneBreak", attrs: { plain: !!b.plain, ornament: b.ornament ?? null, own: b.own ?? null } };
    case "page-break": return { type: "pageBreak" };
    case "divider": return { type: "divider", attrs: { look: b.look ?? "line", width: b.width ?? "full", own: b.own ?? null } };
    case "spacer": return { type: "spacer", attrs: { size: b.size, ebook: !!b.ebook } };
    case "internal-number": return { type: "internalNumber", attrs: { own: b.own ?? null } };
    case "blockquote": return { type: "blockquote", attrs: { textStyle: b.textStyle ?? null, own: b.own ?? null }, content: b.blocks.length ? b.blocks.map(blockToPm) : [para([])] };
    case "verse": return {
      type: "verse",
      attrs: { textStyle: b.textStyle ?? null, own: b.own ?? null },
      content: (b.lines.length ? b.lines : [[]]).map((l) => {
        const c = inlinesToPm(l);
        return { type: "verseLine", ...(c.length ? { content: c } : {}) };
      }),
    };
    case "list": return {
      type: b.ordered ? "orderedList" : "bulletList",
      attrs: { own: b.own ?? null },
      content: (b.items.length ? b.items : [[]]).map((it) => ({ type: "listItem", content: nested(it) })),
    };
    case "table": return {
      type: "table",
      attrs: { own: b.own ?? null },
      content: b.rows.map((r, ri) => ({
        type: "tableRow",
        content: r.map((c) => ({
          type: ri < b.headerRows ? "tableHeader" : "tableCell",
          attrs: { colspan: c.colSpan ?? 1, rowspan: c.rowSpan ?? 1, colwidth: null },
          content: nested(c.blocks),
        })),
      })),
    };
    case "figure": return { type: "figure", attrs: { own: b.own ?? null, assetId: b.assetId, alt: b.alt, caption: b.caption ? JSON.stringify(b.caption) : null, credit: b.credit ?? null, width: b.width ?? null, align: b.align ?? null, wrap: b.wrap ?? null, page: (b.page as unknown) === true ? "next" : b.page ?? null, noCaption: !!b.noCaption } };
    case "text-block": {
      const inner = b.blocks.filter((x) => x.type === "paragraph" || x.type === "heading").map(blockToPm);
      return {
        type: "textBlock",
        attrs: {
          align: b.align ?? null, indent: b.indent ?? 0, indentRight: b.indentRight ?? 0, spaceAbove: b.spaceAbove ?? 0, spaceBelow: b.spaceBelow ?? 0,
          firstIndent: b.firstIndent ?? null, dropCap: b.dropCap ?? null, smallCaps: b.smallCaps ?? null, hidden: !!b.hidden, field: b.field ?? null, callout: !!b.callout, look: b.look ?? null, own: b.own ?? null,
        },
        content: inner.length ? inner : [para([])],
      };
    }
  }
}

export function blocksToDoc(blocks: Block[]): JSONContent {
  const content = blocks.map(blockToPm);
  return { type: "doc", content: content.length ? content : [para([])] };
}

// ------------------------------------------------------------------ editor -> model

function pmToInlines(nodes: JSONContent[] | undefined): Inline[] {
  const out: Inline[] = [];
  for (const n of nodes ?? []) {
    if (n.type === "text") {
      const marks = (n.marks ?? []).map((m) => PM_TO_MARK[m.type]).filter(Boolean) as Mark[];
      const href = n.marks?.find((m) => m.type === "link")?.attrs?.href as string | undefined;
      const t: Inline = { type: "text", text: n.text ?? "" };
      if (marks.length) t.marks = marks;
      if (href) t.href = href;
      // Merge with the previous run when it looks the same.
      const prev = out[out.length - 1];
      if (prev && prev.type === "text" && prev.href === t.href && (prev.marks ?? []).join() === (t.marks ?? []).join()) prev.text += t.text;
      else out.push(t);
    } else if (n.type === "hardBreak") out.push({ type: "line-break" });
    else if (n.type === "footnoteRef") out.push({ type: "footnote-ref", id: n.attrs!.id });
    else if (n.type === "field") out.push({ type: "field", name: n.attrs!.name });
    else if (n.type === "indexTerm") out.push({ type: "index-term", term: n.attrs!.term, ...(n.attrs!.subterm ? { subterm: n.attrs!.subterm } : {}) });
  }
  return out;
}

function dropEmptyLead(blocks: Block[]): Block[] {
  // Undo nested()'s padding paragraph when the item really started with something else.
  if (blocks.length > 1 && blocks[0].type === "paragraph" && blocks[0].content.length === 0) return blocks.slice(1);
  return blocks;
}

export function pmToBlock(n: JSONContent): Block | null {
  const own = n.attrs?.own ? { own: n.attrs.own } : {};
  switch (n.type) {
    case "paragraph": {
      const p: Block = { type: "paragraph", content: pmToInlines(n.content) };
      if (n.attrs?.role) p.role = n.attrs.role;
      readFmt(n.attrs, p);
      return p;
    }
    case "heading": {
      const hd: Block = { type: "heading", level: Math.min(4, Math.max(2, n.attrs?.level ?? 2)) as 2 | 3 | 4, content: pmToInlines(n.content) };
      readFmt(n.attrs, hd);
      if (n.attrs?.noToc) hd.noToc = true;
      if (n.attrs?.own) hd.own = n.attrs.own;
      return hd;
    }
    case "sceneBreak": return n.attrs?.plain ? { type: "scene-break", plain: true } : { type: "scene-break", ...(n.attrs?.ornament ? { ornament: n.attrs.ornament } : {}), ...own };
    case "pageBreak": return { type: "page-break" };
    case "spacer": return { type: "spacer", size: Number(n.attrs?.size) || 0.35, ...(n.attrs?.ebook ? { ebook: true } : {}) };
    case "internalNumber": return { type: "internal-number", ...own };
    case "divider": {
      const w = n.attrs?.width as "full" | "two-thirds" | "half" | undefined;
      return { type: "divider", look: (n.attrs?.look as "slice" | "line" | "dotted" | "dashed" | "dashdot") ?? "line", ...(w && w !== "full" ? { width: w } : {}), ...own };
    }
    case "blockquote": return { type: "blockquote", blocks: pmToBlocks(n.content), ...(n.attrs?.textStyle ? { textStyle: n.attrs.textStyle } : {}), ...own };
    case "verse": return { type: "verse", lines: (n.content ?? []).map((l) => pmToInlines(l.content)), ...(n.attrs?.textStyle ? { textStyle: n.attrs.textStyle } : {}), ...own };
    case "bulletList":
    case "orderedList":
      return { type: "list", ordered: n.type === "orderedList", items: (n.content ?? []).map((li) => dropEmptyLead(pmToBlocks(li.content))), ...(n.attrs?.own ? { own: n.attrs.own } : {}) };
    case "table": {
      const rows = (n.content ?? []).map((r) => r.content ?? []);
      let headerRows = 0;
      while (headerRows < rows.length && rows[headerRows].length && rows[headerRows].every((c) => c.type === "tableHeader")) headerRows++;
      return {
        type: "table",
        headerRows,
        ...(n.attrs?.own ? { own: n.attrs.own } : {}),
        rows: rows.map((r) => r.map((c): TableCell => {
          const cell: TableCell = { blocks: pmToBlocks(c.content) };
          if ((c.attrs?.colspan ?? 1) > 1) cell.colSpan = c.attrs!.colspan;
          if ((c.attrs?.rowspan ?? 1) > 1) cell.rowSpan = c.attrs!.rowspan;
          return cell;
        })),
      };
    }
    case "figure": return {
      type: "figure",
      ...own,
      assetId: n.attrs!.assetId,
      alt: n.attrs!.alt ?? "",
      ...(n.attrs!.caption ? { caption: JSON.parse(n.attrs!.caption) as Inline[] } : {}),
      ...(typeof n.attrs!.credit === "string" ? { credit: n.attrs!.credit } : {}),
      ...(n.attrs!.width ? { width: Number(n.attrs!.width) } : {}),
      ...(n.attrs!.align ? { align: n.attrs!.align } : {}),
      ...(n.attrs!.wrap ? { wrap: n.attrs!.wrap } : {}),
      ...(n.attrs!.page ? { page: n.attrs!.page } : {}),
      ...(n.attrs!.noCaption ? { noCaption: true } : {}),
    };
    case "textBlock": {
      const a = n.attrs ?? {};
      const tb: Block = { type: "text-block", blocks: pmToBlocks(n.content) };
      if (a.align) tb.align = a.align;
      if (a.indent) tb.indent = Math.min(4, Number(a.indent)) as 1 | 2 | 3 | 4;
      if (a.indentRight) tb.indentRight = Math.min(4, Number(a.indentRight)) as 1 | 2 | 3 | 4;
      if (a.spaceAbove) tb.spaceAbove = Number(a.spaceAbove);
      if (a.spaceBelow) tb.spaceBelow = Number(a.spaceBelow);
      for (const k of ["firstIndent", "dropCap"] as const) if (typeof a[k] === "boolean") tb[k] = a[k];
      if (typeof a.smallCaps === "boolean" || ["line", "clause", "words"].includes(a.smallCaps)) tb.smallCaps = a.smallCaps;
      if (a.hidden) tb.hidden = true;
      if (a.field) tb.field = a.field;
      if (a.callout) tb.callout = true;
      if (["note", "chat", "scene"].includes(a.look)) tb.look = a.look;
      if (a.own) tb.own = a.own;
      return tb;
    }
    default: return null;
  }
}

export function pmToBlocks(nodes: JSONContent[] | undefined): Block[] {
  return (nodes ?? []).map(pmToBlock).filter((b): b is Block => b !== null);
}

/** Section blocks from the editor; a lone empty paragraph means an empty section. */
export function docToBlocks(doc: JSONContent): Block[] {
  const blocks = pmToBlocks(doc.content);
  if (blocks.length === 1 && blocks[0].type === "paragraph" && blocks[0].content.length === 0 && !blocks[0].role) return [];
  return blocks;
}

export function plain(inlines: Inline[] | undefined): string {
  return (inlines ?? []).map((i) => (i.type === "text" ? i.text : i.type === "line-break" ? " " : "")).join("").replace(/\s+/g, " ").trim();
}
