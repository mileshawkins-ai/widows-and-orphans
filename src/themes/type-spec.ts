/**
 * Type details of a style the user designed: the settings of a typesetting program's character and
 * paragraph panels, for one part of an element (a callout's title, a chapter's number). Whatever is
 * missing stays as the style has it. Lengths are in ems of the part's own size, so an ebook reader
 * who changes the text size keeps the proportions.
 */
import { FONTS, type FontId } from "./templates.js";

export type TypeFont = FontId | "hand" | "flowing" | "neat" | "type" | "mono";
export interface TypeSpec {
  font?: TypeFont;
  /** In ems of the text around it. */
  size?: number;
  weight?: number;
  italic?: boolean;
  caps?: "none" | "small" | "all";
  /** Space added between characters, in thousandths of an em. */
  tracking?: number;
  /** The width of a word space, in percent of the usual one. */
  words?: number;
  /** Line spacing, as a multiple of the size. */
  leading?: number;
  /** Ink, in percent: 100 is black. */
  shade?: number;
  kerning?: boolean;
  ligatures?: boolean;
  /** Figures that are all as wide as each other, for columns. */
  tabular?: boolean;
  align?: "left" | "center" | "right" | "justify";
  first?: number;
  left?: number;
  right?: number;
  before?: number;
  after?: number;
  /** Space between the paragraphs of one block. */
  gap?: number;
  hyphens?: boolean;
}
/** By part, such as "main" or "title". */
export type TypeSpecs = Record<string, TypeSpec>;

/** Every typeface a part can have, with the weights that are bundled. */
export const TYPE_FACES: Record<TypeFont, { family: string; css: string; pkg: string; weights: number[]; italic: boolean }> = {
  ...Object.fromEntries(FONTS.map((f) => [f.id, { family: f.family, css: `"${f.family}", ${f.fallback}`, pkg: f.id, weights: { "crimson-pro": [300, 400, 600], "cormorant-garamond": [300, 500, 600], "source-sans-3": [300, 400, 600] }[f.id as string] ?? [400, 600], italic: true }])) as unknown as Record<FontId, { family: string; css: string; pkg: string; weights: number[]; italic: boolean }>,
  mono: { family: "IBM Plex Mono", css: `"IBM Plex Mono", Consolas, "Courier New", monospace`, pkg: "ibm-plex-mono", weights: [400, 600], italic: true },
  type: { family: "Courier Prime", css: `"Courier Prime", "Courier New", monospace`, pkg: "courier-prime", weights: [400, 700], italic: true },
  hand: { family: "Caveat", css: `Caveat, "Segoe Print", "Bradley Hand", cursive`, pkg: "caveat", weights: [400, 700], italic: false },
  flowing: { family: "Dancing Script", css: `"Dancing Script", "Segoe Script", cursive`, pkg: "dancing-script", weights: [400, 700], italic: false },
  neat: { family: "Patrick Hand", css: `"Patrick Hand", "Segoe Print", cursive`, pkg: "patrick-hand", weights: [400], italic: false },
};

const n = (v: number) => +v.toFixed(4);
export const isPlain = (t: TypeSpec | undefined): boolean => !t || Object.values(t).every((v) => v === undefined);
/** The parts that say something; undefined when none does. */
export function tidySpecs(t: TypeSpecs | undefined): TypeSpecs | undefined {
  const parts = Object.entries(t ?? {}).filter(([, s]) => !isPlain(s)).map(([k, s]) => [k, Object.fromEntries(Object.entries(s).filter(([, v]) => v !== undefined))]);
  return parts.length ? Object.fromEntries(parts) : undefined;
}

/** What is passed on to the text inside, and what is set on the element or each paragraph itself. */
export function charCss(t: TypeSpec): string {
  const face = t.font && TYPE_FACES[t.font];
  return [
    face ? `font-family: ${face.css};` : "",
    t.size !== undefined ? `font-size: ${n(t.size)}em;` : "",
    t.weight !== undefined ? `font-weight: ${t.weight};` : "",
    t.italic !== undefined ? `font-style: ${t.italic ? "italic" : "normal"};` : "",
    t.caps ? { none: "font-variant: normal; text-transform: none;", small: "font-variant: small-caps; text-transform: none;", all: "font-variant: normal; text-transform: uppercase;" }[t.caps] : "",
    t.tracking !== undefined ? `letter-spacing: ${n(t.tracking / 1000)}em;` : "",
    // A word space is about a quarter of an em.
    t.words !== undefined ? `word-spacing: ${n((t.words - 100) / 400)}em;` : "",
    t.leading !== undefined ? `line-height: ${n(t.leading)};` : "",
    t.shade !== undefined ? `color: ${shadeColor(t.shade)};` : "",
    t.kerning !== undefined ? `font-kerning: ${t.kerning ? "normal" : "none"};` : "",
    t.ligatures !== undefined ? `font-variant-ligatures: ${t.ligatures ? "common-ligatures" : "none"};` : "",
    t.tabular !== undefined ? `font-variant-numeric: ${t.tabular ? "lining-nums tabular-nums" : "normal"};` : "",
  ].filter(Boolean).join(" ");
}
export function boxCss(t: TypeSpec, sure = ""): string {
  return ([["left", "margin-left"], ["right", "margin-right"], ["before", "margin-top"], ["after", "margin-bottom"]] as const)
    .filter(([k]) => t[k] !== undefined).map(([k, css]) => `${css}: ${n(t[k]!)}em${sure};`).join(" ");
}
export function paraCss(t: TypeSpec): string {
  return [
    t.align ? `text-align: ${t.align};` : "",
    t.first !== undefined ? `text-indent: ${n(t.first)}em;` : "",
    t.hyphens !== undefined && !t.hyphens ? "hyphens: none; -webkit-hyphens: none;" : "",
  ].filter(Boolean).join(" ");
}
export function shadeColor(ink: number): string {
  const v = Math.round(255 * (1 - Math.min(100, Math.max(0, ink)) / 100)).toString(16).padStart(2, "0");
  return `#${v}${v}${v}`;
}

/** Where a part is: the element, and the paragraphs inside it where the element is not one itself. */
export interface TypePart { sel: string; para?: string; /** Its margins win over a block's own steps of indent. */ sure?: boolean }
const each = (sel: string, scope: string) => sel.split(",").map((x) => scope + x.trim()).join(", ");
export function typeCss(specs: TypeSpecs | undefined, parts: Record<string, TypePart>, scope = ""): string {
  const out: string[] = [];
  const rule = (sel: string, css: string) => { if (css.trim()) out.push(`${each(sel, scope)} { ${css.trim()} }`); };
  for (const [name, t] of Object.entries(specs ?? {})) {
    const at = parts[name];
    if (!at) continue;
    rule(at.sel, `${charCss(t)} ${boxCss(t, at.sure ? " !important" : "")} ${at.para ? "" : paraCss(t)}`);
    if (at.para) {
      rule(at.para, paraCss(t));
      if (t.gap !== undefined) rule(at.para.split(",").map((p) => `${p} + p`).join(", "), `margin-top: ${n(t.gap)}em;`);
    }
  }
  return out.join("\n");
}
/** A short mark that differs for each set of details, for class names. */
export function typeKey(specs: TypeSpecs | undefined): string {
  const text = JSON.stringify(tidySpecs(specs) ?? "");
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return `t${h.toString(36)}`;
}
/** The details that a style's own setting stands for: choosing that setting puts them back. */
const STANDS_FOR: Record<string, (keyof TypeSpec)[]> = {
  face: ["font", "italic", "weight"], font: ["font", "size", "leading", "italic"], size: ["size"], margins: ["left", "right"], place: ["left", "right"], space: ["before", "after"], align: ["align"],
  letter: ["weight", "italic", "caps", "tracking"], style: ["italic", "caps", "tracking"], caption: ["italic", "caps", "tracking", "align"], lettering: ["weight", "italic", "caps", "tracking"], paragraphs: ["first", "gap"],
};
/** One setting of a look changed, with the details that would hide the change taken out. */
export function changeLook<T extends object>(look: T, key: string, value: unknown): T {
  const { type } = look as { type?: TypeSpecs }, next = { ...look, [key]: value } as T & { type?: TypeSpecs };
  if (!type) return next;
  if (key === "labelStyle" || key === "titleStyle") next.type = tidySpecs({ ...type, [key === "labelStyle" ? "label" : "title"]: {} });
  else {
    const out = STANDS_FOR[key === "look" && "rule" in look && "size" in look ? "lettering" : key] ?? [];
    next.type = tidySpecs(Object.fromEntries(Object.entries(type).map(([p, t]) => [p, { ...t, ...Object.fromEntries(out.map((k) => [k, undefined])) }])));
  }
  return next;
}
/** The typefaces that sets of details ask for. */
export const typeFonts = (all: Iterable<TypeSpecs | undefined>): TypeFont[] => [...new Set([...all].flatMap((s) => Object.values(s ?? {}).map((t) => t.font)).filter((f): f is TypeFont => !!f))];
