/**
 * Copyright page texts and the book-detail fields they use.
 *
 * A field (an inline of type "field") stands for a book detail such as the ISBN and always
 * shows its current value, so the page follows the Book tab. On the copyright page a line
 * whose field is empty is left out, so an unset ebook ISBN drops "Also available as an ebook".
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
const ISBNS = () => [p("ISBN ", F("isbn")), p("Also available as an ebook: ISBN ", F("ebook-isbn"))];
const PUBLISHED = () => p("Published by ", F("publisher"));

export interface CopyrightPreset { id: string; name: string; description: string; blocks: () => Block[] }

export const COPYRIGHT_PRESETS: CopyrightPreset[] = [
  {
    id: "default", name: "Default", description: "Copyright line, rights, ISBNs and publisher.",
    blocks: () => [COPY(), RIGHTS(), ...ISBNS(), PUBLISHED()],
  },
  {
    id: "fiction", name: "Fiction", description: "Adds the usual note that the story is invented.",
    blocks: () => [COPY(), RIGHTS(),
      p("This is a work of fiction. Names, characters, places and incidents are either the products of the author\u2019s imagination or are used fictitiously. Any resemblance to actual persons, living or dead, or to events or places is entirely coincidental."),
      ...ISBNS(), PUBLISHED()],
  },
  {
    id: "nonfiction", name: "Nonfiction", description: "Adds a short note on accuracy.",
    blocks: () => [COPY(), RIGHTS(),
      p("Every effort has been made to make the information in this book accurate at the time of publication. The author and publisher accept no responsibility for errors or omissions."),
      ...ISBNS(), PUBLISHED()],
  },
  {
    id: "nonfiction-legal", name: "Nonfiction with disclaimer", description: "Adds a disclaimer for advice, health, money or legal books.",
    blocks: () => [COPY(), RIGHTS(),
      p("This book is for general information only and is not a substitute for advice from a qualified professional. Consult one before acting on anything in it. The author and publisher disclaim all liability for any loss or harm arising, directly or indirectly, from the use of the information in this book."),
      p("Every effort has been made to make the information in this book accurate at the time of publication. The author and publisher accept no responsibility for errors or omissions."),
      ...ISBNS(), PUBLISHED()],
  },
  {
    id: "extensive", name: "Extensive", description: "Moral rights, full reproduction notice, first publication and a printing line.",
    blocks: () => [
      p("First published ", F("year"), " by ", F("publisher")),
      COPY(),
      p("The moral right of the author has been asserted."),
      p("All rights reserved. No part of this publication may be reproduced, stored in a retrieval system or transmitted, in any form or by any means, electronic, mechanical, photocopying, recording or otherwise, without the prior written permission of the copyright holder, except for brief quotations in a review."),
      p("This book is sold subject to the condition that it shall not be lent, resold, hired out or otherwise circulated without the publisher\u2019s prior consent in any form of binding or cover other than that in which it is published."),
      ...ISBNS(),
      p("10 9 8 7 6 5 4 3 2 1"),
    ],
  },
];
