/**
 * The icon library: a small window of drawings, in three tabs, in groups and with a search over all of
 * them, from which a chapter takes its icon. A click takes one and closes the window. Modern and Classic
 * come with the app; the third tab holds the pictures the author brings in, for every book. It is called
 * "Import own library" until there are any, and "Custom" from then on.
 */
import { ICON_TABS, type ChapterIcon } from "../../src/model/chapter-icons.js";
import type { Section } from "../../src/model/types.js";
import type { IconGroup } from "../../src/model/chapter-icons.js";
import { ICONS } from "./icons.js";
import { S, esc, h, on, toast, unwrap, wao } from "./state.js";

const OWN = "Custom";
/** The author's own icons, once they were read. */
let own: IconGroup[] | null = null;
async function readOwn() {
  const groups = new Map<string, ChapterIcon[]>();
  for (const x of unwrap(await wao.ownIcons())) groups.set(x.group, [...(groups.get(x.group) ?? []), { id: x.id, name: x.name, tags: "", svg: `<img src="${x.url}" alt="" loading="lazy"/>`, height: 0 }]);
  own = [...groups].map(([name, icons]) => ({ name, icons }));
}
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? "" : "s"}`;
const failed = (e: unknown) => toast(`<strong>That did not work</strong><br/>${esc((e as Error).message)}`);

const FILES = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 2.5h8.5V11M2.5 5H11v8.5H2.5Z"/><path d="M6.75 7v4.5M4.5 9.25H9" stroke="#4c9bff"/></svg>`;
const FOLDER = `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1.8 13V3.2h4.4l1.4 1.9h6.6V13Z"/><path d="M8 6.9v4.3M5.85 9.05h4.3" stroke="#4c9bff"/></svg>`;

/** The tab last used, while the app is open. */
let tab = ICON_TABS[0].name;
let panel: HTMLElement | null = null, back: HTMLElement | null = null;

function close() {
  if (!panel) return;
  panel.remove();
  panel = null;
  document.removeEventListener("pointerdown", outside, true);
  // The button may have been drawn again since.
  if (back) (back.isConnected ? back : document.getElementById(back.id))?.focus();
}
function outside(e: PointerEvent) { const t = e.target as HTMLElement; if (!panel?.contains(t) && !t.closest("#toast")) close(); }
on("select", close);

/** Every word typed must be found in the name, the search words or the group. */
const matches = (x: ChapterIcon, group: string, words: string[]) => { const all = `${x.name} ${x.tags} ${group}`.toLowerCase(); return words.every((w) => all.includes(w)); };

/** Open the library beside a button. `now` is the icon in use, "" for none. */
export function openIconLibrary(from: HTMLElement, now: string, pick: (icon: NonNullable<Section["icon"]>) => void) {
  close();
  back = from;
  const name = h("div", { class: "ch-name" }, "\u00A0"), body = h("div", { class: "ch-body" });
  const search = h("input", { type: "search", spellcheck: "false", placeholder: "Search, such as sea or winter", "aria-label": "Search icons" });
  const mine = (x: ChapterIcon) => x.id.startsWith("own-");
  const cell = (x: ChapterIcon) => {
    const b = h("button", { type: "button", class: `ch${x.id === now ? " on" : ""}`, "data-icon": x.id, title: x.name, "aria-label": x.name, "aria-pressed": String(x.id === now), html: x.svg });
    b.addEventListener("click", () => { if (mine(x)) void take(x.id); else { pick({ name: x.id }); close(); } });
    for (const ev of ["mouseenter", "focus"]) b.addEventListener(ev, () => { name.textContent = x.name; });
    if (!mine(x)) return b;
    return h("span", { class: "ch-own" }, b, cross(`Remove ${x.name} from the library`, [x], `<strong>${esc(x.name)}</strong> removed from the library.`));
  };
  const tabs = [...ICON_TABS, { name: OWN, tip: "Your own icons, for every book" }].map((t) => {
    const b = h("button", { type: "button", role: "tab", "data-tab": t.name, title: t.tip }, t.name);
    b.addEventListener("click", () => { tab = t.name; search.value = ""; draw(); search.focus(); });
    return b;
  });
  /** The author's own go into the book as a picture, so it keeps them on another computer too. */
  const take = async (id: string) => {
    try {
      const a = unwrap(await wao.useIcon(id));
      S.book!.assets[a.id] = a;
      pick({ assetId: a.id });
      close();
    } catch (e) { failed(e); }
  };
  const all = () => [...ICON_TABS, { name: OWN, groups: own ?? [] }];
  const holds = () => all().find((t) => t.groups.some((g) => g.icons.some((x) => x.id === now)))?.name;
  const reread = async () => { await readOwn(); if (panel === self) draw(); };
  /** The cross that takes icons out of the library; chapters that have them keep them. */
  const cross = (label: string, icons: ChapterIcon[], done: string) => {
    const b = h("button", { class: "ch-out", type: "button", title: `${label}. Chapters that use ${icons.length === 1 ? "it keep it" : "them keep them"}.`, "aria-label": label, html: "&times;" }), ids = icons.map((x) => x.id);
    b.addEventListener("click", async () => {
      try {
        unwrap(await wao.removeIcons(ids, true));
        await reread();
        search.focus();
        toast(`${done} <button class="link" id="toast-undo" type="button">Undo</button>`, 10000);
        document.getElementById("toast-undo")!.onclick = async () => { document.getElementById("toast")!.hidden = true; unwrap(await wao.removeIcons(ids, false)); await reread(); };
      } catch (e) { failed(e); }
    });
    return b;
  };
  const bring = async (what: "files" | "folder") => {
    try {
      const r = unwrap(await wao.importIcons(what));
      if (!r) return;
      // What cannot be drawn after all, such as a damaged file, goes out again.
      await readOwn();
      const fresh = own!.flatMap((g) => g.icons).filter((x) => r.added.includes(x.id)), bad: ChapterIcon[] = [];
      await Promise.all(fresh.map((x) => new Promise<void>((ok) => { const i = new Image(); i.onload = () => ok(); i.onerror = () => { bad.push(x); ok(); }; i.src = x.svg.match(/src="([^"]+)"/)![1]; })));
      if (bad.length) { unwrap(await wao.removeIcons(bad.map((x) => x.id), true)); r.skipped.push(...bad.map((x) => x.name)); }
      const added = fresh.length - bad.length;
      await reread();
      const left = r.skipped.length ? `${count(r.skipped.length, "file")} could not be used: ${esc(r.skipped.slice(0, 3).join(", "))}${r.skipped.length > 3 ? " and others" : ""}.` : "";
      toast([added ? `<strong>${count(added, "icon")} imported.</strong>` : r.had || r.skipped.length ? "Nothing new to import." : "No pictures found there.", r.had ? `${r.had} already in the library.` : "", left, r.over ? `${r.over} more were left out: at most 2,000 at a time.` : ""].filter(Boolean).join(" "), 8000);
    } catch (e) { failed(e); }
  };
  const importer = () => {
    const button = (what: "files" | "folder", icon: string, label: string, tip: string) => {
      const b = h("button", { class: "chip v-chip", type: "button", "data-import": what, title: tip, html: icon });
      b.append(label);
      b.addEventListener("click", () => void bring(what));
      return b;
    };
    return h("div", { class: "ch-import" }, button("files", FILES, "Import icons", "Choose one or more pictures: SVG, PNG, JPEG, GIF or WebP"), button("folder", FOLDER, "Import folder", "Every picture in a folder and in the folders inside it. Each folder becomes a group."));
  };
  // The tab the chapter's icon is in comes first.
  tab = holds() ?? tab;
  const draw = () => {
    const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    // Words typed are looked for in every tab, so none is the open one then.
    const from = words.length ? all() : all().filter((t) => t.name === tab), ownTab = !words.length && tab === OWN;
    tabs.at(-1)!.replaceChildren(...(own?.length ? [OWN] : [h("span", { class: "ch-plus", html: ICONS.plus }), "Import own library"]));
    for (const b of tabs) b.setAttribute("aria-selected", String(!words.length && b.dataset.tab === tab));
    const found = from.flatMap((t) => t.groups.map((g) => ({ tab: t.name, name: g.name, icons: g.icons.filter((x) => matches(x, `${g.name} ${t.name}`, words)) }))).filter((g) => g.icons.length);
    body.replaceChildren(ownTab ? importer() : "", ...(found.length ? found.map((g) => h("section", { "data-group": g.name, class: `ch-${g.tab.toLowerCase()}` },
      h("h4", {}, g.name, words.length ? h("span", { class: "ch-from" }, g.tab) : ownTab ? cross(`Remove \u201C${g.name}\u201D (${count(g.icons.length, "icon")}) from the library`, g.icons, `${count(g.icons.length, "icon")} removed from the library.`) : ""),
      h("div", { class: "ch-grid" }, ...g.icons.map(cell)))) : ownTab ? [] : [h("p", { class: "ch-none" }, "No icon of that name. You can upload an image of your own instead.")]));
    body.scrollTop = 0;
  };
  search.addEventListener("input", draw);
  const x = h("button", { class: "ch-close", type: "button", title: "Close (Esc)", "aria-label": "Close", html: "&times;" });
  x.addEventListener("click", close);
  panel = h("div", { class: "char-panel icon-panel", role: "dialog", "aria-label": "Icon library" }, h("div", { class: "ch-title" }, h("b", {}, "Icon library"), x), h("div", { class: "ch-icontabs", role: "tablist" }, ...tabs), search, body, name);
  panel.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } });
  const self = panel;
  document.body.append(panel);
  draw();
  const r = from.getBoundingClientRect();
  panel.style.left = `${Math.max(8, Math.min(r.left, innerWidth - panel.offsetWidth - 8))}px`;
  panel.style.top = `${Math.max(8, Math.min(r.bottom + 6, innerHeight - panel.offsetHeight - 8))}px`;
  body.querySelector(".ch.on")?.scrollIntoView({ block: "center" });
  document.addEventListener("pointerdown", outside, true);
  search.focus();
  // The first time, the author's own are read while the window is open already.
  if (!own) readOwn().then(() => {
    if (panel !== self) return;
    if (!search.value) tab = holds() ?? tab;
    draw();
    body.querySelector(".ch.on")?.scrollIntoView({ block: "center" });
  }).catch(failed);
}
