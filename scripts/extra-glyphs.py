"""Makes assets/fonts/eb-garamond-more-*.woff2: the characters of EB Garamond (SIL Open Font License,
no reserved font name) that the font package's subsets leave out, such as the double dagger, thirds
and arrows, with an asterism built from its asterisk.
Usage: python3 scripts/extra-glyphs.py <folder with EBGaramond[wght].ttf and EBGaramond-Italic[wght].ttf>
then run scripts/font-coverage.py."""
import glob, sys
from fontTools import subset
from fontTools.pens.ttGlyphPen import TTGlyphPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

have = set()
for f in glob.glob("node_modules/@fontsource/eb-garamond/files/*-400-normal.woff2"):
    have |= set(TTFont(f).getBestCmap())

for src, weight, style in [("EBGaramond", 400, "normal"), ("EBGaramond-Italic", 400, "italic"), ("EBGaramond", 600, "normal")]:
    path = next(p for p in glob.glob(f"{sys.argv[1]}/*.ttf") if p.split("/")[-1].startswith(src + ("%5B" if "%5B" in p else "[")))
    font = instantiateVariableFont(TTFont(path), {"wght": weight})
    if 0x2042 not in font.getBestCmap():
        star = font.getBestCmap()[0x2A]
        adv, lsb = font["hmtx"][star]
        pen = TTGlyphPen(font.getGlyphSet())
        for dx, dy in [(adv // 2, 0), (0, -330), (adv, -330)]:
            pen.addComponent(star, (1, 0, 0, 1, dx, dy))
        font["glyf"]["asterism"] = pen.glyph()
        font.setGlyphOrder(font.getGlyphOrder() if "asterism" in font.getGlyphOrder() else font.getGlyphOrder() + ["asterism"])
        font["hmtx"]["asterism"] = (adv * 2, lsb)
        for t in font["cmap"].tables:
            if t.isUnicode():
                t.cmap[0x2042] = "asterism"
    want = [c for c in font.getBestCmap() if c not in have and 0x2000 <= c < 0xE000]
    opts = subset.Options(flavor="woff2", layout_features=["kern", "mark", "ccmp"], name_IDs=[0, 1, 2, 3, 4, 5, 6, 13, 14])
    s = subset.Subsetter(opts)
    s.populate(unicodes=want)
    s.subset(font)
    out = f"assets/fonts/eb-garamond-more-{weight}-{style}.woff2"
    font.flavor = "woff2"
    font.save(out)
    print(out, len(want))
