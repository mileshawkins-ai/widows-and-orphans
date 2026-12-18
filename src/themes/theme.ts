import path from "node:path";
import type { Section } from "../model/types.js";
import type { Target } from "../render/html.js";
import { packageDir } from "../util/pkg.js";


export interface FontFile {
  family: string;
  weight: number;
  style: "normal" | "italic";
  /** Absolute path on disk. */
  file: string;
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
  runningHeads: RunningHeads;
  /** Chapters (and parts) always begin on a right-hand page. */
  chaptersOnRecto: boolean;
  /** Body text size in pt for a given trim width (inches). */
  bodySize(trimWidthIn: number): number;
  /** e.g. "Chapter One" or "1". */
  formatLabel(section: Section): string;
  /** Scene break ornament markup. */
  sceneBreak(target: Target): string;
  /** Theme CSS, layered over the shared base CSS. */
  css(target: Target): string;
}

/** Resolve an @fontsource woff2 file (latin subset). */
export function fontsource(pkg: string, family: string, weight: number, style: "normal" | "italic"): FontFile {
  const dir = packageDir(`@fontsource/${pkg}`);
  return { family, weight, style, file: path.join(dir, "files", `${pkg}-latin-${weight}-${style}.woff2`) };
}

export function fontFileName(f: FontFile): string {
  return path.basename(f.file);
}

export function fontFaceCss(fonts: FontFile[], urlFor: (f: FontFile) => string): string {
  return fonts
    .map((f) => `@font-face { font-family: "${f.family}"; font-weight: ${f.weight}; font-style: ${f.style}; src: url("${urlFor(f)}") format("woff2"); }`)
    .join("\n");
}
