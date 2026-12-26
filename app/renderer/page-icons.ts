/** Small drawings of pages: one for each type of section, and an open book showing the side a section starts on. */
import type { SectionKind, StartPage } from "../../src/model/types.js";

export const PG = { T: 1.5, H: 13, W: 9.5 };
const pgLines = (x: number, y0: number, n: number, op = 0.55) => Array.from({ length: n }, (_, i) => `<path d="M${x + 1.8} ${y0 + i * 1.7}h${i === n - 1 ? 3.5 : 5.9}" stroke="currentColor" stroke-width="0.8" opacity="${op}"/>`).join("");

/** A hint of a page's layout, by kind, drawn in a 9.5 x 13 page at x. */
export function pageDetail(kind: SectionKind, x: number): string {
  const { T, H, W } = PG;
  const lines = pgLines;
  const cx = x + W / 2;
  switch (kind) {
    case "title-page": return `<path d="M${cx - 3} 6h6M${cx - 2} 8h4" stroke="currentColor" stroke-width="1"/><path d="M${cx - 1.5} 12h3" stroke="currentColor" stroke-width="0.7" opacity="0.6"/>`;
    case "half-title": return `<path d="M${cx - 2.8} 6.5h5.6" stroke="currentColor" stroke-width="1"/>`;
    case "copyright": return [9.5, 11, 12.5].map((y, i) => `<path d="M${cx - (i === 1 ? 3 : 2.5)} ${y}h${i === 1 ? 6 : 5}" stroke="currentColor" stroke-width="0.7" opacity="0.65"/>`).join("");
    case "part": case "volume": return `<path d="M${cx - 1.5} 6.5h3M${cx - 3} 8.5h6" stroke="currentColor" stroke-width="1"/>`;
    case "epigraph": case "dedication": return `<path d="M${cx - 2.5} 5h5M${cx - 2} 6.6h4" stroke="currentColor" stroke-width="0.7" opacity="0.75"/>`;
    case "endnotes": return [4.5, 6.5, 8.5, 10.5].map((y) => `<path d="M${x + 1.8} ${y}h.8M${x + 3.6} ${y}h4.2" stroke="currentColor" stroke-width="0.7" opacity="0.65"/>`).join("");
    case "toc": return [4.5, 6.5, 8.5, 10.5].map((y) => `<path d="M${x + 1.8} ${y}h4M${x + 7} ${y}h.8" stroke="currentColor" stroke-width="0.7" opacity="0.65"/>`).join("");
    case "full-page-image": return `<rect x="${x + 1.5}" y="${T + 1.5}" width="${W - 3}" height="${H - 3}" fill="currentColor" fill-opacity="0.35"/>`;
    case "chapter": case "uncategorized": return `<path d="M${cx - 2} 5.5h4" stroke="currentColor" stroke-width="1.1"/>` + lines(x, 8.5, 4);
    default: return lines(x, 4.5, 6);
  }
}

/** A one-page icon for a section type (type menus). */
export function kindIcon(kind: SectionKind): string {
  return `<svg viewBox="0 0 12 16" width="12" height="16" aria-hidden="true"><rect x="1" y="1.5" width="9.5" height="13" rx="0.8" fill="#fff" stroke="currentColor" stroke-width="1"/>${pageDetail(kind, 1)}</svg>`;
}

export const START_NAMES: Record<StartPage, string> = { right: "Right-hand page", left: "Left-hand page", either: "Next page, left or right" };
/** A spread with the page shaded that a section starts on. */
export const sideIcon = (side: StartPage) => `<svg viewBox="0 0 18 14" width="18" height="14" aria-hidden="true"><rect x="1" y="1" width="7.5" height="12" rx="1" fill="currentColor" fill-opacity="${side === "left" ? 0.35 : 0}" stroke="currentColor" stroke-width="1"/><rect x="9.5" y="1" width="7.5" height="12" rx="1" fill="currentColor" fill-opacity="${side === "right" ? 0.35 : 0}" stroke="currentColor" stroke-width="1"/></svg>`;
