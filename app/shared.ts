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
  pathForFile(file: File): string;
  onMenu(cb: (cmd: string) => void): void;
  onOpenPath(cb: (path: string) => void): void;
}
