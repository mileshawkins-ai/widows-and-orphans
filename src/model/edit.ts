/**
 * Section-level edits used by the app (and tests): change a section's type or start
 * page, add a half title or full-page image, attach a picture, remove a section.
 * All functions change the book in place and return what the caller needs.
 */
import path from "node:path";
import { defaultStart, type Book, type Matter, type Section, type SectionImage, type SectionKind, type StartPage } from "./types.js";

export interface SectionPatch {
  kind?: SectionKind;
  start?: StartPage | null; // null = back to the default for the type
  title?: string;
  inToc?: boolean;
  bleed?: boolean;
  spread?: boolean;
  alt?: string;
}

const FRONT_ONLY: SectionKind[] = ["half-title", "title-page", "copyright", "testimonials", "toc"];
const NOT_IN_TOC: SectionKind[] = ["half-title", "title-page", "copyright", "toc", "full-page-image", "testimonials", "dedication", "epigraph"];

function find(book: Book, id: string): Section {
  const s = book.sections.find((x) => x.id === id);
  if (!s) throw new Error(`No section ${id}`);
  return s;
}

/** Matter follows the type for front-only pages; otherwise it follows the neighbours. */
function matterFor(book: Book, index: number, kind: SectionKind): Matter {
  if (FRONT_ONLY.includes(kind)) return "front";
  if (kind === "chapter" || kind === "part" || kind === "volume") return "body";
  const prev = book.sections[index - 1], next = book.sections[index + 1];
  if (prev?.matter === "back") return "back";
  if (!book.sections.slice(0, index).some((s) => s.matter === "body")) return "front";
  return next?.matter === "back" && prev?.matter !== "body" ? "back" : prev?.matter ?? "body";
}

export function updateSection(book: Book, id: string, patch: SectionPatch): Section {
  const s = find(book, id);
  const index = book.sections.indexOf(s);
  if (patch.kind && patch.kind !== s.kind) {
    s.kind = patch.kind;
    s.matter = matterFor(book, index, patch.kind);
    if (patch.inToc === undefined) s.inToc = !NOT_IN_TOC.includes(patch.kind);
    if (patch.kind === "full-page-image" && !s.image) s.image = { assetId: "", alt: s.title ?? "", bleed: false, spread: false };
  }
  if (patch.start !== undefined) {
    if (patch.start === null || patch.start === defaultStart(s.kind)) delete s.start;
    else s.start = patch.start;
  }
  if (patch.title !== undefined) s.title = patch.title.trim() || undefined;
  if (patch.inToc !== undefined) s.inToc = patch.inToc;
  if (s.image) {
    if (patch.bleed !== undefined) s.image.bleed = patch.bleed;
    if (patch.spread !== undefined) s.image.spread = patch.spread;
    if (patch.alt !== undefined) s.image.alt = patch.alt;
  }
  return s;
}

let counter = 0;

/** Add an empty section after `afterId` (or at the start when afterId is null). Returns the new section. */
export function addSection(book: Book, afterId: string | null, kind: SectionKind, title?: string): Section {
  const index = afterId ? book.sections.findIndex((s) => s.id === afterId) + 1 : 0;
  let id: string;
  do id = `u${Date.now().toString(36)}${(counter++).toString(36)}`; while (book.sections.some((s) => s.id === id));
  const s: Section = { id, kind, matter: "body", title, inToc: !NOT_IN_TOC.includes(kind), blocks: [] };
  if (kind === "full-page-image") s.image = { assetId: "", alt: title ?? "", bleed: false, spread: false };
  book.sections.splice(index, 0, s);
  s.matter = matterFor(book, index, kind);
  return s;
}

const IMAGE_TYPES: Record<string, string> = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".gif": "image/gif", ".webp": "image/webp" };

/** Attach a picture to a full-page-image section. */
export function setSectionImage(book: Book, id: string, data: Uint8Array, fileName: string, opts: Partial<SectionImage> = {}): Section {
  const s = find(book, id);
  const ext = path.extname(fileName).toLowerCase();
  const mediaType = IMAGE_TYPES[ext];
  if (!mediaType) throw new Error("Please choose a JPEG, PNG, GIF or WebP picture.");
  const assetId = `pic-${s.id}`;
  book.assets[assetId] = { id: assetId, mediaType, fileName: `${assetId}${ext === ".jpeg" ? ".jpg" : ext}`, data };
  s.kind = "full-page-image";
  s.image = { assetId, alt: opts.alt ?? s.image?.alt ?? path.basename(fileName, ext), bleed: opts.bleed ?? s.image?.bleed ?? false, spread: opts.spread ?? s.image?.spread ?? false };
  return s;
}

/** Remove a section. Sections that hold manuscript text are refused, so no writing is lost by accident. */
export function removeSection(book: Book, id: string): void {
  const s = find(book, id);
  if (s.blocks.length > 0) throw new Error("This section contains text from your manuscript, so it can't be removed here. Change its type instead.");
  book.sections.splice(book.sections.indexOf(s), 1);
  if (s.image?.assetId && !book.sections.some((x) => x.image?.assetId === s.image!.assetId)) delete book.assets[s.image.assetId];
}
