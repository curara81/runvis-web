#!/usr/bin/env python3
"""Frame an iPhone Duo inner-screen capture in Apple's Duo bezel.

    python3 tools/frame_duo.py <capture.png> <out-name>      # e.g. framed-duo-detail.en
    python3 tools/frame_duo.py --donor "<bezel>.png" <korean capture.png>

WHERE THE CAPTURE COMES FROM. The real inner screen of the Duo simulator, opened flat
in its default landscape posture (951x669pt, 2853x2007px), dark appearance:

    xcrun simctl status_bar <Duo UDID> override --time 9:41 --batteryState charged \
        --batteryLevel 100 --wifiBars 3 --cellularMode notSupported
    xcrun simctl launch <Duo UDID> com.curara.SportsDashboard -RunvisDemo runDetail \
        -RunvisDemoBare YES -RunvisDemoScrubKm 3.1 -AppleLanguages "(en)" -AppleLocale en_KR
    xcrun simctl io <Duo UDID> screenshot --display=3 capture.png   # 3 = inner screen

Run that through /bin/bash, not zsh: zsh keeps "en en_KR" from a `for pair in …; set --
$pair` loop as ONE word, the language flags are then ignored and all six captures come
out Korean (2026-12-18). A freshly made simulator is in light appearance — switch it to
dark first, or the capture is a white page. Unfolding is a Device Hub button, or the
simulator tool's set_posture.

THE FRAME (since 2026-12-18) is Apple's "iPhone Duo - Night Sky - Inner Open Landscape"
product bezel, from the Product Bezels download on developer.apple.com/design/resources
(Bezel-iPhone-Duo.dmg, 432 MB; opening it means accepting the Apple Design Resources
licence — a person decides that). Its display opening is exactly one capture, 2853x2007.
Before Apple published it this script drew its own dark rounded rectangle, which read
as a generic tablet next to the phone and watch mock-ups.

The bezel PNG is NOT in this repo and must not be: the licence allows showing the bezel
around our own screen, not redistributing the file. So `--donor` bakes it once into

    tools/bezel-donors/framed-duo-detail.png   the bezel with the Korean screen in it
    tools/bezel-donors/duo-glass-mask.png      how much screen shows through each pixel
                                               (255 = bare glass, 0 = case and rim)
    tools/bezel-donors/duo-donor-screen.png    the screen that is in the donor
    tools/bezel-donors/duo-frame.json          where that screen sits (l, t, r, b)

and every other language is made from those three without the bezel file: where the
donor pixel is  old*(m) + bezel*(1-m), the new frame is  donor + (new - old)*m. That is
exact — the rim's anti-aliasing and the case stay Apple's pixels, untouched — where
repainting through the mask would leave a ghost of the Korean screen along the rim.
The bezel is used as is: scaled, never recoloured, tilted or redrawn.

Output: assets/<out-name>.png, TRUECOLOUR with alpha (~480 KB); then
`python3 tools/encode_shots.py` writes the AVIF/WebP pair, which is what browsers load.
Not PNG8 like the phone and watch frames: at this size one screen holds the summary
glow, the map, the chart fill and five accent colours, and 256 colours cannot carry
them. Without dithering the palette dropped the small saturated ones outright — the
red hearts, the orange flame and the heart-rate figure all came out beige (2026-12-18,
composite_lang.png8_smooth); with dithering (the old frame) the gradients were speckled
and the AVIF, which is encoded from this PNG, inherited the speckle. Keeping the PNG
truecolour also keeps the outline's anti-aliased alpha, which the old 1-bit
transparency turned into a staircase.
"""
import json
import pathlib
import sys

from PIL import Image, ImageChops

WEB = pathlib.Path(__file__).resolve().parent.parent
DONORS = WEB / "tools" / "bezel-donors"
DONOR, MASK, DONOR_SCREEN = "framed-duo-detail.png", "duo-glass-mask.png", "duo-donor-screen.png"
GEOMETRY = "duo-frame.json"
WIDTH = 1180                 # output width, px (the page shows it at 560 CSS px)
CAPTURE = (2853, 2007)       # the Duo's inner screen, landscape
GLASS_ALPHA = 24             # the opening is alpha 0; the case is 255


def load_capture(path):
    shot = Image.open(path).convert("RGB")
    if shot.width < shot.height:
        raise SystemExit(f"{path} is portrait ({shot.width}x{shot.height}) — "
                         "rotate the Duo to landscape and capture again")
    if abs(shot.width / shot.height - CAPTURE[0] / CAPTURE[1]) > 0.002:
        raise SystemExit(f"{path} is {shot.width}x{shot.height}, not the inner screen "
                         f"({CAPTURE[0]}x{CAPTURE[1]}) — use `screenshot --display=3`")
    if shot.resize((64, 45)).convert("L").getextrema()[0] > 128:
        raise SystemExit(f"{path} has no dark pixels — the simulator is in light appearance")
    return shot


def opening(alpha):
    """The display opening: walk out from the centre while the bezel is transparent."""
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


def make_donor(bezel_path, capture_path):
    bezel = Image.open(bezel_path).convert("RGBA")
    l, t, r, b = opening(bezel.getchannel("A"))
    if (r - l, b - t) != CAPTURE:
        raise SystemExit(f"this bezel's opening is {r - l}x{b - t}, not {CAPTURE[0]}x{CAPTURE[1]} — "
                         "use 'Inner Open Landscape'")
    size = (WIDTH, round(bezel.height * WIDTH / bezel.width))
    sx, sy = size[0] / bezel.width, size[1] / bezel.height
    # The screen is laid one pixel wider than the opening on every side, so the
    # anti-aliased rim always has screen (not black) under it.
    box = (int(l * sx) - 1, int(t * sy) - 1, int(r * sx + 0.999) + 1, int(b * sy + 0.999) + 1)
    frame = bezel.resize(size, Image.LANCZOS)
    alpha = frame.getchannel("A")

    # Screen shows only INSIDE the display box: beyond it, transparency is the page.
    mask = Image.new("L", size, 0)
    mask.paste(alpha.crop(box).point(lambda a: 255 - a), box)

    screen = load_capture(capture_path).resize((box[2] - box[0], box[3] - box[1]), Image.LANCZOS)
    under = Image.new("RGBA", size, (0, 0, 0, 0))
    under.paste(screen, box[:2], mask.crop(box).point(lambda v: 255 if v else 0))
    under.alpha_composite(frame)            # the bezel on top, exactly as Apple drew it

    DONORS.mkdir(parents=True, exist_ok=True)
    under.save(DONORS / DONOR, optimize=True)
    mask.save(DONORS / MASK, optimize=True)
    screen.save(DONORS / DONOR_SCREEN, optimize=True)
    (DONORS / GEOMETRY).write_text(json.dumps({"size": list(size), "box": list(box)}) + "\n")
    print(f"opening {l, t, r, b} in {bezel.size} -> frame {size}, screen box {box}")
    print(f"wrote {DONOR}, {MASK}, {DONOR_SCREEN}, {GEOMETRY} in tools/bezel-donors/")


def frame(capture_path, out_name):
    donor = Image.open(DONORS / DONOR).convert("RGBA")
    mask = Image.open(DONORS / MASK).convert("L")
    old = Image.open(DONORS / DONOR_SCREEN).convert("RGB")
    box = tuple(json.loads((DONORS / GEOMETRY).read_text())["box"])
    new = load_capture(capture_path).resize(old.size, Image.LANCZOS)

    # donor + (new - old) * m, done as two saturating steps so nothing wraps.
    m = mask.crop(box)
    black = Image.new("RGB", old.size, (0, 0, 0))
    up = Image.composite(ImageChops.subtract(new, old), black, m)      # where new is brighter
    down = Image.composite(ImageChops.subtract(old, new), black, m)    # where it is darker
    rgb = donor.convert("RGB")
    patch = ImageChops.subtract(ImageChops.add(rgb.crop(box), up), down)
    rgb.paste(patch, box[:2])
    out = rgb.convert("RGBA")
    out.putalpha(donor.getchannel("A"))

    path = WEB / "assets" / f"{out_name}.png"
    out.save(path, optimize=True)
    print(f"wrote {path.relative_to(WEB)} {out.size[0]}x{out.size[1]}")
    return out


if __name__ == "__main__":
    if len(sys.argv) == 4 and sys.argv[1] == "--donor":
        make_donor(sys.argv[2], sys.argv[3])
    elif len(sys.argv) == 3:
        frame(sys.argv[1], sys.argv[2])
    else:
        raise SystemExit(__doc__)
