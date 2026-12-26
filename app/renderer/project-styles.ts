/**
 * Templates, headings and ornaments that belong to this project alone. Whatever is changed in the
 * Styles tab stays here, saved with the book, until it is put in the style library on purpose.
 */
import { newId, type Component, type TemplateSpec } from "../../src/themes/templates.js";
import type { UserLibrary } from "../shared.js";
import { S, settings } from "./state.js";
import { customOf } from "./style-names.js";

type LibraryLook = NonNullable<UserLibrary["looks"]>[number];
/** A template changed in this project, and the one it was made from. */
export type ProjectTemplate = TemplateSpec & { origin?: string };
export interface ProjectStyles { templates: ProjectTemplate[]; components: Component[]; /** Styles of single sections, by kind: `section:title-page`. */ looks?: LibraryLook[] }

const NONE: ProjectStyles = { templates: [], components: [] };
/** What the project has of its own, to look at. */
export const project = (): ProjectStyles => (S.book?.settings?.ownStyles as ProjectStyles | undefined) ?? NONE;
/** The same, to add to. */
export function ownProject(): ProjectStyles {
  const st = settings() as { ownStyles?: unknown };
  return (st.ownStyles ??= { templates: [], components: [] }) as ProjectStyles;
}

/** The user's own styles for one kind of section: the project's first, then the library's. */
export function ownLooks(type: string): LibraryLook[] {
  const here = (project().looks ?? []).filter((x) => x.type === type);
  return [...here, ...(S.library.looks ?? []).filter((x) => x.type === type && !here.some((o) => o.id === x.id))];
}
/** Put a section's style, or a chapter's heading, in the style library, for every book. */
export function moveToLibrary(id: string) {
  const own = project(), look = own.looks?.find((x) => x.id === id), c = own.components.find((x) => x.id === id);
  if (look) { (S.library.looks ??= []).push(look); own.looks = own.looks!.filter((x) => x !== look); }
  if (c) { S.library.components = [structuredClone(c), ...S.library.components.filter((x) => x.id !== id)]; own.components = own.components.filter((x) => x !== c); }
}

/** The user's own headings and ornaments: the project's first, then the library's. */
export function ownComponents(): Component[] {
  const here = project().components;
  return [...here, ...S.library.components.filter((c) => !here.some((o) => o.id === c.id))];
}
export const allComponents = (): Component[] => [...ownComponents(), ...S.options.builtInComponents];
export const allTemplates = (): ProjectTemplate[] => [...S.options.library, ...S.library.templates, ...project().templates];
export const isProjects = (t: TemplateSpec): boolean => project().templates.includes(t);

/** The template that a project's own was made from: itself when nothing has been changed. */
export function originOf(t: ProjectTemplate): TemplateSpec {
  if (!isProjects(t)) return t;
  return [...S.options.library, ...S.library.templates].find((o) => o.id === t.origin) ?? S.options.library.find((o) => o.id === t.base) ?? S.options.library[0];
}

/** One text for equal values, whatever the order of their keys; undefined counts as missing. */
export const keyOf = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === "object" && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).filter(([, y]) => y !== undefined).sort(([a], [b]) => (a < b ? -1 : 1))) : x)) ?? "";
/** The design of a template, without what it is called. */
export const designOf = (t: ProjectTemplate): string => keyOf({ ...t, id: 0, name: 0, description: 0, builtIn: 0, origin: 0 });

/** A heading or ornament that leaves the library, but is used here: the project keeps it. */
export function keepInProject(c: Component) {
  const used = allTemplates().find((t) => t.id === settings().style);
  if (used?.heading !== c.id && used?.sceneBreak !== c.id && !project().templates.some((t) => t.heading === c.id || t.sceneBreak === c.id)) return;
  if (!project().components.some((o) => o.id === c.id)) ownProject().components.unshift(structuredClone(c));
}

/**
 * A book carries the template it uses. Where the library has since changed, or belongs to another
 * computer, the book's own copy counts, so that a project never changes from outside.
 */
export function adoptEmbedded() {
  const st = settings(), inBook = st.template as { spec?: ProjectTemplate; components?: Component[] } | undefined;
  for (const c of inBook?.components ?? []) {
    const known = ownComponents().find((o) => o.id === c.id);
    if (!known || keyOf(known) !== keyOf(c)) { const list = ownProject().components, i = list.findIndex((o) => o.id === c.id); if (i < 0) list.unshift(structuredClone(c)); else list[i] = structuredClone(c); }
  }
  const spec = inBook?.spec;
  if (!spec || spec.id !== st.style) return;
  const mine = project().templates.findIndex((t) => t.id === spec.id);
  if (mine >= 0) { project().templates[mine] = spec; return; } // one object again: a change reaches both
  const known = S.library.templates.find((t) => t.id === spec.id);
  if (known && designOf(known) === designOf(spec)) return;
  if (known) { spec.origin = known.id; spec.id = st.style = newId("tpl"); spec.name = customOf(spec.name, allTemplates().map((t) => t.name)); }
  ownProject().templates.push(spec);
}
