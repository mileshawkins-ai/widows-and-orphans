/**
 * The book's title, subtitle, author and publisher, wherever they are changed: under Book
 * details, on the title page, on the half title page or in the sidebar. All of them follow.
 */
import type { BookField, BookMeta } from "../../src/model/types.js";
import { detailsFrom, fieldsFor, followDetails } from "../../src/model/title-blocks.js";
import { S, changed, emit, section } from "./state.js";

/** After a detail changed: the title pages, the Book tab and the copyright page show the new one. */
export function detailsChanged(was: BookMeta, except?: string) {
  const book = S.book!;
  for (const s of book.sections) {
    if (s.id === except) continue;
    const blocks = followDetails(s, was, book.meta);
    if (!blocks) continue;
    s.blocks = blocks;
    if (s.id === S.current) emit("section-text");
  }
  for (const f of ["title", "subtitle", "author", "publisher"] as const) {
    const el = document.querySelector<HTMLInputElement>(`#book-tab [data-key="${f}"]`);
    if (el && el !== document.activeElement) el.value = book.meta[f] ?? "";
  }
  document.dispatchEvent(new Event("wao-meta"));
  emit("outline");
  changed();
}

export function setDetail(field: BookField, value: string) {
  const book = S.book!, was = { ...book.meta }, v = value.trim();
  if ((!v && (field === "title" || field === "author")) || v === (was[field] ?? "")) return;
  Object.assign(book.meta, { [field]: v || undefined });
  detailsChanged(was);
}

/** After typing on a title page (or replacing words in it): its words become the book's details. */
export function readTitlePage(s = section()) {
  if (!s || !fieldsFor(s.kind).length) return;
  const book = S.book!, was = { ...book.meta }, typed = detailsFrom(s, was);
  if (!Object.keys(typed).length) return;
  Object.assign(book.meta, typed);
  detailsChanged(was, s.id);
}
