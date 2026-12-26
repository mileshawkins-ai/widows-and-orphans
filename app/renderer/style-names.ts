/** Names for new styles of the user's own: what the style is for, and the next free number. */

/** One of a type, by the type's id; other types drop the plural of their name. */
const ONE: Record<string, string> = {
  body: "Body text", headers: "Header & footer", parts: "Part or volume", matter: "Front or back matter",
  // Their own numbers would run into the style's.
  sub1: "Level 1 subheading", sub2: "Level 2 subheading", sub3: "Level 3 subheading",
};
/** A text style's base is named by its tag. */
export const BASE_TYPE: Record<string, string> = { h2: "sub1", h3: "sub2", h4: "sub3" };
export const oneOf = (id: string, name: string): string => ONE[id] ?? name.replace(/s$/, "");

export function nextName(base: string, taken: string[]): string {
  let n = 1;
  while (taken.includes(`${base} ${n}`)) n++;
  return `${base} ${n}`;
}
