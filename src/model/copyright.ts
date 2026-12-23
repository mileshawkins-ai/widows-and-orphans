/**
 * Copyright page texts and the book-detail fields they use.
 *
 * A field (an inline of type "field") stands for a book detail such as the ISBN and always
 * shows its current value, so the page follows the Book tab. On the copyright page a line
 * whose field is empty is left out, so an unset ISBN drops its line.
 */
import type { Block, BookMeta, FieldName, Inline } from "./types.js";

type Book = { meta: BookMeta };

export const FIELD_NAMES: Record<FieldName, string> = {
  isbn: "Print ISBN",
  "ebook-isbn": "Ebook ISBN",
  year: "Year",
  author: "Author",
  title: "Title",
  publisher: "Publisher",
};

/** An ISBN without "urn:isbn:", or "" when the identifier isn't an ISBN (e.g. a generated urn:uuid). */
export function isbnOf(id: string | undefined): string {
  const raw = String(id ?? "").replace(/^urn:isbn:/i, "").trim();
  return /^(97[89])?\d{9}[\dX]$/i.test(raw.replace(/[-\s]/g, "")) ? raw : "";
}

export function fieldValue(book: Book, name: FieldName): string {
  const m = book.meta;
  switch (name) {
    case "isbn": return isbnOf(m.identifier);
    case "ebook-isbn": return isbnOf(m.ebookIsbn) || (m.ebookIsbn ?? "").trim();
    case "year": return (m.date ?? new Date().toISOString()).slice(0, 4);
    case "author": return m.author ?? "";
    case "title": return m.title ?? "";
    case "publisher": return m.publisher ?? "";
  }
}

/** Blocks with an empty field are left out (copyright page). */
export function withoutEmptyFields(book: Book, blocks: Block[]): Block[] {
  const empty = (inl: Inline[]) => inl.some((i) => i.type === "field" && !fieldValue(book, i.name));
  return blocks.filter((b) => !((b.type === "paragraph" || b.type === "heading") && empty(b.content)))
    .map((b) => (b.type === "text-block" ? { ...b, blocks: withoutEmptyFields(book, b.blocks) } : b));
}

// ------------------------------------------------------------------ ready-made texts

type Piece = string | FieldName;
const F = (name: FieldName): Piece => `\u0000${name}`;
const p = (...pieces: Piece[]): Block => ({
  type: "paragraph",
  content: pieces.map((x): Inline => (x.startsWith("\u0000") ? { type: "field", name: x.slice(1) as FieldName } : { type: "text", text: x })),
});

const COPY = () => p("Copyright \u00A9 ", F("year"), " ", F("author"));
const RIGHTS = () => p("All rights reserved. No part of this book may be reproduced in any form without written permission from the author, except for brief quotations in a review.");
const ISBNS = () => [p("ISBN ", F("isbn")), p("Also available as an ebook.")];
const PUBLISHED = () => p("Published by ", F("publisher"));

const NOTE = {
  fiction: () => p("This is a work of fiction. Names, characters, places and incidents are either the products of the author\u2019s imagination or are used fictitiously. Any resemblance to actual persons, living or dead, or to events or places is entirely coincidental."),
  accuracy: () => p("Every effort has been made to make the information in this book accurate at the time of publication. The author and publisher accept no responsibility for errors or omissions, or for any loss or harm arising from the use of the information in this book."),
  memoir: () => p("This is a work of nonfiction. It reflects the author\u2019s present recollections of experiences over time. Some names and identifying details have been changed to protect the privacy of the people involved, and some events have been compressed and dialogue recreated."),
};

export interface CopyrightPreset { id: string; name: string; description: string; blocks: () => Block[] }

export const COPYRIGHT_PRESETS: CopyrightPreset[] = [
  {
    id: "fiction", name: "Fiction", description: "The usual copyright page, with the note that the story is invented.",
    blocks: () => [COPY(), RIGHTS(),
      NOTE.fiction(),
      ...ISBNS(), PUBLISHED()],
  },
  {
    id: "nonfiction", name: "Nonfiction", description: "With a short note on accuracy and a general disclaimer.",
    blocks: () => [COPY(), RIGHTS(),
      NOTE.accuracy(),
      ...ISBNS(), PUBLISHED()],
  },
  {
    id: "memoir", name: "Memoir", description: "With a note that this is the author's recollection and some names have been changed.",
    blocks: () => [COPY(), RIGHTS(),
      NOTE.memoir(),
      ...ISBNS(), PUBLISHED()],
  },
];

// ------------------------------------------------------------------ layouts

export type CopyrightLayout = "classic" | "centred" | "ruled" | "caps" | "narrow" | "fine";

export const COPYRIGHT_LAYOUTS: { id: CopyrightLayout; name: string; description: string }[] = [
  { id: "classic", name: "Classic", description: "Small type, aligned left." },
  { id: "centred", name: "Centred", description: "Every line centred on the page." },
  { id: "ruled", name: "Ruled", description: "Centred between two thin rules." },
  { id: "caps", name: "Small capitals", description: "The copyright line in small capitals, the rest aligned left." },
  { id: "narrow", name: "Narrow column", description: "A narrow column on the left, with white space beside it." },
  { id: "fine", name: "Fine print", description: "Smaller, tighter type for long texts." },
];

/** CSS for the layouts, shared by the books, the editor and the gallery. `sel` gives the element around the paragraphs. */
export function copyrightLayoutCss(sel: (id: CopyrightLayout) => string): string {
  return `
${sel("centred")} p, ${sel("ruled")} p { text-align: center; }
${sel("ruled")} { border-top: 0.5pt solid currentColor; border-bottom: 0.5pt solid currentColor; padding-top: 1em; padding-bottom: 0.3em; }
${sel("caps")} > p:first-child { font-variant: small-caps; letter-spacing: 0.06em; font-size: 1.12em; }
${sel("narrow")} p { margin-right: 36%; }
${sel("fine")} p { font-size: 0.86em; line-height: 1.35; margin-bottom: 0.45em; text-align: justify; }
`;
}

// ------------------------------------------------------------------ parts to tick

/** One line or paragraph the author can tick on or off. It is found in the page by its wording. */
export interface CopyrightPart {
  id: string;
  label: string;
  hint?: string;
  /** Matches the paragraph's text; fields read as "{isbn}". */
  match: RegExp;
  /** The paragraph; `value` is what the author typed. */
  make: (value: string) => Block;
  /** A value typed on the page itself, e.g. the cover designer's name. */
  input?: { placeholder: string; initial?: string };
  /** A value kept with the book details, so it changes everywhere. */
  meta?: { key: "identifier" | "ebookIsbn" | "publisher"; placeholder: string };
  /** Shown indented under the part before it. */
  nested?: boolean;
}

/** A line made of fixed words and the author's own, e.g. "Cover design by Jane Doe". */
const credit = (id: string, label: string, match: RegExp, words: string, placeholder = "Name"): CopyrightPart =>
  ({ id, label, match, make: (v) => p(`${words} ${v}`), input: { placeholder } });

/** In the order they appear on the page. */
export const COPYRIGHT_PARTS: CopyrightPart[] = [
  { id: "copyright", label: "Copyright line", hint: "The year and author come from the Book tab.", match: /^(copyright\b|\u00A9)/i, make: COPY },
  { id: "rights", label: "All rights reserved", match: /^all rights reserved/i, make: RIGHTS },
  { id: "fiction", label: "Work of fiction", hint: "Says that the story and its people are invented.", match: /work of fiction/i, make: () => NOTE.fiction() },
  { id: "accuracy", label: "Accuracy disclaimer", hint: "For nonfiction: no responsibility for errors or loss.", match: /every effort has been made/i, make: () => NOTE.accuracy() },
  { id: "memoir", label: "Memoir note", hint: "Recollections over time, some names changed.", match: /present recollections/i, make: () => NOTE.memoir() },
  credit("editor", "Edited by", /^edited by\s*/i, "Edited by"),
  credit("cover", "Cover design by", /^cover (?:design(?:ed)?) by\s*/i, "Cover design by"),
  credit("interior", "Interior design by", /^interior (?:design(?:ed)?) by\s*/i, "Interior design by"),
  credit("illustrations", "Illustrations by", /^(?:illustrations|illustrated) by\s*/i, "Illustrations by"),
  credit("photo", "Cover photograph by", /^cover (?:photograph|photo|photography|image) (?:by|\u00A9)\s*/i, "Cover photograph by"),
  { id: "edition", label: "Edition", match: /^(?=.{0,40}$)(?=.*\b(?:edition|printing|impression)\b)/i, make: (v) => p(v), input: { placeholder: "First edition, 2027", initial: "First edition, {year}" } },
  { id: "isbn", label: "Print ISBN", match: /^ISBN\b|^\{isbn\}/i, make: () => p("ISBN ", F("isbn")), meta: { key: "identifier", placeholder: "978\u2026" } },
  { id: "ebook", label: "Also available as an ebook", match: /^also available as an e-?book/i, make: () => p("Also available as an ebook."), nested: true },
  { id: "ebook-isbn", label: "Ebook ISBN", match: /^e-?book ISBN|^\{ebook-isbn\}/i, make: () => p("Ebook ISBN ", F("ebook-isbn")), meta: { key: "ebookIsbn", placeholder: "978\u2026" } },
  credit("lccn", "Library of Congress number", /^library of congress control number:?\s*/i, "Library of Congress Control Number:", "2027\u2026"),
  { id: "publisher", label: "Published by", match: /^published by/i, make: PUBLISHED, meta: { key: "publisher", placeholder: "Publisher" } },
  { id: "website", label: "Website", match: /^(?=\S+$)(?:https?:\/\/|www\.)?[\w-]+(?:\.[\w-]+)+(?:\/\S*)?$/i, make: (v) => p(v), input: { placeholder: "www.example.com" } },
  credit("printed", "Printed in", /^printed in\s*/i, "Printed in", "Country"),
];
