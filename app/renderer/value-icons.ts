/**
 * Pictures of what a box can look like, for the buttons and menus that choose between them: its
 * corners, border, padding, background, shadow and title. Blue is what the setting changes.
 */
const B = "#4c9bff";
const ico = (d: string) => `<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const box = (more: string) => `<rect x="2" y="2.5" width="12" height="11" rx="0.6" ${more}/>`;
/** No line there, only where it would be. */
const NOWHERE = `stroke-dasharray="1.4 1.8" opacity="0.55"`;
const inner = (by: number) => box("") + `<rect x="${2 + by}" y="${2.5 + by}" width="${12 - 2 * by}" height="${11 - 2 * by}" fill="${B}" fill-opacity="0.45" stroke="none"/>`;
const grey = (ink: number) => box(`fill="currentColor" fill-opacity="${ink}" stroke="${B}"`);
const paper = `<rect x="1.8" y="1.8" width="10" height="9.4" rx="0.6" fill="#fff"/>`;
/** A blur, as layers that grow fainter. */
const under = (ink: number, far: number) => [0, 1, 2].map((i) => `<rect x="${2.4 - i * 0.5 + far / 2}" y="${2.6 - i * 0.5 + far}" width="${9.6 + i}" height="${9 + i}" rx="${1 + i * 0.5}" fill="${B}" fill-opacity="${ink}" stroke="none"/>`).join("");
const words = (y: number) => `<path d="M4.5 ${y}h7M4.5 ${y + 2.4}h5" stroke-width="1" opacity="0.7"/>`;

const ICON: Record<string, Record<string, string>> = {
  corners: {
    square: ico(`<path d="M3 13.5V3h10.5" stroke="${B}" stroke-width="1.7" stroke-linecap="butt" stroke-linejoin="miter"/>`),
    round: ico(`<path d="M3 13.5V9a6 6 0 0 1 6-6h4.5" stroke="${B}" stroke-width="1.7" stroke-linecap="butt"/>`),
  },
  border: {
    none: ico(box(NOWHERE)),
    thin: ico(box(`stroke="${B}" stroke-width="0.8"`)),
    medium: ico(box(`stroke="${B}" stroke-width="1.7"`)),
    thick: ico(box(`stroke="${B}" stroke-width="3"`)),
    hairline: ico(box(`stroke="${B}" stroke-width="0.9"`)),
    frame: ico(box(`stroke="${B}" stroke-width="0.9"`) + `<rect x="4.4" y="4.9" width="7.2" height="6.2" fill="currentColor" fill-opacity="0.35" stroke="none"/>`),
  },
  pad: { small: ico(inner(1.3)), medium: ico(inner(2.7)), large: ico(inner(4.1)) },
  fill: { none: ico(box(NOWHERE) + `<path d="M3.5 12 12.5 4" stroke="${B}"/>`), pale: ico(grey(0.08)), light: ico(grey(0.24)), medium: ico(grey(0.5)) },
  shadow: { none: ico(paper), soft: ico(under(0.17, 1.6) + paper), strong: ico(under(0.4, 2.2) + paper), solid: ico(`<rect x="4.4" y="4.4" width="10" height="9.4" rx="0.6" fill="${B}" stroke="none"/>${paper}`) },
  title: {
    none: ico(box("") + words(6.8)),
    above: ico(box("") + `<path d="M4.5 5.4h4.5" stroke="${B}" stroke-width="1.8"/>` + words(8.6)),
    band: ico(`<path d="M2 3.1a.6.6 0 0 1 .6-.6h10.8a.6.6 0 0 1 .6.6v3.5H2Z" fill="${B}" fill-opacity="0.35" stroke="none"/>` + box("") + `<path d="M2 6.6h12"/><path d="M4.5 4.6h4" stroke="${B}" stroke-width="1.5"/>` + words(9)),
  },
};
export const valueIcon = (key: string, value: string): string | undefined => ICON[key]?.[value];
