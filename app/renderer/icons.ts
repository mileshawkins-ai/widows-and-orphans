/** Small line icons (16 px, currentColor), drawn for this app. */
const svg = (d: string, extra = "") => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${d}</svg>`;

/** Light blue: the part of an icon that shows what the tool does. */
const A = "#4c9bff";

/** For square brackets in an icon: one pixel thick with square corners, at every size. */
export const THIN = `stroke-width="1" stroke-linecap="butt" stroke-linejoin="miter" shape-rendering="crispEdges"`;
/** A subheading of the first, second or third level: an H and its number. */
export const levelIcon = (n: number) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 3.5v9M8 3.5v9M2.5 8H8"/><text x="9.8" y="12.8" font-family="Georgia,serif" font-size="8.5" stroke="none" style="fill:${A}">${n}</text></svg>`;
export const ICONS = {
  search: svg(`<circle cx="7" cy="7" r="4.2"/><path d="m10.2 10.2 3.6 3.6"/>`),
  /** Book shapes for trim sizes: a thin paperback and a hardcover with heavier boards, each lettered (Pb, Hc) beside its spine. */
  paperback: `<svg viewBox="0 0 16 16" width="16" height="16" class="ico-pb" fill="none" stroke="currentColor" stroke-linejoin="round" aria-hidden="true"><path d="M3 2.5h10.5v11H3z" stroke-width="0.9"/><path d="M4.8 2.5v11" stroke-width="0.9"/><text x="9.15" y="10.1" text-anchor="middle" font-size="5.6" font-family="Segoe UI, system-ui, sans-serif" fill="currentColor" stroke="none">Pb</text></svg>`,
  hardcover: `<svg viewBox="0 0 16 16" width="16" height="16" class="ico-hc" fill="none" stroke="currentColor" stroke-linejoin="round" aria-hidden="true"><path d="M2.6 1.8h10.8a.6.6 0 0 1 .6.6v11.2a.6.6 0 0 1-.6.6H2.6z" stroke-width="1.5"/><path d="M4.9 1.8v12.4" stroke-width="0.9"/><text x="9.5" y="10.1" text-anchor="middle" font-size="5.6" font-family="Segoe UI, system-ui, sans-serif" fill="currentColor" stroke="none">Hc</text></svg>`,
  /** An empty 16 px slot, so icon columns line up. */
  blank: `<svg viewBox="0 0 16 16" width="16" height="16" class="ico-blank" aria-hidden="true"></svg>`,
  tick: svg(`<circle cx="8" cy="8" r="6"/><path d="M5.3 8.2 7.2 10l3.5-4"/>`),
  warning: svg(`<path d="M8 2.2 14.3 13.3H1.7z"/><path d="M8 6.5v3.2M8 11.6v.1"/>`),
  undo: svg(`<path d="M5.5 4.5 2.5 7.5l3 3"/><path d="M2.5 7.5h7a4 4 0 0 1 0 8h-2"/>`),
  redo: svg(`<path d="M10.5 4.5l3 3-3 3"/><path d="M13.5 7.5h-7a4 4 0 0 0 0 8h2"/>`),
  alignCenter: svg(`<path d="M3 4h10M5 7h6M3 10h10M5 13h6"/>`),
  alignRight: svg(`<path d="M3 4h10M7 7h6M3 10h10M7 13h6"/>`),
  // Indent and outdent: one light blue bracket; its upright is the new margin, its arms the nudge from the old one.
  indent: svg(`<path d="M7 4h7M7 8h7M7 12h7"/><path d="M1.5 1.5h4v13h-4" stroke="${A}" ${THIN}/>`),
  outdent: svg(`<path d="M3.5 4h10.5M3.5 8h10.5M3.5 12h10.5"/><path d="M6.5 1.5h-4v13h4" stroke="${A}" ${THIN}/>`),
  bullets: svg(`<g stroke="${A}" fill="${A}"><circle cx="3.5" cy="4.5" r=".9"/><circle cx="3.5" cy="8" r=".9"/><circle cx="3.5" cy="11.5" r=".9"/></g><path d="M6.5 4.5h7M6.5 8h7M6.5 11.5h7"/>`),
  numbers: svg(`<path d="M2.6 3.5h1v3M2.4 6.5h1.6M2.4 9.6c.3-.5 1.6-.6 1.6.3 0 .8-1.6 1.4-1.6 2.1h1.7" stroke="${A}"/><path d="M6.5 4.5h7M6.5 8h7M6.5 11.5h7"/>`),
  scene: svg(`<path d="M2 8h3.5M10.5 8H14"/><path d="M8 5.5 10.5 8 8 10.5 5.5 8Z" fill="currentColor"/>`),
  pageBreak: svg(`<path d="M3.5 2v3.5h9V2M3.5 14v-3.5h9V14"/><path d="M1.5 8h2M5.5 8h2M9.5 8h2M13 8h1.5" stroke="${A}"/>`),
  divider: svg(`<path d="M2 8h12" stroke="${A}"/><path d="M4 4.5h8M4 11.5h5" opacity="0.45"/>`),
  footnote: svg(`<path d="M2.5 12.5h6M2.5 9.5h4"/><path d="M11 3.5h1.2v4M10.4 7.5h2.6" stroke="${A}"/>`),
  endnote: svg(`<path d="M2.5 3.5h7M2.5 6.5h4.5"/><path d="M2.5 9.5h11" opacity="0.45"/><path d="M3 11.8h1v2.7M6.5 13.5h7M11.4 3h1.2v3.6" stroke="${A}"/>`),
  picture: svg(`<rect x="2" y="3" width="12" height="10" rx="1.5"/><circle cx="6" cy="6.5" r="1.2"/><path d="m2.5 12 3.8-3.6 2.6 2.4 1.8-1.6L13.5 12"/>`),
  table: svg(`<rect x="2" y="3" width="12" height="10" rx="1"/><path d="M2 6.5h12M2 9.8h12M6.5 3v10M10 3v10"/>`),
  link: svg(`<path d="M7 9a2.8 2.8 0 0 0 4 0l2-2a2.8 2.8 0 0 0-4-4l-.7.7"/><path d="M9 7a2.8 2.8 0 0 0-4 0l-2 2a2.8 2.8 0 0 0 4 4l.7-.7"/>`),
  up: svg(`<path d="M4 9.5 8 5.5l4 4"/>`),
  down: svg(`<path d="M4 6.5 8 10.5l4-4"/>`),
  left: svg(`<path d="M9.5 4 5.5 8l4 4"/>`),
  right: svg(`<path d="M6.5 4l4 4-4 4"/>`),
  chevron: svg(`<path d="M6 4.5 9.5 8 6 11.5"/>`),
  gear: svg(`<circle cx="8" cy="8" r="2"/><path d="M8 1.8v1.6M8 12.6v1.6M1.8 8h1.6M12.6 8h1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1"/>`),
  plus: svg(`<path d="M8 3.5v9M3.5 8h9"/>`),
  book: svg(`<path d="M2.5 3.5c2-1 4-1 5.5.3 1.5-1.3 3.5-1.3 5.5-.3v9.5c-2-1-4-1-5.5.3-1.5-1.3-3.5-1.3-5.5-.3Z"/><path d="M8 3.8v9.5"/>`),
  list: svg(`<path d="M5.5 4h8M5.5 8h8M7.5 12h6"/><circle cx="2.8" cy="4" r=".7" fill="currentColor"/><circle cx="2.8" cy="8" r=".7" fill="currentColor"/><circle cx="4.8" cy="12" r=".7" fill="currentColor"/>`),
  brush: svg(`<path d="M13.5 2.5 7 9"/><path d="M7 9c-1.5-.4-3 .5-3 2.2 0 1.2-.7 1.8-1.5 2.3 2.5.6 5.7.2 5.9-2.6Z"/>`),
  page: svg(`<rect x="4" y="2" width="8" height="12" rx="1"/>`),
  spread: svg(`<path d="M8 3.5v10"/><path d="M1.5 3.5h6.5v10H1.5ZM8 3.5h6.5v10H8Z"/>`),
  phone: svg(`<rect x="4.5" y="1.5" width="7" height="13" rx="1.6"/><path d="M7 12.5h2"/>`),
  chapter: svg(`<path d="M4 2h6l2.5 2.5V14H4Z"/><path d="M6 7h4.5M6 9.5h4.5"/>`),
  part: svg(`<path d="M3 3h10v10H3Z"/><path d="M6 6.5h4M6 9h4"/>`),
  volume: svg(`<path d="M3 2.5h7.5a2 2 0 0 1 2 2v9H5a2 2 0 0 1-2-2Z"/><path d="M3 11.5a2 2 0 0 1 2-2h7.5"/>`),
  front: svg(`<path d="M4 2h8v12H4Z"/><path d="M6.5 6h3"/>`),
  image: svg(`<rect x="3" y="2" width="10" height="12" rx="1"/><path d="m3.5 11 3-2.8 2.2 2 1.6-1.3 2.2 2.1"/>`),
  /** The Insert button: a plain plus in a block's brackets. */
  insert: svg(`<path d="M4.5 1.5h-3v13h3M11.5 1.5h3v13h-3" stroke="${A}" ${THIN}/><path d="M8 5.2v5.6M5.2 8h5.6"/>`),
  /** A spacer: the gap, in brackets, between the paragraphs above and below. */
  spacer: svg(`<path d="M2 1.8h12M2 14.2h12" opacity="0.5"/><path d="M5.5 4.5h-3v7h3M10.5 4.5h3v7h-3" stroke="${A}" ${THIN}/>`),
  heading: svg(`<path d="M4.5 1.5h-3v13h3M11.5 1.5h3v13h-3" stroke="${A}" ${THIN}/><path d="M4.7 4.6h3v.7l-.8.2v2h2.2v-2l-.8-.2v-.7h3v.7l-.8.2v5l.8.2v.7h-3v-.7l.8-.2V8.4H6.9v2.1l.8.2v.7h-3v-.7l.8-.2v-5l-.8-.2z" fill="currentColor" stroke="none"/>`),
  trash: svg(`<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 9h5.8l.6-9"/>`),
};

/** A dotted circle where a number would be. */
export const NO_NUMBER = `<svg class="no-number" viewBox="0 0 12 12" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" aria-hidden="true"><circle cx="6" cy="6" r="4.6" stroke-dasharray="0 2.408"/></svg>`;
