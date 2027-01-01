#!/usr/bin/env python3
"""FitProof Studio live verification video - v2 (1080p, neural voice, music, captions).

Logical layout is 1280x720; everything is drawn at 1.5x (1920x1080) through a
scaling wrapper so the output is true 1080p.

Usage (from this directory, or set FITPROOF_VIDEO_WORKDIR to the folder that
holds narration-mix.wav, timeline.json, captions.srt, the Brave screenshots in
brave/ and the source images):

    python build_video_v2.py --preview --times "6,29,45,67.5,76,91,107"
    python build_video_v2.py            # render + mux the full 1920x1080 MP4

Extra Python packages needed (not project dependencies): pillow, numpy,
imageio-ffmpeg. Fonts are read from C:\\Windows\\Fonts on Windows.
"""
import json
import math
import os
import subprocess
import sys

import imageio_ffmpeg
import numpy as np
from PIL import Image, ImageDraw, ImageFont

ROOT = os.environ.get("FITPROOF_VIDEO_WORKDIR") or os.path.dirname(os.path.abspath(__file__))
MIX_WAV = os.path.join(ROOT, "narration-mix.wav")
SRT = os.path.join(ROOT, "captions.srt")
OUT_MP4 = os.path.join(ROOT, "FitProof-Studio-Brave-Live-v2.mp4")
PREVIEW_DIR = os.path.join(ROOT, "preview-v2")

LW, LH = 1280, 720
S = 1.5
PW, PH = int(round(LW * S)), int(round(LH * S))  # 1920 x 1080
FPS = 30

# Palette
INK = (12, 12, 11)
PANEL = (20, 20, 18)
PANEL2 = (26, 25, 22)
BORDER = (56, 54, 47)
BORDER_SOFT = (40, 39, 34)
PAPER = (244, 241, 232)
MUTED = (170, 166, 154)
DIM = (116, 113, 103)
ACID = (214, 255, 64)
ACID_SOFT = (160, 192, 55)
CORAL = (255, 107, 90)
AMBER = (255, 196, 84)
GREEN = (120, 235, 150)
BLUE = (142, 184, 255)
BLACK = (0, 0, 0)

FONT_DIR = r"C:\Windows\Fonts"
FONT_PATHS = {
    "sans": os.path.join(FONT_DIR, "segoeui.ttf"),
    "sans_b": os.path.join(FONT_DIR, "segoeuib.ttf"),
    "sans_sb": os.path.join(FONT_DIR, "seguisb.ttf"),
    "sans_l": os.path.join(FONT_DIR, "segoeuil.ttf"),
    "serif_i": os.path.join(FONT_DIR, "georgiai.ttf"),
    "mono": os.path.join(FONT_DIR, "consola.ttf"),
    "mono_b": os.path.join(FONT_DIR, "consolab.ttf"),
}
for k, p in list(FONT_PATHS.items()):
    if not os.path.exists(p):
        FONT_PATHS[k] = FONT_PATHS["sans"]


class SFont:
    __slots__ = ("ttf", "size")

    def __init__(self, ttf, size):
        self.ttf = ttf
        self.size = size


_font_cache = {}


def font(name, size):
    key = (name, size)
    if key not in _font_cache:
        _font_cache[key] = SFont(ImageFont.truetype(FONT_PATHS[name], max(1, int(round(size * S)))), size)
    return _font_cache[key]


def clamp01(x):
    return 0.0 if x < 0 else (1.0 if x > 1 else x)


def ease_out(x):
    x = clamp01(x)
    return 1 - (1 - x) ** 3


def ease_in_out(x):
    x = clamp01(x)
    return x * x * (3 - 2 * x)


def smoothstep(x):
    x = clamp01(x)
    return x * x * (3 - 2 * x)


def lerp(a, b, u):
    return a + (b - a) * u


def mixc(c1, c2, u):
    u = clamp01(u)
    return tuple(int(round(c1[i] + (c2[i] - c1[i]) * u)) for i in range(3))


class SDraw:
    """Scales all logical 1280x720 coordinates to physical 1920x1080."""

    def __init__(self, layer):
        self._d = ImageDraw.Draw(layer)

    @staticmethod
    def _p(xy):
        if all(isinstance(v, (int, float)) for v in xy):
            return tuple(int(round(v * S)) for v in xy)
        return [(int(round(p[0] * S)), int(round(p[1] * S))) for p in xy]

    @staticmethod
    def _f(f):
        return f.ttf if isinstance(f, SFont) else f

    def text(self, xy, text, font=None, fill=None, anchor=None, spacing=4, **kw):
        return self._d.text(self._p(xy), text, font=self._f(font), fill=fill, anchor=anchor, spacing=spacing * S, **kw)

    def textlength(self, text, font=None):
        return self._d.textlength(text, font=self._f(font)) / S

    def rounded_rectangle(self, xy, radius=0, fill=None, outline=None, width=1):
        return self._d.rounded_rectangle(
            self._p(xy), radius=int(round(radius * S)), fill=fill, outline=outline,
            width=max(1, int(round(width * S))),
        )

    def rectangle(self, xy, fill=None, outline=None, width=1):
        return self._d.rectangle(self._p(xy), fill=fill, outline=outline, width=max(1, int(round(width * S))))

    def line(self, xy, fill=None, width=1):
        return self._d.line(self._p(xy), fill=fill, width=max(1, int(round(width * S))))

    def ellipse(self, xy, fill=None, outline=None, width=1):
        return self._d.ellipse(self._p(xy), fill=fill, outline=outline, width=max(1, int(round(width * S))))

    def polygon(self, xy, fill=None, outline=None):
        return self._d.polygon(self._p(xy), fill=fill, outline=outline)


def draw_text(d, xy, text, fnt, fill, anchor="la", spacing=4):
    d.text(xy, text, font=fnt, fill=fill, anchor=anchor, spacing=spacing)


def spaced_text(d, x, y, text, fnt, fill, tracking=2.2):
    cx = x
    for ch in text:
        d.text((cx, y), ch, font=fnt, fill=fill)
        cx += d.textlength(ch, font=fnt) + tracking
    return cx


def text_w(d, text, fnt):
    return d.textlength(text, font=fnt)


def wrap_text(d, text, fnt, max_w):
    words = text.split()
    lines, cur = [], ""
    for w in words:
        test = (cur + " " + w).strip()
        if d.textlength(test, font=fnt) <= max_w or not cur:
            cur = test
        else:
            lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def panel(d, x, y, w, h, radius=16, fill=PANEL, outline=BORDER, width=1):
    d.rounded_rectangle((x, y, x + w, y + h), radius=radius, fill=fill, outline=outline, width=width)


def pill(d, x, y, label, fnt, fg=ACID, bg=None, outline=ACID, pad_x=14, pad_y=7, radius=999, dot=False):
    tw = text_w(d, label, fnt)
    dot_w = 14 if dot else 0
    w = int(tw + pad_x * 2 + dot_w)
    h = fnt.size + pad_y * 2 + 2
    if bg is not None:
        d.rounded_rectangle((x, y, x + w, y + h), radius=min(radius, h // 2), fill=bg, outline=outline, width=1)
    elif outline is not None:
        d.rounded_rectangle((x, y, x + w, y + h), radius=min(radius, h // 2), fill=None, outline=outline, width=1)
    tx = x + pad_x
    if dot:
        d.ellipse((tx, y + h // 2 - 3, tx + 6, y + h // 2 + 3), fill=fg)
        tx += dot_w
    d.text((tx, y + pad_y), label, font=fnt, fill=fg)
    return w, h


# ---------------------------------------------------------------------------
# Background (physical resolution) with grain to prevent banding
# ---------------------------------------------------------------------------
def make_background():
    yy, xx = np.mgrid[0:PH, 0:PW].astype(np.float32)
    base = np.zeros((PH, PW, 3), dtype=np.float32)
    base[..., 0] = INK[0]
    base[..., 1] = INK[1]
    base[..., 2] = INK[2]
    gx, gy = PW * 0.86, -PH * 0.18
    dist = np.sqrt((xx - gx) ** 2 + (yy - gy) ** 2)
    glow = np.exp(-(dist / (430.0 * S)) ** 2) * 0.10
    base[..., 0] += glow * 120
    base[..., 1] += glow * 170
    base[..., 2] += glow * 40
    dist2 = np.sqrt((xx + 80 * S) ** 2 + (yy - PH * 1.08) ** 2)
    glow2 = np.exp(-(dist2 / (480.0 * S)) ** 2) * 0.05
    base[..., 0] += glow2 * 90
    base[..., 1] += glow2 * 80
    base[..., 2] += glow2 * 70
    # fine film grain
    rng = np.random.default_rng(7)
    grain = rng.normal(0.0, 2.2, (PH, PW, 1)).astype(np.float32)
    base += grain
    bg = Image.fromarray(np.clip(base, 0, 255).astype("uint8"), "RGB").convert("RGBA")
    grid = Image.new("RGBA", (PW, PH), (0, 0, 0, 0))
    gd = ImageDraw.Draw(grid)
    step = int(round(64 * S))
    for x in range(0, PW, step):
        gd.line([(x, 0), (x, PH)], fill=(255, 255, 255, 7), width=1)
    for y in range(0, PH, step):
        gd.line([(0, y), (PW, y)], fill=(255, 255, 255, 7), width=1)
    v = np.clip((np.sqrt(((xx - PW / 2) / (PW * 0.62)) ** 2 + ((yy - PH / 2) / (PH * 0.62)) ** 2) - 0.55) * 1.4, 0, 1)
    va = Image.fromarray((v * 135).astype("uint8"), "L")
    dark = Image.new("RGBA", (PW, PH), (0, 0, 0, 255))
    dark.putalpha(va)
    bg = Image.alpha_composite(bg, dark)
    bg = Image.alpha_composite(bg, grid)
    return bg


BG = make_background()
INK_RGB = Image.new("RGB", (PW, PH), INK)


def glow_rect(layer, x, y, w, h, radius=10, color=ACID, alpha=180, width=2, fill_alpha=0, pad=6):
    """Alpha-blended outline (and optional fill) drawn in logical coords."""
    if alpha <= 0 and fill_alpha <= 0:
        return
    x0 = max(0, int(round((x - pad) * S)))
    y0 = max(0, int(round((y - pad) * S)))
    x1 = min(PW, int(round((x + w + pad) * S)))
    y1 = min(PH, int(round((y + h + pad) * S)))
    if x1 <= x0 or y1 <= y0:
        return
    ov = Image.new("RGBA", (x1 - x0, y1 - y0), (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    bx0, by0, bx1, by1 = x * S - x0, y * S - y0, (x + w) * S - x0, (y + h) * S - y0
    fill = (color[0], color[1], color[2], int(clamp01(fill_alpha / 255.0) * 255)) if fill_alpha > 0 else None
    outline = (color[0], color[1], color[2], int(max(0, min(255, alpha)))) if alpha > 0 else None
    od.rounded_rectangle((bx0, by0, bx1, by1), radius=int(round(radius * S)), fill=fill, outline=outline,
                         width=max(1, int(round(width * S))))
    layer.alpha_composite(ov, (x0, y0))


def vline_glow(layer, x, y, h, color=ACID, alpha=220, width=3):
    x0 = max(0, int(round((x - 14) * S)))
    y0 = max(0, int(round((y - 4) * S)))
    x1 = min(PW, int(round((x + 14) * S)))
    y1 = min(PH, int(round((y + h + 4) * S)))
    if x1 <= x0 or y1 <= y0:
        return
    ov = Image.new("RGBA", (x1 - x0, y1 - y0), (0, 0, 0, 0))
    od = ImageDraw.Draw(ov)
    cx = x * S - x0
    top, bot = y * S - y0, (y + h) * S - y0
    glow = (color[0], color[1], color[2], int(alpha * 0.22))
    od.line([(cx, top), (cx, bot)], fill=glow, width=max(1, int(round(width * 3 * S))))
    od.line([(cx, top), (cx, bot)], fill=(color[0], color[1], color[2], int(alpha)), width=max(1, int(round(width * S))))
    layer.alpha_composite(ov, (x0, y0))


_fade_cache = {}


def edge_fade(layer, x, y, w, h, left=34, strength=235):
    """Darken the left edge of a cropped screenshot so cut-off UI fades cleanly."""
    wp, hp = int(round(w * S)), int(round(h * S))
    key = (wp, hp, round(left, 1), strength)
    if key not in _fade_cache:
        lw = max(1, int(round(left * S)))
        g = (np.clip(1.0 - np.arange(lw, dtype=np.float32) / lw, 0, 1) ** 1.6) * strength
        arr = np.zeros((hp, wp, 4), dtype=np.uint8)
        arr[:, :lw, 0] = INK[0]
        arr[:, :lw, 1] = INK[1]
        arr[:, :lw, 2] = INK[2]
        arr[:, :lw, 3] = g[None, :].astype(np.uint8)
        _fade_cache[key] = Image.fromarray(arr, "RGBA")
    layer.alpha_composite(_fade_cache[key], (int(round(x * S)), int(round(y * S))))


# ---------------------------------------------------------------------------
# Image helpers
# ---------------------------------------------------------------------------
_img_cache = {}
_fit_cache = {}


def load_img(name):
    if name not in _img_cache:
        p = name if os.path.isabs(name) else os.path.join(ROOT, name)
        im = Image.open(p)
        if im.mode != "RGB":
            im = im.convert("RGB")
        if max(im.size) > 1500:
            im.thumbnail((1500, 1500), Image.LANCZOS)
        _img_cache[name] = im
    return _img_cache[name]


def _cover_resize(im, tw, th, mode, bg):
    iw, ih = im.size
    if mode == "cover":
        scale = max(tw / iw, th / ih)
        nw, nh = max(1, int(round(iw * scale))), max(1, int(round(ih * scale)))
        r = im.resize((nw, nh), Image.LANCZOS)
        left, top = (nw - tw) // 2, (nh - th) // 2
        return r.crop((left, top, left + tw, top + th))
    scale = min(tw / iw, th / ih)
    nw, nh = max(1, int(round(iw * scale))), max(1, int(round(ih * scale)))
    r = im.resize((nw, nh), Image.LANCZOS)
    canvas = Image.new("RGB", (tw, th), bg)
    canvas.paste(r, ((tw - nw) // 2, (th - nh) // 2))
    return canvas


def fit_sized(im, w, h, mode="cover", bg=PANEL2, zoom=1.0):
    key = (id(im), w, h, mode, bg, round(zoom, 4))
    if key in _fit_cache:
        return _fit_cache[key]
    if zoom == 1.0:
        out = _cover_resize(im, w, h, mode, bg)
    else:
        zw, zh = max(1, int(round(w * zoom))), max(1, int(round(h * zoom)))
        big = _cover_resize(im, zw, zh, mode, bg)
        left, top = (zw - w) // 2, (zh - h) // 2
        out = big.crop((left, top, left + w, top + h))
    if len(_fit_cache) > 120:
        _fit_cache.clear()
    _fit_cache[key] = out
    return out


def paste_img(layer, im, x, y, w, h, radius=14, mode="cover", alpha=1.0, border=None, border_w=2, bg=PANEL2, zoom=1.0):
    xi, yi, wi, hi = [int(round(v * S)) for v in (x, y, w, h)]
    if wi <= 0 or hi <= 0:
        return
    base = fit_sized(im, wi, hi, mode, bg, zoom)
    if alpha < 1.0:
        base = Image.blend(Image.new("RGB", base.size, INK), base, clamp01(alpha))
    if radius > 0:
        mask = Image.new("L", (wi, hi), 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, wi - 1, hi - 1), radius=int(round(radius * S)), fill=255)
        layer.paste(base, (xi, yi), mask)
    else:
        layer.paste(base, (xi, yi))
    if border is not None:
        ImageDraw.Draw(layer).rounded_rectangle((xi, yi, xi + wi - 1, yi + hi - 1), radius=int(round(radius * S)),
                                                outline=border, width=max(1, int(round(border_w * S))))


def paste_fitted(layer, im, x, y, w, h, radius=0, alpha=1.0, border=None, border_w=2):
    xi, yi, wi, hi = [int(round(v * S)) for v in (x, y, w, h)]
    if im.size != (wi, hi):
        im = im.resize((wi, hi), Image.LANCZOS)
    if alpha < 1.0:
        im = Image.blend(Image.new("RGB", im.size, INK), im, clamp01(alpha))
    if radius > 0:
        mask = Image.new("L", (wi, hi), 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, wi - 1, hi - 1), radius=int(round(radius * S)), fill=255)
        layer.paste(im, (xi, yi), mask)
    else:
        layer.paste(im, (xi, yi))
    if border is not None:
        ImageDraw.Draw(layer).rounded_rectangle((xi, yi, xi + wi - 1, yi + hi - 1), radius=int(round(radius * S)),
                                                outline=border, width=max(1, int(round(border_w * S))))


def fit_wipe(im_before, im_after, w, h, progress, mode="cover", zoom=1.0):
    wp, hp = int(round(w * S)), int(round(h * S))
    a = fit_sized(im_after, wp, hp, mode, PANEL2, zoom)
    if progress <= 0:
        return fit_sized(im_before, wp, hp, mode, PANEL2, zoom), 0
    if progress >= 1:
        return a, wp
    b = fit_sized(im_before, wp, hp, mode, PANEL2, zoom)
    p = clamp01(progress)
    soft = max(6.0, wp * 0.045)
    edge = p * (wp + soft) - soft
    xs = np.arange(wp, dtype=np.float32)
    m = np.clip((xs - (edge - soft)) / soft, 0, 1)[None, :, None]
    ba = np.asarray(b, dtype=np.float32)
    aa = np.asarray(a, dtype=np.float32)
    comp = Image.fromarray(np.clip(ba * (1 - m) + aa * m, 0, 255).astype(np.uint8), "RGB")
    return comp, edge


# ---------------------------------------------------------------------------
# Timeline data
# ---------------------------------------------------------------------------
TIMELINE = json.load(open(os.path.join(ROOT, "timeline.json"), encoding="utf-8"))
SCENES = TIMELINE["scenes"]
SCENE_DURS = [s["dur"] for s in SCENES]
TOTAL_DUR = TIMELINE["total"]
LEAD = TIMELINE["lead"]
N = len(SCENES)


def scene_idx_of_id(sid):
    for i, sc in enumerate(SCENES):
        if sc["id"] == sid:
            return i
    raise KeyError(sid)


def word_time(idx, word, occurrence=0, relative=True):
    """Start time of a word in scene idx (relative to scene start by default)."""
    sc = SCENES[idx]
    wl = [w for w in sc["words"] if w["text"].strip(".,:;!?\"'").lower() == word.lower()]
    if len(wl) <= occurrence:
        return 0.0
    t = wl[occurrence]["start"]
    return t - sc["start"] if relative else t


# ---------------------------------------------------------------------------
# Global chrome
# ---------------------------------------------------------------------------
def chrome(layer, idx, t, dur):
    d = SDraw(layer)
    d.rectangle((56, 34, 66, 44), fill=ACID)
    spaced_text(d, 76, 31, "FITPROOF STUDIO", font("mono_b", 12), PAPER, tracking=2.4)
    d.text((76, 48), "LIVE VERIFICATION", font=font("mono", 9), fill=DIM)
    label = f"REAL LIVE TEST  ·  BRAVE + CLOTHSY API  ·  {idx + 1:02d}/{N:02d}"
    f = font("mono", 11)
    tw = text_w(d, label, f)
    pulse = 0.55 + 0.45 * math.sin(t * 3.0)
    d.ellipse((LW - 56 - tw - 20, 33, LW - 56 - tw - 12, 41), fill=mixc(ACID_SOFT, ACID, pulse))
    d.text((LW - 56 - tw, 31), label, font=f, fill=MUTED)
    x0, x1, y = 56, LW - 56, 690
    gap = 8
    total = x1 - x0 - gap * (N - 1)
    widths = [total * (sd / sum(SCENE_DURS)) for sd in SCENE_DURS]
    cx = x0
    for i, (sd, wd) in enumerate(zip(SCENE_DURS, widths)):
        d.rounded_rectangle((cx, y, cx + wd, y + 3), radius=2, fill=(58, 56, 48))
        if i < idx:
            d.rounded_rectangle((cx, y, cx + wd, y + 3), radius=2, fill=ACID)
        elif i == idx:
            prog = clamp01(t / sd)
            end = cx + max(3, wd * prog)
            d.rounded_rectangle((cx, y, end, y + 3), radius=2, fill=ACID)
            d.ellipse((end - 3, y - 2, end + 3, y + 4), fill=ACID)
        cx += wd + gap
    d.text((56, 700), "Brave Browser · local live gateway · Jan 1, 2027 · no secret material shown", font=font("mono", 9), fill=DIM)
    d.text((LW - 56, 700), f"{idx + 1:02d} / {N:02d}", font=font("mono", 9), fill=DIM, anchor="ra")


def kicker(d, x, y, text, color=ACID):
    d.ellipse((x, y + 4, x + 7, y + 11), fill=color)
    spaced_text(d, x + 16, y, text, font("mono_b", 12), color, tracking=1.8)


# ---------------------------------------------------------------------------
# Terminal
# ---------------------------------------------------------------------------
def draw_terminal(layer, x, y, w, h, title, lines, t, start=0.35, step=0.5, fnt_size=14, line_h=24,
                  title_right=None, reveal=True, cursor=True):
    d = SDraw(layer)
    panel(d, x, y, w, h, radius=16, fill=PANEL, outline=BORDER)
    d.rounded_rectangle((x, y, x + w, y + 38), radius=16, fill=(24, 24, 21))
    d.rectangle((x, y + 22, x + w, y + 38), fill=(24, 24, 21))
    d.line((x, y + 38, x + w, y + 38), fill=BORDER_SOFT, width=1)
    for i, c in enumerate([(255, 100, 90), (255, 196, 84), (140, 200, 90)]):
        d.ellipse((x + 16 + i * 18, y + 15, x + 26 + i * 18, y + 25), fill=c)
    d.text((x + 76, y + 11), title, font=font("mono", 11), fill=MUTED)
    if title_right:
        d.text((x + w - 16, y + 11), title_right, font=font("mono", 10), fill=DIM, anchor="ra")
    f = font("mono", fnt_size)
    fb = font("mono_b", fnt_size)
    cx = x + 22
    cy = y + 56
    max_w = w - 44
    last_bottom = cy
    for i, line in enumerate(lines):
        if isinstance(line, tuple):
            text, style = line
        else:
            text, style = line, "plain"
        if reveal and t < start + i * step:
            continue
        color = {
            "plain": PAPER, "muted": MUTED, "dim": DIM, "ok": ACID, "okb": ACID,
            "err": CORAL, "errb": CORAL, "blue": BLUE, "amber": AMBER, "green": GREEN, "head": ACID,
        }.get(style, PAPER)
        fnt = fb if style in ("okb", "errb", "head") else f
        if text == "":
            cy += line_h * 0.55
            continue
        if text_w(d, text, fnt) <= max_w:
            d.text((cx, cy), text, font=fnt, fill=color)
            cy += line_h
            last_bottom = cy
        else:
            for sub in wrap_text(d, text, fnt, max_w):
                d.text((cx, cy), sub, font=fnt, fill=color)
                cy += line_h
                last_bottom = cy
    if cursor and (not reveal or t < start + len(lines) * step + 0.9):
        if int(t * 2.2) % 2 == 0:
            d.rectangle((cx, last_bottom + 1, cx + 8, last_bottom + 16), fill=ACID)
    return last_bottom


# ---------------------------------------------------------------------------
# Scene 1 - Intro
# ---------------------------------------------------------------------------
def scene1(layer, t, dur):
    d = SDraw(layer)
    p = ease_out((t - 0.2) / 0.75)
    yoff = int((1 - p) * 18)
    kicker(d, 64, 132 + yoff, "REAL LIVE VERIFICATION IN BRAVE  ·  NOT A DEMO RUN", ACID)
    draw_text(d, (64, 176 + yoff), "Try it on", font("sans_l", 78), PAPER)
    baseline = 350 + yoff
    f_before = font("serif_i", 88)
    d.text((64, baseline), "before", font=f_before, fill=ACID, anchor="ls")
    bw = text_w(d, "before", f_before)
    d.text((64 + bw + 18, baseline), "you", font=font("sans_l", 78), fill=PAPER, anchor="ls")
    draw_text(d, (64, 372 + yoff), "check out.", font("sans_l", 78), PAPER)
    d.text((66, 468), "Real uploads. Real generation. Real result.", font=font("sans", 21), fill=MUTED)
    d.text((66, 500), "Verified end-to-end in Brave on the local live gateway · Jan 1, 2027", font=font("sans", 16), fill=DIM)
    chips = [("2 LIVE RUNS IN BRAVE", ACID), ("8.54s SMOKE RUN", PAPER), ("1 CREDIT / TRY-ON", PAPER), ("98 CREDITS LEFT", PAPER)]
    cx = 64
    f = font("mono_b", 11)
    for i, (label, color) in enumerate(chips):
        a = ease_out((t - 0.85 - i * 0.1) / 0.4)
        if a <= 0:
            continue
        w, h = pill(d, cx, 552 + int((1 - a) * 8), label, f, fg=(color if a >= 0.99 else MUTED),
                    outline=(ACID if i == 0 else BORDER), pad_x=13, pad_y=8)
        cx += w + 10

    a1 = ease_out((t - 0.15) / 0.75)
    a2 = ease_out((t - 0.55) / 0.75)
    x1, y1, w1, h1 = 742, 126, 196, 294
    x2, y2, w2, h2 = 1018, 126, 196, 294
    d.text((x1, 98), "BEFORE", font=font("mono_b", 11), fill=MUTED)
    d.text((x2, 98), "AFTER  ·  REAL CLOTHSY OUTPUT", font=font("mono_b", 11), fill=ACID)
    zoom = 1.0 + 0.03 * ease_in_out(t / max(1, dur))
    paste_img(layer, load_img("person-a.jpg"), x1, y1 + int((1 - a1) * 16), w1, h1, radius=18, alpha=a1, border=BORDER, zoom=zoom)
    paste_img(layer, load_img("result-brave-ui.jpg"), x2, y2 + int((1 - a2) * 16), w2, h2, radius=18, alpha=a2,
              border=ACID, border_w=2, zoom=zoom)
    if a2 > 0.7:
        pulse = 0.5 + 0.5 * math.sin(t * 2.6)
        glow_rect(layer, x2 - 4, y2 + int((1 - a2) * 16) - 4, w2 + 8, h2 + 8, radius=22, color=ACID,
                  alpha=50 + 50 * pulse, width=2)
    if a2 > 0.05:
        gx, gy, gw, gh = x1 - 26, y1 + h1 - 92, 106, 118
        d.rounded_rectangle((gx - 5, gy - 5, gx + gw + 5, gy + gh + 5), radius=16, fill=PANEL, outline=BORDER, width=1)
        paste_img(layer, load_img("garment-b.jpg"), gx, gy, gw, gh, radius=12, alpha=a2, border=BORDER_SOFT)
        lbl = "GARMENT"
        lw = text_w(d, lbl, font("mono_b", 9))
        d.rounded_rectangle((gx + 6, gy + 6, gx + 6 + lw + 12, gy + 22), radius=4, fill=INK)
        d.text((gx + 12, gy + 8), lbl, font=font("mono_b", 9), fill=PAPER)
    if a2 > 0.15:
        ax, ay = 970, 260
        d.line((ax - 24, ay, ax + 16, ay), fill=ACID, width=3)
        d.polygon([(ax + 16, ay - 8), (ax + 30, ay), (ax + 16, ay + 8)], fill=ACID)
    d.text((x1, 458), "Stock portrait + garment photo", font=font("sans", 14), fill=MUTED)
    d.text((x1, 478), "processed by the live gateway", font=font("sans", 14), fill=DIM)
    if a2 > 0.5:
        pill(d, x2, 440, "LIVE  ·  is_demo: false", font("mono_b", 10), fg=ACID, bg=None, outline=ACID, pad_x=10, pad_y=6)


# ---------------------------------------------------------------------------
# Scene 2 - Live gateway boot
# ---------------------------------------------------------------------------
def scene2(layer, t, dur):
    d = SDraw(layer)
    kicker(d, 64, 96, "01 · GATEWAY BOOT · LIVE MODE", ACID)
    d.text((64, 120), "Live mode, server-side key.", font=font("sans_sb", 38), fill=PAPER)
    d.text((64, 168), "One process environment variable turns the same Go binary from demo to live.", font=font("sans", 17), fill=MUTED)
    lines = [
        ('PS> $env:CLOTHSY_API_KEY = "<server process env only>"', "blue"),
        ("PS> .\\fitproof-api.exe", "plain"),
        ('INFO  fitproof-api listening  addr=:8099  mode=live  allowed_origin=http://localhost:3000', "green"),
        ('INFO  clothsy_base_url=https://api.clothsyai.fabricvton.com/api/v1  credit_budget_cap=100', "muted"),
        ("", "plain"),
        ('GET /healthz  ->  {"status":"ok","service":"fitproof-api","mode":"live"}', "ok"),
        ('GET /api/stats ->  {"mode":"live","live_runs":0,"demo_runs":0,"credits_remaining":100}', "muted"),
        ("", "plain"),
        ("# key never logged, never returned in errors, never sent to the browser", "dim"),
    ]
    draw_terminal(layer, 64, 210, 750, 404, "powershell  ·  fitproof-api  ·  localhost:8099", lines, t,
                  start=0.42, step=0.72, fnt_size=13, line_h=24, title_right="EXISTING BINARY")
    cards = [
        ("KEY STAYS SERVER-SIDE", "CLOTHSY_API_KEY lives only in the API process. It is redacted from logs, errors, and telemetry."),
        ("BROWSER NEVER SEES IT", "The studio UI calls only /api/tryons/stream. No key in client bundles or responses."),
        ("SAME CODE AS DEPLOYED", "No application code changes for this verification. Environment configuration only."),
    ]
    cy = 210
    for i, (head, body) in enumerate(cards):
        a = ease_out((t - 0.95 - i * 0.38) / 0.6)
        x, y, w, h = 846 + int((1 - a) * 20), cy, 370, 118
        if a <= 0:
            cy += 132
            continue
        panel(d, x, y, w, h, radius=14, fill=(22, 23, 19) if i != 0 else (24, 28, 18), outline=(ACID_SOFT if i == 0 else BORDER))
        d.ellipse((x + 20, y + 24, x + 29, y + 33), fill=ACID if i == 0 else GREEN)
        spaced_text(d, x + 38, y + 21, head, font("mono_b", 11), PAPER if i == 0 else MUTED, tracking=1.4)
        for j, ln in enumerate(wrap_text(d, body, font("sans", 15), w - 48)):
            d.text((x + 22, y + 50 + j * 21), ln, font=font("sans", 15), fill=MUTED)
        cy += 132


# ---------------------------------------------------------------------------
# Scene 3 - First illustration attempt rejected
# ---------------------------------------------------------------------------
def scene3(layer, t, dur):
    d = SDraw(layer)
    kicker(d, 64, 94, "02 · LIVE ERROR HANDLING · BUILT-IN ILLUSTRATION", ACID)
    d.text((64, 118), "Rejected upstream. Zero credits spent.", font=font("sans_sb", 37), fill=PAPER)
    d.text((64, 164), "The built-in sample illustration has no clearly visible face for the live model.", font=font("sans", 17), fill=MUTED)
    panel(d, 64, 212, 300, 398, radius=16, fill=PANEL, outline=BORDER)
    d.text((84, 230), "SAMPLE PAIR LOADED", font=font("mono_b", 11), fill=MUTED)
    paste_img(layer, load_img("sample-person-1.png"), 84, 264, 120, 178, radius=12, mode="contain", bg=(226, 219, 207), border=BORDER_SOFT)
    paste_img(layer, load_img("sample-garment-1.png"), 220, 264, 120, 178, radius=12, mode="contain", bg=(226, 219, 207), border=BORDER_SOFT)
    d.text((84, 450), "person-1.png", font=font("mono", 11), fill=MUTED)
    d.text((220, 450), "garment-1.png", font=font("mono", 11), fill=MUTED)
    pill(d, 84, 486, "ILLUSTRATION  ·  NO FACE", font("mono_b", 10), fg=CORAL, outline=CORAL, pad_x=11, pad_y=7)
    for j, ln in enumerate(wrap_text(d, "The gateway surfaced the upstream error; no credit was charged.", font("sans", 15), 256)):
        d.text((84, 532 + j * 21), ln, font=font("sans", 15), fill=MUTED)
    lines = [
        ("[     0 ms] validated    Person and garment images validated (JPEG/PNG within size limits).", "plain"),
        ("[     0 ms] cache_check  Cache miss: no stored result for this request.", "plain"),
        ("[     0 ms] uploading    Uploading person and garment images to Clothsy.", "plain"),
        ("[  1631 ms] error        We couldn't see a face clearly. Please use a well-lit photo with the face visible.", "err"),
        ("", "plain"),
        ("== SSE ERROR ==", "errb"),
        ("code:               PERSON_PHOTO_REJECTED", "errb"),
        ("credits_used:       0", "ok"),
        ("credits_remaining:  98", "ok"),
    ]
    draw_terminal(layer, 392, 206, 824, 404, "live-smoke.sh  ·  POST /api/tryons/stream", lines, t, start=0.5, step=0.7,
                  fnt_size=13, line_h=24, title_right="HTTP 200 · SSE")
    a = ease_out((t - 3.4) / 0.5)
    if a > 0:
        pulse = 0.5 + 0.5 * math.sin(t * 3.2)
        glow_rect(layer, 392, 624, 824, 52, radius=12, color=CORAL, alpha=80 + 70 * pulse, width=2)
        panel(d, 392, 628, 824, 48, radius=12, fill=(27, 21, 19), outline=mixc((92, 50, 43), CORAL, 0.35 * pulse))
        d.ellipse((412, 648, 420, 656), fill=CORAL)
        d.text((432, 642), "Typed upstream error surfaced to the client  ·  0 credits charged  ·  balance unchanged at 98",
               font=font("mono", 12), fill=(255, 186, 174))


# ---------------------------------------------------------------------------
# Scene 4 - Real live smoke test
# ---------------------------------------------------------------------------
def scene4(layer, t, dur):
    d = SDraw(layer)
    kicker(d, 64, 92, "03 · REAL PORTRAIT + REAL GARMENT · LIVE SMOKE TEST", ACID)
    d.text((64, 116), "Real try-on, end to end.", font=font("sans_sb", 38), fill=PAPER)
    d.text((64, 162), "Same gateway, same endpoint. Real photos through Clothsy.", font=font("sans", 17), fill=MUTED)
    lines = [
        ("[    23 ms] validated    Person and garment images validated (JPEG/PNG within size limits).", "plain"),
        ("[    23 ms] cache_check  Cache miss: no stored result for this request.", "plain"),
        ("[    24 ms] uploading    Uploading person and garment images to Clothsy.", "plain"),
        ("[  3907 ms] queued       Try-on queued at Clothsy.", "plain"),
        ("[  3907 ms] polling      Generation in progress; polling Clothsy for completion.", "plain"),
        ("[  6210 ms] polling      Clothsy status: pending (poll 1).", "plain"),
        ("[  8540 ms] polling      Clothsy status: success (poll 2).", "plain"),
        ("[  8540 ms] complete     Try-on completed.", "plain"),
        ("", "plain"),
        ("== COMPLETE ==", "head"),
        ("is_demo: false    cache_hit: false    credits_used: 1    credits_remaining: 99", "ok"),
        ("timings_ms: total 8540  ·  upload 2648  ·  generation 5866", "ok"),
        ("LIVE TRY-ON OK  (exit 0)", "okb"),
    ]
    draw_terminal(layer, 64, 200, 740, 452, "live-smoke.sh  ·  person-a.jpg + garment-b.jpg", lines, t, start=0.42, step=0.53,
                  fnt_size=13, line_h=23, title_right="NO ALLOW_DEMO")
    x0 = 836
    d.text((x0, 200), "INPUTS", font=font("mono_b", 11), fill=MUTED)
    paste_img(layer, load_img("person-a.jpg"), x0, 226, 112, 168, radius=12, border=BORDER)
    paste_img(layer, load_img("garment-b.jpg"), x0 + 122, 226, 112, 168, radius=12, border=BORDER)
    d.text((x0, 402), "person-a.jpg", font=font("mono", 10), fill=DIM)
    d.text((x0 + 122, 402), "garment-b.jpg", font=font("mono", 10), fill=DIM)
    appear = 7.15
    mp = ease_out((t - appear) / 0.55)
    total_txt = f"{8.54 * mp:.2f} s"
    # big TOTAL card
    if mp <= 0:
        d.rounded_rectangle((x0, 430, x0 + 378, 536), radius=14, fill=(18, 18, 16), outline=BORDER_SOFT)
    else:
        panel(d, x0, 430, 378, 106, radius=14, fill=(22, 24, 18), outline=ACID_SOFT)
        d.text((x0 + 18, 441), "TOTAL · LIVE SMOKE RUN", font=font("mono_b", 10), fill=MUTED)
        d.text((x0 + 18, 460), total_txt, font=font("sans_sb", 42), fill=ACID)
        d.text((x0 + 18, 512), f"upload {2.648 * mp:.2f} s  ·  generation {5.866 * mp:.2f} s  ·  incl. queue + polling",
               font=font("mono", 10), fill=MUTED)
    small_cards = [("IS_DEMO", "false" if mp > 0.45 else "…"), ("CREDIT USED", str(int(round(1 * mp)))),
                   ("REMAINING", str(int(round(99 + (1 - mp))))) ]
    cw = 118
    for i, (lbl, val) in enumerate(small_cards):
        x = x0 + i * (cw + 12)
        y = 550
        if mp <= 0:
            d.rounded_rectangle((x, y, x + cw, y + 82), radius=12, fill=(18, 18, 16), outline=BORDER_SOFT)
            continue
        panel(d, x, y, cw, 82, radius=12, fill=(21, 23, 18) if i == 0 else PANEL, outline=(ACID_SOFT if i == 0 else BORDER))
        d.text((x + 12, y + 12), lbl, font=font("mono_b", 8.5), fill=MUTED)
        vf = font("sans_sb", 25 if i != 0 else 22)
        d.text((x + 12, y + 34), val, font=vf, fill=(ACID if i == 0 else PAPER))
    if mp > 0.35:
        pill(d, x0, 644, "LIVE TRY-ON OK  ·  EXIT 0", font("mono_b", 11), fg=ACID, bg=(22, 26, 16), outline=ACID,
             pad_x=12, pad_y=8, dot=True)


# ---------------------------------------------------------------------------
# Scene 5 - Real Clothsy output (animated before -> after wipe)
# ---------------------------------------------------------------------------
def scene5(layer, t, dur):
    d = SDraw(layer)
    kicker(d, 64, 92, "04 · REAL CLOTHSY OUTPUT", ACID)
    d.text((64, 116), "The actual generated image.", font=font("sans_sb", 38), fill=PAPER)
    d.text((64, 162), "No mock asset. No placeholder. Downloaded from the returned result URL.", font=font("sans", 17), fill=MUTED)
    rx, ry, rw, rh = 826, 104, 376, 558
    wipe_start, wipe_len = 0.7, 1.85
    wp = clamp01((t - wipe_start) / wipe_len)
    wp_e = ease_in_out(wp)
    if t > 0.12:
        pr = ease_out((t - 0.12) / 0.55)
        zoom = 1.0 + 0.025 * ease_in_out(t / max(1, dur))
        comp, edge_px = fit_wipe(load_img("person-a.jpg"), load_img("result-brave-ui.jpg"), rw, rh, wp_e, "cover", zoom)
        paste_fitted(layer, comp, rx, ry, rw, rh, radius=18, border=ACID, border_w=2)
        if 0 < wp < 1:
            ex = rx + edge_px / S
            vline_glow(layer, ex, ry + 12, rh - 24, color=ACID, alpha=220, width=3)
        pulse = 0.5 + 0.5 * math.sin(t * 2.6)
        glow_rect(layer, rx - 4, ry - 4, rw + 8, rh + 8, radius=22, color=ACID, alpha=45 + 40 * pulse, width=2)
        if wp_e < 0.08:
            pill(d, rx + 14, ry + 14, "BEFORE  ·  PERSON PHOTO", font("mono_b", 10), fg=PAPER, bg=INK, outline=BORDER, pad_x=10, pad_y=6)
        elif wp_e < 0.92:
            pill(d, rx + 14, ry + 14, "LIVE WIPE  ·  BEFORE → AFTER", font("mono_b", 10), fg=ACID, bg=INK, outline=ACID, pad_x=10, pad_y=6)
        else:
            pill(d, rx + 14, ry + 14, "REAL CLOTHSY OUTPUT", font("mono_b", 10), fg=INK, bg=ACID, outline=None, pad_x=10, pad_y=6)
        pill(d, rx + 14, ry + rh - 38, "RESULT LINK  ·  EXPIRES ~24 H", font("mono_b", 9), fg=PAPER, bg=INK, outline=BORDER, pad_x=10, pad_y=6)

    lx = 64
    d.text((lx, 212), "INPUTS", font=font("mono_b", 11), fill=MUTED)
    ip = ease_out((t - 0.3) / 0.6)
    if ip > 0:
        paste_img(layer, load_img("person-a.jpg"), lx, 238, 150, 224, radius=14, alpha=ip, border=BORDER)
        paste_img(layer, load_img("garment-b.jpg"), lx + 166, 238, 150, 224, radius=14, alpha=ip, border=BORDER)
        d.text((lx, 468), "person photo", font=font("mono", 10), fill=DIM)
        d.text((lx + 166, 468), "garment photo", font=font("mono", 10), fill=DIM)
        ax = lx + 348
        d.line((ax, 350, ax + 38, 350), fill=ACID, width=2)
        d.polygon([(ax + 38, 342), (ax + 52, 350), (ax + 38, 358)], fill=ACID)
        d.text((ax + 4, 374), "live", font=font("mono_b", 10), fill=ACID)
        d.text((ax + 4, 388), "engine", font=font("mono_b", 10), fill=ACID)
    tp = ease_out((t - 0.85) / 0.6)
    if tp > 0:
        y = 512
        d.text((lx, y), "Red turtleneck", font=font("sans", 27), fill=PAPER)
        d.text((lx + 226, y + 2), "->", font=font("mono_b", 20), fill=ACID)
        d.text((lx + 274, y), "Blue chambray shirt", font=font("sans_sb", 27), fill=ACID)
        d.text((lx, y + 44), "Face and pose preserved by real Clothsy generation.", font=font("sans", 16), fill=MUTED)
        chips = [("5.66s GENERATION", PAPER), ("6.33s TOTAL", PAPER), ("1 CREDIT", ACID)]
        cx = lx
        for i, (label, col) in enumerate(chips):
            ca = ease_out((t - 1.1 - i * 0.12) / 0.4)
            if ca <= 0:
                continue
            w, h = pill(d, cx, y + 80, label, font("mono_b", 11), fg=(col if ca >= 0.99 else MUTED),
                        outline=(ACID if i == 2 else BORDER), pad_x=12, pad_y=8)
            cx += w + 10
        d.text((lx, 634), "Output from the Brave UI run · title: Blue Chambray Relaxed Shirt", font=font("mono", 10), fill=MUTED)
        d.text((lx, 652), "Stock photo + garment from Unsplash · used for verification only.", font=font("mono", 10), fill=DIM)


# ---------------------------------------------------------------------------
# Scene 6 - Studio UI live run in Brave (zoomed camera + highlights)
# ---------------------------------------------------------------------------
def scene6(layer, t, dur):
    d = SDraw(layer)
    kicker(d, 64, 88, "05 · STUDIO UI IN BRAVE · CONNECTED TO THE LIVE GATEWAY", ACID)
    d.text((64, 110), "The same pipeline, in Brave.", font=font("sans_sb", 35), fill=PAPER)
    d.text((64, 151), "Real Brave screenshots captured during a live run in the local studio UI.", font=font("sans", 16), fill=MUTED)

    t_pre = word_time(5, "Pre-flight")
    p1 = word_time(5, "After") - 0.25
    p2 = word_time(5, "six") - 0.32
    w_shot, h_shot = 616, 438
    aspect = w_shot / h_shot
    out_px = (int(round(w_shot * S)), int(round(h_shot * S)))

    def cr(x, y, w):
        return (x, y, x + w, y + w / aspect)

    # crop windows (source coordinates in 1100x780 screenshots)
    c0s, c0m, c0e = cr(0, 0, 1100), cr(16, 120, 668), cr(30, 150, 620)
    c1s, c1e = cr(300, 12, 800), cr(350, 32, 735)
    c2s, c2e = cr(290, 20, 810), cr(300, 32, 800)
    shots = ["brave/brave-01-uploaded.png", "brave/brave-02-streaming.png", "brave/brave-03-complete.png"]

    def lerp_crop(a, b, u):
        return tuple(lerp(a[i], b[i], u) for i in range(4))

    if t < p1:
        phase = 0
        z_end = t_pre + 0.55
        if t <= z_end:
            crop = lerp_crop(c0s, c0m, ease_in_out(clamp01(t / max(0.01, z_end))))
        else:
            u = clamp01((t - z_end) / max(0.01, p1 - z_end))
            crop = lerp_crop(c0m, c0e, u)
    elif t < p2:
        phase = 1
        u = clamp01((t - p1) / max(0.01, p2 - p1))
        crop = lerp_crop(c1s, c1e, ease_in_out(u))
    else:
        phase = 2
        u = clamp01((t - p2) / max(0.01, dur - p2))
        crop = lerp_crop(c2s, c2e, ease_in_out(u))

    sx, sy = 68, 222

    def render_crop(shot_name, cp):
        src = load_img(shot_name)
        iw, ih = src.size
        box = (max(0.0, min(cp[0], iw - 1)), max(0.0, min(cp[1], ih - 1)),
               min(float(iw), max(1.0, cp[2])), min(float(ih), max(1.0, cp[3])))
        return src.resize(out_px, Image.LANCZOS, box=box)

    cur = render_crop(shots[phase], crop)
    alpha = 1.0
    trans_len = 0.28
    if phase == 1 and (t - p1) < trans_len:
        alpha = smoothstep((t - p1) / trans_len)
        prev = render_crop(shots[0], c0e)
        cur = Image.blend(prev, cur, alpha)
    elif phase == 2 and (t - p2) < trans_len:
        alpha = smoothstep((t - p2) / trans_len)
        prev = render_crop(shots[1], c1e)
        cur = Image.blend(prev, cur, alpha)

    # browser frame
    fx, fy, fw, fh = 56, 182, 640, 490
    panel(d, fx, fy, fw, fh, radius=14, fill=(18, 18, 16), outline=BORDER)
    d.rounded_rectangle((fx, fy, fx + fw, fy + 30), radius=14, fill=(25, 24, 21))
    d.rectangle((fx, fy + 14, fx + fw, fy + 30), fill=(25, 24, 21))
    d.line((fx, fy + 30, fx + fw, fy + 30), fill=BORDER_SOFT)
    for i, c in enumerate([(255, 100, 90), (255, 196, 84), (140, 200, 90)]):
        d.ellipse((fx + 14 + i * 16, fy + 10, fx + 23 + i * 16, fy + 19), fill=c)
    d.text((fx + 68, fy + 8), "Brave Browser  ·  localhost:3000  ·  FitProof Studio", font=font("mono", 10), fill=MUTED)
    badge = "BRAVE · CONNECTED LIVE"
    bw = text_w(d, badge, font("mono_b", 9))
    if int(t * 2.0) % 2 == 0:
        d.ellipse((fx + fw - bw - 28, fy + 11, fx + fw - bw - 20, fy + 19), fill=ACID)
    d.text((fx + fw - 16, fy + 8), badge, font=font("mono_b", 9), fill=ACID, anchor="ra")
    paste_fitted(layer, cur, sx, sy, w_shot, h_shot, radius=8)
    edge_fade(layer, sx, sy, w_shot, h_shot, left=(16 if phase == 0 and alpha >= 1.0 else 38), strength=240)

    # highlight focus areas mapped from source screenshot coords
    def map_rect(rect, cp):
        x0, y0, x1, y1 = rect
        scale = w_shot / (cp[2] - cp[0])
        mx0 = sx + (x0 - cp[0]) * scale
        my0 = sy + (y0 - cp[1]) * scale
        mx1 = sx + (x1 - cp[0]) * scale
        my1 = sy + (y1 - cp[1]) * scale
        # clip to content area
        cx0, cy0 = max(mx0, sx), max(my0, sy)
        cx1, cy1 = min(mx1, sx + w_shot), min(my1, sy + h_shot)
        return cx0, cy0, cx1 - cx0, cy1 - cy0, (mx0 >= sx - 2 and mx1 <= sx + w_shot + 2 and my0 >= sy - 2 and my1 <= sy + h_shot + 2)

    pulse = 0.5 + 0.5 * math.sin(t * 3.0)
    if alpha >= 1.0:
        if phase == 0:
            a_hi = smoothstep((t - (t_pre - 0.25)) / 0.4)
            if a_hi > 0.05:
                for rect in [(212, 192, 311, 220), (485, 192, 585, 220)]:
                    mx, my, mw, mh, inside = map_rect(rect, crop)
                    if mw > 8 and mh > 6:
                        glow_rect(layer, mx - 3, my - 3, mw + 6, mh + 6, radius=7, color=ACID,
                                  alpha=(120 + 90 * pulse) * a_hi, width=1.6)
        elif phase == 1:
            mx, my, mw, mh, inside = map_rect((634, 64, 1046, 424), crop)
            if mw > 20 and mh > 20:
                glow_rect(layer, mx - 3, my - 3, mw + 6, mh + 6, radius=14, color=ACID,
                          alpha=110 + 80 * pulse, width=2)
        elif phase == 2:
            mx, my, mw, mh, inside = map_rect((647, 437, 1030, 514), crop)
            if mw > 20 and mh > 12:
                glow_rect(layer, mx - 3, my - 3, mw + 6, mh + 6, radius=10, color=ACID,
                          alpha=120 + 90 * pulse, width=2)

    # right rail
    rx = 720
    d.text((rx, 186), "LIVE RUN IN BRAVE  ·  WHAT HAPPENED", font=font("mono_b", 11), fill=MUTED)
    steps = [
        ("1", "PRE-FLIGHT  ·  1.07 s", "Both photos stay metadata-free in the browser; title builder set Blue Chambray Relaxed Shirt."),
        ("2", "GENERATE  ·  LIVE SSE", "Consent checked manually. The stream shows real upload, queue, and polling stages."),
        ("3", "COMPLETE  ·  6.33 s SERVER", "Upload 0.67 s · Gen 5.66 s · Server 6.33 s · Wall 6.34 s."),
    ]
    phase_starts = [0.0, p1, p2]
    phase_ends = [p1, p2, dur]
    y = 218
    for i, (num, head, body_txt) in enumerate(steps):
        active = (i == phase)
        h = 112
        fill = (24, 27, 18) if active else PANEL
        outline = ACID if active else BORDER_SOFT
        panel(d, rx, y, 504, h, radius=14, fill=fill, outline=outline, width=1)
        cx, cy = rx + 30, y + 34
        d.ellipse((cx - 15, cy - 15, cx + 15, cy + 15), fill=(ACID if active else (38, 37, 32)))
        d.text((cx, cy), num, font=font("mono_b", 14), fill=(INK if active else MUTED), anchor="mm")
        d.text((rx + 58, y + 20), head, font=font("mono_b", 13), fill=(ACID if active else MUTED))
        for j, ln in enumerate(wrap_text(d, body_txt, font("sans", 15), 502 - 72)):
            d.text((rx + 58, y + 46 + j * 21), ln, font=font("sans", 15), fill=(PAPER if active else DIM))
        if active:
            prog = clamp01((t - phase_starts[i]) / max(0.01, phase_ends[i] - phase_starts[i]))
            d.rounded_rectangle((rx, y + h - 2, rx + 504 * prog, y + h), radius=2, fill=ACID)
        y += h + 12
    pill(d, rx, 606, "PRE-FLIGHT 1.07 s", font("mono_b", 10), fg=ACID, outline=ACID, pad_x=11, pad_y=7)
    pill(d, rx + 166, 606, "SERVER 6.33 s", font("mono_b", 10), fg=PAPER, outline=BORDER, pad_x=11, pad_y=7)
    pill(d, rx + 310, 606, "1 CREDIT USED", font("mono_b", 10), fg=PAPER, outline=BORDER, pad_x=11, pad_y=7)


# ---------------------------------------------------------------------------
# Scene 7 - Proof & telemetry
# ---------------------------------------------------------------------------
def scene7(layer, t, dur):
    d = SDraw(layer)
    kicker(d, 64, 88, "06 · PROOF & TELEMETRY", ACID)
    d.text((64, 110), "The dashboard agrees: live.", font=font("sans_sb", 35), fill=PAPER)
    d.text((64, 151), "On-screen telemetry and gateway stats after two real live runs in Brave.", font=font("sans", 16), fill=MUTED)

    # tall crop of the result / telemetry column from the real Brave screenshot
    fx, fy, fw, fh = 56, 174, 380, 448
    panel(d, fx, fy, fw, fh, radius=14, fill=(18, 18, 16), outline=BORDER)
    d.rounded_rectangle((fx, fy, fx + fw, fy + 30), radius=14, fill=(25, 24, 21))
    d.rectangle((fx, fy + 12, fx + fw, fy + 30), fill=(25, 24, 21))
    for i, c in enumerate([(255, 100, 90), (255, 196, 84), (140, 200, 90)]):
        d.ellipse((fx + 12 + i * 15, fy + 9, fx + 21 + i * 15, fy + 18), fill=c)
    d.text((fx + 62, fy + 7), "Brave  ·  result telemetry", font=font("mono", 10), fill=MUTED)
    sx, sy, sw, sh = fx + 10, fy + 38, fw - 20, fh - 48  # 66, 212, 360, 400
    aspect = sw / sh
    src_x0, src_y0, src_w = 650, 292, 400
    crop = (src_x0, src_y0, src_x0 + src_w, src_y0 + src_w / aspect)
    shot = load_img("brave/brave-04-telemetry.png").resize((int(round(sw * S)), int(round(sh * S))), Image.LANCZOS, box=crop)
    paste_fitted(layer, shot, sx, sy, sw, sh, radius=6)
    # highlight telemetry block (credits_used / credits_remaining / is_demo / timings)
    pulse = 0.5 + 0.5 * math.sin(t * 3.0)
    rx0, ry0, rx1, ry1 = 650, 598, 1034, 668
    scale = sw / (crop[2] - crop[0])
    hx = sx + (rx0 - crop[0]) * scale
    hy = sy + (ry0 - crop[1]) * scale
    hw = (rx1 - rx0) * scale
    hh = (ry1 - ry0) * scale
    vis = smoothstep((t - 0.7) / 0.5)
    if vis > 0.02:
        glow_rect(layer, hx - 3, hy - 3, hw + 6, hh + 6, radius=8, color=ACID, alpha=(130 + 90 * pulse) * vis, width=2)

    # per-run telemetry tiles next to the browser proof
    tx, ty = 452, 178
    d.text((tx, ty), "ON-SCREEN TELEMETRY", font=font("mono_b", 10), fill=MUTED)
    tiles = [
        ("IS_DEMO", "false", ACID, True),
        ("CREDITS USED", "1", PAPER, False),
        ("CREDITS REMAINING", "98", PAPER, False),
        ("TOTAL TIME", "6.33 s", PAPER, False),
    ]
    ty0 = ty + 22
    for i, (lbl, val, col, accent) in enumerate(tiles):
        y = ty0 + i * 92
        a = ease_out((t - 0.35 - i * 0.12) / 0.5)
        if a <= 0:
            d.rounded_rectangle((tx, y, tx + 162, y + 82), radius=12, fill=(18, 18, 16), outline=BORDER_SOFT)
            continue
        panel(d, tx, y, 162, 82, radius=12, fill=(22, 24, 18) if accent else PANEL, outline=(ACID_SOFT if accent else BORDER))
        d.text((tx + 14, y + 12), lbl, font=font("mono_b", 8.5), fill=MUTED)
        d.text((tx + 14, y + 32), val, font=font("sans_sb", 26), fill=(col if a >= 0.8 else MUTED))
    pill(d, tx, ty0 + 4 * 92 + 2, "LINK EXPIRES ~24 H", font("mono_b", 9.5), fg=AMBER, outline=(120, 96, 45), pad_x=10, pad_y=7)
    d.text((tx, ty0 + 4 * 92 + 42), "Result link returned by Clothsy", font=font("sans", 11), fill=DIM)

    d.text((fx, fy + fh + 10), "\"is_demo\": false  ·  credits_used 1  ·  credits_remaining 98  ·  link expires ~24 h",
           font=font("mono_b", 11), fill=ACID)
    d.text((56, 654), 'GET /api/stats  {"mode":"live","total_requests":3,"live_runs":2,"demo_runs":0,"credits_used":2,"credits_remaining":98}',
           font=font("mono", 9.5), fill=DIM)

    stats = [
        ("LIVE RUNS", "2", "", "real Clothsy calls", True),
        ("DEMO RUNS", "0", "", "none in this run", False),
        ("CREDITS USED", "2", "", "1 per successful try-on", False),
        ("CREDITS REMAINING", "98", "", "from 100 at start", True),
        ("AVG GENERATION", "5.76", "s", "across both live runs", False),
        ("AVG PRE-FLIGHT", "1.07", "s", "measured in browser", False),
    ]
    gx, gy, cw, ch = 646, 180, 281, 100
    for i, (lbl, val, unit, sub, accent) in enumerate(stats):
        r, c = divmod(i, 2)
        x = gx + c * (cw + 16)
        y = gy + r * (ch + 14)
        panel(d, x, y, cw, ch, radius=14, fill=(22, 24, 18) if accent else PANEL, outline=(ACID_SOFT if accent else BORDER))
        d.text((x + 18, y + 12), lbl, font=font("mono_b", 10), fill=MUTED)
        prog = ease_out((t - 0.45 - i * 0.1) / 0.9)
        if "." in val:
            txt = f"{float(val) * prog:.2f}"
        else:
            txt = str(int(round(int(val) * prog)))
        vf = font("sans_sb", 36)
        d.text((x + 18, y + 34), txt, font=vf, fill=(ACID if accent else PAPER))
        if unit:
            tw = text_w(d, txt, vf)
            d.text((x + 18 + tw + 8, y + 52), unit, font=font("mono_b", 13), fill=MUTED)
        d.text((x + 18, y + 80), sub, font=font("sans", 11.5), fill=DIM)

    by = gy + 3 * ch + 2 * 14 + 12
    panel(d, gx, by, 578, 92, radius=14, fill=(18, 22, 15), outline=(70, 88, 36))
    d.text((gx + 18, by + 12), "AVERAGE BREAKDOWN", font=font("mono_b", 10), fill=MUTED)
    items = [("UPLOAD", "1.66 s"), ("GENERATION", "5.76 s"), ("AVG TOTAL · 3 REQS", "5.50 s"), ("MODE", "live")]
    xs = gx + 18
    for label, val in items:
        d.text((xs, by + 34), val, font=font("mono_b", 18), fill=ACID if label == "MODE" else PAPER)
        d.text((xs, by + 64), label, font=font("mono", 8.5), fill=DIM)
        xs += 142


# ---------------------------------------------------------------------------
# Scene 8 - Honest deployment status + outro
# ---------------------------------------------------------------------------
def scene8(layer, t, dur):
    d = SDraw(layer)
    switch = word_time(7, "FitProof") - 0.32
    if t < switch:
        kicker(d, 64, 96, "07 · HONEST DEPLOYMENT STATUS", ACID)
        d.text((64, 120), "Same code. One env var away on Render.", font=font("sans_sb", 36), fill=PAPER)
        d.text((64, 166), "No repo changes and no hardcoded keys. The verification ran on the local live gateway.", font=font("sans", 17), fill=MUTED)
        x, y, w, h = 64, 226, 552, 250
        panel(d, x, y, w, h, radius=16, fill=PANEL, outline=(92, 78, 60))
        d.text((x + 26, y + 22), "HOSTED  ·  RENDER", font=font("mono_b", 12), fill=MUTED)
        pill(d, x + w - 170, y + 18, "NOT YET FLIPPED", font("mono_b", 10), fg=AMBER, outline=AMBER, pad_x=12, pad_y=6)
        d.text((x + 26, y + 64), "GET /healthz", font=font("mono", 13), fill=DIM)
        d.text((x + 26, y + 88), 'mode: "demo"', font=font("mono_b", 29), fill=PAPER)
        for j, ln in enumerate(wrap_text(d, "The Render service fitproof-api still needs CLOTHSY_API_KEY set in its dashboard before the hosted deployment flips from demo to live.", font("sans", 15), w - 52)):
            d.text((x + 26, y + 142 + j * 22), ln, font=font("sans", 15), fill=MUTED)
        d.text((x + 26, y + h - 34), "fitproof-api-dezq.onrender.com", font=font("mono", 11), fill=DIM)

        x2 = 640
        panel(d, x2, y, w, h, radius=16, fill=(22, 26, 16), outline=ACID_SOFT)
        d.text((x2 + 26, y + 22), "LOCAL  ·  LIVE GATEWAY", font=font("mono_b", 12), fill=MUTED)
        pill(d, x2 + w - 160, y + 18, "VERIFIED LIVE", font("mono_b", 10), fg=ACID, outline=ACID, pad_x=12, pad_y=6, dot=True)
        d.text((x2 + 26, y + 64), "GET /healthz", font=font("mono", 13), fill=DIM)
        d.text((x2 + 26, y + 88), 'mode: "live"', font=font("mono_b", 29), fill=ACID)
        for j, ln in enumerate(wrap_text(d, "Two real live try-ons completed in Brave, plus one upstream rejection with zero credits spent. Balance went from 100 to 98 credits.", font("sans", 15), w - 52)):
            d.text((x2 + 26, y + 142 + j * 22), ln, font=font("sans", 15), fill=MUTED)
        d.text((x2 + 26, y + h - 34), "localhost:8099  ·  existing build  ·  Go API + Next.js UI in Brave", font=font("mono", 11), fill=DIM)

        panel(d, 64, 502, 1128, 70, radius=14, fill=(18, 18, 16), outline=BORDER_SOFT)
        d.ellipse((88, 530, 96, 538), fill=ACID)
        d.text((110, 522), "To flip the hosted deployment: set CLOTHSY_API_KEY on Render, confirm mode live, then rerun check-live --require-live.",
               font=font("mono", 12), fill=MUTED)
        pill(d, 64, 594, "ZERO NEW DEPENDENCIES", font("mono_b", 10), fg=MUTED, outline=BORDER, pad_x=12, pad_y=7)
        pill(d, 300, 594, "NO SECRETS IN REPO", font("mono_b", 10), fg=MUTED, outline=BORDER, pad_x=12, pad_y=7)
        pill(d, 512, 594, "CODE UNCHANGED", font("mono_b", 10), fg=MUTED, outline=BORDER, pad_x=12, pad_y=7)
    else:
        t2 = t - switch
        a = ease_out(t2 / 0.5)
        # subtle radial glow behind title
        d.text((LW // 2, 206 - int((1 - a) * 8)), "FITPROOF STUDIO", font=font("mono_b", 15), fill=ACID, anchor="ma")
        d.line((LW // 2 - 34, 236, LW // 2 + 34, 236), fill=ACID, width=2)
        d.text((LW // 2, 270 - int((1 - a) * 8)), "Try it on", font=font("sans_l", 62), fill=PAPER, anchor="ma")
        f1 = font("serif_i", 68)
        f2 = font("sans_l", 62)
        w_before = text_w(d, "before ", f1)
        w_rest = text_w(d, "you check out.", f2)
        start_x = LW // 2 - (w_before + w_rest) / 2
        baseline = 414
        d.text((start_x, baseline), "before ", font=f1, fill=ACID, anchor="ls")
        d.text((start_x + w_before, baseline), "you check out.", font=f2, fill=PAPER, anchor="ls")
        d.text((LW // 2, 454), "Verified live in Brave  ·  2 live try-ons  ·  98 credits remaining", font=font("sans", 18), fill=MUTED, anchor="ma")
        url = "fitproof-studio.vercel.app"
        f = font("mono_b", 17)
        tw = text_w(d, url, f)
        px = (LW - (tw + 56)) // 2
        pulse = 0.5 + 0.5 * math.sin(t * 2.4)
        glow_rect(layer, px, 506, tw + 56, 50, radius=25, color=ACID, alpha=35 + 35 * pulse, width=2)
        d.rounded_rectangle((px, 506, px + tw + 56, 556), radius=25, fill=(22, 26, 16), outline=ACID, width=1)
        d.text((LW // 2, 522), url, font=f, fill=ACID, anchor="ma")
        d.text((LW // 2, 588), "Local live gateway verification  ·  Jan 1, 2027  ·  real result, not a simulation", font=font("mono", 11), fill=DIM, anchor="ma")
        ia = ease_out(t2 / 0.6)
        off = int((1 - ia) * 18)
        paste_img(layer, load_img("person-a.jpg"), 118, 250 + off, 118, 176, radius=14, border=BORDER, alpha=ia)
        d.text((118, 434 + off), "INPUT", font=font("mono_b", 9), fill=DIM)
        paste_img(layer, load_img("result-brave-ui.jpg"), LW - 118 - 118, 250 + off, 118, 176, radius=14, border=ACID, alpha=ia)
        d.text((LW - 118 - 118, 434 + off), "REAL OUTPUT", font=font("mono_b", 9), fill=ACID)


SCENE_FUNCS = [scene1, scene2, scene3, scene4, scene5, scene6, scene7, scene8]


def render_frame(idx, t):
    layer = Image.new("RGBA", (PW, PH), (0, 0, 0, 0))
    dur = SCENE_DURS[idx]
    SCENE_FUNCS[idx](layer, t, dur)
    chrome(layer, idx, t, dur)
    frame = Image.alpha_composite(BG, layer).convert("RGB")
    fade = 0.0
    if t < 0.32:
        fade = 1 - ease_out(t / 0.32)
    elif t > dur - 0.32:
        fade = ease_out((t - (dur - 0.32)) / 0.32) * 0.94
    if fade > 0.001:
        frame = Image.blend(frame, INK_RGB, fade)
    return frame


def main():
    args = sys.argv[1:]
    preview = "--preview" in args
    times = None
    if "--times" in args:
        times = [float(x) for x in args[args.index("--times") + 1].split(",")]
    out = OUT_MP4
    for a in args:
        if not a.startswith("--") and not a[0].isdigit():
            out = a
    if preview:
        os.makedirs(PREVIEW_DIR, exist_ok=True)
        if times:
            jobs = [(None, t) for t in times]
        else:
            jobs = []
            for idx, dur in enumerate(SCENE_DURS):
                jobs.append((idx, dur * 0.45))
                jobs.append((idx, dur * 0.85))
        for idx, gt in jobs:
            if idx is None:
                acc = 0.0
                for i, d in enumerate(SCENE_DURS):
                    if gt < acc + d:
                        idx = i
                        lt = gt - acc
                        break
                    acc += d
            else:
                lt = gt
            im = render_frame(idx, lt)
            name = f"global-{gt:06.2f}.png" if times else f"scene{idx + 1}-{int(round(gt / SCENE_DURS[idx] * 100)):02d}.png"
            p = os.path.join(PREVIEW_DIR, name)
            im.save(p)
            print(p, "scene", idx + 1, "local_t", round(lt, 2))
        return

    frames_per_scene = [sc["frames"] for sc in SCENES]
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    cmd = [
        ffmpeg, "-y", "-loglevel", "error",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{PW}x{PH}", "-r", str(FPS), "-i", "-",
        "-i", MIX_WAV,
        "-i", SRT,
        "-map", "0:v:0", "-map", "1:a:0", "-map", "2:s:0",
        "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p",
        "-profile:v", "high", "-level", "4.2", "-movflags", "+faststart",
        "-af", "loudnorm=I=-16:TP=-1.5:LRA=11",
        "-c:a", "aac", "-b:a", "192k", "-ar", "44100", "-ac", "2",
        "-c:s", "mov_text", "-metadata:s:s:0", "language=eng", "-metadata:s:s:0", "title=English captions",
        "-metadata", "title=FitProof Studio - Live verification in Brave",
        "-metadata", "comment=Real live Clothsy try-ons via the FitProof Studio gateway; no secret material shown.",
        out,
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    total_frames = sum(frames_per_scene)
    done = 0
    try:
        for idx, nframes in enumerate(frames_per_scene):
            for f in range(nframes):
                frame = render_frame(idx, f / FPS)
                proc.stdin.write(frame.tobytes())
                done += 1
            print(f"scene {idx + 1}/{N} done ({done}/{total_frames} frames)", flush=True)
    finally:
        try:
            proc.stdin.close()
        except Exception:
            pass
        err = proc.stderr.read().decode("utf-8", "replace")
        rc = proc.wait()
        if rc != 0:
            print("ffmpeg failed:", err, file=sys.stderr)
            sys.exit(rc)
        if err.strip():
            print("ffmpeg:", err.strip()[:500], file=sys.stderr)
    print("WROTE", out, "duration", round(TOTAL_DUR, 2))


if __name__ == "__main__":
    main()
