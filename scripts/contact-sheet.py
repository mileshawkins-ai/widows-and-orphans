"""Render a PDF to a contact sheet PNG of all pages (visual check aid). Usage: contact-sheet.py in.pdf out.png [dpi] [first] [last]"""
import glob, os, subprocess, sys, tempfile
from PIL import Image
pdf, out = sys.argv[1], sys.argv[2]
dpi = sys.argv[3] if len(sys.argv) > 3 else "45"
rng = ["-f", sys.argv[4], "-l", sys.argv[5]] if len(sys.argv) > 5 else []
with tempfile.TemporaryDirectory() as d:
    subprocess.run(["pdftoppm", "-r", dpi, *rng, "-png", pdf, os.path.join(d, "p")], check=True)
    ims = [Image.open(f) for f in sorted(glob.glob(os.path.join(d, "p-*.png")))]
    w, h = ims[0].size; cols = min(8, len(ims)); rows = (len(ims) + cols - 1) // cols
    sheet = Image.new("RGB", (cols * (w + 6), rows * (h + 6)), "#777")
    for i, im in enumerate(ims): sheet.paste(im, ((i % cols) * (w + 6), (i // cols) * (h + 6)))
    sheet.save(out)
print(out, len(ims), "pages")
