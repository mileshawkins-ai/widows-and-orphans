/** Types shared by the main process, preload and the window's UI. */

export interface PreviewRequest {
  style: string;
  trim: string;
  mode: "print" | "ebook";
}

export interface SectionSummary {
  id: string;
  kind: string;
  matter: "front" | "body" | "back";
  title: string;
  label: string;
  /** Start page as set (or the type's default) and whether it was set explicitly. */
  start: "right" | "left" | "either";
  startIsDefault: boolean;
  image?: { fileName: string; hasPicture: boolean; bleed: boolean; spread: boolean; alt: string };
  /** Only sections without manuscript text can be removed. */
  removable: boolean;
}

export interface SectionPatchRequest {
  kind?: string;
  start?: "right" | "left" | "either" | null;
  title?: string;
  bleed?: boolean;
  spread?: boolean;
  alt?: string;
}

export interface BookSummary {
  fileName: string;
  meta: { title: string; subtitle: string; author: string };
  sections: SectionSummary[];
  detected: { chapters: number; parts: number; sceneBreaks: number; footnotes: number; images: number; tables: number };
  warnings: string[];
}

export interface ExportResult {
  saved: boolean;
  path?: string;
  detail?: string;
}

export interface AppOptions {
  styles: { id: string; name: string; description: string }[];
  trims: string[];
  sectionKinds: { kind: string; name: string }[];
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export interface WaoApi {
  options(): Promise<Result<AppOptions>>;
  openDocx(path?: string): Promise<Result<BookSummary | null>>;
  updateMeta(meta: BookSummary["meta"]): Promise<Result<BookSummary | null>>;
  preview(req: PreviewRequest): Promise<Result<string>>;
  exportPdf(req: PreviewRequest): Promise<Result<ExportResult>>;
  exportEpub(req: PreviewRequest): Promise<Result<ExportResult>>;
  showFile(path: string): Promise<Result<void>>;
  updateSection(id: string, patch: SectionPatchRequest): Promise<Result<BookSummary | null>>;
  addSection(afterId: string | null, kind: string): Promise<Result<BookSummary | null>>;
  setSectionImage(id: string): Promise<Result<BookSummary | null>>;
  removeSection(id: string): Promise<Result<BookSummary | null>>;
  pathForFile(file: File): string;
  onMenu(cb: (cmd: string) => void): void;
  onOpenPath(cb: (path: string) => void): void;
}
