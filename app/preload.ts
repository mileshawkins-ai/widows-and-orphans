import { contextBridge, ipcRenderer, webUtils } from "electron";
import type { WaoApi } from "./shared.js";

const api: WaoApi = {
  options: () => ipcRenderer.invoke("options"),
  openDocx: (p) => ipcRenderer.invoke("open-docx", p),
  updateMeta: (m) => ipcRenderer.invoke("update-meta", m),
  preview: (r) => ipcRenderer.invoke("preview", r),
  exportPdf: (r) => ipcRenderer.invoke("export-pdf", r),
  exportEpub: (r) => ipcRenderer.invoke("export-epub", r),
  showFile: (p) => ipcRenderer.invoke("show-file", p),
  updateSection: (id, patch) => ipcRenderer.invoke("update-section", id, patch),
  addSection: (afterId, kind) => ipcRenderer.invoke("add-section", afterId, kind),
  setSectionImage: (id) => ipcRenderer.invoke("set-section-image", id),
  removeSection: (id) => ipcRenderer.invoke("remove-section", id),
  pathForFile: (f) => webUtils.getPathForFile(f),
  onMenu: (cb) => { ipcRenderer.on("menu", (_e, cmd) => cb(cmd)); },
  onOpenPath: (cb) => { ipcRenderer.on("open-path", (_e, p) => cb(p)); },
};

contextBridge.exposeInMainWorld("wao", api);
