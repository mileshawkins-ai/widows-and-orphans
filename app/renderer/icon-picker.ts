/**
 * The icon library: a small window of drawings, in two tabs (Modern and Classic), in groups and with a
 * search over both tabs, from which a chapter takes its icon. A click takes one and closes the window.
 */
import { ICON_TABS, type ChapterIcon } from "../../src/model/chapter-icons.js";
import { h, on } from "./state.js";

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
function outside(e: PointerEvent) { if (!panel?.contains(e.target as Node)) close(); }
on("select", close);

/** Every word typed must be found in the name, the search words or the group. */
const matches = (x: ChapterIcon, group: string, words: string[]) => { const all = `${x.name} ${x.tags} ${group}`.toLowerCase(); return words.every((w) => all.includes(w)); };

/** Open the library beside a button. `now` is the icon in use, "" for none. */
export function openIconLibrary(from: HTMLElement, now: string, pick: (id: string) => void) {
  close();
  back = from;
  const name = h("div", { class: "ch-name" }, "\u00A0"), body = h("div", { class: "ch-body" });
  const search = h("input", { type: "search", placeholder: "Search, such as sea or winter", "aria-label": "Search icons" });
  const cell = (x: ChapterIcon) => {
    const b = h("button", { type: "button", class: `ch${x.id === now ? " on" : ""}`, "data-icon": x.id, title: x.name, "aria-label": x.name, "aria-pressed": String(x.id === now), html: x.svg });
    b.addEventListener("click", () => { pick(x.id); close(); });
    for (const ev of ["mouseenter", "focus"]) b.addEventListener(ev, () => { name.textContent = x.name; });
    return b;
  };
  const tabs = ICON_TABS.map((t) => {
    const b = h("button", { type: "button", role: "tab", "data-tab": t.name, title: t.tip }, t.name);
    b.addEventListener("click", () => { tab = t.name; search.value = ""; draw(); search.focus(); });
    return b;
  });
  // The tab the chapter's icon is in comes first.
  tab = ICON_TABS.find((t) => t.groups.some((g) => g.icons.some((x) => x.id === now)))?.name ?? tab;
  const draw = () => {
    const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    // Words typed are looked for in both tabs, so neither is the open one then.
    const from = words.length ? ICON_TABS : ICON_TABS.filter((t) => t.name === tab);
    for (const b of tabs) b.setAttribute("aria-selected", String(!words.length && b.dataset.tab === tab));
    const found = from.flatMap((t) => t.groups.map((g) => ({ tab: t.name, name: g.name, icons: g.icons.filter((x) => matches(x, `${g.name} ${t.name}`, words)) }))).filter((g) => g.icons.length);
    body.replaceChildren(...(found.length ? found.map((g) => h("section", { "data-group": g.name, class: `ch-${g.tab.toLowerCase()}` }, h("h4", {}, g.name, words.length ? h("span", { class: "ch-from" }, g.tab) : ""), h("div", { class: "ch-grid" }, ...g.icons.map(cell)))) : [h("p", { class: "ch-none" }, "No icon of that name. You can upload an image of your own instead.")]));
    body.scrollTop = 0;
  };
  search.addEventListener("input", draw);
  const x = h("button", { class: "ch-close", type: "button", title: "Close (Esc)", "aria-label": "Close", html: "&times;" });
  x.addEventListener("click", close);
  panel = h("div", { class: "char-panel icon-panel", role: "dialog", "aria-label": "Icon library" }, h("div", { class: "ch-title" }, h("b", {}, "Icon library"), x), h("div", { class: "ch-icontabs", role: "tablist" }, ...tabs), search, body, name);
  panel.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } });
  document.body.append(panel);
  draw();
  const r = from.getBoundingClientRect();
  panel.style.left = `${Math.max(8, Math.min(r.left, innerWidth - panel.offsetWidth - 8))}px`;
  panel.style.top = `${Math.max(8, Math.min(r.bottom + 6, innerHeight - panel.offsetHeight - 8))}px`;
  body.querySelector(".ch.on")?.scrollIntoView({ block: "center" });
  document.addEventListener("pointerdown", outside, true);
  search.focus();
}
