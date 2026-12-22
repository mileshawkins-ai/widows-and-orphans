/**
 * The book's ebook cover: the "Cover" entry above front matter in Contents opens this
 * page in the middle panel, where the cover picture is chosen, checked against the
 * stores' recommended size and removed. The EPUB carries it as its cover image.
 */
import { $, S, changed, emit, esc, h, info, on, toast, unwrap, wao } from "./state.js";

let open = false;

export function coverOpen() {
  return open;
}

/** Show or hide the cover page in place of the manuscript editor. */
export function showCover(on: boolean) {
  open = on;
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
}

function render() {
  const root = $("cover-pane");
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
  } else {
    img.append(h("span", {}, "No cover yet"));
  }
  const choose = h("button", { class: "primary", onclick: pick }, asset ? "Replace cover\u2026" : "Choose cover image\u2026");
  const remove = h("button", { onclick: () => { book.meta.cover = undefined; changed(); emit("outline"); render(); } }, "Remove");
  remove.hidden = !asset;
  root.append(
    h("div", { class: "cover-head" }, h("h2", {}, "Ebook cover"), info("The front cover shown in ebook stores and readers. Amazon KDP recommends 1600 \u00D7 2560 pixels (width \u00D7 height), at least 625 \u00D7 1000, as a JPEG. The print cover is made separately, from KDP's cover template for your trim size and page count.")),
    img, dims,
    h("div", { class: "cover-actions" }, choose, remove),
  );
}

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
