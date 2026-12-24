/**
 * Grammar hints, from Harper (Apache-2.0), which runs entirely on the computer.
 * Loaded by language.ts the first time a book asks for hints. To take the feature out:
 * remove this file, app/renderer/grammar.ts and the lines that mention them.
 */
import { Dialect, LocalLinter } from "harper.js";
import { slimBinary } from "harper.js/slimBinary";
import type { GrammarHint, SpellingLanguage } from "./shared.js";

/** Matters of style, layout and spelling: not grammar, and often deliberate in a book. */
const NOT_GRAMMAR = new Set(["Spelling", "Formatting", "Readability", "Style", "Enhancement", "Capitalization", "Repetition", "Redundancy", "Regionalism"]);
/** Rules that misfire on ordinary prose or on the way people speak in dialogue. */
const OFF = ["SpellCheck", "MassNouns", "SplitWords", "Gonna", "Wanna", "Gotta", "AvoidContractions", "AvoidCurses", "Bollocks", "BoringWords", "Hedging", "FillerWords", "LongSentences"];
/** Misused words that Harper files under spelling. */
const KEEP = new Set(["Payed"]);

const linters = new Map<Dialect, Promise<LocalLinter>>();
function linter(lang: SpellingLanguage) {
  const dialect = lang === "en-US" ? Dialect.American : Dialect.British;
  let l = linters.get(dialect);
  if (!l) {
    l = (async () => {
      const x = new LocalLinter({ binary: slimBinary, dialect });
      await x.setup();
      const config = await x.getLintConfig();
      for (const rule of OFF) config[rule] = false;
      await x.setLintConfig(config);
      return x;
    })();
    linters.set(dialect, l);
    l.catch(() => linters.delete(dialect));
  }
  return l;
}

/** The hints for each paragraph, in order. */
export async function hints(lang: SpellingLanguage, texts: string[]): Promise<GrammarHint[][]> {
  const l = await linter(lang);
  const out: GrammarHint[][] = [];
  for (const text of texts) {
    // Harper counts characters; the editor counts UTF-16 units, which differ after an emoji.
    const units = [0];
    for (const c of text) units.push(units[units.length - 1] + c.length);
    const found: GrammarHint[] = [];
    for (const [rule, lints] of Object.entries(await l.organizedLints(text, { language: "plaintext" }))) for (const x of lints) {
      if (NOT_GRAMMAR.has(x.lint_kind()) && !KEEP.has(rule)) continue;
      const span = x.span();
      const from = units[span.start], to = units[span.end];
      if (from === undefined || to === undefined || to <= from) continue;
      const put = x.suggestions().map((s) => (s.kind() === 1 ? "" : s.kind() === 2 ? text.slice(from, to) + s.get_replacement_text() : s.get_replacement_text()));
      found.push({ from, to, rule, message: x.message().replace(/`([^`]*)`/g, "\u201C$1\u201D"), suggestions: [...new Set(put.map((s) => s.trimEnd()))].slice(0, 4) });
    }
    out.push(found.sort((a, b) => a.from - b.from));
    await new Promise((r) => setImmediate(r)); // let a waiting spelling question through
  }
  return out;
}
