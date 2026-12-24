/**
 * Facing pages end level. Before a left page is laid out, it and the page opposite are tried
 * out; when their last lines differ, the first of these that works is used:
 *   1. open the space round headings, scene breaks and pictures on the shorter page;
 *   2. end the longer page a line or two early (the lines move on to the next page).
 * Pages with footnotes are left alone (the notes already fill the foot of the page), as are
 * pages with a picture that text runs beside, pages round a full-page image,
 * pages where a chapter ends, and spreads nothing can level.
 *
 * Runs in the print document as a Paged.js handler, after the library's script.
 */
export const BALANCE_SCRIPT = `<script>
(() => {
  const MAX_LINES = 2;       // how many lines a page may end early
  const LEVEL = 0.15;        // last lines this close (in lines) count as level
  const PAGE_BREAKS = ["page", "left", "right", "recto", "verso", "always"];
  const GAPS = "h2, h3, h4, .lb-scene-break, figure, .lb-figure, blockquote, .lb-verse, table, ul, ol";
  /** The next page begins here because the author or the style says so, not because this one is full. */
  const forced = (t) => {
    const el = t.node.nodeType === 1 ? t.node : t.offset ? null : t.node.parentElement;
    return !!el && !!el.dataset && (PAGE_BREAKS.includes(el.dataset.breakBefore) || PAGE_BREAKS.includes(el.dataset.previousBreakAfter) || !!el.dataset.page);
  };
  /** The foot of the last line (or picture) in a laid-out page, measured from the top of its text area. */
  const footOf = (area, wrapper, line) => {
    const top = area.getBoundingClientRect().top;
    const tw = document.createTreeWalker(wrapper, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    const r = document.createRange();
    let n = wrapper;
    while (n.lastChild) n = n.lastChild;
    for (tw.currentNode = n; n && n !== wrapper; n = tw.previousNode()) {
      if (n.nodeType === 1) { if (/^(img|svg)$/i.test(n.nodeName)) return n.getBoundingClientRect().bottom - top; continue; }
      if (!n.data.trim() || n.parentElement.closest("sup, sub")) continue;
      r.selectNodeContents(n);
      const b = Array.from(r.getClientRects()).filter((x) => x.width > 0.5).pop();
      if (b) return (b.top + b.bottom) / 2 + line / 2 - top;
    }
    return 0;
  };
  /** Places on a page where space can be opened: not at its head, and not inside one another. */
  const gapsIn = (wrapper) => {
    const top = wrapper.getBoundingClientRect().top;
    return Array.from(wrapper.querySelectorAll(GAPS)).filter((g) => !g.parentElement.closest(GAPS) && !g.hasAttribute("data-split-from") && g.getBoundingClientRect().top - top > 24);
  };
  const same = (a, b) => !!a && !!b && a.node === b.node && (a.offset || 0) === (b.offset || 0);

  class Balance extends Paged.Handler {
    constructor(...a) { super(...a); this.plans = new Map(); this.next = null; }

    async beforePageLayout(page, content, token, chunker) {
      const next = this.next;
      this.next = null;
      if (page.blank || !token || !token.node) return;
      if (next && same(next.token, token)) { this.use(page, next); return; }
      if (!page.element.classList.contains("pagedjs_left_page") || (window.__waoFloats && window.__waoFloats())) return;
      const plan = await this.plan(page, content, token, chunker).catch((e) => { console.warn("balance", e); return null; });
      if (!plan) return;
      this.use(page, plan.left);
      this.next = plan.right;
    }

    /** Hold a page to its plan: a lower height now, opened spaces once its text is in. */
    use(page, p) {
      if (page.element.querySelector(".pagedjs_footnote_area [data-note]")) return;
      if (p.height) page.area.style.height = p.height + "px";
      this.plans.set(page, p);
    }

    async plan(page, content, token, chunker) {
      const done = chunker.pages.find((p) => p.layoutMethod);
      if (!done || page.element.querySelector(".pagedjs_footnote_area [data-note]")) return null;
      const Layout = done.layoutMethod.constructor;
      const area = page.area;
      let line = 0;
      // Lay out one page of text, note where it ends, and take it away again.
      const attempt = async (from, height) => {
        area.style.height = height ? height + "px" : "";
        const w = document.createElement("div"), cls = page.element.className;
        area.appendChild(w);
        try {
          const res = await new Layout(area, undefined, { ...page.settings, maxChars: chunker.maxChars }).renderTo(w, content, from);
          if (res.error || w.querySelector("[data-note], .lb-fig-wrap, [data-wao-float]")) return null;
          const p = w.querySelector("p");
          if (!line && p) line = parseFloat(getComputedStyle(p).lineHeight) || 0;
          return { token: res.breakToken, foot: footOf(area, w, line), gaps: gapsIn(w).length, height };
        } finally { w.remove(); page.element.className = cls; area.style.height = ""; }
      };
      const size = area.getBoundingClientRect().height;
      const full = await attempt(token);
      const runsOn = (t) => t && t.token && t.token.node && !forced(t.token);
      if (!line || !runsOn(full) || size - full.foot > 5 * line) return null;

      const level = (l, r) => {
        const d = l.foot - r.foot, n = Math.abs(d) / line;
        if (n <= LEVEL) return { left: { height: l.height }, right: { token: l.token, height: r.height } };
        const short = d > 0 ? r : l;
        // Up to a line of extra space at each gap, two lines on the page.
        if (n > Math.min(2, short.gaps) + 0.15) return null;
        const to = Math.max(l.foot, r.foot);
        return d > 0 ? { left: { height: l.height }, right: { token: l.token, height: r.height, to } } : { left: { height: l.height, to }, right: { token: l.token, height: r.height } };
      };
      for (let cut = 0; cut <= MAX_LINES; cut++) {
        const l = cut ? await attempt(token, Math.ceil(full.foot - cut * line + 1)) : full;
        if (!runsOn(l)) return null;
        if (cut && full.foot - l.foot > (MAX_LINES + 0.5) * line) return null;
        const r = await attempt(l.token);
        // The text ends on the facing page: nothing to level.
        if (!runsOn(r)) return null;
        const plan = level(l, r);
        if (plan) return plan;
        if (r.foot > l.foot) {
          const r2 = await attempt(l.token, Math.ceil(l.foot + 1));
          const plan2 = runsOn(r2) && level(l, r2);
          if (plan2) return plan2;
        }
      }
      return null;
    }

    afterPageLayout(el, page) {
      const p = this.plans.get(page);
      if (!p || !p.to) return;
      const area = page.area, w = page.wrapper;
      area.style.height = "";
      const first = w.querySelector("p");
      const line = first ? parseFloat(getComputedStyle(first).lineHeight) : 0;
      const gaps = gapsIn(w), extra = p.to - footOf(area, w, line);
      if (!gaps.length || extra <= 0 || extra > 2.4 * line) return;
      // Headings take the space above them; everything else takes half above and half below.
      const add = (g, side, by) => { g.style[side] = (parseFloat(getComputedStyle(g)[side]) || 0) + by + "px"; };
      for (const g of gaps) {
        const by = extra / gaps.length;
        if (/^H/.test(g.nodeName) || !g.nextElementSibling) add(g, "marginTop", by);
        else { add(g, "marginTop", by / 2); add(g, "marginBottom", by / 2); }
      }
      // Margins that touch can swallow some of it: put the rest above the last gap.
      const rest = p.to - footOf(area, w, line);
      if (rest > 0.5) add(gaps[gaps.length - 1], "marginTop", rest);
      if (Math.abs(p.to - footOf(area, w, line)) > 0.3 * line) gaps.forEach((g) => { g.style.marginTop = g.style.marginBottom = ""; });
    }
  }
  Paged.registerHandlers(Balance);
})();
</script>`;

/**
 * Words that run on to the next page. Paged.js breaks them one letter too late ("harb-our" for
 * "har-bour": the box of the first letter after a soft hyphen also touches the line before), and
 * adds a hyphen of its own behind the one the browser shows. Either could push the end of the
 * last line off the page. Here the word breaks where the line does, with one hyphen.
 */
export const HYPHEN_SCRIPT = `<script>
(() => {
  let done = false;
  Paged.registerHandlers(class extends Paged.Handler {
    onPageLayout(wrapper, token, layout) {
      if (done) return;
      done = true;
      const proto = Object.getPrototypeOf(layout), textBreak = proto.textBreak;
      proto.textBreak = function (node, start, end, vStart, vEnd) {
        const at = textBreak.call(this, node, start, end, vStart, vEnd);
        if (!at || at < 2 || node.data[at - 2] !== "\\u00AD") return at;
        const r = document.createRange();
        r.setStart(node, at - 1); r.setEnd(node, at);
        const b = Array.from(r.getClientRects()).pop();
        return b && (Math.floor(b.left) >= end || Math.floor(b.top) >= vEnd) ? at - 1 : at;
      };
      proto.hyphenateAtBreak = function (node, next) {
        if (node.nodeType !== 3) return;
        const letter = (c) => !!c && (c === "\\u00AD" || /\\w/.test(c));
        const text = node.data;
        if (!letter(text[text.length - 1]) || (next && !letter(next))) return;
        node.parentNode.classList.add("pagedjs_hyphen");
        node.data = text.replace(/\\u00AD$/, "") + "-";
      };
    }
  });
})();
</script>`;
