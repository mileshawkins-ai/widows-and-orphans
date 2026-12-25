/**
 * The ruler under the book scrubber: which printed page numbers to write and which ticks to draw,
 * so that a short book shows every page and a long one still has round numbers with room between them.
 */
const STEPS = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000];

export interface Ruler {
  /** Pages from one written number to the next. */
  every: number;
  /** Pages from one small tick to the next. */
  small: number;
  ticks: { page: number; size: "small" | "middle" | "main" }[];
  /** Position in the book (from 1) and the number printed there. */
  numbers: { page: number; no: number }[];
}

/** `first` is the position of the page printed as 1; the pages before it, the front matter, carry no number. */
export function ruler(total: number, first: number, width: number): Ruler {
  const px = total > 1 ? width / (total - 1) : width;
  const last = total - first + 1;
  const room = (step: number) => step * px >= String(last).length * 6 + 9;
  const every = STEPS.find(room) ?? STEPS[STEPS.length - 1];
  const small = STEPS.find((s) => every % s === 0 && s * px >= 2.5) ?? every;
  const half = every % 2 === 0 && (every / 2) % small === 0 && every / 2 > small ? every / 2 : 0;
  const ticks: Ruler["ticks"] = [], numbers: Ruler["numbers"] = [];
  for (let page = 1; page <= total; page++) {
    const no = page - first + 1;
    if (no < 1) { if ((first - page) % small === 0) ticks.push({ page, size: "small" }); continue; }
    const main = no % every === 0 || no === 1;
    if (main || no % small === 0) ticks.push({ page, size: main ? "main" : half && no % half === 0 ? "middle" : "small" });
    // Page 1 is always written, and a round number too close to it is not.
    if (no === 1 || (no % every === 0 && (no - 1) * px >= String(no).length * 3 + 12)) numbers.push({ page, no });
  }
  return { every, small, ticks, numbers };
}
