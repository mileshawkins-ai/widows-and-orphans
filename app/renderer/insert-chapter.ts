/**
 * The gap above a page. With the pointer on it, it becomes a dotted bar that puts a new chapter
 * there. The chapter appears in the sidebar; the section open in the editor stays as it is.
 */
import { fixDepths, openAsBook } from "../../src/model/outline.js";
import type { Section } from "../../src/model/types.js";
import { flushEditor } from "./editor.js";
import { ICONS } from "./icons.js";
import { showFresh } from "./navigator.js";
import { S, changed, emit, h, newSectionId, toast } from "./state.js";

const ELSEWHERE = { front: "before the first chapter, after the front matter", back: "after the last chapter, before the back matter" };

export function gapButton(s: Section, id?: string): HTMLElement {
  const b = h("button", { class: "ed-gap", type: "button", id, "data-above": s.id, title: s.matter === "front" ? `Goes ${ELSEWHERE.front}` : "" },
    h("span", { class: "ed-gap-in" }, h("span", { "aria-hidden": "true", html: ICONS.plus }), "Insert new chapter"));
  // The caret stays in the text.
  b.addEventListener("mousedown", (e) => { e.preventDefault(); e.stopPropagation(); });
  b.addEventListener("click", () => insertChapterAbove(s.id));
  return b;
}

/** Where a chapter goes that is put in above a section: a chapter always stands in the body of the book. */
export function placeAbove(secs: Section[], i: number): { at: number; depth: number } {
  let at = i;
  if (secs[i].matter === "front") { at = secs.findIndex((x) => x.matter !== "front"); return { at: at < 0 ? secs.length : at, depth: 0 }; }
  if (secs[i].matter === "back") at = secs.findIndex((x) => x.matter === "back");
  else if (secs[i].kind !== "part" && secs[i].kind !== "volume") return { at, depth: secs[i].depth! };
  // Above a part, or after everything: the end of what comes before.
  const prev = secs[at - 1];
  if (!prev || prev.matter !== "body") return { at, depth: 0 };
  return { at, depth: prev.depth! + (prev.kind === "part" || prev.kind === "volume" ? 1 : 0) };
}

export function insertChapterAbove(id: string) {
  const book = S.book!;
  flushEditor();
  const secs = fixDepths(book.sections), i = secs.findIndex((x) => x.id === id);
  if (i < 0) return;
  const { at, depth } = placeAbove(secs, i);
  const fresh = openAsBook({ id: newSectionId(), kind: "chapter", matter: "body", depth, inToc: true, blocks: [] }, book.settings);
  const elsewhere = secs[i].matter === "front" ? ELSEWHERE.front : secs[i].matter === "back" && at !== i ? ELSEWHERE.back : "";
  secs.splice(at, 0, fresh);
  book.sections = secs;
  showFresh(fresh.id);
  const redraw = () => { emit("outline"); emit("chapter-inserted"); changed(); };
  redraw();
  toast(`New chapter added${elsewhere ? ` ${elsewhere}` : ""}. <button class="link" id="toast-undo" type="button">Undo</button>`, 12000);
  const undo = document.getElementById("toast-undo")!;
  undo.onmousedown = (e) => e.preventDefault(); // the caret stays here too
  undo.onclick = () => {
    document.getElementById("toast")!.hidden = true;
    const b = S.book!;
    flushEditor();
    const n = b.sections.findIndex((x) => x.id === fresh.id);
    if (n < 0) return;
    const next = b.sections[n + 1] ?? b.sections[n - 1];
    b.sections = fixDepths(b.sections.filter((x) => x.id !== fresh.id));
    redraw();
    if (S.current === fresh.id) emit("select", next.id);
  };
}
