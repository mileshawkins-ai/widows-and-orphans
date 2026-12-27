/**
 * Favourite templates: an asterisk over a template's picture, only an outline until it is one, puts it
 * at the front of its list. Favourites are the author's, not the project's, so they are kept with the
 * style library. The mark is the one of the opening screen; it sits on the picture, on a round white
 * ground, so it is not taken for the red asterisk beside a name, which says that a style is custom.
 */
import { asterisk, asteriskOutline } from "../../src/util/asterisk.js";
import { h, S } from "./state.js";
import { saveLibrary } from "./styles-tab.js";

/** What a favourite is called in the library: `template/harbour`, `section:title-page/classic`. */
const key = (type: string, id: string) => `${type}/${id}`;
const isFavourite = (type: string, id: string) => !!S.library.favourites?.includes(key(type, id));

/** The same list with the favourites first, each half in its own order. */
export const favouritesFirst = <T extends { id: string }>(type: string, list: T[]): T[] =>
  [...list.filter((x) => isFavourite(type, x.id)), ...list.filter((x) => !isFavourite(type, x.id))];

/** The asterisk on a picture. `done` draws the list again. */
export function favouriteMark(type: string, x: { id: string; name: string }, done: () => void): HTMLElement {
  const k = key(type, x.id), on = isFavourite(type, x.id);
  const b = h("button", {
    type: "button", class: "fav-mark", "data-fav": k, "aria-pressed": String(on), "aria-label": `Favourite: ${x.name}`,
    title: on ? "Favourite: kept at the front. Click to undo." : "Make a favourite and keep it at the front", html: on ? asterisk(13) : asteriskOutline(15),
  });
  b.addEventListener("click", (e) => {
    e.stopPropagation(); // the template itself is not taken
    const others = (S.library.favourites ?? []).filter((y) => y !== k);
    S.library.favourites = on ? others : [...others, k];
    saveLibrary();
    done();
    const again = document.querySelector<HTMLElement>(`[data-fav="${CSS.escape(k)}"]`), row = again?.closest<HTMLElement>(".lk-row");
    if (again && row) row.scrollLeft = again.parentElement!.offsetLeft - 24;
    again?.focus({ preventScroll: true });
  });
  b.addEventListener("keydown", (e) => e.stopPropagation());
  return b;
}
