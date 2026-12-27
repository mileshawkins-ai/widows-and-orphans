/**
 * The small icon beside each setting of a style, in the designer and on the pages of the Styles
 * tab. A setting that has an icon in the menus keeps that one; blue is what the setting changes.
 */
import { THIN, ICONS } from "./icons.js";
import { h } from "./state.js";
import { ACTION, alignIcon, indentIcon } from "./style-menu.js";
import { HYPHEN_ICON, LEAD } from "./text-block.js";
import { COUNT_ICON, SHADE_ICON, SIZE_ICON, TEXT_ICON } from "./linked.js";

const ico = (d: string) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d.replaceAll("<b", `<path stroke="${ACTION}"`)}</svg>`;
const type = (x: number, y: number, size: number, text: string, more = "") => `<text x="${x}" y="${y}" font-family="Georgia,serif" font-size="${size}" fill="currentColor" stroke="none" ${more}>${text}</text>`;
const BLUE = `style="fill:${ACTION}"`;
/** A two-headed arrow across, between the letters or words it moves apart. */
const APART = (y: number, from = 2, to = 14) => `<b d="M${from} ${y}h${to - from}M${from + 1.6} ${y - 1.6} ${from} ${y}l1.6 1.6M${to - 1.6} ${y - 1.6} ${to} ${y}l-1.6 1.6"/>`;
const PAGES = `<path d="M1.5 2.5h13v11h-13ZM8 2.5v11" opacity="0.7"/>`;

/** By the setting's key; `kind.key` where a type means something else by it. Called when drawn, once all icons are there. */
const icons = (): Record<string, string> => ({
  // the type of a part
  font: TEXT_ICON, size: SIZE_ICON, shade: SHADE_ICON, caps: LEAD.smallCaps, first: LEAD.firstIndent, hyphens: HYPHEN_ICON,
  weight: ico(type(0.2, 12.5, 13, "a") + type(7.2, 12.5, 14, "a", `style="fill:${ACTION};stroke:${ACTION};stroke-width:.9"`)),
  italic: ico(`<path d="M4 3v10M2.5 3h3M2.5 13h3"/><b d="M12.4 3 9.8 13M10.9 3h3M8.3 13h3"/>`),
  leading: ico(`<path d="M7.5 3h6.5M7.5 8h6.5M7.5 13h6.5"/><b d="M3.5 3v10M1.8 4.7 3.5 3l1.7 1.7M1.8 11.3 3.5 13l1.7-1.7"/>`),
  tracking: ico(type(0.8, 9, 9, "A") + type(9, 9, 9, "V") + APART(13)),
  words: ico(`<path d="M1.5 3v5h3.5V3M11 3v5h3.5V3"/>${APART(12.5, 4, 12)}`),
  kerning: ico(type(0.4, 11.5, 11, "A") + type(6.4, 11.5, 11, "V", BLUE)),
  ligatures: ico(type(2.6, 12.5, 13, "\uFB01")),
  tabular: ico(`<path d="M8 2v12" opacity="0.5"/>${type(1.6, 7.4, 7, "1")}${type(9.8, 7.4, 7, "7")}${type(1.6, 14, 7, "4", BLUE)}${type(9.8, 14, 7, "0", BLUE)}`),
  align: alignIcon("center"), left: indentIcon("left"), right: indentIcon("right"),
  before: LEAD.above, after: LEAD.below,
  gap: ico(`<path d="M2 2h12M2 4.5h8M2 11.5h12M2 14h8"/><b d="M8 6.4v3.2M6.8 7.4 8 6.2l1.2 1.2M6.8 8.7 8 9.9l1.2-1.2"/>`),
  // headings, ornaments, sections
  labelFormat: COUNT_ICON, number: COUNT_ICON,
  labelPrefix: ico(type(0, 12, 9, "ab", BLUE) + type(10.4, 12, 11, "1")),
  labelStyle: ico(type(1, 12.5, 12, "1") + type(8, 12.5, 10, "1", `font-style="italic" ${BLUE}`)),
  titleStyle: TEXT_ICON, style: TEXT_ICON,
  rule: ico(`<path d="M5.5 4.5h5M3.5 12.5h9" opacity="0.6"/><b d="M2 8.5h12"/>`),
  sink: ico(`<path d="M3 14V2h10v12"/><b d="M8 3.8v4.4M6.4 6.8 8 8.4l1.6-1.6"/><path d="M5.5 11h5"/>`),
  glyph: ICONS.scene,
  verso: ico(`<path d="M1.5 2.5H8v11H1.5Z" fill="${ACTION}" fill-opacity="0.35" stroke="none"/>${PAGES}`), recto: ico(`<path d="M8 2.5h6.5v11H8Z" fill="${ACTION}" fill-opacity="0.35" stroke="none"/>${PAGES}`),
  folio: ico(`<path d="M3 2h10v12H3Z"/><path d="M5.5 4.8h5M5.5 7h5" opacity="0.6"/><b d="M7 11.4h2"/>`),
  dropCap: LEAD.dropCap,
  leadIn: ico(`<b d="M2 3.5h12"/><path d="M2 7h12M2 10.5h12M2 14h7" opacity="0.6"/>`),
  afterBreak: ico(`<path d="M2 3h2.5M11.5 3H14" opacity="0.6"/><path d="M8 1.4 9.6 3 8 4.6 6.4 3Z" fill="currentColor"/><b d="M2 8h12"/><path d="M2 11h12M2 14h7" opacity="0.6"/>`),
  place: ico(`<path d="M3 2h10v12H3Z"/><b d="M5.5 6.5h5M6.5 9h3"/>`),
  paragraphs: LEAD.firstIndent,
  width: ico(`<path d="M2 3v10M14 3v10"/>${APART(8, 3.8, 12.2)}`),
});
let all: Record<string, string> | undefined;
export const settingIcon = (key: string, own?: string): string => own ?? (all ??= icons())[key] ?? "";

/** By the name of a section of settings: the groups of the Styles list, the headings of its pages and of the designer, and the Book tab. */
const level = (n: number) => ico(`<path d="M2.5 3.5v9M8 3.5v9M2.5 8H8"/>${type(9.8, 12.8, 8.5, String(n), BLUE)}`);
const sections = (): Record<string, string> => ({
  Content: ICONS.book,
  Navigation: ICONS.list,
  "Subheadings 1": level(1), "Subheadings 2": level(2), "Subheadings 3": level(3),
  Blocks: ico(`<path d="M4.5 2.5h-3v11h3M11.5 2.5h3v11h-3" stroke="${ACTION}" ${THIN}/><path d="M5.4 6h5.2M5.4 8.2h5.2M5.4 10.4h3.2"/>`),
  "Breaks and pictures": ICONS.scene,
  Settings: SLIDERS, "Advanced settings": SLIDERS,
  "Style library": ico(`<path d="M2.5 2.5h3v11h-3ZM5.5 2.5h3v11h-3Z"/><b d="m9.6 3.4 2.6-.7 2.4 10-2.6.7Z"/>`),
  Character: TEXT_ICON, Paragraph: ICONS.alignCenter, Paragraphs: LEAD.firstIndent,
  "Headers & footers": ico(`<path d="M3 2h10v12H3Z"/><b d="M5.5 4.4h5M7 11.8h2"/><path d="M5.5 7h5M5.5 9.2h5" opacity="0.5"/>`),
  "First paragraphs": LEAD.dropCap,
  "Chapter subtitles": ico(`<path d="M4 4.5h8" stroke-width="1.8"/><b d="M5 8h6"/><path d="M2.5 11.5h11M2.5 14h8" opacity="0.5"/>`),
  File: ico(`<path d="M2 4.2c0-.6.4-1 1-1h3l1.4 1.6H13c.6 0 1 .4 1 1v6c0 .6-.4 1-1 1H3c-.6 0-1-.4-1-1Z"/><b d="M2.2 7.4h11.6"/>`),
  "Book details": ico(`<path d="M3 2h10v12H3Z"/><b d="M5.5 5h5"/><path d="M5.5 8h5M5.5 10.6h3" opacity="0.6"/>`),
  "Spelling and grammar": ico(`<path d="M2 3.5h12M2 6.8h8"/><path d="M2 10.4q1-1.2 2 0t2 0" opacity="0.7"/><b d="m8.6 11 2 2.2 3.8-4.8"/>`),
  "Print settings": ico(`<path d="M4.5 6V2.5h7V6M4.5 11.5H2.5V6h11v5.5h-2"/><b d="M4.5 9.5h7v4h-7Z"/>`),
  "Chapter openings": ICONS.spread,
});
export const SLIDERS = ico(`<path d="M2 4.5h12M2 8h12M2 11.5h12" opacity="0.55"/><path d="M10 3.1v2.8M5 6.6v2.8M11.5 10.1v2.8" stroke="${ACTION}" stroke-width="1.8"/>`);
/** The small icon in front of a section's name; nothing for a name without one. */
export const sectionIcon = (name: string): HTMLElement | null => {
  const html = sections()[name];
  return html ? h("span", { class: "set-ico sec-ico", html }) : null;
};
