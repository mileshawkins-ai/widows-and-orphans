import type { BookSettings } from "../model/types.js";
import { stack, themeFromTemplate } from "./template-theme.js";
import { LIBRARY, type Component, type TemplateSpec } from "./templates.js";
import { textStyleCss } from "./text-styles.js";
import type { Theme } from "./theme.js";

/** The template library as ready-to-use themes (Harbour and Meridian print exactly as their hand-built styles). */
export const themes: Record<string, Theme> = Object.fromEntries(LIBRARY.map((t) => [t.id, themeFromTemplate(t)]));

export function getTheme(id: string): Theme {
  const t = themes[id];
  if (!t) throw new Error(`Unknown style "${id}". Available: ${Object.keys(themes).join(", ")}`);
  return t;
}

/** A custom template stored in a book (see BookSettings.template). */
export interface EmbeddedTemplate {
  spec: TemplateSpec;
  components: Component[];
}

/**
 * The theme for a book: its embedded custom template when it has one, a template
 * from the user's own library, or a library style.
 */
export function themeForSettings(settings: BookSettings | undefined, user: { templates: TemplateSpec[]; components: Component[] } = { templates: [], components: [] }): Theme {
  const id = settings?.style ?? "harbour";
  const embedded = settings?.template as EmbeddedTemplate | undefined;
  let spec: TemplateSpec;
  let theme: Theme;
  const own = user.templates.find((t) => t.id === id);
  if (embedded?.spec?.id === id) { spec = embedded.spec; theme = themeFromTemplate(spec, [...embedded.components, ...user.components]); }
  else if (own) { spec = own; theme = themeFromTemplate(own, user.components); }
  else { spec = LIBRARY.find((t) => t.id === id) ?? LIBRARY[0]; theme = themes[spec.id]; }
  const styles = settings?.textStyles;
  if (!styles?.length) return theme;
  const fonts = { body: stack(spec.bodyFont), heading: stack(spec.headingFont) };
  return { ...theme, css: (target) => `${theme.css(target)}\n${textStyleCss(styles, fonts)}` };
}

export type { Theme };
