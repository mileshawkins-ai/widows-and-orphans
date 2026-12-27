/**
 * Turns a template (data) into a Theme the exporters can use. Starts from the
 * template's hand-built base style and layers CSS only for what differs.
 */
import type { Section } from "../model/types.js";
import { labelToNumber, esc, type Target } from "../render/html.js";
import { blockStyleCss } from "./block-styles.js";
import { bodyTypeCss, sectionStyleCss } from "./section-styles.js";
import { missing, typeFontFiles } from "./type-fonts.js";
import { charCss, typeCss, type TypePart, type TypeSpecs } from "./type-spec.js";
import { fontsource, type FontFile, type Theme } from "./theme.js";
import { harbour } from "./harbour.js";
import { meridian } from "./meridian.js";
import {
  BUILT_IN_COMPONENTS, FONTS, baseDefaults, formatChapterLabel,
  type Component, type FontId, type HeadingComponent, type SceneBreakComponent, type TemplateSpec,
} from "./templates.js";

const BASES = { harbour, meridian };

const AVAILABLE: Record<FontId, number[]> = {
  "eb-garamond": [400, 600],
  "crimson-pro": [300, 400, 600],
  "cormorant-garamond": [300, 500, 600],
  lora: [400, 600],
  "libre-baskerville": [400, 600],
  "source-sans-3": [300, 400, 600],
};

function fontFiles(id: FontId): FontFile[] {
  const fam = FONTS.find((f) => f.id === id)!.family;
  const out: FontFile[] = [];
  for (const w of AVAILABLE[id]) {
    out.push(fontsource(id, fam, w, "normal"));
    if (w === 400 || w === 600) out.push(fontsource(id, fam, w, "italic"));
  }
  return out;
}

export function stack(id: FontId): string {
  const f = FONTS.find((x) => x.id === id)!;
  return `"${f.family}", ${f.fallback}`;
}

function findComponent<T extends Component>(list: Component[], id: string, kind: T["kind"]): T {
  return (list.find((c) => c.id === id && c.kind === kind) ?? BUILT_IN_COMPONENTS.find((c) => c.kind === kind)!) as T;
}

function sceneBreakMarkup(c: SceneBreakComponent): string {
  if (c.svg) return c.svg;
  if (!c.glyph.trim()) return `<span class="lb-blank-break">\u00A0</span>`;
  return `<span class="lb-glyph-break" style="font-size: ${c.size}em;${c.type?.main ? ` ${charCss({ ...c.type.main, size: undefined }).replaceAll('"', "'")}` : ""}">${esc(c.glyph)}</span>`;
}

/** A chapter heading's parts; an unlinked heading has its own, under its scope. */
export const HEADING_PARTS: Record<string, TypePart> = { label: { sel: ".lb-chapter-head .lb-label" }, title: { sel: ".lb-chapter-head .lb-title" } };

function headingCss(h: HeadingComponent, font: string, target: Target, scope = ""): string {
  const print = target === "print";
  const label: Record<HeadingComponent["labelStyle"], string> = {
    "small-caps": "font-variant: small-caps; text-transform: lowercase; letter-spacing: 0.22em; font-size: 1em; font-weight: 400; font-style: normal; line-height: 1.3;",
    "numeral-large": "font-variant: normal; font-variant-numeric: lining-nums; text-transform: none; letter-spacing: 0; font-size: 3.6em; font-weight: 300; font-style: normal; line-height: 1;",
    "caps-tracked": "font-variant: normal; text-transform: uppercase; letter-spacing: 0.3em; font-size: 0.78em; font-weight: 600; font-style: normal; line-height: 1.4;",
    italic: "font-variant: normal; text-transform: none; letter-spacing: 0.02em; font-size: 1.15em; font-weight: 400; font-style: italic; line-height: 1.3;",
  };
  const title: Record<HeadingComponent["titleStyle"], string> = {
    italic: "font-style: italic; font-size: 1.55em; font-weight: 400; text-transform: none; letter-spacing: 0; line-height: 1.2;",
    "caps-tracked": "font-style: normal; font-size: 0.88em; font-weight: 600; text-transform: uppercase; letter-spacing: 0.24em; line-height: 1.5;",
    regular: "font-style: normal; font-size: 1.5em; font-weight: 400; text-transform: none; letter-spacing: 0; line-height: 1.2;",
    bold: "font-style: normal; font-size: 1.4em; font-weight: 600; text-transform: none; letter-spacing: 0; line-height: 1.2;",
    large: "font-style: normal; font-size: 2.1em; font-weight: 300; text-transform: none; letter-spacing: 0.01em; line-height: 1.15;",
  };
  const ruleMargin = h.align === "center" ? "0.5rem auto 0" : h.align === "right" ? "0.5rem 0 0 auto" : "0.5rem 0 0 0";
  const rule = h.rule === "none"
    ? "content: none;"
    : `content: ""; display: block; width: ${h.rule === "short" ? "2.6rem" : "100%"}; margin: ${ruleMargin}; border-top: 0.6pt solid currentColor;`;
  return `
${scope}.lb-chapter-head { text-align: ${h.align}; ${print ? `padding-top: ${h.sink}%; margin: 0 0 2.4em;` : "margin: 2.5em 0 2em; padding-top: 0;"} }
${scope}.lb-chapter-head .lb-label { font-family: ${font}; text-align: ${h.align}; text-indent: 0; margin: 0; ${label[h.labelStyle]} }
${scope}.lb-chapter-head .lb-label::after { ${rule} }
${scope}.lb-chapter-head .lb-title { font-family: ${font}; text-align: ${h.align}; margin-top: 0.6em; ${title[h.titleStyle]} }
${scope}.lb-chapter-head .lb-title-empty { display: none; }
${scope}.lb-chapter-head .lb-subtitle, ${scope}.lb-chapter-head .lb-head-icon, ${scope}.lb-chapter-head .lb-head-author { text-align: ${h.align}; text-indent: 0; }
${typeCss(h.type, HEADING_PARTS, scope)}
`;
}

/** Build a Theme from a template; `components` adds the user's own components to the built-ins. */
/** The space between two paragraphs of the running text, in lines of its size; 0 = none, as with indented ones. */
export const paragraphGap = (spec: TemplateSpec | undefined): number => spec?.sections?.types?.body?.main?.gap ?? (spec?.paragraphs === "spaced" ? 0.55 : 0);

export function themeFromTemplate(spec: TemplateSpec, components: Component[] = []): Theme {
  const base = BASES[spec.base];
  const def = baseDefaults(spec.base);
  const all = [...components, ...BUILT_IN_COMPONENTS];
  const heading = findComponent<HeadingComponent>(all, spec.heading, "heading");
  const scene = findComponent<SceneBreakComponent>(all, spec.sceneBreak, "scene-break");
  const headingChanged = spec.heading !== def.heading || !heading.builtIn;
  const sceneChanged = spec.sceneBreak !== def.sceneBreak || !scene.builtIn;

  const fonts = [...base.fonts];
  for (const id of new Set([spec.bodyFont, spec.headingFont])) {
    if (id !== def.bodyFont && id !== def.headingFont) fonts.push(...fontFiles(id));
  }

  const details: (TypeSpecs | undefined)[] = [heading.type, scene.type, ...Object.values(spec.sections?.types ?? {}), ...Object.values(spec.blocks ?? {}).map((b) => (b as { type?: TypeSpecs })?.type)];
  fonts.push(...missing(fonts, typeFontFiles(details)));

  const css = (target: Target) => {
    const print = target === "print";
    const parts = [base.css(target)];
    const hf = stack(spec.headingFont);
    if (spec.bodyFont !== def.bodyFont) parts.push(`body { font-family: ${stack(spec.bodyFont)}; }`);
    if (spec.headingFont !== def.headingFont) {
      parts.push(`h1, h2, h3, h4, .lb-book-title, .lb-book-subtitle, .lb-book-author, .lb-part-head .lb-title, .lb-part-head .lb-label, .lb-chapter-head .lb-label, .lb-chapter-head .lb-title, h1.lb-section-title, .lb-runhead { font-family: ${hf}; }`);
    }
    parts.push(bodyTypeCss(spec.sections));
    if (headingChanged) parts.push(headingCss(heading, hf, target));
    if (spec.dropCap !== def.dropCap) {
      parts.push(spec.dropCap === 0
        ? `section.lb-chapter p.lb-opening::first-letter { initial-letter: normal; -webkit-initial-letter: normal; float: none; font-size: inherit; line-height: inherit; margin: 0; padding: 0; }`
        : print
          ? `section.lb-chapter p.lb-opening::first-letter { initial-letter: ${spec.dropCap}; -webkit-initial-letter: ${spec.dropCap}; padding-right: 0.08em; }`
          : `section.lb-chapter p.lb-opening::first-letter { float: left; font-size: ${spec.dropCap === 3 ? 3.4 : 2.4}em; line-height: 0.85; margin: 0.04em 0.06em 0 0; }`);
    }
    if (spec.leadIn !== def.leadIn) {
      parts.push(spec.leadIn
        ? `section.lb-chapter p.lb-opening::first-line { font-variant: small-caps; letter-spacing: 0.05em; }`
        : `section.lb-chapter p.lb-opening::first-line { font-variant: normal; text-transform: none; letter-spacing: 0; }`);
    }
    if (spec.paragraphs !== def.paragraphs && spec.paragraphs === "spaced") {
      parts.push(`.lb-body p { text-indent: 0; } .lb-body p + p { margin-top: 0.55em; }`);
    }
    // A spacer's height comes on top of the space there is between paragraphs anyway.
    if (paragraphGap(spec)) parts.push(`.lb-body .lb-spacer + p { margin-top: ${paragraphGap(spec)}em; }`);
    if (spec.images) {
      const im = spec.images;
      if (im.border === "hairline") parts.push(`figure.lb-figure img { border: 0.5pt solid #444; box-sizing: border-box; }`);
      if (im.border === "frame") parts.push(`figure.lb-figure img { border: 0.5pt solid #444; padding: 0.35em; background: #fff; box-sizing: border-box; }`);
      if (im.caption === "small-caps") parts.push(`figure.lb-figure figcaption { font-style: normal; font-variant: small-caps; letter-spacing: 0.05em; text-align: center; }`);
      if (im.caption === "plain-left") parts.push(`figure.lb-figure figcaption { font-style: normal; text-align: left; }`);
      if (im.width !== 100) parts.push(`figure.lb-figure img { max-width: ${im.width}%; }`);
    }
    parts.push(sectionStyleCss(spec.sections, hf, target));
    parts.push(blockStyleCss(spec.blocks, { target }));
    if (spec.layout) parts.push(`body { line-height: ${spec.layout.lineHeight}; }`);
    if (sceneChanged) parts.push(`.lb-glyph-break { letter-spacing: 0.3em; } .lb-blank-break { display: inline-block; height: 0.6em; }`);
    return parts.join("\n");
  };

  return {
    ...base,
    id: spec.id,
    name: spec.name,
    description: spec.description,
    fonts,
    runningHeads: { ...spec.runningHeads },
    bodySize: (w: number) => (spec.layout ? Math.round(base.bodySize(w) * spec.layout.typeScale * 4) / 4 : base.bodySize(w)),
    formatLabel(s: Section) {
      const ps = spec.sections?.parts;
      if (ps && (s.kind === "part" || s.kind === "volume")) {
        const word = s.kind === "part" ? "Part" : "Volume", n = labelToNumber(s.label);
        if (!s.label) return word;
        return formatChapterLabel({ ...heading, labelFormat: ps.number, labelPrefix: word }, n, s.label);
      }
      if (s.kind === "volume") {
        const n = labelToNumber(s.label);
        return s.label ? `Volume ${n ? formatChapterLabel({ ...heading, labelFormat: "words", labelPrefix: "" }, n) : s.label}` : "Volume";
      }
      if (!headingChanged || s.kind !== "chapter") return base.formatLabel(s);
      if (!s.label) return "";
      return formatChapterLabel(heading, labelToNumber(s.label), s.label);
    },
    openingLabel(s: Section) {
      if (s.kind === "chapter" && s.ownHeading) return s.label ? formatChapterLabel(s.ownHeading, labelToNumber(s.label), s.label) : "";
      const ps = spec.sections?.parts, full = this.formatLabel(s);
      if (!ps || (s.kind !== "part" && s.kind !== "volume")) return full;
      if (ps.look === "title-only" && s.title) return "";
      return ps.look === "numeral" && s.label ? full.replace(/^(Part|Volume)\s+/, "") : full;
    },
    blocks: spec.blocks,
    margins: { head: charCss(spec.sections?.types?.headers?.main ?? {}), folio: charCss(spec.sections?.types?.folios?.main ?? {}) },
    headingCss: (h: HeadingComponent, target: Target, scope: string) => headingCss(h, stack(spec.headingFont), target, scope),
    sceneBreak: (t: Target) => (sceneChanged ? sceneBreakMarkup(scene) : base.sceneBreak(t)),
    css,
  };
}
