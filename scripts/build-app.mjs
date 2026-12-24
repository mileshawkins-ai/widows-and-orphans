// Bundles the desktop app into dist/app (main process, preload, window UI).
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";

const out = "dist/app";
fs.rmSync(out, { recursive: true, force: true });
const common = { bundle: true, platform: "node", target: "node20", sourcemap: true, packages: "external", logLevel: "warning" };
await build({ ...common, entryPoints: ["app/main.ts"], format: "esm", outfile: `${out}/main.mjs` });
await build({ ...common, entryPoints: ["app/preload.ts"], format: "cjs", outfile: `${out}/preload.cjs` });
await build({ entryPoints: ["app/renderer/app.ts"], bundle: true, platform: "browser", format: "iife", target: "chrome120", sourcemap: true, outfile: `${out}/renderer/app.js`, logLevel: "warning" });
for (const f of ["index.html", "styles.css"]) fs.copyFileSync(`app/renderer/${f}`, `${out}/renderer/${f}`);
fs.mkdirSync(`${out}/renderer/fonts`, { recursive: true });
// Fonts for the window (wordmark, editor, template samples): a few weights of each bundled family.
const uiFonts = {
  caveat: ["400-normal"],
  "eb-garamond": ["400-normal", "400-italic", "600-normal"],
  "crimson-pro": ["300-normal", "400-normal", "400-italic", "600-normal"],
  "cormorant-garamond": ["300-normal", "500-normal", "400-italic", "600-normal"],
  lora: ["400-normal", "400-italic", "600-normal"],
  "libre-baskerville": ["400-normal", "400-italic", "600-normal"],
  "source-sans-3": ["300-normal", "400-normal", "400-italic", "600-normal"],
  "ibm-plex-mono": ["400-normal", "400-italic"],
};
for (const [pkg, files] of Object.entries(uiFonts))
  for (const f of files) fs.copyFileSync(path.join(`node_modules/@fontsource/${pkg}/files`, `${pkg}-latin-${f}.woff2`), `${out}/renderer/fonts/${pkg}-latin-${f}.woff2`);
console.log("built", out);
