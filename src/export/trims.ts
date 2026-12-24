/**
 * Trim sizes offered by Amazon KDP for print books (checked against
 * https://kdp.amazon.com/en_US/help/topic/G201857950, December 2026), with
 * default margins. Pure data, shared by the exporters and the app.
 */

export interface TrimSize {
  id: string;
  widthIn: number;
  heightIn: number;
  /** Default margins in inches: top, bottom, inside (gutter), outside. */
  margins: { top: number; bottom: number; inside: number; outside: number };
  /** KDP offers this size for hardcover as well as paperback. */
  hardcover: boolean;
  group: "Novels and memoir" | "Non-fiction and textbooks" | "Large, square and landscape";
}

function trim(w: number, h: number, group: TrimSize["group"], hardcover = false): TrimSize {
  const small = w <= 5.5;
  const large = w >= 7;
  const margins = small
    ? { top: 0.6, bottom: 0.7, inside: 0.75, outside: 0.55 }
    : large
      ? { top: 0.75, bottom: 0.85, inside: 0.875, outside: 0.7 }
      : { top: 0.7, bottom: 0.8, inside: 0.85, outside: 0.65 };
  if (w === 5.5) Object.assign(margins, { top: 0.65, bottom: 0.75, inside: 0.8, outside: 0.6 });
  return { id: `${w}x${h}`, widthIn: w, heightIn: h, margins, hardcover, group };
}

export const TRIM_LIST: TrimSize[] = [
  trim(5, 8, "Novels and memoir"),
  trim(5.06, 7.81, "Novels and memoir"),
  trim(5.25, 8, "Novels and memoir"),
  trim(5.5, 8.5, "Novels and memoir", true),
  trim(6, 9, "Novels and memoir", true),
  trim(6.14, 9.21, "Non-fiction and textbooks", true),
  trim(6.69, 9.61, "Non-fiction and textbooks"),
  trim(7, 10, "Non-fiction and textbooks", true),
  trim(7.44, 9.69, "Non-fiction and textbooks"),
  trim(7.5, 9.25, "Non-fiction and textbooks"),
  trim(8, 10, "Large, square and landscape"),
  trim(8.25, 6, "Large, square and landscape"),
  trim(8.25, 8.25, "Large, square and landscape"),
  trim(8.25, 11, "Large, square and landscape", true),
  trim(8.27, 11.69, "Large, square and landscape"),
  trim(8.5, 8.5, "Large, square and landscape"),
  trim(8.5, 11, "Large, square and landscape"),
];

export const TRIM_SIZES: Record<string, TrimSize> = Object.fromEntries(TRIM_LIST.map((t) => [t.id, t]));

/** "6 × 9 in (15.24 × 22.86 cm)" */
export function trimLabel(t: TrimSize): string {
  const cm = (n: number) => (Math.round(n * 2.54 * 100) / 100).toString();
  return `${t.widthIn} \u00D7 ${t.heightIn} in (${cm(t.widthIn)} \u00D7 ${cm(t.heightIn)} cm)`;
}

/** KDP's minimum inside (gutter) margin for a page count, in inches. */
export function kdpMinGutter(pages: number): number {
  if (pages <= 150) return 0.375;
  if (pages <= 300) return 0.5;
  if (pages <= 500) return 0.625;
  if (pages <= 700) return 0.75;
  return 0.875;
}

/** KDP's minimum outside, top and bottom margin without bleed, in inches. */
export const KDP_MIN_OUTSIDE = 0.25;
/** The same for a book with bleed. */
export const KDP_MIN_OUTSIDE_BLEED = 0.375;

/** How far a picture may hang into the outside and inside margins, in inches. */
export function hangRoom(m: { outside: number; inside: number }, pages: number, bleed: boolean): { outside: number; inside: number } {
  return {
    outside: Math.max(0, m.outside - (bleed ? KDP_MIN_OUTSIDE_BLEED : KDP_MIN_OUTSIDE)),
    inside: Math.max(0, m.inside - kdpMinGutter(pages)),
  };
}
