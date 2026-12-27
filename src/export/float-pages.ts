/**
 * Full-page images that the text runs on past. Paged.js lays blocks out strictly in order, so an
 * image on a page of its own would end the page before it early and leave a gap. Here the image is
 * lifted out of the text before layout. Once the page that holds the paragraph before it is full,
 * the image takes the next page it is allowed on:
 *   next   the very next page, left or right;
 *   left   the next left-hand page, with text on any page in between;
 *   right  the next right-hand page, likewise;
 *   end    the page after the last of its section's text.
 * Images keep their order, and none leaves its own section: when the text runs out first, those
 * still waiting follow its last page, whatever the side.
 *
 * Runs in the print document as a Paged.js handler, after the library's script.
 */
export const FLOAT_SCRIPT = `<script>
(() => {
  Paged.registerHandlers(class extends Paged.Handler {
    constructor(chunker, polisher, caller) {
      super(chunker, polisher, caller);
      this.marks = [];      // images not reached yet: { fig, src, from, sec, side }
      this.waiting = [];    // reached, and waiting for their page
      const breaks = chunker.handleBreaks.bind(chunker), render = chunker.render.bind(chunker);
      chunker.handleBreaks = async (node, force) => { await this.place(node); return breaks(node, force); };
      chunker.render = async (...a) => { const r = await render(...a); await this.place(null); return r; };
      window.__waoFloats = () => this.waiting.length > 0;
    }

    afterParsed(parsed) {
      parsed.querySelectorAll("figure.lb-fig-float").forEach((fig) => {
        const prev = fig.previousElementSibling, next = fig.nextElementSibling, sec = fig.closest("section");
        if (!sec) return;
        // Breaks meant for the image belong to what follows it now.
        if (next) {
          if (fig.dataset.previousBreakAfter && !next.dataset.previousBreakAfter) next.dataset.previousBreakAfter = fig.dataset.previousBreakAfter;
          if (next.dataset.afterPage === "edge") delete next.dataset.afterPage;
        }
        if (prev) prev.dataset.waoFloat = "1";
        this.marks.push({ fig, src: prev || sec, from: !prev, sec: sec.dataset.ref, side: fig.dataset.float || "next" });
        fig.remove();
      });
    }

    afterPageLayout(el, page, token) {
      if (!this.marks.length || page.waoFloat) return;
      const at = token && token.node;
      this.marks = this.marks.filter((m) => {
        if (!el.querySelector('[data-ref="' + m.src.dataset.ref + '"]')) return true;
        // The paragraph before the image runs on to the next page: the image waits for its end.
        if (!m.from && at && m.src.contains(at)) return true;
        this.waiting.push(m);
        return false;
      });
    }

    /** Before a page of text (or after the last one): the images whose turn it is. */
    async place(node) {
      if (!this.waiting.length) return;
      const next = node && (node.nodeType === 1 ? node : node.parentElement), sec = next && next.closest && next.closest("section");
      const over = (m) => !sec || sec.dataset.ref !== m.sec;
      for (;;) {
        const side = (this.chunker.total + 1) % 2 === 0 ? "left" : "right";
        // In order: one that waits for its side holds back those behind it. Those for the end come last.
        const m = this.waiting.find((x) => x.side !== "end");
        const go = m && (over(m) || m.side === "next" || m.side === side) ? m : this.waiting.find((x) => x.side === "end" && over(x) && (!m || m.sec !== x.sec));
        if (!go) return;
        this.waiting.splice(this.waiting.indexOf(go), 1);
        await this.page(go);
      }
    }

    async page(m) {
      const c = this.chunker, before = c.pages[c.pages.length - 1];
      const page = c.addPage(true), el = page.element;
      page.waoFloat = true;
      el.classList.remove("pagedjs_blank_page");
      el.classList.add("pagedjs_named_page", "pagedjs_edge_page");
      await c.hooks.beforePageLayout.trigger(page, undefined, undefined, c);
      c.emit("page", page);
      // The image inside a continuation of its section, as if the text had come this far.
      const all = before ? Array.from(before.element.querySelectorAll('section[data-ref="' + m.sec + '"]')) : [];
      const sec = all.length ? all[all.length - 1].cloneNode(false) : document.createElement("section");
      if (sec.id) { sec.dataset.id = sec.id; sec.removeAttribute("id"); }
      sec.dataset.splitFrom = m.sec;
      sec.appendChild(m.fig);
      const w = document.createElement("div");
      w.appendChild(sec);
      page.area.appendChild(w);
      page.wrapper = w;
      await c.hooks.afterPageLayout.trigger(el, page, undefined, c);
      await c.hooks.finalizePage.trigger(el, page, undefined, c);
      el.classList.remove("pagedjs_blank_page");
      c.emit("renderedPage", page);
    }
  });
})();
</script>`;
