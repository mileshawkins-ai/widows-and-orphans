/**
 * Page corners in the editor. With the pointer near the top left or top right corner of a book
 * page, that corner bends and the pointer becomes a page-turning hand. A click goes one book page
 * back (left) or forward (right), and the new page lands with its corner under the pointer, so
 * the next click needs no move of the mouse, across chapters too.
 */
import { placeTicks } from "./editor.js";
import { tagUnder } from "./note-tags.js";
import { showPage } from "./preview.js";
import { $, S, emit, h, on } from "./state.js";

type Side = "left" | "right";
/** The page whose corner is bent: its section, and which of the section's pages it is. */
type Stop = { id: string; nth: number };

/** How far into the page, and past its edge, the corner answers. */
const REACH = 32, PAST = 7;

const scroller = () => $("editor-scroll");
const openSheet = () => document.querySelector<HTMLElement>("#editor-scroll > .sheet:not(.ed-peek)")!;

let button: HTMLButtonElement;
/** The shadow the corner casts on the page. */
let shadow: HTMLElement;
let at: Stop | null = null;
let side: Side = "right";
/** Where the bent corner stands on screen: it stays there from click to click. */
let cornerY = 0;
/** The scroll position the last turn left behind. */
let settled = -1;
/** A page was just turned to: it is held under the pointer, also when pictures load late and push the text about. */
let held = false;
/** Room added above and below the page, so that any page can land under the pointer. */
let roomAbove = 0, roomBelow = 0;

// ------------------------------------------------------------------ where the pages begin

/** The pages of the open section, in order: where each one's corner is on screen, and its page number. */
function openPages(s: Side): { y: number; page?: number; hand?: string }[] {
  const sheet = openSheet();
  const marks = [...sheet.querySelectorAll<HTMLElement>(".manuscript .pb-line, .manuscript .pb-tick")].map((m) => {
    const r = m.getBoundingClientRect();
    // Inside a paragraph the new page begins beside the old one's last line at the right, under it at the left.
    return { y: s === "left" && m.classList.contains("pb-tick") ? r.bottom - 1 : r.top, page: Number(m.dataset.page) || undefined, hand: m.dataset.side };
  });
  return [{ y: sheet.getBoundingClientRect().top, page: S.sectionPages[S.current]?.page, hand: S.sectionPages[S.current]?.side }, ...marks];
}

/** The page under a height on screen: the last one that begins above it. */
function pageAt(y: number, s: Side): number {
  const ys = openPages(s);
  let nth = 0;
  for (let i = 1; i < ys.length; i++) if (ys[i].y <= y + 0.5) nth = i;
  return nth;
}

function neighbour(id: string, by: 1 | -1) {
  const secs = S.book?.sections ?? [], i = secs.findIndex((x) => x.id === id);
  return i < 0 ? undefined : secs[i + by];
}

function canTurn(stop: Stop, s: Side): boolean {
  if (s === "left") return stop.nth > 0 || !!neighbour(stop.id, -1);
  if (neighbour(stop.id, 1)) return true;
  return stop.id === S.current ? stop.nth < openPages(s).length - 1 : (S.sectionPages[stop.id]?.pages ?? 1) > 1;
}

// ------------------------------------------------------------------ the bent corner

/** The shadow of the corner now bent: a left-hand page has its gutter at the right, a right-hand page at the left. */
function castShadow() {
  if (!at) return;
  const hand = at.id === S.current ? openPages(side)[Math.max(0, at.nth)]?.hand : undefined;
  shadow.className = `ed-turn-shadow ${side}${hand && hand !== side ? " at-gutter" : ""}`;
}

/** The corner the pointer is near, if any. A page that begins above the window has its corner at the window's top. */
function cornerNear(x: number, y: number): { stop: Stop; side: Side; x: number; y: number } | null {
  const view = scroller().getBoundingClientRect();
  if (y < view.top || y > view.bottom) return null;
  const sheets = [{ id: S.current, el: openSheet() }, ...[...document.querySelectorAll<HTMLElement>(".cont-item")].map((c) => ({ id: c.dataset.id!, el: c.querySelector<HTMLElement>(".cont-sec")! }))];
  for (const { id, el } of sheets) {
    const r = el.getBoundingClientRect();
    if (y < r.top || y > r.bottom) continue;
    const s: Side | null = x >= r.left - PAST && x <= r.left + REACH ? "left" : x <= r.right + PAST && x >= r.right - REACH ? "right" : null;
    if (!s) return null;
    const edge = s === "left" ? r.left : r.right;
    const ys = id === S.current ? openPages(s).map((p) => p.y) : [r.top];
    for (let i = ys.length - 1; i >= 0; i--) if (ys[i] >= view.top && y >= ys[i] && y <= ys[i] + REACH) return { stop: { id, nth: i }, side: s, x: edge, y: ys[i] };
    if (r.top < view.top && r.bottom > view.top + REACH && y <= view.top + REACH) return { stop: { id, nth: id === S.current ? pageAt(view.top, s) : -1 }, side: s, x: edge, y: view.top };
    return null;
  }
  return null;
}

/** On a whole pixel of the screen, which is a fraction of one where the display is scaled. */
const onPixel = (v: number) => Math.round(v * devicePixelRatio) / devicePixelRatio;

function hide() {
  at = null;
  held = false;
  button.hidden = shadow.hidden = true;
}

function follow(e: MouseEvent) {
  if (!S.book || e.buttons || document.querySelector(".smenu") || tagUnder(e.clientX, e.clientY)) return hide();
  const c = (e.target as HTMLElement).closest(".ed-star, .ed-close-x, .page-tag, .ed-peek, .ed-gap, .ed-above, .sb-label") ? null : cornerNear(e.clientX, e.clientY);
  // Page -1: a closed section scrolled past its top; which page that is shows once it is open.
  if (!c || !canTurn({ ...c.stop, nth: c.stop.nth < 0 ? 1 : c.stop.nth }, c.side)) return hide();
  at = c.stop;
  held = false;
  side = c.side;
  cornerY = c.y;
  settled = scroller().scrollTop;
  button.className = `ed-turn ${side}`;
  button.title = side === "right" ? "Next page" : "Previous page";
  button.setAttribute("aria-label", button.title);
  button.style.left = `${onPixel(side === "right" ? c.x - REACH : c.x - PAST)}px`;
  button.style.top = `${onPixel(c.y)}px`;
  if (button.hidden || !flicking) hand(0);
  button.hidden = shadow.hidden = false;
  castShadow();
  shadow.style.left = button.style.left;
  shadow.style.top = button.style.top;
}

// ------------------------------------------------------------------ turning

/** Scroll until a page of the open section has its corner at a height on screen, making room where there is none. */
function land(nth: number, y: number) {
  const sc = scroller(), sheet = openSheet();
  const off = () => openPages(side)[nth].y - y;
  const want = sc.scrollTop + off(), most = sc.scrollHeight - sc.clientHeight;
  if (want < 0) setRoomAbove(roomAbove - want);
  else if (want > most) {
    // A short page may not fill the window yet: what is still empty below it is filled first.
    const last = [...sc.children].filter((c) => (c as HTMLElement).offsetHeight).at(-1)!.getBoundingClientRect().bottom + sc.scrollTop;
    const empty = Math.max(0, sc.getBoundingClientRect().top + sc.clientHeight - parseFloat(getComputedStyle(sc).paddingBottom) - last);
    const more = Math.ceil(want - most + empty);
    roomBelow += more;
    sheet.style.minHeight = `${sheet.offsetHeight + more}px`;
  }
  sc.scrollTop += off();
  settled = sc.scrollTop;
  placeTicks();
}

function setRoomAbove(px: number) {
  roomAbove = px;
  scroller().style.setProperty("--turn-room", `${px}px`);
}

function clearRoom() {
  setRoomAbove(0);
  roomBelow = 0;
  openSheet().style.minHeight = "";
}

/** Take back the room that has scrolled out of sight; nothing on screen moves. */
function tidyRoom() {
  const sc = scroller(), sheet = openSheet();
  const above = Math.min(roomAbove, sc.scrollTop);
  if (above > 0) {
    const top = sheet.getBoundingClientRect().top;
    setRoomAbove(roomAbove - above);
    sc.scrollTop += sheet.getBoundingClientRect().top - top;
  }
  const below = Math.min(roomBelow, sheet.getBoundingClientRect().bottom - sc.getBoundingClientRect().bottom);
  if (below > 0) {
    roomBelow -= below;
    sheet.style.minHeight = roomBelow > 0 ? `${sheet.offsetHeight - below}px` : "";
    placeTicks();
  }
  settled = sc.scrollTop;
}

function turn() {
  if (!at) return;
  const by = side === "right" ? 1 : -1, y = cornerY;
  let { id, nth } = at;
  if (id !== S.current && !(nth === 0 && by < 0)) {
    // A section of the continuous view that is not open yet: open it where it stands, to know its pages.
    const top = document.querySelector<HTMLElement>(`.cont-item[data-id="${CSS.escape(id)}"] .cont-sec`)!.getBoundingClientRect().top;
    emit("select", id);
    land(0, top);
    if (nth < 0) nth = pageAt(y, side);
  }
  const last = id === S.current ? openPages(side).length - 1 : 0;
  if (nth + by >= 0 && nth + by <= last) nth += by;
  else {
    const next = neighbour(id, by);
    if (next) {
      id = next.id;
      if (id !== S.current) emit("select", id);
      nth = by > 0 ? 0 : openPages(side).length - 1;
    }
  }
  land(nth, y);
  const page = openPages(side)[nth].page;
  if (page) showPage(page);
  at = { id, nth };
  held = true;
  // At either end of the book the corner lies flat, and stray clicks do nothing.
  castShadow();
  for (const el of [button, shadow]) el.classList.toggle("end", !canTurn(at, side));
  // The corner bends anew, a sign that the page has turned.
  for (const el of [button, shadow]) {
    const svg = el.querySelector("svg")!;
    svg.style.animation = "none";
    void svg.getBoundingClientRect();
    svg.style.animation = "";
  }
  flick();
}

// ------------------------------------------------------------------ the page-turning hand

/** How far the hand leans in each step of a flick, in degrees: quickly over, and back to rest. */
const FLICK = [-7, -15, -12, -6, 0];
const STEP = 32;

/**
 * The pointer: a hand (Lucide's "pointer"). It turns on
 * its heel, so the finger sweeps the page over; the point that clicks stays where it is.
 */
const HANDS = Object.fromEntries((["right", "left"] as const).map((s) => [s, new Map([0, ...FLICK].map((lean) => {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><g${s === "left" ? ' transform="matrix(-1 0 0 1 32 0)"' : ""} stroke-linecap="round" stroke-linejoin="round">` +
    `<g transform="rotate(${lean} 18 27) translate(9.5 10) rotate(-14) scale(.86) translate(-8 -2)" fill="#fff" stroke="#2b2a27" stroke-width="1.45"><path d="M10 9.5V4a2 2 0 0 0-4 0v10l-.6-.6a2 2 0 0 0-2.83 2.82l3.6 3.6C7.5 21.14 9.2 22 12 22h2a8 8 0 0 0 8-8v-3a2 2 0 1 0-4 0v-1a2 2 0 0 0-4 0V9a2 2 0 0 0-4 0Z"/><path d="M10 9v1.5M14 10v1M18 11v.5" fill="none"/></g></g></svg>`;
  return [lean, `url("data:image/svg+xml,${encodeURIComponent(svg)}") ${s === "left" ? 23 : 9} 10, pointer`] as const;
}))])) as Record<Side, Map<number, string>>;

const hand = (lean: number) => { button.style.cursor = HANDS[side].get(lean)!; };

let flicking = 0;
/** A flick of the hand with each click. A click during one starts it afresh, so it keeps up with fast clicking. */
function flick() {
  clearTimeout(flicking);
  flicking = 0;
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  let i = 0;
  const step = () => {
    hand(FLICK[i++]);
    flicking = i < FLICK.length ? window.setTimeout(step, STEP) : 0;
  };
  step();
}

/** Put the page just turned to back under the pointer, if something moved it. */
function hold() {
  if (!at || !held || at.id !== S.current) return;
  const now = openPages(side)[at.nth];
  if (now && Math.abs(now.y - cornerY) > 0.6) land(at.nth, cornerY);
}

/** The corner of the sketch: the tip folded down along a slanting crease, its sides slightly curved, shade in the fold. Lines in the grey of the dashed page-break lines.
 * In the triangle the fold opens stands a small blue arrow, the way the page goes (mirrored at the left). */
const FOLD = `<svg viewBox="0 0 34 34" width="34" height="34" fill="none" stroke-width="1" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
  <defs>
    <linearGradient id="turn-shade" gradientUnits="userSpaceOnUse" x1="21" y1="11" x2="29" y2="1"><stop offset="0" stop-color="#cbc6be" stop-opacity=".6"/><stop offset="1" stop-color="#e6e2db" stop-opacity=".3"/></linearGradient>
    <linearGradient id="turn-flap" gradientUnits="userSpaceOnUse" x1="21" y1="11" x2="12" y2="27"><stop offset="0" stop-color="#f3f1ec"/><stop offset=".35" stop-color="#fefefd"/><stop offset="1" stop-color="#faf8f5"/></linearGradient>
  </defs>
  <path d="M7.5 .5H33.5V21.5Z" fill="#faf8f5"/><path d="M7.5 .5H33.5V21.5Z" fill="url(#turn-shade)" stroke="#d0cbc4"/>
  <path d="M7.5 .5Q13.5 13.5 10.5 28Q24 27.5 33.5 21.5Z" fill="url(#turn-flap)" stroke="#d0cbc4"/>
  <path class="way" d="M23.5 6.5H30.5M28.5 4.5 30.5 6.5 28.5 8.5" stroke="#4c9bff"/>
</svg>`;

/**
 * The blurred shadow of the flap, in the tint of the gutter's shading (.page-side in styles.css). At the
 * gutter it gives way by as much as the gutter darkens, so together they never get darker than the
 * gutter's own edge and run into each other as one shade. It ends at the page's edge.
 */
const SHADOW = `<svg viewBox="-16 0 50 52" width="50" height="52" aria-hidden="true">
  <defs>
    <filter id="turn-blur" filterUnits="userSpaceOnUse" x="-40" y="-30" width="110" height="110"><feGaussianBlur stdDeviation="4"/></filter>
    <linearGradient id="turn-give" gradientUnits="userSpaceOnUse" x1="34" y1="0" x2="16" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".35" stop-color="#fff" stop-opacity=".71"/><stop offset="1" stop-color="#fff"/></linearGradient>
    <mask id="turn-gutter" maskUnits="userSpaceOnUse" x="-16" y="0" width="50" height="52" style="mask-type:alpha"><rect x="-16" width="50" height="52" fill="url(#turn-give)"/></mask>
  </defs>
  <g class="shade"><path d="M7.5 3Q12.5 15 9.5 31Q24 31 40 24V3Z" fill="#3c2d14" opacity=".2" filter="url(#turn-blur)"/></g>
</svg>`;

export function initPageTurn() {
  button = h("button", { class: "ed-turn", type: "button", hidden: true, tabindex: "-1", html: FOLD }) as HTMLButtonElement;
  shadow = h("div", { class: "ed-turn-shadow", hidden: true, "aria-hidden": "true", html: SHADOW });
  document.body.append(shadow, button);
  const sc = scroller();
  sc.addEventListener("mousemove", follow);
  button.addEventListener("mouseleave", hide);
  // A note tag that stands in the corner can still be reached: the corner lies flat again over it.
  button.addEventListener("mousemove", (e) => { if (tagUnder(e.clientX, e.clientY)) hide(); });
  button.addEventListener("mousedown", (e) => e.preventDefault()); // the caret stays in the text
  button.addEventListener("click", turn);
  button.addEventListener("contextmenu", (e) => e.preventDefault());
  button.addEventListener("wheel", (e) => { if (!e.ctrlKey) { hide(); sc.scrollBy(0, e.deltaY); } }, { passive: true });
  let timer = 0;
  sc.addEventListener("scroll", () => {
    if (at && Math.abs(sc.scrollTop - settled) > 1) { if (held) hold(); else hide(); }
    clearTimeout(timer);
    if (roomAbove || roomBelow) timer = window.setTimeout(tidyRoom, 160);
  });
  window.addEventListener("resize", hide);
  window.addEventListener("keydown", hide, true); // typing, or moving about with the keys
  const grown = new ResizeObserver(hold);
  for (const id of ["editor", "ed-before", "ed-above"]) grown.observe($(id));
  // Any section opened begins without added room. Set up before the editor, so this comes first.
  on("select", clearRoom);
}
