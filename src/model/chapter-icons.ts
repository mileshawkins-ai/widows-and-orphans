/**
 * The small icon a chapter can have above its heading: one of these drawings, or a picture of the
 * author's own. The drawings take the colour of the text, so they print in black and follow an
 * ebook reader's night mode.
 */
import type { Section } from "./types.js";

const svg = (d: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="2.4em" height="2.4em" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;

export const CHAPTER_ICONS: { id: string; name: string; svg: string }[] = [
  { id: "star", name: "Star", svg: svg(`<path d="M12 3.2 14.6 9l6.2.7-4.6 4.2 1.3 6.2-5.5-3.2-5.5 3.2 1.3-6.2L3.2 9.7 9.4 9Z"/>`) },
  { id: "sun", name: "Sun", svg: svg(`<circle cx="12" cy="12" r="4.2"/><path d="M12 2.8v2.6M12 18.6v2.6M2.8 12h2.6M18.6 12h2.6M5.5 5.5l1.8 1.8M16.7 16.7l1.8 1.8M18.5 5.5l-1.8 1.8M7.3 16.7l-1.8 1.8"/>`) },
  { id: "moon", name: "Moon", svg: svg(`<path d="M15.5 4.2a8.4 8.4 0 1 0 4.8 11.4A7.2 7.2 0 0 1 15.5 4.2Z"/>`) },
  { id: "leaf", name: "Leaf", svg: svg(`<path d="M5 19C3.6 10.5 9 4.6 19.6 4.4 20 15 14 20.4 5 19Z"/><path d="M5 19 14.6 9.4"/>`) },
  { id: "wave", name: "Waves", svg: svg(`<path d="M2.5 9.2q2.4-3.4 4.75 0t4.75 0 4.75 0 4.75 0M2.5 15.2q2.4-3.4 4.75 0t4.75 0 4.75 0 4.75 0"/>`) },
  { id: "anchor", name: "Anchor", svg: svg(`<circle cx="12" cy="5" r="2.1"/><path d="M12 7.1v13.6M8.4 10.4h7.2M4 13.2c.4 4.6 3.6 7.2 8 7.5 4.4-.3 7.6-2.9 8-7.5M2.6 15 4 13.2 5.8 14.6M21.4 15 20 13.2 18.2 14.6"/>`) },
  { id: "key", name: "Key", svg: svg(`<circle cx="7" cy="12" r="3.8"/><path d="M10.8 12h10.4M17.4 12v3.4M20.4 12v2.6"/>`) },
  { id: "heart", name: "Heart", svg: svg(`<path d="M12 20C5.4 15.4 3 12.2 3 8.8 3 6 5 4.2 7.4 4.2c2 0 3.6 1.1 4.6 3 1-1.9 2.6-3 4.6-3C19 4.2 21 6 21 8.8c0 3.4-2.4 6.6-9 11.2Z"/>`) },
];

/** The icon as it goes on the page; "" for none, or for a picture that is gone. `src` says where a picture is. */
export function chapterIcon(s: Pick<Section, "icon">, src: (assetId: string) => string | undefined): string {
  if (!s.icon) return "";
  if ("name" in s.icon) { const { name } = s.icon; return CHAPTER_ICONS.find((x) => x.id === name)?.svg ?? ""; }
  const at = src(s.icon.assetId);
  return at ? `<img src="${at}" alt=""/>` : "";
}
