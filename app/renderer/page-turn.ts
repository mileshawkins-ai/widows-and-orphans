/**
 * Page corners in the editor. With the pointer near the top left or top right corner of a book
 * page, that corner bends and the pointer becomes a page-turning hand. A click goes one book page
 * back (left) or forward (right), and the new page lands with its corner under the pointer, so
 * the next click needs no move of the mouse, across chapters too.
 */
import { placeTicks } from "./editor.js";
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
function openPages(s: Side): { y: number; page?: number }[] {
  const sheet = openSheet();
  const marks = [...sheet.querySelectorAll<HTMLElement>(".manuscript .pb-line, .manuscript .pb-tick")].map((m) => {
    const r = m.getBoundingClientRect();
    // Inside a paragraph the new page begins beside the old one's last line at the right, under it at the left.
    return { y: s === "left" ? r.bottom : r.top, page: Number(m.dataset.page) || undefined };
  });
  return [{ y: sheet.getBoundingClientRect().top, page: S.sectionPages[S.current]?.page }, ...marks];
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

function hide() {
  at = null;
  held = false;
  button.hidden = true;
}

function follow(e: MouseEvent) {
  if (!S.book || e.buttons || document.querySelector(".smenu")) return hide();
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
  button.style.left = `${Math.round(side === "right" ? c.x - REACH : c.x - PAST)}px`;
  button.style.top = `${Math.round(c.y)}px`;
  button.hidden = false;
}

// ------------------------------------------------------------------ turning

/** Scroll until a page of the open section has its corner at a height on screen, making room where there is none. */
function land(nth: number, y: number) {
  const sc = scroller(), sheet = openSheet();
  const off = () => openPages(side)[nth].y - y;
  const want = sc.scrollTop + off(), most = sc.scrollHeight - sc.clientHeight;
  if (want < 0) setRoomAbove(roomAbove - want);
  else if (want > most) { roomBelow += Math.ceil(want - most); sheet.style.minHeight = `${sheet.offsetHeight + Math.ceil(want - most)}px`; }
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
  button.classList.toggle("end", !canTurn(at, side));
  // The corner bends anew, a sign that the page has turned.
  const flap = button.querySelector("svg")!;
  flap.getAnimations().forEach((a) => { a.cancel(); a.play(); });
}

/** Put the page just turned to back under the pointer, if something moved it. */
function hold() {
  if (!at || !held || at.id !== S.current) return;
  const now = openPages(side)[at.nth];
  if (now && Math.abs(now.y - cornerY) > 0.6) land(at.nth, cornerY);
}

/** The corner of the sketch: the tip folded down along a slanting crease, its sides slightly curved, shade in the fold. Lines in the grey of the dashed page-break lines. */
const FOLD = `<svg viewBox="0 0 34 34" width="34" height="34" fill="none" stroke-width="1" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
  <defs>
    <linearGradient id="turn-shade" gradientUnits="userSpaceOnUse" x1="21" y1="11" x2="29" y2="1"><stop offset="0" stop-color="#cbc6be" stop-opacity=".6"/><stop offset="1" stop-color="#e6e2db" stop-opacity=".3"/></linearGradient>
    <linearGradient id="turn-flap" gradientUnits="userSpaceOnUse" x1="21" y1="11" x2="12" y2="27"><stop offset="0" stop-color="#f3f1ec"/><stop offset=".35" stop-color="#fefefd"/><stop offset="1" stop-color="#faf8f5"/></linearGradient>
  </defs>
  <path d="M7.5 .5H33.5V21.5Z" fill="#faf8f5"/><path d="M7.5 .5H33.5V21.5Z" fill="url(#turn-shade)" stroke="#d0cbc4"/>
  <path class="under" d="M7.5 .5Q13 13 9.5 29.5Q24 29.5 33.5 21.5Z" fill="#5a4f3a" opacity=".05"/>
  <path d="M7.5 .5Q13.5 13.5 10.5 28Q24 27.5 33.5 21.5Z" fill="url(#turn-flap)" stroke="#d0cbc4"/>
</svg>`;

export function initPageTurn() {
  button = h("button", { class: "ed-turn", type: "button", hidden: true, tabindex: "-1", html: FOLD }) as HTMLButtonElement;
  document.body.append(button);
  const sc = scroller();
  sc.addEventListener("mousemove", follow);
  button.addEventListener("mouseleave", hide);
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
