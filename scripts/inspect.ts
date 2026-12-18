// Print what the importer detected in a DOCX (debug aid).
import { importDocx } from "../src/import/docx.js";
import fs from "node:fs";
const { book, report } = await importDocx(fs.readFileSync(process.argv[2]));
console.log(JSON.stringify(report, null, 1));
console.log(book.meta);
for (const s of book.sections) console.log(s.kind.padEnd(16), s.matter.padEnd(5), JSON.stringify(s.label ?? ""), JSON.stringify(s.title ?? ""), s.blocks.map((b) => b.type[0]).join(""));
if (process.argv[3]) console.log(JSON.stringify(book.sections[Number(process.argv[3])], null, 1).slice(0, 3000));
