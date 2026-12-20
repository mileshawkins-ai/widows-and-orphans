/**
 * Contents tab: the book's navigator. Front matter, body and back matter as
 * collapsible groups; volumes, parts and chapters nested by depth; subheadings
 * under chapters. Hovering an entry shows arrows to move it up or down and to
 * nest it inside the entry above (right) or take it out again (left), and a
 * settings button for the entry's type, title, numbering, start page and so on.
 */
import { SECTION_KINDS, type Matter, type Section, type SectionKind, type StartPage } from "../../src/model/types.js";
import { fixDepths, indent, moveDown, moveUp, outdent, sectionDepths, subtreeRange, bookStart } from "../../src/model/outline.js";
import { plain } from "./convert.js";
import { ICONS } from "./icons.js";
import { showPopover } from "./editor.js";
import { $, KIND_NAMES, S, changed, emit, esc, h, newSectionId, on, sectionName, settings, toast, unwrap, wao } from "./state.js";

const GROUPS: { matter: Matter; name: string; add: SectionKind[] }[] = [
  { matter: "front", name: "Front matter", add: ["half-title", "title-page", "copyright", "dedication", "epigraph", "testimonials", "toc", "uncategorized", "full-page-image"] },
  { matter: "body", name: "Body", add: ["chapter", "part", "volume", "uncategorized", "full-page-image"] },
  { matter: "back", name: "Back matter", add: ["acknowledgements", "about-author", "also-by", "uncategorized", "full-page-image"] },
];

const FRONT_ONLY: SectionKind[] = ["half-title", "title-page", "copyright", "testimonials", "toc"];
const BODY_ONLY: SectionKind[] = ["chapter", "part", "volume"];
const NOT_IN_TOC: SectionKind[] = ["half-title", "title-page", "copyright", "toc", "full-page-image", "testimonials", "dedication", "epigraph"];

const groupCollapsed: Record<string, boolean> = JSON.parse(localStorage.getItem("nav-groups") ?? "{}");
/** Entries whose children are folded away. */
const folded = new Set<string>();
/** Chapters whose subheadings are shown. */
const showSubs = new Set<string>();

export function initNavigator() {
  on("book-opened", () => { folded.clear(); showSubs.clear(); render(); });
  on("outline", render);
  on("select", () => markActive());
  on("content", () => { if (showSubs.has(S.current)) render(); });
}

function icon(s: Section) {
  if (s.kind === "chapter") return ICONS.chapter;
  if (s.kind === "part") return ICONS.part;
  if (s.kind === "volume") return ICONS.volume;
  if (s.kind === "full-page-image") return ICONS.image;
  return ICONS.front;
}

function headingsOf(s: Section) {
  return s.blocks.map((b, i) => ({ b, i })).filter(({ b }) => b.type === "heading") as { b: Extract<Section["blocks"][number], { type: "heading" }>; i: number }[];
}

export function render() {
  const root = $("nav");
  root.innerHTML = "";
  const book = S.book;
  if (!book) return;
  const depths = sectionDepths(book.sections);

  for (const g of GROUPS) {
    const items = book.sections.map((s, i) => ({ s, i, d: depths[i] })).filter(({ s }) => s.matter === g.matter);
    const collapsed = !!groupCollapsed[g.matter];
    const head = h("div", { class: "acc-head" + (collapsed ? " collapsed" : "") },
      h("button", {
        class: "acc-toggle", "aria-expanded": String(!collapsed),
        onclick: () => { groupCollapsed[g.matter] = !collapsed; localStorage.setItem("nav-groups", JSON.stringify(groupCollapsed)); render(); },
      }, h("span", { class: "chev", html: ICONS.chevron }), h("span", { class: "acc-name" }, g.name), h("span", { class: "acc-count" }, String(items.length))),
      h("button", { class: "icon-btn", title: `Add to ${g.name.toLowerCase()}`, "aria-label": `Add to ${g.name.toLowerCase()}`, html: ICONS.plus, onclick: (e: MouseEvent) => addMenu(g, e.currentTarget as HTMLElement) }),
    );
    const list = h("ul", { class: "tree", role: "tree" });
    if (!collapsed) {
      let hideBelow = Infinity; // depth below which entries are folded away
      for (const { s, i, d } of items) {
        if (d > hideBelow) continue;
        hideBelow = Infinity;
        const [, end] = subtreeRange(book.sections, i);
        const hasKids = end > i + 1;
        const subs = s.kind === "chapter" || s.kind === "uncategorized" ? headingsOf(s) : [];
        const expandable = hasKids || subs.length > 0;
        const open = hasKids ? !folded.has(s.id) : showSubs.has(s.id);
        if (hasKids && !open) hideBelow = d;
        list.append(row(s, i, d, expandable, open, hasKids));
        if (open && subs.length) {
          for (const { b, i: bi } of subs) {
            list.append(h("li", { class: `row sub lvl${b.level}`, style: `--d:${d + 1 + (b.level - 2) * 0.6}`, onclick: () => emit("select", s.id, bi) },
              h("span", { class: "twist" }), h("span", { class: "kind-ico", html: ICONS.heading }), h("span", { class: "name" }, plain(b.content) || "Untitled heading")));
          }
        }
      }
      if (!items.length) list.append(h("li", { class: "empty" }, "Nothing here yet. Use + to add a page."));
    }
    root.append(h("div", { class: "acc" + (collapsed ? " collapsed" : "") }, head, list));
  }
  markActive();
}

function row(s: Section, index: number, depth: number, expandable: boolean, open: boolean, hasKids: boolean) {
  const book = S.book!;
  const kindName = KIND_NAMES[s.kind]?.toLowerCase() ?? "";
  const tag = s.kind === "chapter" ? (s.label ?? "") : s.kind === "part" || s.kind === "volume" || sectionName(s).toLowerCase() === kindName ? "" : kindName;
  const startTag = s.start ? ({ right: "R", left: "L", either: "\u00B7" } as Record<StartPage, string>)[s.start] : "";
  const act = (title: string, ico: string, fn: () => Section[] | null) =>
    h("button", {
      class: "icon-btn", title, "aria-label": title, html: ico,
      onclick: (e: MouseEvent) => {
        e.stopPropagation();
        const next = fn();
        if (!next) { flash(e.currentTarget as HTMLElement); return; }
        book.sections = next;
        emit("outline");
        changed();
      },
    });
  const li = h("li", {
    class: `row kind-${s.kind}` + (s.inToc ? "" : " not-in-toc"), "data-id": s.id, style: `--d:${depth}`, role: "treeitem",
    onclick: () => emit("select", s.id),
  },
  h("button", {
    class: "twist" + (open ? " open" : ""), title: expandable ? (open ? "Collapse" : "Expand") : undefined, disabled: !expandable, html: expandable ? ICONS.chevron : "",
    onclick: (e: MouseEvent) => {
      e.stopPropagation();
      const set = hasKids ? folded : showSubs;
      if (hasKids ? open : !open) set.add(s.id); else set.delete(s.id);
      if (!hasKids && open) showSubs.delete(s.id);
      render();
    },
  }),
  h("span", { class: "kind-ico", html: icon(s) }),
  h("span", { class: "name", title: sectionName(s) }, sectionName(s)),
  startTag ? h("span", { class: "start-tag", title: `Starts on ${s.start === "either" ? "either page" : `a ${s.start}-hand page`}` }, startTag) : null,
  tag ? h("span", { class: "tag" }, tag) : null,
  h("span", { class: "actions" },
    act("Move up", ICONS.up, () => moveUp(book.sections, index)),
    act("Move down", ICONS.down, () => moveDown(book.sections, index)),
    act("Move out of the entry above (outdent)", ICONS.left, () => outdent(book.sections, index)),
    act("Nest inside the entry above (indent)", ICONS.right, () => indent(book.sections, index)),
    h("button", { class: "icon-btn gear", title: "Settings", "aria-label": `Settings for ${sectionName(s)}`, html: ICONS.gear, onclick: (e: MouseEvent) => { e.stopPropagation(); entrySettings(s, e.currentTarget as HTMLElement); } }),
  ));
  return li;
}

function flash(el: HTMLElement) {
  el.classList.remove("nope");
  void el.offsetWidth;
  el.classList.add("nope");
}

function markActive() {
  document.querySelectorAll("#nav .row.active").forEach((x) => x.classList.remove("active"));
  document.querySelector(`#nav .row[data-id="${CSS.escape(S.current)}"]`)?.classList.add("active");
}

// ------------------------------------------------------------------ add

function addMenu(g: (typeof GROUPS)[number], anchor: HTMLElement) {
  const pop = $("popover");
  pop.innerHTML = "";
  pop.append(h("div", { class: "pop-title" }, `Add to ${g.name.toLowerCase()}`),
    ...g.add.map((k) => h("button", { class: "menu-item", onclick: () => { pop.hidden = true; addSection(g.matter, k); } }, KIND_NAMES[k] ?? k)));
  showPopover(anchor, 220);
}

export function addSection(matter: Matter, kind: SectionKind) {
  const book = S.book!;
  const secs = fixDepths(book.sections);
  const cur = secs.findIndex((s) => s.id === S.current);
  let at: number;
  let depth = 0;
  if (cur >= 0 && secs[cur].matter === matter) {
    const [, end] = subtreeRange(secs, cur);
    const sel = secs[cur];
    at = end;
    if (kind === "chapter" || kind === "uncategorized" || kind === "full-page-image") depth = sel.kind === "part" || sel.kind === "volume" ? sel.depth! + 1 : sel.depth!;
    else if (kind === "part") depth = sel.kind === "volume" ? 1 : sel.kind === "part" ? sel.depth! : Math.max(0, sel.depth! - 1);
  } else {
    const idx = secs.map((s, i) => (s.matter === matter ? i : -1)).filter((i) => i >= 0);
    at = idx.length ? idx[idx.length - 1] + 1 : matter === "front" ? 0 : matter === "body" ? secs.filter((s) => s.matter === "front").length : secs.length;
  }
  const s: Section = {
    id: newSectionId(), kind, matter, depth,
    title: kind === "chapter" ? undefined : kind === "uncategorized" ? "New section" : KIND_NAMES[kind],
    inToc: !NOT_IN_TOC.includes(kind), blocks: [],
  };
  if (kind === "full-page-image") s.image = { assetId: "", alt: "", bleed: false, spread: false };
  secs.splice(at, 0, s);
  book.sections = secs;
  emit("outline");
  emit("select", s.id);
  changed();
  if (kind === "full-page-image") setTimeout(() => { const g = document.querySelector<HTMLElement>(`#nav .row[data-id="${s.id}"] .gear`); if (g) entrySettings(s, g); }, 50);
}

// ------------------------------------------------------------------ per-entry settings

/** Move a section (and its children) to another group, next to where the groups meet. */
function moveToMatter(s: Section, matter: Matter) {
  const book = S.book!;
  const secs = fixDepths(book.sections);
  const i = secs.findIndex((x) => x.id === s.id);
  const [a, b] = subtreeRange(secs, i);
  const top = secs[a].depth!;
  const block = secs.splice(a, b - a).map((x) => ({ ...x, matter, depth: x.depth! - top }));
  // Insert where the groups meet: going later, at the start of the new group; going earlier, at its end.
  const order: Matter[] = ["front", "body", "back"];
  const later = order.indexOf(matter) > order.indexOf(s.matter);
  let at: number;
  if (later) { at = secs.findIndex((x) => order.indexOf(x.matter) >= order.indexOf(matter)); if (at < 0) at = secs.length; }
  else { at = secs.length; for (let k = secs.length - 1; k >= 0; k--) if (order.indexOf(secs[k].matter) <= order.indexOf(matter)) { at = k + 1; break; } if (!secs.some((x) => order.indexOf(x.matter) <= order.indexOf(matter))) at = 0; }
  secs.splice(at, 0, ...block);
  book.sections = secs;
}

function entrySettings(sec: Section, anchor: HTMLElement) {
  const book = S.book!;
  const pop = $("popover");
  pop.innerHTML = "";
  const done = () => { emit("outline"); changed(); };
  const field = (label: string, el: HTMLElement, hint?: string) => h("label", { class: "pf" }, h("span", {}, label), el, hint ? h("small", {}, hint) : null);

  const kind = h("select", {}, ...SECTION_KINDS.map((k) => h("option", { value: k.kind, selected: k.kind === sec.kind }, k.name))) as HTMLSelectElement;
  kind.onchange = () => {
    const k = kind.value as SectionKind;
    sec.kind = k;
    sec.inToc = !NOT_IN_TOC.includes(k);
    if (k === "full-page-image" && !sec.image) sec.image = { assetId: "", alt: sec.title ?? "", bleed: false, spread: false };
    if (FRONT_ONLY.includes(k) && sec.matter !== "front") moveToMatter(sec, "front");
    if (BODY_ONLY.includes(k) && sec.matter !== "body") moveToMatter(sec, "body");
    done();
    entrySettings(book.sections.find((x) => x.id === sec.id)!, anchor);
  };

  const title = h("input", { value: sec.title ?? "", placeholder: sec.kind === "chapter" ? "Untitled (number only)" : "" }) as HTMLInputElement;
  title.oninput = () => { sec.title = title.value || undefined; done(); };
  const subtitle = h("input", { value: sec.subtitle ?? "", placeholder: "Optional" }) as HTMLInputElement;
  subtitle.oninput = () => { sec.subtitle = subtitle.value || undefined; done(); };

  const matter = h("select", {}, ...GROUPS.map((g) => h("option", { value: g.matter, selected: g.matter === sec.matter }, g.name))) as HTMLSelectElement;
  matter.onchange = () => { moveToMatter(sec, matter.value as Matter); done(); };

  const inToc = h("input", { type: "checkbox", checked: sec.inToc }) as HTMLInputElement;
  inToc.onchange = () => { sec.inToc = inToc.checked; done(); };

  const numberable = sec.kind === "chapter" || sec.kind === "part" || sec.kind === "volume";
  const numbered = h("input", { type: "checkbox", checked: sec.numbered ?? !!sec.label }) as HTMLInputElement;
  numbered.onchange = () => { sec.numbered = numbered.checked; done(); };
  const label = h("input", { value: sec.label ?? "", class: "narrow", disabled: settings().autoNumber }) as HTMLInputElement;
  label.oninput = () => { sec.label = label.value || undefined; done(); };

  const idx = book.sections.indexOf(sec);
  const withoutOwn = { ...book, sections: book.sections.map((x) => (x === sec ? { ...x, start: undefined } : x)) };
  const dflt = bookStart(withoutOwn as never, idx);
  const startName: Record<StartPage, string> = { right: "Right-hand page", left: "Left-hand page", either: "Either page (next page)" };
  const start = h("select", {},
    h("option", { value: "" }, `Book default (${startName[dflt].toLowerCase()})`),
    ...(["right", "left", "either"] as StartPage[]).map((v) => h("option", { value: v, selected: sec.start === v }, startName[v]))) as HTMLSelectElement;
  start.onchange = () => { sec.start = (start.value || undefined) as StartPage | undefined; done(); };
  if (sec.kind === "full-page-image" && sec.image?.spread) start.disabled = true;

  const parts: (HTMLElement | null)[] = [
    h("div", { class: "pop-title" }, `Settings: ${sectionName(sec)}`),
    field("Type", kind),
    sec.kind !== "toc" && sec.kind !== "title-page" && sec.kind !== "half-title" ? field("Title", title) : null,
    numberable || sec.kind === "uncategorized" ? field("Subtitle", subtitle) : null,
    field("Placement", matter),
    numberable ? h("div", { class: "pf-row" }, h("label", { class: "check" }, numbered, " Numbered"), h("label", { class: "check" }, "Number ", label)) : null,
    numberable && settings().autoNumber ? h("small", { class: "pf-note" }, "Numbers follow the order of the book. Turn off automatic numbering under Book details to type your own.") : null,
    h("label", { class: "check" }, inToc, " Include in contents"),
    field("Starts on", start, sec.kind === "full-page-image" && sec.image?.spread ? "A double-page spread always starts on a left-hand page." : undefined),
  ];

  if (sec.kind === "full-page-image") {
    const img = sec.image ?? (sec.image = { assetId: "", alt: "", bleed: false, spread: false });
    const asset = img.assetId ? book.assets[img.assetId] : undefined;
    const alt = h("input", { value: img.alt, placeholder: "Describe the picture for readers who can't see it" }) as HTMLInputElement;
    alt.oninput = () => { img.alt = alt.value; changed(); };
    const bleed = h("input", { type: "checkbox", checked: img.bleed }) as HTMLInputElement;
    bleed.onchange = () => { img.bleed = bleed.checked; done(); };
    const spread = h("input", { type: "checkbox", checked: img.spread }) as HTMLInputElement;
    spread.onchange = () => { img.spread = spread.checked; done(); entrySettings(sec, anchor); };
    parts.push(
      h("div", { class: "pf-pic" },
        asset ? h("img", { src: asset.url, alt: "" }) : h("span", { class: "muted" }, "No picture chosen"),
        h("button", {
          class: "small", onclick: async () => {
            try {
              const a = unwrap(await wao.addImage());
              if (!a) return;
              book.assets[a.id] = a;
              img.assetId = a.id;
              if (!img.alt) img.alt = sec.title ?? "";
              done();
              entrySettings(sec, anchor);
            } catch (e) { toast(esc((e as Error).message)); }
          },
        }, asset ? "Change picture\u2026" : "Choose picture\u2026")),
      field("Description (alt text)", alt),
      h("label", { class: "check" }, bleed, " Full bleed (runs to the page edge)"),
      h("label", { class: "check" }, spread, " Double-page spread"),
    );
  }

  const words = sec.blocks.length;
  let armed = false;
  const del = h("button", { class: "small danger" }, h("span", { html: ICONS.trash }), " Delete");
  del.onclick = () => {
    if (words && !armed) { armed = true; del.textContent = `Delete with its ${words} paragraph${words === 1 ? "" : "s"}?`; return; }
    const i = book.sections.indexOf(sec);
    const [a, b] = subtreeRange(book.sections, i);
    // Children move up a level rather than disappear.
    const kids = book.sections.slice(a + 1, b).map((x) => ({ ...x, depth: Math.max(0, (x.depth ?? 1) - 1) }));
    book.sections.splice(a, b - a, ...kids);
    pop.hidden = true;
    if (S.current === sec.id) emit("select", (book.sections[Math.max(0, a - 1)] ?? book.sections[0]).id);
    done();
  };
  parts.push(h("div", { class: "pop-actions" }, del, h("span", { class: "spacer" }), h("button", { class: "small primary", onclick: () => { pop.hidden = true; } }, "Done")));
  for (const p of parts) if (p) pop.append(p);
  showPopover(anchor, 300);
}

