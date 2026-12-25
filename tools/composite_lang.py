#!/usr/bin/env python3
"""Composite localized simulator screenshots into the SAME Apple bezel the
Korean captures already wear, without re-downloading the bezel DMGs.

Why a "donor" instead of `composite_bezels.py`: that script needs the raw
Apple bezel PNGs (300 MB DMGs, not redistributable, not in this repo). A
shipped `framed-*.png` IS that bezel with a screen in it, so we reuse one as
the donor and repaint only the glass. The two donors live in
`tools/bezel-donors/` — NOT in assets/, because both of them are also outputs
of this script and donoring from an output compounds PNG8 palette error one
generation per run.

Geometry is not guessed. `fit_geometry()` (kept below, run with --fit) solves
scale+offset by normalized cross-correlation between a fresh Korean capture
and the shipped Korean frame; both the status-bar band and the tab-bar band
agree on the same answer:

    iPhone  1206x2622 -> 560x1218 at (40, 64)   in the 640x1308 frame
    Watch    422x514  -> 325x396  at (79, 178)  in the 480x768  frame
    (46 mm captures, 416x496, are cover-fitted into the same box — fit())

Watch (since 2026-12-18): the donor is rebuilt from the bezel by
tools/make_watch_donor.py, which also writes the glass shape the captures are
painted through (`watch-glass-mask.png`) — see WATCH below.

The iPhone screen mask is a rounded rect, and the top band is re-lightened from the
donor afterwards so the bezel's glass-reflection streak (drawn ON TOP of the
screen in Apple's PNG) survives the repaint. iOS/watchOS draw black there, so
`max()` can only restore the bezel, never erase app pixels.

Usage:
    python3 tools/composite_lang.py            # build everything in SHOTS
    python3 tools/composite_lang.py --fit ko   # re-derive the geometry
"""
import os
import pathlib
import sys

from PIL import Image, ImageChops, ImageDraw

WEB = pathlib.Path(__file__).resolve().parent.parent
ASSETS = WEB / "assets"
# Where the raw simulator captures live (`<screen>.<lang>.png`). Override with
# SHOTS_DIR so each capture session can use its own scratchpad.
SHOTS = pathlib.Path(os.environ.get(
    "SHOTS_DIR",
    "/private/tmp/claude-501/-Users-curara/"
    "40643633-3eb0-480b-98bb-ba8f6961e302/scratchpad/shots"))

# donor frame, screen box (l, t, r, b) in donor pixels, corner radius, top band
PHONE = dict(donor="framed-phone-dash.png", box=(40, 64, 600, 1282), radius=50,
             lighten_to=106)
# The watch glass is not a rounded rectangle: the Ultra 4 bezel's display opening
# is a squircle, far rounder at the corners than radius 58, and a bright page
# (pace, heart rate, map) painted through a rounded-rect mask would spill onto
# the black rim. `mask` is the opening itself, written next to the donor by
# tools/make_watch_donor.py (2026-12-18, black Ultra 4 + Translucent Black Ocean
# Band). That bezel draws nothing over the glass, so there is no top band to
# re-lighten either.
WATCH = dict(donor="framed-watch-hero.png", box=(79, 178, 404, 574), radius=58,
             lighten_to=None, mask="watch-glass-mask.png", palette="smooth")

# startscreen = 아이폰 설정의 '워치 시작 화면' 선택 목록, goal = 워치 준비 완료 화면의 '오늘 얼마나 달리세요?'
# (2026-12-18, tools/_docs/watch-capture.md 8절).
PHONE_SCREENS = ["dash", "detail", "glance", "plan", "race", "startscreen"]
WATCH_SCREENS = ["hero", "evidence", "start", "pace", "hr", "map", "goal"]
# capture-side locale -> site language code (t-*.js / ?lang=). The site calls
# Traditional Chinese "zh"; the app bundle calls it "zh-Hant".
LANGS = {"en": "en", "ja": "ja", "es": "es", "zh-Hant": "zh", "de": "de", "ko": ""}


def rounded_mask(size, box, radius):
    m = Image.new("L", size, 0)
    ImageDraw.Draw(m).rounded_rectangle(box, radius=radius, fill=255)
    return m


DONORS = pathlib.Path(__file__).resolve().parent / "bezel-donors"
_CACHE = {}


def donor_image(name):
    """The pristine bezel, read from `tools/bezel-donors/`, never from assets/.

    `framed-watch-hero.png` and `framed-phone-dash.png` are BOTH the donor and
    a Korean output. Donoring from assets/ therefore re-quantized last run's
    output into this run's bezel, and the PNG8 palette error compounded one
    generation per run (measured: max diff outside the screen box went 43 -> 55
    on the second pass). `tools/bezel-donors/` holds generation zero, so every
    run starts from the same bezel no matter how often it is re-run.

    If the copy is missing (fresh checkout of an older tree), the first run
    seeds it from assets/ — do that only when assets/ still holds a frame that
    this script has not overwritten.
    """
    if name not in _CACHE:
        src = DONORS / name
        if not src.exists():
            DONORS.mkdir(parents=True, exist_ok=True)
            Image.open(ASSETS / name).save(src)
            print(f"seeded donor {src.relative_to(DONORS.parent.parent)}")
        _CACHE[name] = Image.open(src).convert("RGBA")
    return _CACHE[name]


def fit(shot, bw, bh):
    """Scale a capture onto the donor's glass without distorting it.

    The geometry above was solved for captures of the same device as the
    bezel (Ultra 3 422x514, iPhone 17 1206x2622), where a plain resize is
    exact. Since 2026-10-19 the watch captures come from the 46 mm simulator
    (416x496, aspect 0.839 against the glass's 0.821) — the only watchOS
    simulator on the machine — and a plain resize would squeeze every page
    2 % narrower. Cover-fit instead: scale to the glass height and trim the
    ~4 source pixels each side loses; every watch page keeps its content
    inside a margin wider than that, and the rounded mask clips the corners
    anyway. Same-aspect captures still take the exact old path, so the
    iPhone frames are byte-identical to before.
    """
    sw, sh = shot.size
    if abs(sw / sh - bw / bh) <= 0.005:
        return shot.resize((bw, bh), Image.LANCZOS)
    s = max(bw / sw, bh / sh)
    fw, fh = round(sw * s), round(sh * s)
    big = shot.resize((fw, fh), Image.LANCZOS)
    x, y = (fw - bw) // 2, (fh - bh) // 2
    return big.crop((x, y, x + bw, y + bh))


def compose(shot_path, spec, out_path):
    donor = donor_image(spec["donor"])
    l, t, r, b = spec["box"]
    shot = fit(Image.open(shot_path).convert("RGBA"), r - l, b - t)
    canvas = Image.new("RGBA", donor.size, (0, 0, 0, 255))
    canvas.paste(shot, (l, t))
    if spec.get("mask"):
        mask = Image.open(DONORS / spec["mask"]).convert("L")
    else:
        mask = rounded_mask(donor.size, (l, t, r - 1, b - 1), spec["radius"])
    out = Image.composite(canvas, donor, mask)
    # Restore bezel detail drawn over the glass (reflection streak). Only the
    # top band, where the OS paints black anyway, so this cannot hide app UI.
    if spec.get("lighten_to"):
        band = (l, t, r, spec["lighten_to"])
        out.paste(ImageChops.lighter(out.crop(band), donor.crop(band)), band)
    # Ship PNG8 like the Korean originals (58KB, not 300KB): FASTOCTREE is the
    # one PIL quantizer that carries alpha into the palette, which the bezel's
    # anti-aliased outline needs.
    if spec.get("palette") == "smooth":
        png8_smooth(out).save(out_path, optimize=True)
    else:
        out.quantize(colors=256, method=Image.FASTOCTREE).save(out_path, optimize=True)
    return out_path.stat().st_size


def png8_smooth(im, opaque_colors=224, edge_colors=32):
    """PNG8 for a frame whose bezel is a dark gradient.

    FASTOCTREE (above) is the only PIL quantizer that keeps alpha, but it splits
    colour space evenly, and a near-black translucent band next to a saturated
    screen got a handful of shades — the band came out in reddish blotches
    (2026-12-18, black Ultra 4). The mint band before it was one flat colour, so
    it never showed.

    Alpha only matters on the watch's outline, so the two jobs are split: every
    opaque pixel gets a median-cut palette (which follows where the pixels are,
    so the band's gradient gets its share), and the few anti-aliased outline
    pixels get a small FASTOCTREE palette of their own, alpha included. No
    dithering: it adds noise the AVIF encoder then spends bytes on.
    """
    alpha = im.getchannel("A")
    opaque = alpha.point(lambda a: 255 if a == 255 else 0)
    rgb = Image.new("RGB", im.size, (0, 0, 0))
    rgb.paste(im.convert("RGB"), (0, 0), opaque)
    q = rgb.quantize(colors=opaque_colors, method=Image.MEDIANCUT, dither=Image.Dither.NONE)

    rest = Image.new("RGBA", im.size, (0, 0, 0, 0))
    rest.paste(im, (0, 0), ImageChops.invert(opaque))
    e = rest.quantize(colors=edge_colors, method=Image.FASTOCTREE)
    edge_rgba = e.getpalette("RGBA")
    n_edge = len(edge_rgba) // 4

    q_idx = Image.frombytes("L", im.size, q.tobytes())
    e_idx = Image.frombytes("L", im.size, e.tobytes()).point(lambda i: min(255, i + opaque_colors))
    out = Image.frombytes("P", im.size, Image.composite(q_idx, e_idx, opaque).tobytes())
    palette = (q.getpalette() + [0] * (opaque_colors * 3))[:opaque_colors * 3]
    trns = [255] * opaque_colors
    for i in range(n_edge):
        palette += edge_rgba[i * 4:i * 4 + 3]
        trns.append(edge_rgba[i * 4 + 3])
    out.putpalette(palette)
    out.info["transparency"] = bytes(trns)
    return out


def build():
    made = []
    for lang, code in LANGS.items():
        for name in PHONE_SCREENS:
            src = SHOTS / f"{name}.{lang}.png"
            if not src.exists():
                continue
            suffix = f".{code}" if code else ""
            out = ASSETS / f"framed-phone-{name}{suffix}.png"
            made.append((out.name, compose(src, PHONE, out)))
        for name in WATCH_SCREENS:
            src = SHOTS / f"w-{name}.{lang}.png"
            if not src.exists():
                continue
            suffix = f".{code}" if code else ""
            out = ASSETS / f"framed-watch-{name}{suffix}.png"
            made.append((out.name, compose(src, WATCH, out)))
    for n, s in made:
        print(f"{n}  {s // 1024}KB")
    print(f"{len(made)} files")


def fit_geometry(lang="ko", kind="phone"):
    """Solve scale+offset against the shipped Korean frame (documentation of
    where the numbers at the top came from; needs numpy+scipy)."""
    import numpy as np
    from scipy.signal import fftconvolve
    spec = PHONE if kind == "phone" else WATCH
    name = "dash" if kind == "phone" else "hero"
    src = SHOTS / (f"{name}.{lang}.png" if kind == "phone" else f"w-{name}.{lang}.png")
    don = np.asarray(Image.open(ASSETS / spec["donor"]).convert("RGBA").convert("L"),
                     dtype=float)
    shot = Image.open(src).convert("L")
    W, H = shot.size

    def ncc(img, tpl):
        tt = tpl - tpl.mean()
        num = fftconvolve(img, tt[::-1, ::-1], mode="valid")
        ones = np.ones_like(tt)
        s1 = fftconvolve(img, ones, mode="valid")
        s2 = fftconvolve(img * img, ones, mode="valid")
        var = s2 - s1 * s1 / tt.size
        var[var < 1e-6] = 1e-6
        return num / (np.sqrt(var) * np.sqrt((tt * tt).sum()))

    best = None
    for i in range(400, 620):
        s = i / 1000
        w, h = round(W * s), round(H * s)
        if w >= don.shape[1] or h >= don.shape[0]:
            continue
        sm = np.asarray(shot.resize((w, h), Image.LANCZOS), dtype=float)
        tpl = sm[20:70, :]
        rr = ncc(don, tpl)
        idx = np.unravel_index(rr.argmax(), rr.shape)
        v = float(rr[idx])
        if best is None or v > best[0]:
            best = (v, s, int(idx[0]) - 20, int(idx[1]), w, h)
    print(f"peak={best[0]:.4f} scale={best[1]} offset=({best[3]},{best[2]}) "
          f"size={best[4]}x{best[5]}")


if __name__ == "__main__":
    if "--fit" in sys.argv:
        fit_geometry(kind=sys.argv[-1] if sys.argv[-1] in ("phone", "watch") else "phone")
    else:
        build()
