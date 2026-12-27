/**
 * A compact field for a number: the setting's icon inside it, the number with its unit, and two
 * little arrows. The icon is a handle too: dragged left or right it takes the number down or up.
 * Its name and what it does are its tooltip, so that it needs no label.
 */
import { h } from "./state.js";

export interface NumberField {
  /** For `data-f`, to find it again when the panel around it is drawn anew. */
  key: string;
  label: string;
  tip?: string;
  /** Left out where the name and icon stand beside the field already. */
  icon?: string;
  value: number;
  unit?: string;
  step: number;
  min: number;
  max: number;
  /** `done` = false while it is still moving: one drag is one change. */
  write: (v: number, done: boolean) => void;
}

/** How far the pointer goes for one step, in pixels. */
const STEP_PX = 4;
const ARROW = (up: boolean) => `<svg viewBox="0 0 8 5" width="8" height="5" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${up ? "M1 4 4 1l3 3" : "M1 1l3 3 3-3"}"/></svg>`;

export function numberField(o: NumberField): HTMLElement {
  const places = Number.isInteger(o.step) ? 0 : (String(o.step).split(".")[1]?.length ?? 1);
  const fit = (v: number) => +Math.min(o.max, Math.max(o.min, v)).toFixed(places);
  const el = h("input", { type: "number", "data-f": o.key, step: o.step, min: o.min, max: o.max, value: String(+o.value.toFixed(places)), "aria-label": o.label }) as HTMLInputElement;
  const shown = () => (el.value === "" || !Number.isFinite(el.valueAsNumber) ? o.value : el.valueAsNumber);
  let sent: number | null = null;
  const send = (v: number, done: boolean) => { sent = fit(v); el.value = String(sent); o.write(sent, done); };
  el.oninput = () => { if (el.value !== "" && Number.isFinite(el.valueAsNumber)) o.write(fit(el.valueAsNumber), false); };
  el.onchange = () => send(shown(), true);
  el.onkeydown = (e) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    send(shown() + (e.key === "ArrowUp" ? 1 : -1) * o.step * (e.shiftKey ? 10 : 1), true);
  };

  /** One step, then more for as long as it is held. */
  const arrow = (by: 1 | -1) => {
    const b = h("button", { type: "button", tabindex: "-1", "aria-label": `${o.label}: ${by > 0 ? "more" : "less"}`, html: ARROW(by > 0) });
    let timer = 0;
    const go = (e: PointerEvent, wait: number) => { send(shown() + by * o.step * (e.shiftKey ? 10 : 1), false); timer = window.setTimeout(() => go(e, 60), wait); };
    const stop = () => { if (!timer) return; clearTimeout(timer); timer = 0; o.write(sent!, true); };
    b.addEventListener("pointerdown", (e) => { if (e.button) return; e.preventDefault(); b.setPointerCapture(e.pointerId); go(e, 400); });
    b.addEventListener("pointerup", stop);
    b.addEventListener("pointercancel", stop);
    return b;
  };

  let ico: HTMLElement | null = null;
  if (o.icon) {
    ico = h("span", { class: "set-ico nf-drag", html: o.icon });
    let from: { x: number; v: number; moved: boolean } | null = null;
    ico.addEventListener("pointerdown", (e) => { if (e.button) return; e.preventDefault(); ico!.setPointerCapture(e.pointerId); from = { x: e.clientX, v: shown(), moved: false }; });
    ico.addEventListener("pointermove", (e) => {
      if (!from) return;
      const steps = Math.trunc((e.clientX - from.x) / STEP_PX), to = fit(from.v + steps * o.step * (e.shiftKey ? 10 : 1));
      if (!steps && !from.moved) return;
      from.moved = true;
      if (to !== shown()) send(to, false);
    });
    const end = () => { const was = from; from = null; if (was?.moved && sent !== null) o.write(sent, true); else if (was) { el.focus(); el.select(); } };
    ico.addEventListener("pointerup", end);
    ico.addEventListener("pointercancel", end);
  }
  const title = `${o.label}${o.tip ? `. ${o.tip}` : ""}${ico ? "\nDrag the icon left or right to change it; with Shift, in larger steps." : ""}`;
  return h("span", { class: "ds-num", title }, ico, el, o.unit ? h("i", {}, o.unit) : null, h("span", { class: "nf-arrows" }, arrow(1), arrow(-1)));
}
