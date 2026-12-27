/**
 * The small icon a chapter can have above its heading: a drawing from the library, or a picture of the
 * author's own. The library has two tabs: "Modern", line drawings, and "Classic", old woodcuts and printers'
 * ornaments. The drawings take the colour of the text, so they print in black and follow an
 * ebook reader's night mode.
 */
import { CLASSIC } from "./icon-classic.js";
import { LIBRARY } from "./icon-library.js";
import type { Section } from "./types.js";

const svg = (d: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="2.4em" height="2.4em" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

export interface ChapterIcon { id: string; name: string; /** Words to search by. */ tags: string; svg: string; /** Its height on the page, in em. */ height: number }

/** The app's own drawings: group, id, name, words to search by, drawing. */
const OWN: [string, string, string, string, string][] = [
  ["Sky and weather", "star", "Star", "night sky favourite", `<path d="M12 3.2 14.6 9l6.2.7-4.6 4.2 1.3 6.2-5.5-3.2-5.5 3.2 1.3-6.2L3.2 9.7 9.4 9Z"/>`],
  ["Sky and weather", "sun", "Sun", "day weather summer", `<circle cx="12" cy="12" r="4.2"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M18.5 5.5l-1.8 1.8M7.3 16.7l-1.8 1.8"/>`],
  ["Sky and weather", "moon", "Moon", "night crescent", `<path d="M15.5 4.2a8.4 8.4 0 1 0 4.8 11.4A7.2 7.2 0 0 1 15.5 4.2Z"/>`],
  ["Land and plants", "leaf", "Leaf", "plant tree nature", `<path d="M5 19C3.6 10.5 9 4.6 19.6 4.4 20 15 14 20.4 5 19Z"/><path d="M5 19 14.6 9.4"/>`],
  ["Sea and travel", "wave", "Waves", "sea water ocean tide", `<path d="M2.5 9.2q2.4-3.4 4.75 0t4.75 0 4.75 0 4.75 0M2.5 15.2q2.4-3.4 4.75 0t4.75 0 4.75 0 4.75 0"/>`],
  ["Sea and travel", "anchor", "Anchor", "ship harbour sea", `<circle cx="12" cy="5" r="2.1"/><path d="M12 7.1v13.6M8.4 10.4h7.2M4 13.2c.4 4.6 3.6 7.2 8 7.5 4.4-.3 7.6-2.9 8-7.5M2.6 15 4 13.2 5.8 14.6M21.4 15 20 13.2 18.2 14.6"/>`],
  ["Houses and places", "key", "Key", "lock door secret", `<circle cx="7" cy="12" r="3.8"/><path d="M10.8 12h10.4M17.4 12v3.4M20.4 12v2.6"/>`],
  ["People and body", "heart", "Heart", "love romance", `<path d="M12 20C5.4 15.4 3 12.2 3 8.8 3 6 5 4.2 7.4 4.2c2 0 3.6 1.1 4.6 3 1-1.9 2.6-3 4.6-3C19 4.2 21 6 21 8.8c0 3.4-2.4 6.6-9 11.2Z"/>`],
  ["Objects", "candle", "Candle", "light flame night", `<path d="M9 11h6v9H9ZM6.5 20h11M12 11V8.8"/><path d="M12 8.8c-1.7 0-2.4-1.1-2.4-2.3C9.6 5 11 4.2 12 2.5c1 1.7 2.4 2.5 2.4 4 0 1.2-.7 2.3-2.4 2.3Z"/>`],
  ["Objects", "lantern", "Lantern", "light lamp night", `<path d="M9.5 5h5M8 8l1.5-3h5L16 8M7 8h10M8 8v9M16 8v9M7 17h10v3.5H7Z"/><path d="M10 5a2 2 0 0 1 4 0"/><path d="M12 14.8c-1.2 0-1.8-.8-1.8-1.7 0-1.1 1-1.7 1.8-3 .8 1.3 1.8 1.9 1.8 3 0 .9-.6 1.7-1.8 1.7Z"/>`],
];
/** A solid drawing in one outline, as large as its lines need. */
const solid = (w: number, h: number, d: string, foot: number, em: number) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${+(em * w / h).toFixed(2)}em" height="${em}em" fill="currentColor" aria-hidden="true"><path transform="matrix(1 0 0 -1 0 ${h - foot})" d="${d}"/></svg>`;

export interface IconGroup { name: string; icons: ChapterIcon[] }
/** The line drawings; the app's own come first in their groups. */
const MODERN: IconGroup[] = LIBRARY.map(([group, list]) => ({
  name: group,
  icons: [...OWN.filter(([g]) => g === group).map(([, ...x]) => x), ...list].map(([id, name, tags, d]) => ({ id, name, tags, svg: svg(d), height: 2.4 })),
}));
/** The library an icon is chosen from, tab by tab. */
export const ICON_TABS: { name: string; tip: string; groups: IconGroup[] }[] = [
  { name: "Modern", tip: "Line drawings", groups: MODERN },
  { name: "Classic", tip: "Old woodcuts and printers\u2019 ornaments", groups: CLASSIC.map(([name, list]) => ({ name, icons: list.map(([id, title, tags, w, h, d, foot, em]) => ({ id, name: title, tags, svg: solid(w, h, d, foot, em), height: em })) })) },
];
const byId = new Map(ICON_TABS.flatMap((t) => t.groups).flatMap((g) => g.icons.map((x) => [x.id, x] as const)));
export const iconNamed = (id: string): ChapterIcon | undefined => byId.get(id);

/** The icon as it goes on the page; "" for none, or for a picture that is gone. `src` says where a picture is. */
export function chapterIcon(s: Pick<Section, "icon">, src: (assetId: string) => string | undefined): string {
  if (!s.icon) return "";
  if ("name" in s.icon) { const { name } = s.icon; return iconNamed(name)?.svg ?? ""; }
  const at = src(s.icon.assetId);
  return at ? `<img src="${at}" alt=""/>` : "";
}
