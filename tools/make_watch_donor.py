#!/usr/bin/env python3
"""Rebuild the watch donor frame from an Apple product bezel.

    python3 tools/make_watch_donor.py "<bezel>.png" [<hero-screen>.png]

`<bezel>.png` is one PNG out of Apple's "Product Bezels" disk image for Apple
Watch Ultra (developer.apple.com/design/resources). It is NOT in this repo and
must not be: the Design Resources licence allows showing the bezel around our
own screens, not redistributing the bezel file. What this writes — and what the
repo carries — is a finished mock-up plus the shape of its glass:

    tools/bezel-donors/framed-watch-hero.png   the bezel with the Korean hero
                                               screen in it, on the 480x768
                                               canvas every watch frame uses
    tools/bezel-donors/watch-glass-mask.png    where the display is (L, 0-255)

`tools/composite_lang.py` paints every other screen and language into that
donor through that mask, so swapping the band or the case again is: get the new
bezel PNG, run this, run composite_lang.py, run encode_shots.py.

GEOMETRY. The Ultra bezel PNG is 620x940 and its display opening is 422x514 —
one bezel pixel per Ultra screenshot pixel. The site draws the display at
325x396 with its top-left at (79, 178) on a 480x768 canvas, and page layout
(width/height attributes, the hero's overlay) is built on that. So the bezel is
scaled by 325/422 and placed so its opening lands on exactly that box; the
canvas keeps its size and the band simply ends a little short of the canvas
edge. The opening is found from the alpha channel (the glass is almost fully
transparent, the case and band opaque), so a bezel with a different outline
still lands in the right place.

2026-12-18: Ultra 4, black titanium + Translucent Black Ocean Band. The mint
band before it drew the eye away from the screen (owner's call).
"""
import pathlib
import sys

from PIL import Image

WEB = pathlib.Path(__file__).resolve().parent.parent
DONORS = WEB / "tools" / "bezel-donors"
CANVAS = (480, 768)
BOX = (79, 178, 404, 574)          # the display on the canvas (l, t, r, b)
GLASS_ALPHA = 16                   # the opening's alpha is ~4; the case is 255


def opening(alpha):
    """Bounding box of the display opening: walk out from the centre while the
    bezel stays transparent."""
    w, h = alpha.size
    px = alpha.load()
    cx, cy = w // 2, h // 2
    assert px[cx, cy] <= GLASS_ALPHA, "centre of the bezel is not glass"
    l = r = cx
    t = b = cy
    while l > 0 and px[l - 1, cy] <= GLASS_ALPHA:
        l -= 1
    while r < w - 1 and px[r + 1, cy] <= GLASS_ALPHA:
        r += 1
    while t > 0 and px[cx, t - 1] <= GLASS_ALPHA:
        t -= 1
    while b < h - 1 and px[cx, b + 1] <= GLASS_ALPHA:
        b += 1
    return l, t, r + 1, b + 1


def main(bezel_path, hero_path=None):
    bezel = Image.open(bezel_path).convert("RGBA")
    l, t, r, b = opening(bezel.getchannel("A"))
    bl, bt, br, bb = BOX
    sx, sy = (br - bl) / (r - l), (bb - bt) / (b - t)
    size = (round(bezel.width * sx), round(bezel.height * sy))
    small = bezel.resize(size, Image.LANCZOS)
    # Where the scaled opening starts, to the nearest pixel.
    ox = round(bl - l * size[0] / bezel.width)
    oy = round(bt - t * size[1] / bezel.height)
    assert ox >= 0 and oy >= 0 and oy + size[1] <= CANVAS[1], (ox, oy, size)

    placed = Image.new("RGBA", CANVAS, (0, 0, 0, 0))
    placed.paste(small, (ox, oy))
    alpha = placed.getchannel("A")

    # Glass = where the bezel is transparent INSIDE the display box. Outside the
    # box transparency is just the page showing around the watch.
    mask = Image.new("L", CANVAS, 0)
    glass = alpha.point(lambda a: 0 if a >= 255 - GLASS_ALPHA else
                        min(255, round((255 - a) * 255 / (255 - 4))))
    pad = 3                         # the anti-aliased rim sits just outside BOX
    region = (bl - pad, bt - pad, br + pad, bb + pad)
    mask.paste(glass.crop(region), region)

    # The hero screen goes UNDER the bezel, so the bezel's own rim does the
    # anti-aliasing. Default: the screen already in the current donor.
    if hero_path:
        hero = Image.open(hero_path).convert("RGBA")
    else:
        hero = Image.open(DONORS / "framed-watch-hero.png").convert("RGBA").crop(BOX)
    hero = hero.resize((br - bl, bb - bt), Image.LANCZOS)
    under = Image.new("RGBA", CANVAS, (0, 0, 0, 0))
    black = Image.new("RGBA", CANVAS, (0, 0, 0, 255))
    under.paste(black, (0, 0), mask)            # glass is black where no screen
    screen = Image.new("RGBA", CANVAS, (0, 0, 0, 0))
    screen.paste(hero, (bl, bt))
    under = Image.composite(screen, under, mask)
    under.alpha_composite(placed)

    DONORS.mkdir(parents=True, exist_ok=True)
    under.save(DONORS / "framed-watch-hero.png", optimize=True)
    mask.save(DONORS / "watch-glass-mask.png", optimize=True)
    print(f"opening {l, t, r, b} in {bezel.size} -> scaled {size} at {ox, oy}")
    print(f"mask bbox {mask.getbbox()} (display box {BOX})")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(*sys.argv[1:3])
