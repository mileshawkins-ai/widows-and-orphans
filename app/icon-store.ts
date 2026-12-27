/**
 * The author's own icons: pictures brought into the icon library, for every book. They are copied into a
 * folder beside the style library, so the originals can be moved or deleted. A book that uses one gets a
 * copy of its own, and keeps it when the icon leaves the library.
 */
import { nativeImage } from "electron";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Asset } from "../src/model/types.js";
import { tidySvg } from "../src/util/tidy-svg.js";
import type { IconImport, OwnIcon } from "./shared.js";

interface Entry { id: string; name: string; group: string; file: string; mediaType: string; /** Taken out; its file goes when the app next starts, so that this can be undone. */ gone?: boolean }

const TYPES: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml" };
export const ICON_EXTENSIONS = Object.keys(TYPES);
const MAX_BYTES = 20e6, MAX_FILES = 2000, MAX_DEPTH = 4;

/** "sea-horse_02.svg" is called "Sea horse 02". */
const nameOf = (file: string) => path.parse(file).name.replace(/[-_\s]+/g, " ").trim().replace(/^./, (c) => c.toUpperCase()) || "Icon";

/** The bytes to keep, or null for what is not a picture after all. */
function read(file: string, mediaType: string): Buffer | null {
  if (fs.statSync(file).size > MAX_BYTES) return null;
  const data = fs.readFileSync(file);
  if (mediaType === "image/svg+xml") { const svg = tidySvg(data.toString("utf8")); return svg ? Buffer.from(svg) : null; }
  if (mediaType === "image/gif") return data.subarray(0, 4).toString("latin1") === "GIF8" ? data : null;
  if (mediaType === "image/webp") return data.subarray(8, 12).toString("latin1") === "WEBP" ? data : null;
  return nativeImage.createFromBuffer(data).isEmpty() ? null : data;
}

export class IconStore {
  private list: Entry[] | null = null;
  constructor(private dir: string) {}

  private entries(): Entry[] {
    if (this.list) return this.list;
    let all: Entry[] = [];
    try { all = JSON.parse(fs.readFileSync(path.join(this.dir, "icons.json"), "utf8")) as Entry[]; } catch { /* none yet */ }
    for (const x of all) if (x.gone) fs.rmSync(path.join(this.dir, x.file), { force: true });
    return (this.list = all.filter((x) => !x.gone && fs.existsSync(path.join(this.dir, x.file))));
  }
  private save() {
    fs.mkdirSync(this.dir, { recursive: true });
    fs.writeFileSync(path.join(this.dir, "icons.json"), JSON.stringify(this.entries(), null, 1));
  }

  /** What the window shows: large photographs as small copies. */
  all(): OwnIcon[] {
    return this.entries().filter((x) => !x.gone).map((x) => {
      const data = fs.readFileSync(path.join(this.dir, x.file));
      let url = `data:${x.mediaType};base64,${data.toString("base64")}`;
      if (data.length > 30_000 && /png|jpeg/.test(x.mediaType)) {
        const img = nativeImage.createFromBuffer(data);
        if (img.getSize().height > 160) url = img.resize({ height: 160, quality: "good" }).toDataURL();
      }
      return { id: x.id, name: x.name, group: x.group, url };
    });
  }

  /** Bring in files, and folders with what is in them. Icons from a folder stand under its name. */
  add(paths: string[]): IconImport {
    const found: { file: string; group: string }[] = [], done: IconImport = { added: [], had: 0, skipped: [], over: 0 };
    const walk = (p: string, group: string, depth: number) => {
      const stat = fs.lstatSync(p);
      if (stat.isDirectory()) {
        if (depth > MAX_DEPTH) return;
        for (const f of fs.readdirSync(p).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))) if (!f.startsWith(".")) walk(path.join(p, f), path.basename(p), depth + 1);
      } else if (stat.isFile()) {
        // Other files in a folder (a licence, a font) are passed over in silence.
        if (TYPES[path.extname(p).slice(1).toLowerCase()]) found.push({ file: p, group });
        else if (!depth) done.skipped.push(path.basename(p));
      }
    };
    for (const p of paths) walk(p, "Imported", 0);
    done.over = Math.max(0, found.length - MAX_FILES);
    fs.mkdirSync(this.dir, { recursive: true });
    const fresh: Entry[] = [], list = this.entries();
    for (const { file, group } of found.slice(0, MAX_FILES)) {
      const ext = path.extname(file).slice(1).toLowerCase(), mediaType = TYPES[ext];
      let data: Buffer | null = null;
      try { data = read(file, mediaType); } catch { /* cannot be read */ }
      if (!data) { done.skipped.push(path.basename(file)); continue; }
      // The same picture twice is one icon.
      const id = `own-${createHash("sha256").update(data).digest("hex").slice(0, 16)}`;
      const old = list.findIndex((x) => x.id === id);
      if (fresh.some((x) => x.id === id) || (old >= 0 && !list[old].gone)) { done.had++; continue; }
      if (old >= 0) list.splice(old, 1);
      const name = `${id}.${ext === "jpeg" ? "jpg" : ext}`;
      fs.writeFileSync(path.join(this.dir, name), data);
      fresh.push({ id, name: nameOf(file), group, file: name, mediaType });
      done.added.push(id);
    }
    // The newest come first.
    this.list = [...fresh, ...list];
    this.save();
    return done;
  }

  /** Take icons out of the library, or put them back. */
  remove(ids: string[], gone: boolean) {
    for (const x of this.entries()) if (ids.includes(x.id)) { if (gone) x.gone = true; else delete x.gone; }
    this.save();
  }

  /** The copy a book gets. Every chapter with the same icon shares it. */
  asset(id: string): Asset {
    const x = this.entries().find((y) => y.id === id);
    if (!x) throw new Error("That icon is no longer in the library.");
    return { id, mediaType: x.mediaType, fileName: x.file, data: new Uint8Array(fs.readFileSync(path.join(this.dir, x.file))) };
  }
}
