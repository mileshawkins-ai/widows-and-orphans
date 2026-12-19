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
for (const f of ["eb-garamond-latin-400-normal.woff2", "eb-garamond-latin-400-italic.woff2"])
  fs.copyFileSync(path.join("node_modules/@fontsource/eb-garamond/files", f), `${out}/renderer/fonts/${f}`);
console.log("built", out);
