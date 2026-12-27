/**
 * An SVG drawing from outside, made fit to stand in a book as a picture: without scripts, links to other
 * files and the leftovers of drawing programs, which ebook shops refuse, and at the size of a chapter icon
 * whatever size it was drawn at.
 */

/** The room for an icon over a heading, in CSS pixels (1/96 inch). */
const MAX_W = 150, MAX_H = 58;
/** A style that fetches something from outside the drawing. */
const OUTSIDE = /url\(\s*(?:&quot;|["'])?\s*(?!#|&quot;|["'\s])/i;

/** The tidied drawing, or "" when this is not an SVG drawing. */
export function tidySvg(source: string): string {
  let s = source.replace(/^\uFEFF/, "").replace(/<!--[\s\S]*?-->/g, "");
  // Older Illustrator files write their namespaces as entities.
  const entities = new Map([...s.matchAll(/<!ENTITY\s+([\w.-]+)\s+(["'])(.*?)\2\s*>/g)].map((m) => [m[1], m[3]]));
  s = s.replace(/<!DOCTYPE[^>[]*(\[[\s\S]*?\]\s*)?>/i, "").replace(/<\?[\s\S]*?\?>/g, "");
  for (const [k, v] of entities) if (v.length < 200) s = s.replaceAll(`&${k};`, v);
  const from = s.search(/<svg[\s>]/), to = s.lastIndexOf("</svg>");
  if (from < 0 || to < from) return "";
  s = s.slice(from, to + 6);
  s = s.replace(/<(script|foreignObject|metadata|title|desc|[a-z][\w-]*:[\w-]+|animate\w*|set|audio|video|iframe)\b[^>]*?(?:\/>|>[\s\S]*?<\/\1\s*>)/gi, "");
  s = s.replace(/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi, (all, css: string) => (OUTSIDE.test(css) || /@import/i.test(css) ? all.replace(css, () => css.replace(/@import[^;]*;?/gi, "").replace(/[\w-]+\s*:\s*[^;{}]*url\([^;{}]*(;|(?=\}))/gi, (d) => (OUTSIDE.test(d) ? "" : d))) : all));
  // Attributes: no event handlers, nothing private to a drawing program, no address outside the drawing.
  s = s.replace(/<([a-zA-Z][\w:-]*)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>/g, (_m, tag: string, attrs: string, end: string) => {
    const keep = [...attrs.matchAll(/([\w:.-]+)\s*=\s*("[^"]*"|'[^']*')/g)].filter(([, k, v]) => {
      if (/^on/i.test(k) || /^(data-|aria-|role$|enable-background$|xml:space$|version$|baseProfile$)/i.test(k)) return false;
      if (k.includes(":") && !/^(xmlns:xlink$|xlink:|xml:)/.test(k)) return false;
      if (/(^|:)href$/.test(k)) return /^.(#|data:image\/(png|jpeg|gif))/i.test(v);
      return !OUTSIDE.test(v);
    });
    return `<${tag}${keep.map(([, k, v]) => ` ${k}=${v}`).join("")}${end ? "/" : ""}>`;
  });
  const open = s.match(/^<svg[^>]*>/)?.[0];
  if (!open) return "";
  const attr = (k: string) => open.match(new RegExp(`\\s${k}\\s*=\\s*["']([^"']*)["']`))?.[1];
  const box = attr("viewBox")?.trim().split(/[\s,]+/).map(Number);
  const w = box?.[2] ?? parseFloat(attr("width") ?? ""), h = box?.[3] ?? parseFloat(attr("height") ?? "");
  if (!(w > 0 && h > 0)) return "";
  const k = Math.min(MAX_W / w, MAX_H / h), size = (n: number) => +(n * k).toFixed(2);
  let head = open.replace(/\s(width|height|x|y|preserveAspectRatio)\s*=\s*("[^"]*"|'[^']*')/g, "");
  if (!box) head = head.replace(/^<svg/, `<svg viewBox="0 0 ${w} ${h}"`);
  if (!/\sxmlns\s*=/.test(head)) head = head.replace(/^<svg/, `<svg xmlns="http://www.w3.org/2000/svg"`);
  if (/xlink:/.test(s) && !/\sxmlns:xlink\s*=/.test(head)) head = head.replace(/^<svg/, `<svg xmlns:xlink="http://www.w3.org/1999/xlink"`);
  return head.replace(/^<svg/, `<svg width="${size(w)}" height="${size(h)}"`) + s.slice(open.length);
}
