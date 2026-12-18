import { harbour } from "./harbour.js";
import { meridian } from "./meridian.js";
import type { Theme } from "./theme.js";

export const themes: Record<string, Theme> = { harbour, meridian };

export function getTheme(id: string): Theme {
  const t = themes[id];
  if (!t) throw new Error(`Unknown style "${id}". Available: ${Object.keys(themes).join(", ")}`);
  return t;
}

export type { Theme };
