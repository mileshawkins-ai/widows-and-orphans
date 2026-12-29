/**
 * The book's ebook cover: the "Cover" entry above front matter in Contents opens this
 * page in the middle panel, where the cover picture is chosen, checked against the
 * stores' recommended size and removed. The EPUB carries it as its cover image.
 */
import { $, S, changed, emit, esc, h, info, on, toast, unwrap, wao } from "./state.js";
import { isbnOf } from "../../src/model/copyright.js";
import { renderNotesIndex } from "./note-tags.js";
import type { PrintPaper } from "../../src/model/types.js";

let open = false;
let which: "ebook" | "print" | "notes" = "ebook";

export function coverOpen(): false | "ebook" | "print" | "notes" {
  return open ? which : false;
}

/** Show or hide a cover page (ebook or print), or the index of the author's notes, in place of the manuscript editor. */
export function showCover(on: boolean, kind: "ebook" | "print" | "notes" = "ebook") {
  open = on;
  if (on) which = kind;
  const pane = document.querySelector<HTMLElement>(".editor-pane");
  pane?.classList.toggle("covering", on);
  $("cover-pane").hidden = !on;
  $("toolbar").hidden = on;
  $("editor-scroll").hidden = on;
  if (on) render();
  emit("cover");
}

export function initCover() {
  // Choosing any other entry in Contents goes back to the manuscript.
  on("select", () => { if (open) showCover(false); });
  for (const ev of ["tags", "outline", "layout"] as const) on(ev, () => { if (open && which === "notes") render(); });
}

function render() {
  if (which === "print") return renderPrint();
  const root = $("cover-pane");
  if (which === "notes") return renderNotesIndex(root);
  root.innerHTML = "";
  const book = S.book;
  if (!book) return;
  const asset = book.meta.cover ? book.assets[book.meta.cover] : undefined;
  const img = h("div", { class: "cover-frame" + (asset ? "" : " empty") });
  const dims = h("p", { class: "cover-dims muted" });
  if (asset?.url) {
    const el = h("img", { src: asset.url, alt: "Ebook cover" }) as HTMLImageElement;
    el.onload = () => {
      const w = el.naturalWidth, ht = el.naturalHeight;
      const ratio = ht / w;
      const okSize = w >= 625 && ht >= 1000;
      const okRatio = Math.abs(ratio - 1.6) < 0.08;
      dims.innerHTML = `${w} \u00D7 ${ht} pixels` + (okSize && okRatio ? " \u00B7 <span class=\"ok\">good for KDP</span>"
        : ` \u00B7 <span class="warn">${!okSize ? "smaller than KDP's minimum of 625 \u00D7 1000" : "not the usual 1 : 1.6 shape (e.g. 1600 \u00D7 2560)"}</span>`);
    };
    img.append(el);
  }
  // Click the frame to choose the cover: a dotted circle with a plus says so.
  img.append(h("span", { class: "cover-add", "aria-hidden": "true", html: `<svg viewBox="0 0 56 56" width="56" height="56" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><circle cx="28" cy="28" r="25" stroke-dasharray="3.2 3.4"/><path d="M28 18v20M18 28h20"/></svg>` }),
    h("span", { class: "cover-add-label" }, asset ? "Replace cover" : "Upload cover"));
  img.setAttribute("role", "button");
  img.setAttribute("tabindex", "0");
  img.title = asset ? "Click to choose another cover picture" : "Click to choose the cover picture";
  img.addEventListener("click", pick);
  img.addEventListener("keydown", (e) => { if ((e as KeyboardEvent).key === "Enter" || (e as KeyboardEvent).key === " ") { e.preventDefault(); pick(); } });
  const choose = h("button", { class: "primary", onclick: pick }, asset ? "Replace cover\u2026" : "Upload cover\u2026");
  const remove = h("button", { onclick: () => { book.meta.cover = undefined; changed(); emit("outline"); render(); } }, "Remove");
  remove.hidden = !asset;
  root.append(
    h("div", { class: "cover-head" }, h("h2", {}, "Ebook cover"), info("The front cover shown in ebook stores and readers. Amazon KDP recommends 1600 \u00D7 2560 pixels (width \u00D7 height), at least 625 \u00D7 1000, as a JPEG. The print cover is made separately, from KDP's cover template for your trim size and page count.")),
    img, dims,
    h("div", { class: "cover-actions" }, choose, remove),
  );
}

export async function pickCover() { return pick(); }

async function pick() {
  try {
    const a = unwrap(await wao.addImage());
    if (!a) return;
    const book = S.book!;
    book.assets[a.id] = a;
    book.meta.cover = a.id;
    changed();
    emit("outline");
    render();
  } catch (e) {
    toast(`<strong>Couldn't add the cover</strong><br/>${esc((e as Error).message)}`);
  }
}

// ------------------------------------------------------------------ print cover

export const KDP_COVER_TEMPLATES = "https://kdp.amazon.com/cover-templates";
export const INGRAM_COVER_TEMPLATES = "https://myaccount.ingramspark.com/Portal/Tools/CoverTemplateGenerator";

/** KDP's paperback paper thickness, inches per page (KDP help: cover calculator). */
const PAPER: Record<PrintPaper, { label: string; inPerPage: number }> = {
  white: { label: "Black & white, white paper", inPerPage: 0.002252 },
  cream: { label: "Black & white, cream paper", inPerPage: 0.0025 },
  "colour-standard": { label: "Standard colour, white paper", inPerPage: 0.002252 },
  "colour-premium": { label: "Premium colour, white paper", inPerPage: 0.002347 },
};
const BLEED = 0.125;

/** Nothing to make here: the print cover is designed elsewhere. This page gathers what the
 *  KDP and IngramSpark template tools ask for, and opens them. */
function renderPrint() {
  const root = $("cover-pane");
  root.innerHTML = "";
  const book = S.book;
  if (!book) return;
  const pc = (book.meta.printCover ??= {});
  const trim = S.options?.trims.find((t) => t.id === book.settings?.trim);
  const pages = S.pageTotal || 0;
  const binding = pc.binding ?? "paperback";
  const paper: PrintPaper = pc.paper ?? "cream";
  const isbn = isbnOf(book.meta.identifier);
  const set = (patch: Partial<NonNullable<typeof book.meta.printCover>>) => { Object.assign(pc, patch); changed(); renderPrint(); };
  const row = (label: string, value: Node | string, note = "") =>
    h("div", { class: "pcv-row" }, h("span", { class: "pcv-k" }, label), h("span", { class: "pcv-v" }, value), h("span", { class: "pcv-note muted" }, note));
  const select = (opts: [string, string][], cur: string, onchange: (v: string) => void) => {
    const s = h("select", { onchange: (e: Event) => onchange((e.target as HTMLSelectElement).value) }) as HTMLSelectElement;
    for (const [v, l] of opts) s.append(h("option", { value: v, selected: v === cur }, l));
    return s;
  };
  const spine = binding === "paperback" && pages ? pages * PAPER[paper].inPerPage : 0;
  const fullW = trim ? BLEED * 2 + trim.widthIn * 2 + spine : 0;
  const fullH = trim ? trim.heightIn + BLEED * 2 : 0;
  const inch = (n: number) => `${n.toFixed(3)} in (${(n * 25.4).toFixed(1)} mm)`;
  const warn: string[] = [];
  if (!isbn) warn.push("No ISBN in the Book tab yet: IngramSpark needs one for its template (KDP can add a free one).");
  if (binding === "paperback" && pages && pages < 24) warn.push("KDP paperbacks need at least 24 pages.");
  if (binding === "paperback" && pages && pages < 79) warn.push("Under 79 pages: KDP won't print text on the spine.");
  if (binding === "hardcover" && trim && !trim.hardcover) warn.push("KDP doesn't offer a hardcover in this trim size.");
  const open = (url: string) => async () => { try { unwrap(await wao.openExternal(url)); } catch (e) { toast(esc((e as Error).message)); } };
  const copy = () => {
    const text = [`Title: ${book.meta.title}`, `ISBN: ${isbn || "(none yet)"}`, `Trim: ${trim ? `${trim.widthIn} x ${trim.heightIn} in` : book.settings?.trim}`,
      `Binding: ${binding}`, `Interior and paper: ${PAPER[paper].label}`, `Page count: ${pages || "?"}`].join("\n");
    navigator.clipboard.writeText(text).then(() => toast("Copied the details"), () => toast("Couldn't copy"));
  };
  root.append(
    h("div", { class: "cover-head" }, h("h2", {}, "Print cover"), info("The paperback or hardcover wrap (back, spine and front) is designed outside the app, on the template the printer makes for your trim size, paper and page count. These are the details their template tools ask for.")),
    h("div", { class: "pcv" },
      row("Title", book.meta.title || "Untitled"),
      row("ISBN", isbn || h("span", { class: "warn" }, "none yet"), "print edition, from the Book tab"),
      row("Trim size", trim ? `${trim.widthIn} × ${trim.heightIn} in` : book.settings?.trim ?? "", "from the Book tab"),
      row("Binding", select([["paperback", "Paperback"], ["hardcover", "Hardcover (case laminate)"]], binding, (v) => set({ binding: v as "paperback" | "hardcover" }))),
      row("Interior and paper", select(Object.entries(PAPER).map(([k, v]) => [k, v.label]), paper, (v) => set({ paper: v as PrintPaper }))),
      row("Page count", pages ? String(pages) : "—", "from the print preview, blank pages included"),
      binding === "paperback" && trim && pages
        ? row("KDP spine width", inch(spine), "estimate; the template is exact")
        : row("KDP spine width", binding === "hardcover" ? "set by KDP's hardcover template" : "—"),
      binding === "paperback" && trim && pages ? row("Full cover with bleed", `${inch(fullW)} × ${inch(fullH)}`) : "",
    ),
    warn.length ? h("ul", { class: "pcv-warn" }, ...warn.map((w) => h("li", {}, w))) : "",
    h("div", { class: "cover-actions" },
      h("button", { class: "primary", onclick: open(KDP_COVER_TEMPLATES) }, "Amazon KDP cover template ↗"),
      h("button", { class: "primary", onclick: open(INGRAM_COVER_TEMPLATES) }, "IngramSpark template generator ↗"),
      h("button", { onclick: copy }, "Copy details"),
    ),
    h("p", { class: "muted pcv-foot" }, "IngramSpark asks you to sign in, and emails the template to you. Its spine is a little different from KDP's, so make a template for each printer you use."),
  );
}
