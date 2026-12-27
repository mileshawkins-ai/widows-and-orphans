/**
 * Import recognition test: builds manuscripts the way different authors really type them
 * (see each case below), imports them and compares the sections found with the expected ones.
 *
 *   npx tsx scripts/test-import.ts [name filter] [--keep dir]
 *
 * Expected outline, one string per section: "kind[/matter] [label] [| title]".
 */
import fs from "node:fs";
import path from "node:path";
import {
  AlignmentType, Document, HeadingLevel, ImageRun, LevelFormat, Packer, PageBreak, Paragraph, SectionType, TextRun,
  type IParagraphOptions, type ISectionOptions,
} from "docx";
import { importDocx } from "../src/import/docx.js";
import { readParagraphs } from "../src/import/paragraphs.js";
import { plainText, type Block, type Book, type Section } from "../src/model/types.js";

// ------------------------------------------------------------------ manuscript kit

const SUBJECTS = ["The ferryman", "Her brother", "A gull", "The innkeeper", "Nobody", "The surveyor", "Marian", "The boy"];
const VERBS = ["watched the tide", "counted the lamps", "said nothing", "walked as far as the wall", "folded the map", "waited by the door"];
const ENDS = ["until the rain came.", "and thought of home.", "while the kettle cooled.", "as if it mattered.", "before the bell rang.", "though the road was long."];
let seed = 1;
const pick = <T,>(a: T[]) => a[(seed = (seed * 16807) % 2147483647) % a.length];
const sentence = () => `${pick(SUBJECTS)} ${pick(VERBS)} ${pick(ENDS)}`;

type Opts = { b?: boolean; i?: boolean; size?: number; caps?: boolean; center?: boolean; right?: boolean; br?: boolean } & Partial<IParagraphOptions>;
/** One paragraph. `br` puts a manual page break in front of the text; "\n" is a line break. */
function p(text: string, o: Opts = {}): Paragraph {
  const { b, i, size, caps, center, right, br, ...rest } = o;
  return new Paragraph({
    ...(center ? { alignment: AlignmentType.CENTER } : right ? { alignment: AlignmentType.RIGHT } : {}),
    ...rest,
    children: [
      ...(br ? [new PageBreak()] : []),
      ...text.split("\n").map((t, n) => new TextRun({ text: t, bold: b, italics: i, size: size && size * 2, allCaps: caps, break: n ? 1 : undefined })),
    ],
  });
}
const h = (text: string, level: 1 | 2 | 3 = 1, o: Opts = {}) =>
  p(text, { heading: [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3][level - 1], ...o });
const styled = (style: string, text: string, o: Opts = {}) => p(text, { style, ...o });
const blank = (n = 1) => Array.from({ length: n }, () => p(""));
const pageBreak = () => new Paragraph({ children: [new PageBreak()] });
/** Paragraphs of prose, with some short dialogue lines in between. */
function prose(n = 6): Paragraph[] {
  return Array.from({ length: n }, (_, k) => (k % 3 === 2 ? p(`“${pick(SUBJECTS)}?” she said.`) : p([sentence(), sentence(), sentence(), sentence(), sentence()].join(" "))));
}
const spaced = (ps: Paragraph[]) => ps.flatMap((x) => [x, p("")]);

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const picture = (wIn: number, hIn: number) => new Paragraph({ children: [new ImageRun({ type: "png", data: PNG, transformation: { width: wIn * 96, height: hIn * 96 } })] });

const customStyles = (names: Record<string, { basedOn?: string; run?: object; paragraph?: object }>) => ({
  paragraphStyles: Object.entries(names).map(([name, s]) => ({ id: name.replace(/\W/g, ""), name, basedOn: s.basedOn ?? "Normal", run: s.run, paragraph: s.paragraph })),
});

interface Case {
  name: string;
  children?: Paragraph[];
  sections?: ISectionOptions[];
  doc?: Partial<ConstructorParameters<typeof Document>[0]>;
  expect: string[];
  meta?: { title?: string; subtitle?: string; author?: string };
  /** Block-level checks. */
  check?: (sections: Section[]) => string | undefined;
}

const types = (s: Section) => s.blocks.map((b) => b.type);
const count = (s: Section, t: Block["type"]) => types(s).filter((x) => x === t).length;
const headings = (s: Section) => s.blocks.flatMap((b) => (b.type === "heading" ? [`${b.level}:${plainText(b.content)}`] : []));

const cases: Case[] = [
  {
    name: "plain lines, nothing bold or centred, no page breaks",
    children: [p("Chapter 1"), ...prose(), p("Chapter 2"), ...prose(), p("Chapter 3"), ...prose()],
    expect: ["chapter 1", "chapter 2", "chapter 3"],
  },
  {
    name: "plain chapter number, plain title on the next line",
    children: [
      p("Chapter One"), p("The Harbour"), ...prose(), p("Chapter Two"), p("What the Tide Left"), ...prose(), p("Chapter Three"), p("Home?"), ...prose()],
    expect: ["chapter One | The Harbour", "chapter Two | What the Tide Left", "chapter Three | Home?"],
  },
  {
    name: "chapter number without title: first line of the story is not a title",
    children: [p("Chapter 1", { b: true }), p("It rained."), ...prose(), p("Chapter 2", { b: true }), ...prose(), p("Chapter 3", { b: true }), p("“Run!”"), ...prose()],
    expect: ["chapter 1", "chapter 2", "chapter 3"],
  },
  {
    name: "bare numbers only",
    children: [p("1", { center: true }), ...prose(), p("2", { center: true }), ...prose(), p("3", { center: true }), ...prose(), p("4", { center: true }), ...prose()],
    expect: ["chapter 1", "chapter 2", "chapter 3", "chapter 4"],
  },
  {
    name: "bare number words after page breaks, prologue and epilogue",
    children: [p("PROLOGUE", { center: true }), ...prose(), p("ONE", { center: true, br: true }), ...prose(), p("TWO", { center: true, br: true }), ...prose(), p("THREE", { center: true, br: true }), ...prose(), p("EPILOGUE", { center: true, br: true }), ...prose()],
    expect: ["chapter/body | Prologue", "chapter One", "chapter Two", "chapter Three", "chapter/body | Epilogue"],
  },
  {
    name: "numbered titles in bold: 1. The Letter",
    children: [p("1. The Letter", { b: true }), ...prose(), p("2. The Reply", { b: true }), ...prose(), p("3. The Silence", { b: true }), ...prose()],
    expect: ["chapter 1 | The Letter", "chapter 2 | The Reply", "chapter 3 | The Silence"],
  },
  {
    name: "titles only: large bold centred text after page breaks",
    children: [
      p("The Lighthouse", { b: true, center: true, size: 16 }), ...prose(), p("Low Water", { b: true, center: true, size: 16, br: true }), ...prose(),
      p("The Long Walk Home", { b: true, center: true, size: 16, br: true }), ...prose()],
    expect: ["chapter | The Lighthouse", "chapter | Low Water", "chapter | The Long Walk Home"],
  },
  {
    name: "titles only: larger text, no breaks, with small bold subheadings",
    children: [
      p("Why We Sleep Badly", { b: true, size: 18 }), ...prose(3), p("Light and noise", { b: true }), ...prose(3), p("Caffeine", { b: true }), ...prose(3),
      p("What Helps", { b: true, size: 18 }), ...prose(3), p("Routine", { b: true }), ...prose(3), p("Darkness", { b: true }), ...prose(3)],
    expect: ["chapter | Why We Sleep Badly", "chapter | What Helps"],
    check: (s) => (headings(s[0]).join() === "2:Light and noise,2:Caffeine" ? undefined : `subheadings: ${headings(s[0])}`),
  },
  {
    name: "no headings at all, only page breaks",
    children: [...prose(9), pageBreak(), ...prose(9), pageBreak(), ...prose(9), pageBreak(), ...prose(9)],
    expect: ["chapter", "chapter", "chapter", "chapter"],
  },
  {
    name: "Word section breaks (next page) instead of page breaks",
    sections: [["The Lamp", 1], ["The Oar", 2], ["The Rope", 3]].map(([t]) => ({ properties: { type: SectionType.NEXT_PAGE }, children: [p(String(t), { center: true }), ...prose()] })),
    expect: ["chapter | The Lamp", "chapter | The Oar", "chapter | The Rope"],
  },
  {
    name: "pushed to the next page with blank lines",
    children: [...blank(6), p("Chapter One", { center: true }), ...blank(2), ...prose(), ...blank(14), p("Chapter Two", { center: true }), ...blank(2), ...prose()],
    expect: ["chapter One", "chapter Two"],
  },
  {
    name: "number and title both Heading 1",
    children: [h("Chapter 1"), h("The Harbour"), ...prose(), h("Chapter 2"), h("The Tide"), ...prose()],
    expect: ["chapter 1 | The Harbour", "chapter 2 | The Tide"],
  },
  {
    name: "number and title in one heading with a line break",
    children: [h("CHAPTER ONE\nThe Harbour"), ...prose(), h("CHAPTER TWO\nThe Tide"), ...prose()],
    expect: ["chapter One | The Harbour", "chapter Two | The Tide"],
  },
  {
    name: "book title is Heading 1, chapters Heading 2, subheadings Heading 3",
    children: [h("The Salt Road"), p("by Imogen Thale"), h("Introduction", 2), ...prose(), h("The Coast", 2), ...prose(3), h("Tides", 3), ...prose(3), h("The Crossing", 2), ...prose()],
    meta: { title: "The Salt Road", author: "Imogen Thale" },
    expect: ["uncategorized/front | Introduction", "chapter | The Coast", "chapter | The Crossing"],
    check: (s) => (headings(s[1]).join() === "2:Tides" ? undefined : `subheadings: ${headings(s[1])}`),
  },
  {
    name: "parts Heading 1, chapters Heading 2",
    children: [h("Part One: Before"), h("Chapter 1", 2), ...prose(), h("Chapter 2", 2), ...prose(), h("Part Two: After"), h("Chapter 3", 2), ...prose()],
    expect: ["part One | Before", "chapter 1", "chapter 2", "part Two | After", "chapter 3"],
  },
  {
    name: "parts Heading 1, titled chapters Heading 2, sections Heading 3",
    children: [h("Part One: Before"), h("Gulls", 2), ...prose(3), h("Nests", 3), ...prose(3), h("Herring", 2), ...prose(3), h("Part Two: After"), h("Salt", 2), ...prose(3)],
    expect: ["part One | Before", "chapter | Gulls", "chapter | Herring", "part Two | After", "chapter | Salt"],
    check: (s) => (headings(s[1]).join() === "2:Nests" ? undefined : `subheadings: ${headings(s[1])}`),
  },
  {
    name: "parts and other sections Heading 1, titled chapters Heading 2",
    children: [
      h("The Salt Road"), p("by Imogen Thale"), h("A Word on Names"), ...prose(3), h("Introduction"), ...prose(3), h("Part One"), h("Gulls", 2), ...prose(3), h("Herring", 2), ...prose(3),
      h("Part Two"), h("Salt", 2), ...prose(3), h("Rope", 2), ...prose(3), h("Epilogue"), ...prose(3), h("Where They Are Now"), ...prose(3), h("Acknowledgements"), p("Thank you, all.")],
    meta: { title: "The Salt Road", author: "Imogen Thale" },
    expect: ["uncategorized/front | A Word on Names", "uncategorized/front | Introduction", "part One", "chapter | Gulls", "chapter | Herring", "part Two", "chapter | Salt", "chapter | Rope",
      "chapter/body | Epilogue", "uncategorized/back | Where They Are Now", "acknowledgements/back | Acknowledgements"],
  },
  {
    name: "parts Heading 1 with an opening text, titled chapters Heading 2",
    children: [h("Part One: Before"), ...prose(3), h("Gulls", 2), ...prose(3), h("Herring", 2), ...prose(3), h("Part Two: After"), ...prose(3), h("Salt", 2), ...prose(3)],
    expect: ["part One | Before", "chapter | Gulls", "chapter | Herring", "part Two | After", "chapter | Salt"],
    check: (s) => (s[0].blocks.length === 3 ? undefined : "the part's opening text was lost"),
  },
  {
    name: "part number Heading 1, its title a plain line, numbered chapter titles Heading 2",
    children: [h("PART I"), p("Before", { center: true }), h("1. Gulls", 2), ...prose(3), h("2. Herring", 2), ...prose(3), h("PART II"), p("After", { center: true }), h("3. Salt", 2), ...prose(3)],
    expect: ["part I | Before", "chapter 1 | Gulls", "chapter 2 | Herring", "part II | After", "chapter 3 | Salt"],
  },
  {
    name: "titled parts Heading 1 and titled chapters Heading 2 on new pages",
    children: [h("Winter"), h("Gulls", 2, { br: true }), ...prose(), h("Herring", 2, { br: true }), ...prose(), h("Spring", 1, { br: true }), h("Salt", 2, { br: true }), ...prose(), h("Rope", 2, { br: true }), ...prose()],
    expect: ["part | Winter", "chapter | Gulls", "chapter | Herring", "part | Spring", "chapter | Salt", "chapter | Rope"],
  },
  {
    name: "parts and chapters both Heading 1, sections Heading 2",
    children: [h("Part One: Before"), h("Gulls"), ...prose(3), h("Nests", 2), ...prose(3), h("Herring"), ...prose(3), h("Nets", 2), ...prose(3), h("Part Two: After"), h("Salt"), ...prose(3), h("Pans", 2), ...prose(3)],
    expect: ["part One | Before", "chapter | Gulls", "chapter | Herring", "part Two | After", "chapter | Salt"],
    check: (s) => (headings(s[1]).join() === "2:Nests" ? undefined : `subheadings: ${headings(s[1])}`),
  },
  {
    name: "titled chapters Heading 1 that open with a Heading 2 section",
    children: [h("Soil"), h("What it is", 2), ...prose(3), h("What it needs", 2), ...prose(3), h("Rain"), h("Where it falls", 2), ...prose(3), h("Where it goes", 2), ...prose(3)],
    expect: ["chapter | Soil", "chapter | Rain"],
  },
  {
    name: "parts without the word Part (Heading 1), numbered chapters Heading 2",
    children: [h("Winter"), h("1", 2), ...prose(), h("2", 2), ...prose(), h("Spring"), h("3", 2), ...prose(), h("4", 2), ...prose()],
    expect: ["part | Winter", "chapter 1", "chapter 2", "part | Spring", "chapter 3", "chapter 4"],
  },
  {
    name: "numbered sections inside titled chapters stay inside the chapter",
    children: [h("The Coast"), p("1", { center: true }), ...prose(), p("2", { center: true }), ...prose(), h("The Crossing"), p("1", { center: true }), ...prose(), p("2", { center: true }), ...prose()],
    expect: ["chapter | The Coast", "chapter | The Crossing"],
    check: (s) => (count(s[0], "internal-number") === 2 && count(s[1], "internal-number") === 2 ? undefined : `blocks: ${types(s[0])}`),
  },
  {
    name: "one chapter missed its heading style",
    children: [h("Chapter 1"), ...prose(), p("Chapter 2"), ...prose(), h("Chapter 3"), ...prose()],
    expect: ["chapter 1", "chapter 2", "chapter 3"],
  },
  {
    name: "publisher styles: Chapter Number, Chapter Title, Part Title",
    doc: { styles: customStyles({ "Chapter Number": {}, "Chapter Title": {}, "Part Title": {}, "Body Text First": {} }) },
    children: [styled("PartTitle", "The Shore"), styled("ChapterNumber", "1"), styled("ChapterTitle", "Gulls"), ...prose(), styled("ChapterNumber", "2"), styled("ChapterTitle", "Herring"), ...prose()],
    expect: ["part | The Shore", "chapter 1 | Gulls", "chapter 2 | Herring"],
  },
  {
    name: "custom style based on Heading 1",
    doc: { styles: customStyles({ "My Big Heading": { basedOn: "Heading1" } }) },
    children: [styled("MyBigHeading", "Gulls"), ...prose(), styled("MyBigHeading", "Herring"), ...prose()],
    expect: ["chapter | Gulls", "chapter | Herring"],
  },
  {
    name: "Word numbers the chapters automatically",
    doc: { numbering: { config: [{ reference: "ch", levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "Chapter %1", alignment: AlignmentType.LEFT }] }] } },
    children: [h("Gulls", 1, { numbering: { reference: "ch", level: 0 } }), ...prose(), h("Herring", 1, { numbering: { reference: "ch", level: 0 } }), ...prose()],
    expect: ["chapter 1 | Gulls", "chapter 2 | Herring"],
  },
  {
    name: "every chapter title uses Word's Title style",
    children: [styled("Title", "Gulls"), ...prose(), styled("Title", "Herring"), ...prose(), styled("Title", "Salt"), ...prose()],
    expect: ["chapter | Gulls", "chapter | Herring", "chapter | Salt"],
  },
  {
    name: "full front and back matter without heading styles",
    doc: { title: "Document1", creator: "Microsoft Office User" },
    children: [
      p("THE SALT ROAD", { center: true, size: 24 }), p("A Novel", { center: true, i: true }), ...blank(3), p("Imogen Thale", { center: true }),
      p("Copyright © 2026 Imogen Thale", { br: true }), p("All rights reserved. No part of this book may be reproduced."), p("ISBN 978-1-4028-9462-6"),
      p("For Tom, who waited", { center: true, i: true, br: true }),
      p("“The sea has no memory of roads.”", { i: true, br: true }), p("— Harbour saying"),
      p("Contents", { b: true, br: true }), p("Chapter 1: Gulls\t5"), p("Chapter 2: Herring\t19"), p("Acknowledgments\t40"),
      p("Chapter 1: Gulls", { b: true, br: true }), ...prose(), p("Chapter 2: Herring", { b: true, br: true }), ...prose(),
      p("Acknowledgments", { b: true, br: true }), p("Thank you to everyone at the harbour office, and to my patient family."),
      p("About the Author", { b: true, br: true }), p("Imogen Thale lives by the sea."),
      p("Also by Imogen Thale", { b: true, br: true }), p("The Glass Tide"), p("Nine Lamps")],
    meta: { title: "The Salt Road", subtitle: "A Novel", author: "Imogen Thale" },
    expect: ["copyright/front", "dedication/front", "epigraph/front", "chapter 1 | Gulls", "chapter 2 | Herring", "acknowledgements/back | Acknowledgments", "about-author/back | About the Author", "also-by/back | Also by Imogen Thale"],
  },
  {
    name: "typed contents list without page numbers",
    children: [p("Table of Contents"), p("Introduction"), p("Chapter 1 Gulls"), p("Chapter 2 Herring"), p("Conclusion"), p("Introduction"), ...prose(), p("Chapter 1 Gulls"), ...prose(), p("Chapter 2 Herring"), ...prose(), p("Conclusion"), ...prose()],
    expect: ["uncategorized/front | Introduction", "chapter 1 | Gulls", "chapter 2 | Herring", "uncategorized | Conclusion"],
  },
  {
    name: "half title, praise, author's note, glossary",
    children: [
      p("The Salt Road", { center: true }), p("Praise for The Salt Road", { b: true, br: true }), p("“Luminous.” — The Harbour Times"), p("“I wept.” — A. Reader"),
      p("The Salt Road", { center: true, b: true, size: 26, br: true }), p("by Imogen Thale", { center: true }),
      p("Author’s Note", { b: true, br: true }), ...prose(2), p("Chapter 1", { b: true, br: true }), ...prose(), p("Chapter 2", { b: true, br: true }), ...prose(), p("Glossary", { b: true, br: true }), p("Neap: a weak tide."), p("Slack: the pause between tides.")],
    meta: { title: "The Salt Road", author: "Imogen Thale" },
    expect: ["half-title/front", "testimonials/front | Praise for The Salt Road", "uncategorized/front | Author’s Note", "chapter 1", "chapter 2", "uncategorized/back | Glossary"],
  },
  {
    name: "standard manuscript format, # scene breaks",
    children: [
      p("Imogen Thale"), p("12 Harbour Street"), p("imogen@example.com"), p("About 80,000 words", { right: true }), ...blank(8), p("THE SALT ROAD", { center: true }), p("by Imogen Thale", { center: true }),
      p("CHAPTER ONE", { center: true, br: true }), ...prose(), p("#", { center: true }), ...prose(), p("CHAPTER TWO", { center: true, br: true }), ...prose()],
    meta: { title: "The Salt Road", author: "Imogen Thale" },
    expect: ["chapter One", "chapter Two"],
    check: (s) => (count(s[0], "scene-break") === 1 ? undefined : `scene breaks: ${count(s[0], "scene-break")}`),
  },
  {
    name: "scene breaks as single blank lines",
    children: [h("Chapter 1"), ...prose(8), p(""), ...prose(8), h("Chapter 2"), p(""), ...prose(8), p(""), ...prose(8)],
    expect: ["chapter 1", "chapter 2"],
    check: (s) => (s.every((x) => count(x, "scene-break") === 1) ? undefined : `scene breaks: ${s.map((x) => count(x, "scene-break"))}`),
  },
  {
    name: "blank line after every paragraph is not a scene break",
    children: [p("Chapter 1"), p(""), ...spaced(prose(8)), p("Chapter 2"), p(""), ...spaced(prose(8))],
    expect: ["chapter 1", "chapter 2"],
    check: (s) => (s.every((x) => count(x, "scene-break") === 0) ? undefined : `scene breaks: ${s.map((x) => count(x, "scene-break"))}`),
  },
  {
    name: "prose that mentions chapters and parts",
    children: [
      h("Reading Slowly"), ...prose(), p("Chapter three was the hardest to write."), p("Part of me knew."), p("Book One of the trilogy sold badly."), ...prose(),
      h("Reading Aloud"), p("Introduction to the method follows."), ...prose(), p("In chapter 4 we return to this."), ...prose()],
    expect: ["chapter | Reading Slowly", "chapter | Reading Aloud"],
  },
  {
    name: "bold signs, letters and shouted lines in fiction are not chapters",
    children: [p("Chapter 1", { center: true, b: true }), ...prose(3), p("NO ENTRY", { center: true, b: true }), ...prose(3), p("Chapter 2", { center: true, b: true, br: true }), ...prose(3), p("THE END", { center: true })],
    expect: ["chapter 1", "chapter 2"],
  },
  {
    name: "point-of-view names and datelines under the chapter number",
    children: [p("Chapter 1", { center: true, b: true }), p("SARAH", { center: true }), p("London, June 1943", { i: true }), ...prose(), p("Chapter 2", { center: true, b: true }), p("TOM", { center: true }), p("Paris, June 1943", { i: true }), ...prose()],
    expect: ["chapter 1 | SARAH", "chapter 2 | TOM"],
    check: (s) => (s[0].blocks[0].type === "paragraph" && plainText(s[0].blocks[0].content) === "London, June 1943" ? undefined : "dateline lost"),
  },
  {
    name: "non-fiction: styled introduction, chapters, conclusion, notes; unnumbered among numbered",
    children: [h("Introduction"), ...prose(), h("Chapter 1: Soil"), ...prose(3), h("Introduction", 2), ...prose(3), h("Interlude"), ...prose(3), h("Chapter 2: Rain"), ...prose(3), h("Conclusion", 2), ...prose(2), h("Conclusion"), ...prose(), h("Appendix A: Tables"), ...prose(1), h("Bibliography"), p("Thale, I. Tides. Harbour Press."), h("Index"), p("tides, 4")],
    expect: ["uncategorized/front | Introduction", "chapter 1 | Soil", "chapter/body | Interlude", "chapter 2 | Rain", "uncategorized | Conclusion", "uncategorized/back | Appendix A: Tables", "uncategorized/back | Bibliography", "index/back | Index"],
  },
  {
    name: "German manuscript",
    children: [p("Vorwort", { b: true }), ...prose(), p("1. Kapitel", { b: true, br: true }), ...prose(), p("Kapitel 2: Die Ebbe", { b: true, br: true }), ...prose(), p("Danksagung", { b: true, br: true }), p("Danke an alle.")],
    expect: ["uncategorized/front | Vorwort", "chapter 1", "chapter 2 | Die Ebbe", "acknowledgements/back | Danksagung"],
  },
  {
    name: "cover picture first, full-page picture between chapters, small picture in the text",
    children: [picture(5, 7.5), p("Chapter 1", { b: true, br: true }), ...prose(3), picture(2, 1.5), ...prose(3), pageBreak(), picture(5, 7), p("Chapter 2", { b: true, br: true }), ...prose()],
    expect: ["chapter 1", "full-page-image/body", "chapter 2"],
    check: (s) => (count(s[0], "figure") === 1 ? undefined : "small picture lost"),
  },
  {
    name: "Vellum styles",
    doc: { styles: customStyles({ "Vellum Element Subtitle": {}, "Vellum Block Quote": {}, "Vellum Verse": {}, "Vellum Centered Text": {} }) },
    children: [h("Gulls"), styled("VellumElementSubtitle", "A beginning"), styled("VellumCenteredText", "NO ENTRY"), ...prose(3), styled("VellumBlockQuote", "Quoted words."), ...prose(2), styled("VellumVerse", "Salt on the road"), h("Herring"), ...prose()],
    expect: ["chapter | Gulls", "chapter | Herring"],
    check: (s) => (s[0].subtitle === "A beginning" && count(s[0], "blockquote") === 1 && count(s[0], "verse") === 1 ? undefined : `subtitle ${s[0].subtitle}, blocks ${types(s[0])}`),
  },
  {
    name: "unheaded author biography on the last page",
    children: [p("Imogen Thale", { center: true }), p("The Salt Road", { center: true, b: true, size: 20 }), p("Chapter 1", { br: true }), ...prose(), p("Chapter 2", { br: true }), ...prose(), p("Imogen Thale lives by the sea with two dogs and too many maps.", { br: true })],
    meta: { title: "The Salt Road", author: "Imogen Thale" },
    expect: ["chapter 1", "chapter 2", "about-author/back"],
  },
  {
    name: "number typed above a Heading 1 title",
    children: [p("1", { center: true }), h("Soil"), ...prose(), p("2", { center: true, br: true }), h("Rain"), ...prose(), p("3", { center: true, br: true }), h("Wind"), ...prose()],
    expect: ["chapter 1 | Soil", "chapter 2 | Rain", "chapter 3 | Wind"],
  },
  {
    name: "memoir: plain titles on new pages, no bold, no centring",
    children: [p("The House on Quay Street"), ...prose(), p("What My Mother Kept", { br: true }), ...prose(), p("Leaving?", { br: true }), ...prose()],
    expect: ["chapter | The House on Quay Street", "chapter | What My Mother Kept", "chapter | Leaving?"],
  },
  {
    name: "quotation under each chapter title",
    children: [1, 2, 3].flatMap((n) => [p(`Chapter ${n}`, { center: true, br: n > 1 }), p("Slack Water", { center: true, b: true }), p("“The sea is patient.”", { center: true, i: true }), p("— Harbour saying", { center: true }), ...prose()]),
    expect: ["chapter 1 | Slack Water", "chapter 2 | Slack Water", "chapter 3 | Slack Water"],
    check: (s) => (plainText((s[0].blocks[0] as any).content).startsWith("“The sea") ? undefined : "quotation lost"),
  },
  {
    name: "numbers start again in each part",
    children: [p("PART ONE", { center: true }), p("Ebb", { center: true }), p("1", { center: true, br: true }), ...prose(), p("2", { center: true, br: true }), ...prose(), p("PART TWO", { center: true, br: true }), p("Flood", { center: true }), p("1", { center: true, br: true }), ...prose(), p("2", { center: true, br: true }), ...prose()],
    expect: ["part One | Ebb", "chapter 1", "chapter 2", "part Two | Flood", "chapter 1", "chapter 2"],
  },
  {
    name: "speakers' names as chapter headings, with dates below",
    children: ["MARIAN", "TOM", "MARIAN", "TOM"].flatMap((t, n) => [p(t, { b: true, br: n > 0 }), p("12 June 1943", { i: true }), ...prose()]),
    expect: ["chapter | MARIAN", "chapter | TOM", "chapter | MARIAN", "chapter | TOM"],
  },
  {
    name: "all body text wrongly in a style based on Heading 1",
    doc: { styles: customStyles({ "Story Text": { basedOn: "Heading1" } }) },
    children: [1, 2].flatMap((n) => [p(`Chapter ${n}`, { b: true }), ...Array.from({ length: 6 }, (_, i) => styled("StoryText", i % 3 ? [sentence(), sentence(), sentence(), sentence()].join(" ") : "“No,” she said."))]),
    expect: ["chapter 1", "chapter 2"],
  },
  {
    name: "how-to book: bold steps and numbered lists are not chapters",
    children: [h("Knots"), ...prose(2), p("1. Tie the rope.", { b: true }), ...prose(1), p("2. Pull it tight.", { b: true }), ...prose(1), p("Part 1: The loop", { b: true }), ...prose(1), h("Sails"), ...prose(), p("Notes", { b: true }), ...prose(1)],
    expect: ["chapter | Knots", "chapter | Sails"],
  },
  {
    name: "text messages, signs and chapter-like dialogue",
    children: [p("Chapter 1"), ...prose(), p("Three"), p("Two"), p("One"), p("“Chapter 9,” he read."), ...prose(), p("Chapter 2"), ...prose()],
    expect: ["chapter 1", "chapter 2"],
    check: (s) => (count(s[0], "internal-number") ? "countdown taken as numbers" : undefined),
  },
  {
    name: "sample of the next book after the back matter",
    children: [h("Chapter 1"), ...prose(), h("Chapter 2"), ...prose(), h("Chapter 3"), ...prose(), h("About the Author"), p("Imogen Thale lives by the sea."), h("Chapter 1"), ...prose()],
    expect: ["chapter 1", "chapter 2", "chapter 3", "about-author/back | About the Author", "uncategorized/back | Chapter 1"],
  },
  {
    name: "a chapter is missing",
    children: [1, 2, 4].flatMap((n) => [h(`Chapter ${n}`), ...prose()]),
    expect: ["chapter 1", "chapter 2", "chapter 4"],
  },
];

// ------------------------------------------------------------------ run

const args = process.argv.slice(2);
const k = args.indexOf("--keep");
const keep = k > -1 ? args.splice(k, 2)[1] : undefined;
if (keep) fs.mkdirSync(keep, { recursive: true });
let failed = 0, ran = 0;

const letters = (t: string) => t.toLowerCase().replace(/[^\p{L}]+/gu, " ").trim();
const blockText = (b: Block): string[] => {
  switch (b.type) {
    case "paragraph": case "heading": return [letters(plainText(b.content))];
    case "blockquote": case "text-block": return b.blocks.flatMap(blockText);
    case "verse": return [letters(b.lines.map(plainText).join(" "))];
    case "list": return b.items.flat().flatMap(blockText);
    default: return [];
  }
};
/** Paragraphs of the manuscript that ended up nowhere: not in a section, a title, the book details or a warning. */
async function lost(buf: Uint8Array, book: Book, warnings: string[]): Promise<string[]> {
  const { paras } = await readParagraphs(buf);
  const texts = book.sections.flatMap((s) => [...s.blocks.flatMap(blockText), letters(s.title ?? ""), letters(s.subtitle ?? "")]);
  const rest = letters([book.meta.title, book.meta.subtitle, book.meta.author, ...book.sections.map((s) => `${s.label ?? ""} ${s.title ?? ""}`), ...warnings].join(" "));
  return paras.filter((p) => {
    const t = letters(p.text);
    if (!t || /^(table of )?contents$/.test(t)) return false;
    const at = texts.indexOf(t);
    if (at >= 0) { texts.splice(at, 1); return false; }
    return !t.replace(/\b(chapter|kapitel|part|by)\b/g, "").split(" ").every((w) => rest.includes(w));
  }).map((p) => p.text);
}

for (const c of cases) {
  if (args[0] && !c.name.includes(args[0])) continue;
  ran++;
  const doc = new Document({ ...c.doc, sections: c.sections ?? [{ children: c.children! }] });
  const buf = await Packer.toBuffer(doc);
  if (keep) fs.writeFileSync(path.join(keep, `${String(ran).padStart(2, "0")} ${c.name.replace(/[^\w ]+/g, "").slice(0, 60)}.docx`), buf);
  const problems: string[] = [];
  const { book, report } = await importDocx(buf);
  const gone = await lost(buf, book, report.warnings);
  if (gone.length) problems.push(`text lost: ${gone.slice(0, 3).join(" / ")}`);
  const got = book.sections.map((s) => ({ kind: s.kind, matter: s.matter, label: s.label ?? "", title: s.title ?? "" }));
  const show = (g: (typeof got)[0]) => `${g.kind}/${g.matter}${g.label ? ` ${g.label}` : ""}${g.title ? ` | ${g.title}` : ""}`;
  const same = got.length === c.expect.length && c.expect.every((e, n) => {
    const [head, title] = e.split(" | ");
    const [km, label = ""] = head.split(" ");
    const [kind, matter] = km.split("/");
    const g = got[n];
    const untitled = ["copyright", "dedication", "epigraph", "half-title", "full-page-image", "about-author"].includes(kind) && title === undefined;
    return g.kind === kind && (!matter || g.matter === matter) && g.label === label && (untitled || g.title === (title ?? ""));
  });
  if (!same) problems.push(`expected: ${c.expect.join("  >  ")}\n     found:    ${got.map(show).join("  >  ")}`);
  for (const [key, v] of Object.entries(c.meta ?? {})) {
    const g = (book.meta as any)[key];
    if (String(g).toLowerCase() !== v!.toLowerCase()) problems.push(`${key}: expected "${v}", found "${g}"`);
  }
  if (same) { const m = c.check?.(book.sections); if (m) problems.push(m); }
  if (problems.length) failed++;
  console.log(`${problems.length ? "FAIL" : "ok  "} ${c.name}${problems.map((x) => `\n     ${x}`).join("")}`);
}
console.log(`\n${ran - failed} of ${ran} manuscripts imported as expected`);
if (failed) process.exit(1);
