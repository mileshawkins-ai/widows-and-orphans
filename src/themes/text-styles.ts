/**
 * Custom text styles ("components" made from the editor's style menu): turned into
 * CSS for print and ebook, and described for the editor's preview.
 */
import type { TextStyle, TextStyleBase } from "../model/types.js";
import { cssId } from "../render/html.js";

/** The built-in look each base starts from, used to prefill a new custom style. */
export const TEXT_STYLE_BASES: Record<TextStyleBase, { name: string; defaults: Omit<TextStyle, "id" | "name" | "base"> }> = {
  body: { name: "Body", defaults: { font: "body", size: 1, bold: false, italic: false, smallCaps: false, caps: false, spaceAbove: 0, spaceBelow: 0 } },
  h2: { name: "Subheading 1", defaults: { font: "heading", size: 1.3, bold: false, italic: false, smallCaps: false, caps: false, align: "center", spaceAbove: 1.2, spaceBelow: 0.6 } },
  h3: { name: "Subheading 2", defaults: { font: "heading", size: 1.1, bold: false, italic: true, smallCaps: false, caps: false, align: "center", spaceAbove: 1.2, spaceBelow: 0.6 } },
  h4: { name: "Subheading 3", defaults: { font: "heading", size: 1, bold: false, italic: false, smallCaps: true, caps: false, align: "left", spaceAbove: 1, spaceBelow: 0.5 } },
  quote: { name: "Block quotation", defaults: { font: "body", size: 0.95, bold: false, italic: false, smallCaps: false, caps: false, spaceAbove: 0.8, spaceBelow: 0.8 } },
  verse: { name: "Verse", defaults: { font: "body", size: 1, bold: false, italic: true, smallCaps: false, caps: false, spaceAbove: 0.8, spaceBelow: 0.8 } },
};

/** CSS declarations for a text style; `fonts` gives the book's body and heading font stacks. */
export function textStyleDeclarations(t: TextStyle, fonts: { body: string; heading: string }): string {
  return [
    `font-family: ${t.font === "heading" ? fonts.heading : fonts.body}`,
    `font-size: ${t.size}em`,
    `font-weight: ${t.bold ? 600 : 400}`,
    `font-style: ${t.italic ? "italic" : "normal"}`,
    `font-variant: ${t.smallCaps ? "small-caps" : "normal"}`,
    `text-transform: ${t.caps ? "uppercase" : "none"}`,
    `letter-spacing: ${t.caps ? "0.18em" : t.smallCaps ? "0.05em" : "normal"}`,
    t.align ? `text-align: ${t.align.startsWith("justify") ? "justify" : t.align}` : "",
    t.align === "justify-center" || t.align === "justify-right" ? `text-align-last: ${t.align.slice(8)}` : "",
    t.align && t.align !== "left" && t.align !== "justify" ? "text-indent: 0" : "",
    `margin-top: ${t.spaceAbove}em`,
    `margin-bottom: ${t.spaceBelow}em`,
    t.indentLeft ? `margin-left: ${t.indentLeft}em` : "",
    t.indentRight ? `margin-right: ${t.indentRight}em` : "",
    t.firstLine !== undefined ? `text-indent: ${t.firstLine}em` : "",
  ].filter(Boolean).join("; ");
}

/** Style sheet for a book's custom text styles (appended after the theme, so it wins). */
export function textStyleCss(styles: TextStyle[] | undefined, fonts: { body: string; heading: string }): string {
  if (!styles?.length) return "";
  return styles.map((t) => {
    const c = `.lb-ts-${cssId(t.id)}`;
    // A quotation or verse style dresses the paragraphs/lines inside it too.
    return `${c}${c} { ${textStyleDeclarations(t, fonts)}; }\n${c} p { font: inherit; letter-spacing: inherit; text-transform: inherit; text-align: inherit; }`;
  }).join("\n");
}
