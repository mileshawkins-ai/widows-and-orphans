/**
 * Writes src/model/icon-library.ts: the drawings of the chapter icon library that come from Lucide
 * (ISC licence, free for commercial use; the notice is in assets/icons and goes into the app).
 *
 *   npm pack lucide-static, unpack it somewhere, then
 *   node scripts/make-icon-library.mjs <folder of the unpacked package>
 */
import fs from "node:fs";
import path from "node:path";

const from = path.resolve(process.argv[2]);
const GROUPS = {
  "Sky and weather": "sparkles moon-star sunrise sunset cloud cloud-rain cloud-snow cloud-lightning cloud-sun cloud-moon snowflake wind tornado rainbow umbrella thermometer droplet droplets zap eclipse telescope flame",
  "Land and plants": "mountain mountain-snow trees tree-pine tree-deciduous tree-palm sprout clover flower flower-2 rose wheat shrub leafy-green vegan volcano shell earth globe",
  "Animals": "bird cat dog fish rabbit squirrel turtle snail rat bug worm paw-print feather egg bone origami birdhouse shrimp",
  "Sea and travel": "sailboat ship ship-wheel life-buoy compass map map-pin map-pinned signpost route footprints tent backpack luggage plane rocket train-front train-track bike car bus tram-front caravan milestone binoculars flag kayak",
  "Houses and places": "house castle church landmark lighthouse factory warehouse school hospital hotel store building building-2 door-open door-closed fence brick-wall key-round lamp lamp-desk lamp-floor bed armchair sofa bath cooking-pot",
  "Objects": "book book-open library scroll scroll-text pen pencil pen-tool mail mail-open newspaper hourglass clock alarm-clock calendar bell glasses camera lightbulb flashlight lamp-ceiling briefcase wallet coins piggy-bank gem crown gift scissors hammer wrench axe pickaxe shovel sword swords shield bomb magnet puzzle dices drama ticket phone radio tv wand wand-sparkles trophy medal",
  "People and body": "heart-crack heart-handshake heart-pulse user users baby hand handshake eye ear brain skull ghost smile frown hat-glasses venetian-mask fingerprint",
  "Food and drink": "coffee cup-soda wine beer martini utensils chef-hat apple cherry grape banana citrus carrot croissant sandwich pizza cookie cake cake-slice ice-cream-cone candy milk soup salad",
  "Music and arts": "music music-2 music-3 music-4 guitar piano drum mic headphones disc-3 palette brush paintbrush clapperboard film theater",
  "Knowledge and work": "graduation-cap microscope flask-conical flask-round test-tube atom dna calculator ruler scale gavel stethoscope syringe pill computer laptop satellite chart-line chart-pie target infinity sigma pi",
  "Signs": "asterisk triangle diamond hexagon spade club cross x ampersand hash ellipsis tally-5",
};
const NAMES = { "flower-2": "Daisy", "music-2": "Quaver", "music-3": "Crotchet", "music-4": "Semiquavers", "building-2": "Office building", "disc-3": "Record", "tally-5": "Tally marks", "hat-glasses": "Hat and glasses", "trees": "Trees", "tree-deciduous": "Broadleaf tree", "tree-pine": "Pine tree", "tree-palm": "Palm tree", x: "Cross mark", spade: "Spade", club: "Club", atom: "Atom", dna: "DNA", tv: "Television", user: "Person", users: "People" };
const tags = JSON.parse(fs.readFileSync(path.join(from, "tags.json"), "utf8"));
const { version } = JSON.parse(fs.readFileSync(path.join(from, "package.json"), "utf8"));

const groups = Object.entries(GROUPS).map(([name, ids]) => [name, ids.split(" ").map((id) => {
  const svg = fs.readFileSync(path.join(from, "icons", `${id}.svg`), "utf8");
  const inner = svg.slice(svg.indexOf(">", svg.indexOf("<svg")) + 1, svg.lastIndexOf("</svg>")).replace(/\s*\n\s*/g, "").replace(/ \/>/g, "/>");
  if (/<(?!path|circle|rect|line|polyline|polygon|ellipse)\w/.test(inner)) throw new Error(`${id}: unexpected element`);
  const label = NAMES[id] ?? id.replace(/-/g, " ").replace(/^./, (c) => c.toUpperCase());
  return [id, label, (tags[id] ?? []).join(" "), inner];
})]);
fs.writeFileSync("src/model/icon-library.ts", `/**
 * Drawings from Lucide ${version}, ISC licence, Copyright (c) 2026 Lucide Icons and Contributors; some from
 * Feather, MIT licence, Copyright (c) 2013-present Cole Bemis. Full notice: assets/icons/lucide-licence.txt.
 * Written by scripts/make-icon-library.mjs; don't edit by hand.
 */
/** Groups of [id, name, words to search by, drawing]. */
export const LIBRARY: [string, [string, string, string, string][]][] = ${JSON.stringify(groups, null, 1)};
`);
console.log(groups.map(([n, l]) => `${n}: ${l.length}`).join("\n"));
