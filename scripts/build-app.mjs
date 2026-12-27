// Bundles the desktop app into dist/app (main process, preload, window UI).
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";

const out = "dist/app";
fs.rmSync(out, { recursive: true, force: true });
const common = { bundle: true, platform: "node", target: "node20", sourcemap: true, packages: "external", logLevel: "warning" };
await build({ ...common, entryPoints: ["app/main.ts"], format: "esm", outfile: `${out}/main.mjs` });
await build({ ...common, entryPoints: ["app/preload.ts"], format: "cjs", outfile: `${out}/preload.cjs` });
// The window draws samples with the book's own styles; the font files these name are for the main process only.
const noFiles = { name: "no-files", setup(b) {
  b.onResolve({ filter: /^node:path$|\/util\/pkg\.js$/ }, (a) => ({ path: a.path.includes("pkg") ? "pkg" : "path", namespace: "no-files" }));
  b.onLoad({ filter: /.*/, namespace: "no-files" }, (a) => ({ contents: a.path === "pkg" ? `export const packageDir = (n) => n;` : `export default { join: (...x) => x.join("/"), basename: (x) => x.split("/").pop() };` }));
} };
await build({ plugins: [noFiles], entryPoints: ["app/renderer/app.ts"], bundle: true, platform: "browser", format: "iife", target: "chrome120", sourcemap: true, outfile: `${out}/renderer/app.js`, logLevel: "warning" });
// Spelling, and (in a file of its own, so it can be left out) grammar: with their word lists and licences.
await build({ ...common, packages: undefined, entryPoints: ["app/language.ts"], format: "esm", outfile: `${out}/language.mjs` });
fs.mkdirSync(`${out}/language`, { recursive: true });
for (const [id, pkg] of [["en-gb", "dictionary-en-gb"], ["en-us", "dictionary-en"]]) {
  for (const ext of ["aff", "dic"]) fs.copyFileSync(`node_modules/${pkg}/index.${ext}`, `${out}/language/${id}.${ext}`);
  fs.copyFileSync(`node_modules/${pkg}/license`, `${out}/language/${id}-licence.txt`);
}
fs.copyFileSync("node_modules/nspell/license", `${out}/language/nspell-licence.txt`);
if (fs.existsSync("app/grammar.ts")) {
  await build({ ...common, packages: undefined, entryPoints: ["app/grammar.ts"], format: "esm", outfile: `${out}/grammar.mjs` });
  fs.copyFileSync("node_modules/harper.js/dist/harper_wasm_slim_bg.wasm", `${out}/harper_wasm_slim_bg.wasm`);
  fs.copyFileSync("node_modules/harper.js/LICENSE", `${out}/language/harper-licence.txt`);
}
for (const f of ["index.html", "styles.css"]) fs.copyFileSync(`app/renderer/${f}`, `${out}/renderer/${f}`);
fs.copyFileSync("assets/icons/lucide-licence.txt", `${out}/renderer/lucide-licence.txt`); // for the drawings in the icon library
fs.copyFileSync("assets/icons/classic-notice.txt", `${out}/renderer/classic-notice.txt`);
fs.mkdirSync(`${out}/renderer/fonts`, { recursive: true });
// Fonts for the window (wordmark, editor, template samples): a few weights of each bundled family.
const uiFonts = {
  caveat: ["400-normal"],
  "dancing-script": ["400-normal"],
  "patrick-hand": ["400-normal"],
  "courier-prime": ["400-normal"],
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
// The app's own font files, beside the main program (see src/themes/book-fonts.ts).
fs.cpSync("assets/fonts", `${out}/fonts`, { recursive: true });
// Characters beyond western European text, for the editor and the character picker.
const face = (family, url, weight, style, range) => `@font-face { font-family: "${family}"; src: url("${url}") format("woff2"); font-weight: ${weight}; font-style: ${style}; unicode-range: ${range}; }`;
const more = [];
const covered = (re) => fs.readFileSync("src/themes/font-coverage.ts", "utf8").match(re)[1].split(",").map((r) => `U+${r}`).join(",");
for (const [pkg, family] of [["eb-garamond", "WAO ext"], ["source-sans-3", "Source Sans 3"], ["ibm-plex-mono", "IBM Plex Mono"], ["noto-emoji", "WAO Emoji"], ["noto-sans-symbols", "WAO Symbols"], ["noto-sans-symbols-2", "WAO Signs"], ["noto-sans-math", "WAO Maths"]]) {
  const dir = `node_modules/@fontsource/${pkg}`;
  for (const [key, range] of Object.entries(JSON.parse(fs.readFileSync(`${dir}/unicode.json`, "utf8")))) {
    const subset = key.replace(/[[\]]/g, "");
    if (subset === "latin" && (family === "WAO ext" || !family.startsWith("WAO"))) continue;
    // Emoji proper only: older signs such as the sun or a heart come from the symbol fonts.
    const r = pkg === "noto-emoji" ? range.split(",").filter((x) => parseInt(x.slice(2).split("-")[0], 16) >= 0x1f000).join(",") : pkg === "noto-sans-math" ? covered(/"noto-sans-math": \{\s*"latin": "([^"]+)"/) : range;
    if (!r) continue;
    for (const style of ["normal", "italic"]) {
      const f = `${dir}/files/${pkg}-${subset}-400-${style}.woff2`;
      if (fs.existsSync(f)) more.push(face(family, `../../../${f}`, 400, style, r));
    }
  }
}
for (const style of ["normal", "italic"]) more.push(face("WAO ext", `../fonts/eb-garamond-more-400-${style}.woff2`, 400, style, covered(/"more": "([^"]+)"/)));
fs.writeFileSync(`${out}/renderer/fonts.css`, more.join("\n"));
console.log("built", out);
