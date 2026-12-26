import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { WaoApi } from "./shared.js";

const api: WaoApi = {
  options: () => ipcRenderer.invoke("options"),
  getLibrary: () => ipcRenderer.invoke("library-get"),
  saveLibrary: (lib) => ipcRenderer.invoke("library-save", lib),
  openDocx: (p) => ipcRenderer.invoke("open-docx", p),
  openProject: (p) => ipcRenderer.invoke("open-project", p),
  recent: () => ipcRenderer.invoke("recent"),
  favouriteRecent: (p, on) => ipcRenderer.invoke("recent-favourite", p, on),
  removeRecent: (p) => ipcRenderer.invoke("recent-remove", p),
  saveProject: (saveAs) => ipcRenderer.invoke("save-project", saveAs),
  styleClip: (put) => ipcRenderer.sendSync("style-clip", put),
  setBook: (b) => ipcRenderer.invoke("set-book", b),
  addImage: () => ipcRenderer.invoke("add-image"),
  preview: (mode) => ipcRenderer.invoke("preview", mode),
  previewParts: () => ipcRenderer.invoke("preview-parts"),
  lookThumbs: (id, saved) => ipcRenderer.invoke("look-thumbs", id, saved),
  exportPdf: () => ipcRenderer.invoke("export-pdf"),
  exportEpub: () => ipcRenderer.invoke("export-epub"),
  exportAll: () => ipcRenderer.invoke("export-all"),
  setDirty: (d) => ipcRenderer.invoke("set-dirty", d),
  showFile: (p) => ipcRenderer.invoke("show-file", p),
  openExternal: (url) => ipcRenderer.invoke("open-external", url),
  ready: () => ipcRenderer.invoke("ready"),
  styleDefaults: () => ipcRenderer.invoke("style-defaults"),
  spellCheck: (lang, words) => ipcRenderer.invoke("language", { do: "check", lang, words }),
  spellSuggest: (lang, word) => ipcRenderer.invoke("language", { do: "suggest", lang, word }),
  grammarHints: (lang, texts) => ipcRenderer.invoke("language", { do: "grammar", lang, texts }),
  pathForFile: (f) => webUtils.getPathForFile(f),
  onMenu: (cb) => { ipcRenderer.on("menu", (_e, cmd) => cb(cmd)); },
  onOpenPath: (cb) => { ipcRenderer.on("open-path", (_e, p) => cb(p)); },
};

contextBridge.exposeInMainWorld("wao", api);
