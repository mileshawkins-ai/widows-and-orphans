/** Types shared by the main process, preload and the window's UI. */
import type { Asset, Book, TextStyle } from "../src/model/types.js";
import type { TrimSize } from "../src/export/trims.js";
import type { Component, FontId, TemplateSpec } from "../src/themes/templates.js";

export type PreviewMode = "print" | "ebook";

/** An image as the window sees it: no bytes, a data: URL for display. */
export interface AssetRef extends Omit<Asset, "data"> {
  url: string;
}

/** The whole book as the window edits it (images by reference). */
export interface BookDoc extends Omit<Book, "assets"> {
  assets: Record<string, AssetRef>;
}

export interface OpenResult {
  book: BookDoc;
  /** Name shown in the title bar: the project file, or the manuscript it came from. */
  fileName: string;
  projectPath?: string;
  sourcePath?: string;
  detected?: { chapters: number; parts: number; sceneBreaks: number; footnotes: number; images: number; tables: number };
  warnings: string[];
}

export interface ExportResult {
  saved: boolean;
  path?: string;
  detail?: string;
}

/** A project on the opening screen's list. */
export interface RecentProject {
  path: string;
  title: string;
  author?: string;
  /** When it was last opened or saved (ms). */
  at: number;
  /** A small picture of the ebook cover (data: URL), when the book has one. */
  cover?: string;
  /** Kept at the top of the list, and never dropped from it as newer projects come in. */
  favourite?: boolean;
}

export interface UserLibrary {
  templates: TemplateSpec[];
  components: Component[];
  /** Custom text styles made in the editor, offered to every book. */
  textStyles?: TextStyle[];
  /** Styles designed in the Styles tab, each for one type of element (see style-types.ts). */
  looks?: { id: string; type: string; name: string; value: Record<string, unknown> }[];
  /** The writer's own dictionary: words that are right in every book. */
  words?: string[];
  /** Templates marked as favourites, which come first in their lists (see favourites.ts). */
  favourites?: string[];
}

/** One of the author's own icons, as the icon library shows it. */
export interface OwnIcon { id: string; name: string; /** The folder it came from. */ group: string; url: string }
/** What an import did: which are new, how many were there already, could not be used (by name) or were too many. */
export interface IconImport { added: string[]; had: number; skipped: string[]; over: number }

/** British (with -ise, or with -ize allowed too) or American spelling. */
export type SpellingLanguage = "en-GB" | "en-GB-ize" | "en-US";
export interface GrammarHint { from: number; to: number; rule: string; message: string; suggestions: string[] }
/** What the window asks the language process (app/language.ts). */
export type LanguageRequest =
  | { do: "check"; lang: SpellingLanguage; words: string[] }
  | { do: "suggest"; lang: SpellingLanguage; word: string }
  | { do: "grammar"; lang: SpellingLanguage; texts: string[] };

export interface AppOptions {
  trims: (TrimSize & { label: string })[];
  library: TemplateSpec[];
  builtInComponents: Component[];
  fonts: { id: FontId; family: string; note: string }[];
  version: string;
}

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export interface WaoApi {
  options(): Promise<Result<AppOptions>>;
  getLibrary(): Promise<Result<UserLibrary>>;
  saveLibrary(lib: UserLibrary): Promise<Result<void>>;
  openDocx(path?: string): Promise<Result<OpenResult | null>>;
  openProject(path?: string): Promise<Result<OpenResult | null>>;
  /** Projects opened or saved lately whose files still exist, newest first. */
  recent(): Promise<Result<RecentProject[]>>;
  /** Mark a project on that list as a favourite, or no longer. */
  favouriteRecent(path: string, on: boolean): Promise<Result<void>>;
  /** Take a project off that list; the file itself is untouched. */
  removeRecent(path: string): Promise<Result<void>>;
  saveProject(saveAs: boolean): Promise<Result<ExportResult>>;
  /** The mark a copied style leaves on the clipboard: `put` leaves one, and the answer is the one there
      now, empty once anything else was copied, here or in another program. At once, for a menu. */
  styleClip(put?: string): string;
  setBook(book: BookDoc): Promise<Result<void>>;
  addImage(): Promise<Result<AssetRef | null>>;
  /** The author's own icons, kept for every book. */
  ownIcons(): Promise<Result<OwnIcon[]>>;
  /** Ask for pictures or a folder of them and add them to those icons; null when nothing was chosen. */
  importIcons(what: "files" | "folder"): Promise<Result<IconImport | null>>;
  /** Take icons out of the library, or put them back. Books that use them keep them. */
  removeIcons(ids: string[], gone: boolean): Promise<Result<void>>;
  /** Copy one into the open book. */
  useIcon(id: string): Promise<Result<AssetRef>>;
  preview(mode: PreviewMode): Promise<Result<string>>;
  /** The print preview in parts: one small document per section, and a shell that assembles them. */
  /** The section's text in each of its layouts, for the template library. */
  lookThumbs(sectionId: string, saved?: import("../src/render/look-thumbs.js").SavedLook[]): Promise<Result<import("../src/render/look-thumbs.js").LookThumbs>>;
  previewParts(): Promise<Result<{ shell: string; parts: { id: string; key: string; start: "right" | "left" | "either"; url: string }[] }>>;
  exportPdf(): Promise<Result<ExportResult>>;
  exportEpub(): Promise<Result<ExportResult>>;
  /** Print PDF and EPUB in one go: one save dialog, both files side by side. */
  exportAll(): Promise<Result<ExportResult[]>>;
  setDirty(dirty: boolean): Promise<Result<void>>;
  showFile(path: string): Promise<Result<void>>;
  /** Open a cover template tool (KDP, IngramSpark) in the browser. */
  openExternal(url: string): Promise<Result<void>>;
  /** The window is ready; returns a file the app was opened with, if any. */
  ready(): Promise<Result<string | null>>;
  /** The current style's type size (pt) and line spacing for the book's trim size. */
  styleDefaults(): Promise<Result<{ fontSize: number; lineHeight: number }>>;
  /** The words that are not in the list. */
  spellCheck(lang: SpellingLanguage, words: string[]): Promise<Result<string[]>>;
  spellSuggest(lang: SpellingLanguage, word: string): Promise<Result<string[]>>;
  /** Hints for each paragraph, in order. */
  grammarHints(lang: SpellingLanguage, texts: string[]): Promise<Result<GrammarHint[][]>>;
  pathForFile(file: File): string;
  onMenu(cb: (cmd: string) => void): void;
  onOpenPath(cb: (path: string) => void): void;
}
