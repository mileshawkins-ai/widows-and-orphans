import type { BookSettings } from "../model/types.js";
import { themeFromTemplate } from "./template-theme.js";
import { LIBRARY, type Component, type TemplateSpec } from "./templates.js";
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
  if (embedded?.spec?.id === id) return themeFromTemplate(embedded.spec, [...embedded.components, ...user.components]);
  const own = user.templates.find((t) => t.id === id);
  if (own) return themeFromTemplate(own, user.components);
  return themes[id] ?? themes.harbour;
}

export type { Theme };
