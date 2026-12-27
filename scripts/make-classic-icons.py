"""
Writes src/model/icon-classic.ts: the "Classic" tab of the chapter icon library.

Where the drawings come from (full notice: assets/icons/classic-notice.txt):
  - Woodcuts from two old books, long out of copyright, in scans by the Smithsonian Libraries that the
    Biodiversity Heritage Library offers as "not in copyright": Conrad Gessner, Icones animalium
    (Zurich, 1560), and Ortus sanitatis (Strasbourg, about 1497). Cleaned and traced here.
  - Printers' ornaments drawn in fonts under the SIL Open Font License, and in Symbola ("free for any use").
  - Blocks cut for this app: scripts/classic-blocks.py.

  pip install opencv-python-headless numpy fonttools; potrace and rsvg-convert must be installed
  python3 scripts/make-classic-icons.py <work folder> <folder with the fonts named in ORNAMENTS>
"""
import importlib.util, json, math, os, subprocess, sys, urllib.request
import cv2
import numpy as np
from fontTools.pens.boundsPen import BoundsPen
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

WORK, FONTS = sys.argv[1], sys.argv[2]
SCANS = "https://bhl-open-data.s3.us-east-2.amazonaws.com/web/{0}/{0}_{1}_full.webp"
BOOKS = {"i": "iconesanimaliumq00gess", "o": "ortussanitati00prss"}

# id, page of the scan and which drawing on it (0 = the largest), a turn if it lies on its side, name, words to search by
WOODCUTS = {
    "Beasts": """
cat|i38-0||Cat|pet kitten home
hare|i115-0||Hare|rabbit easter
hedgehog|i117-0|cw|Hedgehog|spines garden
fox|i89-1||Fox|wild cunning
hound|i36-0||Greyhound|dog hound pet hunt
lion|i76-0||Lion|wild king africa
tiger|i77-0||Tiger|wild stripes
elephant|i71-0|cw|Elephant|africa india memory
rhinoceros|i70-0|ccw|Rhinoceros|africa
horse|i29-0|ccw|Horse|riding stable
camel|i33-0|ccw|Camel|desert travel
roebuck|i59-0||Roebuck|deer stag forest
ram|i49-0||Ram|sheep horns aries
goat|i27-0|cw|Goat|farm horns capricorn
monkey|i102-0||Monkey|ape
badger|i96-0||Badger|forest night
mole|i126-0||Mole|garden underground
bat|i163-1||Bat|night vampire gothic
tortoise|i128-1||Tortoise|slow shell
frog|i130-0||Frog|toad pond witch
snail|i671-2||Snail|slow garden
snake|i684-0||Snake|serpent viper""",
    "Birds": """
owl|i163-0||Owl|night wisdom
raven|i167-0||Raven|crow rook gothic
eagle|i149-0||Eagle|heraldry
dove|i167-1||Dove|pigeon peace
cockerel|i200-0||Cockerel|cock rooster morning farm
peacock|i201-0||Peacock|vanity feathers
stork|i267-0||Stork|heron crane
wren|i195-1||Wren|small song
titmouse|i192-1||Titmouse|tit small song garden
swallow|i197-1||Swallow|summer flight""",
    "The sea": """
ship|o596-0||Ship|sail boat voyage travel
dolphin|i485-0||Dolphin|porpoise whale
fish|i626-0||Fish|carp river pisces
seal|i688-0||Seal|cold
octopus|i512-0||Octopus|squid kraken
turtle|i506-0||Turtle|shell
crab|i524-0||Crab|shell cancer beach
lobster|i533-0||Lobster|shell
scallop|i554-0||Scallop|shell beach pilgrim
whelk|i569-1||Whelk|shell beach
starfish|i582-1||Starfish|star beach
seahorse|i589-0||Seahorse|horse""",
    "Myth and fable": """
unicorn|i72-0||Unicorn|horse fantasy horn
sea-serpent|i412-0||Sea serpent|dragon snake monster
sea-monster|i474-0||Sea monster|whale dragon leviathan
hippocamp|i504-0||Hippocamp|sea horse
triton|i497-0||Triton|merman sea god
mermaid|o596-1||Mermaid|sea siren melusine""",
    "Flowers and trees": """
rose|o312-0||Rose|flower love garden
iris|o309-0||Iris|flower lily
poppy|o396-0||Poppy|flower sleep
dandelion|o317-0||Dandelion|flower meadow
columbine|o407-0||Columbine|flower bell garden
sweet-william|o347-0||Sweet William|flower garden
seed-pods|o312-1||Flower with seed pods|plant garden
leaf|o416-3||Leaf|plant tree nature
bird-tree|o554-0||Bird in a tree|nest landscape""",
}

# id, name, words to search by, then glyphs side by side: font file, glyph name, optional mirror
ORNAMENTS = [
    ("aldine-leaf", "Aldine leaf", "ivy hedera fleuron heart", [("EBGaramond12-Regular.otf", "uni2766")]),
    ("ivy-leaf", "Ivy leaf", "hedera fleuron heart", [("Junicode-Regular.otf", "uni2766")]),
    ("ivy-vine", "Ivy vine", "hedera fleuron leaf", [("FourierOrns-Regular.otf", "aldineleft")]),
    ("lying-leaf", "Lying leaf", "hedera fleuron ivy", [("EBGaramond12-Regular.otf", "uni2619")]),
    ("leaf-pair", "Pair of leaves", "hedera fleuron ivy tailpiece", [("EBGaramond12-Regular.otf", "uni2619"), ("EBGaramond12-Regular.otf", "uni2619", "mirror")]),
    ("flower-sprig", "Flower sprig", "fleuron rose", [("FourierOrns-Regular.otf", "floweroneleft")]),
    ("flower-pair", "Pair of flowers", "fleuron rose tailpiece", [("FourierOrns-Regular.otf", "floweroneright"), ("FourierOrns-Regular.otf", "floweroneleft")]),
    ("acorn", "Acorn", "oak autumn fleuron", [("FourierOrns-Regular.otf", "gland")]),
    ("acorn-pair", "Pair of acorns", "oak autumn tailpiece", [("EBGaramond08-Regular.otf", "uni2619", "mirror"), ("EBGaramond08-Regular.otf", "uni2619")]),
    ("feather-leaf", "Slender leaf", "laurel fleuron", [("FourierOrns-Regular.otf", "leafNE")]),
    ("arabesque", "Arabesque", "renaissance fleuron ornament", [("LinLibertine_R.otf", "uni2619")]),
    ("scroll-pair", "Pair of scrolls", "flourish tailpiece vignette", [("Symbola_hint.ttf", "glyph08866"), ("Symbola_hint.ttf", "glyph08866", "mirror")]),
    ("foliage-pair", "Foliage", "flourish tailpiece vignette leaves", [("Symbola_hint.ttf", "glyph08874"), ("Symbola_hint.ttf", "glyph08874", "mirror")]),
    ("scroll", "Scroll", "wave flourish", [("FourierOrns-Regular.otf", "decofive")]),
    ("fleur-de-lis", "Fleur-de-lis", "lily france heraldry", [("Symbola_hint.ttf", "fleur_de_lis")]),
    ("rosette", "Rosette", "flower round", [("Junicode-Regular.otf", "uni2740")]),
    ("double-rosette", "Double rosette", "flower round", [("Symbola_hint.ttf", "outlined8petalledflorette")]),
    ("four-petals", "Four petals", "tile square", [("FourierOrns-Regular.otf", "decoone")]),
    ("tile", "Tile", "square ornament pattern", [("Symbola_hint.ttf", "glyph08881")]),
    ("cross-pattee", "Cross pattée", "church knight templar", [("Junicode-Regular.otf", "uni2720")]),
    ("compass-star", "Compass star", "star points", [("Symbola_hint.ttf", "pinwheelstar")]),
    ("printers-star", "Printer's star", "sparkle", [("Symbola_hint.ttf", "heavysparkle")]),
    ("pointing-hand", "Pointing hand", "manicule fist index", [("EBGaramond12-Regular.otf", "uni261C")]),
    ("cuffed-hand", "Cuffed hand", "manicule fist index", [("FourierOrns-Regular.otf", "lefthand")]),
    ("crossed-swords", "Crossed swords", "battle duel fight", [("FourierOrns-Regular.otf", "xswordsup")]),
]


def drawings(book, page):
    """The drawings on a page, largest first, without the text around them."""
    file = os.path.join(WORK, f"{book}{page:04d}.webp")
    if not os.path.exists(file):
        urllib.request.urlretrieve(SCANS.format(BOOKS[book], f"{page:04d}"), file)
    g = cv2.imread(file, 0)
    h, w = g.shape
    paper = cv2.dilate(cv2.medianBlur(cv2.resize(g, (w // 8, h // 8), interpolation=cv2.INTER_AREA), 31), np.ones((9, 9)))
    paper = cv2.resize(cv2.GaussianBlur(paper, (0, 0), 8), (w, h))
    even = np.clip(g.astype(np.float32) / np.maximum(paper, 1) * 255, 0, 255).astype(np.uint8)
    ink = (cv2.GaussianBlur(even, (0, 0), 1.2) < 150).astype(np.uint8)
    n, label, box, _ = cv2.connectedComponentsWithStats(cv2.dilate(ink, np.ones((7, 7))))
    found = [i for i in range(1, n) if w * 0.12 < box[i][2] < w * 0.95 and box[i][3] > h * 0.045]
    found.sort(key=lambda i: -box[i][4])
    out = []
    for i in found:
        x, y, bw, bh, _ = box[i]
        out.append(np.where(label[y:y + bh, x:x + bw] == i, even[y:y + bh, x:x + bw], 255).astype(np.uint8))
    return out


def trace(black, speck=10):
    """One path for the black of a picture, y upwards, in whole units."""
    ys, xs = np.where(black)
    black = black[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
    pgm, svg = os.path.join(WORK, "t.pgm"), os.path.join(WORK, "t.svg")
    cv2.imwrite(pgm, (1 - black) * 255)
    subprocess.run(["potrace", "-s", "-t", str(speck), "-O", "1.2", "-a", "1.1", "-u", "1", "-o", svg, pgm], check=True)
    text = open(svg).read()
    d = " ".join(" ".join(p.split('"')[0].split()) for p in text.split(' d="')[1:] or text.split('d="')[1:])
    return black.shape[1], black.shape[0], d


def woodcut(gray, turn):
    if turn:
        gray = cv2.rotate(gray, cv2.ROTATE_90_CLOCKWISE if turn == "cw" else cv2.ROTATE_90_COUNTERCLOCKWISE)
    h, w = gray.shape
    f = 850 / max(h, w)
    s = cv2.GaussianBlur(gray, (0, 0), max(0.6, 0.85 / f))
    s = cv2.GaussianBlur(cv2.resize(s, (int(w * f), int(h * f)), interpolation=cv2.INTER_CUBIC), (0, 0), 0.9)
    black = (s < 165).astype(np.uint8)
    # Dust, and pinholes that would fill up in print.
    for colour, least in ((1, 26), (0, 14)):
        n, label, box, _ = cv2.connectedComponentsWithStats((black == colour).astype(np.uint8))
        small = np.isin(label, [i for i in range(1, n) if box[i][4] < least])
        black[small] = 1 - colour
    return trace(black)


def block(svg):
    file, png = os.path.join(WORK, "b.svg"), os.path.join(WORK, "b.png")
    open(file, "w").write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="-10 -30 220 240" width="1100" height="1200"><rect x="-10" y="-30" width="220" height="240" fill="#fff"/>{svg}</svg>')
    subprocess.run(["rsvg-convert", file, "-o", png], check=True)
    return trace((cv2.imread(png, 0) < 128).astype(np.uint8), 4)


def ornament(glyphs):
    """Glyphs side by side, a little apart, in one path."""
    out, x, low, high = [], 0, 1e9, -1e9
    size = None
    for file, name, *mirror in glyphs:
        font = TTFont(os.path.join(FONTS, file))
        shapes, em = font.getGlyphSet(), font["head"].unitsPerEm
        k = 1000 / em
        b = BoundsPen(shapes)
        shapes[name].draw(b)
        x0, y0, x1, y1 = b.bounds
        size = size or (y1 - y0) * k
        if out:
            x += size * 0.12
        pen = SVGPathPen(shapes, lambda v: f"{v:.0f}")
        shapes[name].draw(TransformPen(pen, (-k, 0, 0, k, x + x1 * k, 0) if mirror else (k, 0, 0, k, x - x0 * k, 0)))
        out.append((pen.getCommands()))
        x += (x1 - x0) * k
        low, high = min(low, y0 * k), max(high, y1 * k)
    return round(x), low, high, "".join(out)


spec = importlib.util.spec_from_file_location("blocks", os.path.join(os.path.dirname(os.path.abspath(__file__)), "classic-blocks.py"))
blocks = importlib.util.module_from_spec(spec)
spec.loader.exec_module(blocks)

os.makedirs(WORK, exist_ok=True)
groups = [("Books and symbols", [[f"classic-{i}", name, tags, *block(svg), 0] for i, (name, tags, svg) in blocks.BLOCKS.items()])]
for group, lines in WOODCUTS.items():
    icons = []
    for line in lines.strip().split("\n"):
        i, where, turn, name, tags = line.split("|")
        page, nth = where[1:].split("-")
        icons.append([f"classic-{i}", name, tags, *woodcut(drawings(where[0], int(page))[int(nth)], turn), 0])
    groups.append((group, icons))
icons = []
for i, name, tags, glyphs in ORNAMENTS:
    w, low, high, d = ornament(glyphs)
    icons.append([f"classic-{i}", name, tags, w, round(high - low), d, round(-low)])
groups.append(("Printers\u2019 ornaments", icons))
# How large each is on the page, in em: woodcuts need room for their lines, ornaments don't.
KIND = {"Books and symbols": (3.6, 5, 4.4), "Printers\u2019 ornaments": (2.5, 6, 3)}
for group, icons in groups:
    size, widest, tallest = KIND.get(group, (5, 7.4, 6))
    for x in icons:
        k = min(size / math.sqrt(x[3] * x[4]), widest / x[3], tallest / x[4])
        x.append(round(x[4] * k, 2))

with open("src/model/icon-classic.ts", "w") as f:
    f.write("""/**
 * The "Classic" drawings of the chapter icon library: old woodcuts, printers' ornaments, and blocks cut for
 * this app. Sources and licences: assets/icons/classic-notice.txt. The ornaments are under the SIL Open Font
 * License 1.1. Written by scripts/make-classic-icons.py; don't edit by hand.
 */
/** Groups of [id, name, words to search by, width, height, outline (y upwards), distance of its foot from zero, height on the page in em]. */
export const CLASSIC: [string, [string, string, string, number, number, string, number, number][]][] = """)
    json.dump(groups, f, ensure_ascii=False, indent=1)
    f.write(";\n")
print([(g, len(i)) for g, i in groups], os.path.getsize("src/model/icon-classic.ts"))
