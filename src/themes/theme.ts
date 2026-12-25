import path from "node:path";
import type { Section } from "../model/types.js";
import type { Target } from "../render/html.js";
import type { BlockStyles } from "./block-styles.js";
import type { HeadingComponent } from "./templates.js";
import { packageDir } from "../util/pkg.js";


export interface FontFile {
  family: string;
  weight: number;
  style: "normal" | "italic";
  /** Absolute path on disk. */
  file: string;
  /** The characters the file is for (CSS unicode-range); missing = all it has. */
  range?: string;
}

export interface RunningHeads {
  /** What appears at the top of left-hand (even) pages. */
  verso: "author" | "title" | "chapter" | "none";
  /** What appears at the top of right-hand (odd) pages. */
  recto: "author" | "title" | "chapter" | "none";
  /** Where the page number goes. */
  folio: "bottom-center" | "top-outside";
}

export interface Theme {
  id: string;
  name: string;
  description: string;
  fonts: FontFile[];
  /** Families to try after each of the theme's own, for characters it lacks (see book-fonts.ts). */
  after?: Record<string, string[]>;
  runningHeads: RunningHeads;
  /** Body text size in pt for a given trim width (inches). */
  bodySize(trimWidthIn: number): number;
  /** e.g. "Chapter One" or "1". */
  formatLabel(section: Section): string;
  /** The label on a part's or volume's own page where it differs from the one in the contents; "" = none. */
  openingLabel?(section: Section): string;
  /** Scene break ornament markup. */
  sceneBreak(target: Target): string;
  /** How lists, tables and set-apart blocks look; missing = the defaults. */
  blocks?: Partial<BlockStyles>;
  /** Type details of the running heads and the page numbers. */
  margins?: { head: string; folio: string };
  /** The CSS of one chapter's own heading, when it is unlinked from the style. */
  headingCss?(heading: HeadingComponent, target: Target, scope: string): string;
  /** Theme CSS, layered over the shared base CSS. */
  css(target: Target): string;
}

/** Resolve an @fontsource woff2 file (the Latin subset unless another is named). */
export function fontsource(pkg: string, family: string, weight: number, style: "normal" | "italic", subset = "latin"): FontFile {
  const dir = packageDir(`@fontsource/${pkg}`);
  return { family, weight, style, file: path.join(dir, "files", `${pkg}-${subset}-${weight}-${style}.woff2`) };
}

export function fontFileName(f: FontFile): string {
  return path.basename(f.file);
}

export function fontFaceCss(fonts: FontFile[], urlFor: (f: FontFile) => string): string {
  return fonts
    .map((f) => `@font-face { font-family: "${f.family}"; font-weight: ${f.weight}; font-style: ${f.style}; src: url("${urlFor(f)}") format("woff2");${f.range ? ` unicode-range: ${f.range};` : ""} }`)
    .join("\n");
}
