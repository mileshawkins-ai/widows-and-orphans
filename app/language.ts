/**
 * Spelling, in a process of its own so that looking up suggestions never holds up the window.
 * Everything runs on the computer: the word lists are files beside this program.
 * Grammar hints live in grammar.ts and are loaded only when a book asks for them;
 * without that file, spelling works just the same.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import nspell from "nspell";
import type { LanguageRequest, SpellingLanguage } from "./shared.js";

const here = path.dirname(fileURLToPath(import.meta.url));
type Speller = ReturnType<typeof nspell>;
const loaded = new Map<string, Speller>();

function speller(lang: SpellingLanguage): Speller {
  const id = lang === "en-US" ? "en-us" : "en-gb";
  let s = loaded.get(id);
  if (!s) {
    const file = (ext: string) => fs.readFileSync(path.join(here, "language", `${id}.${ext}`));
    s = nspell(file("aff"), file("dic"));
    loaded.set(id, s);
  }
  return s;
}

const plain = (w: string) => w.normalize("NFD").replace(/\p{M}/gu, "").normalize("NFC");
/** British -ize spellings (as Oxford has them), turned into the -ise form the word list knows. */
const withS = (w: string) => w.replace(/iz(e[drs]?|ers|ing|able|ations?|ational)$/i, (_m, end: string) => `is${end}`);

function known(lang: SpellingLanguage, w: string): boolean {
  const s = speller(lang);
  const ok = (x: string) => s.correct(x) || (plain(x) !== x && s.correct(plain(x))); // café, naïve
  return ok(w) || (lang === "en-GB-ize" && withS(w) !== w && ok(withS(w)));
}

function suggest(lang: SpellingLanguage, w: string): string[] {
  const list = speller(lang).suggest(w);
  // The word meant is usually as long, and starts with the same letter.
  const far = (x: string) => Math.abs(x.length - w.length) + (x[0]?.toLowerCase() === w[0].toLowerCase() ? 0 : 1);
  return list.map((x, i) => ({ x, i })).sort((a, b) => far(a.x) - far(b.x) || a.i - b.i).slice(0, 5).map((t) => t.x);
}

async function answer(r: LanguageRequest): Promise<unknown> {
  if (r.do === "check") return r.words.filter((w) => !known(r.lang, w));
  if (r.do === "suggest") return suggest(r.lang, r.word);
  const file = "./grammar.mjs"; // built separately (see scripts/build-app.mjs)
  const grammar = (await import(file)) as typeof import("./grammar.js");
  return grammar.hints(r.lang, r.texts);
}

process.parentPort.on("message", async (e: { data: { id: number; request: LanguageRequest } }) => {
  const { id, request } = e.data;
  try { process.parentPort.postMessage({ id, value: await answer(request) }); }
  catch (err) { process.parentPort.postMessage({ id, error: err instanceof Error ? err.message : String(err) }); }
});
