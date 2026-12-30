"""Generates the Ciel installer branding bitmaps (NSIS MUI2, 24-bit BMP).

Run from anywhere with Pillow + numpy available:
    python src-tauri/installer/art/make_art.py

Outputs:
    header.bmp   300 x 114  (MUI header image on inner pages / uninstaller)
    sidebar.bmp  328 x 628 (MUI welcome + finish page sidebar)

art/README.md records the palette and rules; the BMPs are committed.
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]  # Ciel/  (art -> installer -> src-tauri -> repo)
ICON = REPO / "icons" / "icon.png"
if not ICON.exists():
    ICON = REPO.parent / "src-tauri" / "icons" / "icon.png"

F_LATIN_BOLD = r"C:\Windows\Fonts\segoeuib.ttf"
F_CJK = r"C:\Windows\Fonts\msyh.ttc"

# Palette shared with README / hooks.nsh (MUI_BGCOLOR = 141927).
HEADER_BG = (20, 25, 39)         # 141927
HEADER_INK = (242, 245, 251)      # F2F5FB
ACCENT = (124, 147, 232)          # 7C93E8
ACCENT_SOFT = (157, 176, 240)     # 9DB0F0
TEXT = (238, 243, 255)            # EEF3FF
TEXT_DIM = (158, 174, 226)


def gradient(w: int, h: int, top, bottom, glows=()):
    yy = np.linspace(0.0, 1.0, h)[:, None]
    arr = np.zeros((h, w, 3), dtype=np.float64)
    for c in range(3):
        arr[..., c] = top[c] * (1.0 - yy) + bottom[c] * yy
    xs = np.arange(w)[None, :]
    ys = np.arange(h)[:, None]
    for gx, gy, radius, color, strength in glows:
        d = np.sqrt((xs - gx * w) ** 2 + (ys - gy * h) ** 2) / h
        a = np.exp(-(d / radius) ** 2 * 2.2) * strength
        for c in range(3):
            arr[..., c] = arr[..., c] * (1.0 - a) + color[c] * a
    return Image.fromarray(np.clip(arr, 0, 255).astype(np.uint8), "RGB").convert("RGBA")


def tracked(draw: ImageDraw.ImageDraw, cx: float, cy: float, text: str, font, fill, tracking: float):
    widths = [draw.textlength(ch, font=font) for ch in text]
    total = sum(widths) + tracking * max(0, len(text) - 1)
    x = cx - total / 2.0
    for ch, width in zip(text, widths):
        draw.text((x, cy), ch, font=font, fill=fill, anchor="lm")
        x += width + tracking


def sidebar():
    S = 3
    W, H = 164, 314
    w, h = W * S, H * S
    base = gradient(
        w, h,
        top=(20, 25, 39), bottom=(12, 13, 18),
        glows=[(0.50, 0.235, 0.62, (84, 106, 226), 0.40),
               (0.50, 0.88, 0.55, (64, 84, 190), 0.14)],
    )
    # Decorative concentric arcs behind the mark, plus sparse specks.
    deco = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    dd = ImageDraw.Draw(deco)
    cx, cy = w / 2, 0.235 * h
    for r, a in ((72, 30), (98, 20), (124, 12)):
        dd.ellipse((cx - r * S, cy - r * S, cx + r * S, cy + r * S), outline=ACCENT + (a,), width=max(1, S // 2 + 1))
    rng = np.random.default_rng(20261230)
    for _ in range(26):
        x = rng.uniform(10, W - 10) * S
        y = rng.uniform(10, 200) * S
        r = rng.uniform(0.5, 1.25) * S
        al = int(rng.uniform(30, 95))
        dd.ellipse((x - r, y - r, x + r, y + r), fill=(180, 195, 255, al))
    base = Image.alpha_composite(base, deco)

    # Logo mark: icon.png already carries its own disc + ring.
    icon = Image.open(ICON).convert("RGBA").resize((82 * S, 82 * S), Image.LANCZOS)
    halo = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    hd = ImageDraw.Draw(halo)
    hd.ellipse((cx - 58 * S, cy - 58 * S, cx + 58 * S, cy + 58 * S), fill=(120, 143, 240, 22))
    halo = halo.filter(ImageFilter.GaussianBlur(5 * S))
    base = Image.alpha_composite(base, halo)
    base.alpha_composite(icon, (int(cx - 41 * S), int(cy - 41 * S)))

    draw = ImageDraw.Draw(base)
    # Wordmark.
    font_word = ImageFont.truetype(F_LATIN_BOLD, 28 * S)
    tracked(draw, cx, 141 * S, "Ciel", font_word, TEXT + (255,), 1.4 * S)
    # Accent rule.
    draw.rounded_rectangle((cx - 12 * S, 170 * S, cx + 12 * S, 172.4 * S), radius=1.2 * S, fill=ACCENT_SOFT + (235,))
    # Mania lanes motif (decorative, subtle).
    lane_w, gap, n = 18, 3, 4
    total = n * lane_w + (n - 1) * gap
    lx0 = (W - total) / 2
    lane_top = 202
    lane_h = 78
    motif = Image.new("RGBA", (w, h), (0, 0, 0, 0))
    md = ImageDraw.Draw(motif)
    for i in range(n):
        x = lx0 + i * (lane_w + gap)
        md.rounded_rectangle((x * S, lane_top * S, (x + lane_w) * S, (lane_top + lane_h) * S),
                             radius=6 * S, fill=(124, 147, 232, 24))
    notes = [
        (0, [(10, "pill"), (27, "pill"), (40, "hold", 18)]),
        (1, [(2, "hold", 22), (44, "pill"), (58, "pill")]),
        (2, [(14, "pill"), (30, "hold", 22), (62, "pill")]),
        (3, [(6, "pill"), (22, "pill"), (38, "pill"), (52, "hold", 14)]),
    ]
    for lane, items in notes:
        x = lx0 + lane * (lane_w + gap)
        for item in items:
            y, kind = item[0], item[1]
            if kind == "pill":
                md.rounded_rectangle(((x + 1.5) * S, (lane_top + y) * S, (x + lane_w - 1.5) * S, (lane_top + y + 8) * S),
                                     radius=2 * S, fill=(TEXT if lane in (0, 3) else ACCENT_SOFT) + (225,))
            else:
                length = item[2]
                md.rounded_rectangle(((x + 2) * S, (lane_top + y) * S, (x + lane_w - 2) * S, (lane_top + y + length) * S),
                                     radius=2 * S, fill=ACCENT + (105,))
                # head at the bottom end
                md.rounded_rectangle(((x + 1.5) * S, (lane_top + y + length - 4) * S, (x + lane_w - 1.5) * S, (lane_top + y + length + 4) * S),
                                     radius=2 * S, fill=ACCENT_SOFT + (235,))
    base = Image.alpha_composite(base, motif)

    return base.convert("RGB").resize((W * 2, H * 2), Image.LANCZOS)


def header():
    S = 4
    W, H = 150, 57
    w, h = W * S, H * S
    # Flat background so the bitmap melts into the MUI header bar (MUI_BGCOLOR 141927).
    base = gradient(w, h, top=HEADER_BG, bottom=HEADER_BG,
                    glows=[(0.50, 0.48, 0.55, (150, 170, 255), 0.08)])
    draw = ImageDraw.Draw(base)
    icon = Image.open(ICON).convert("RGBA").resize((28 * S, 28 * S), Image.LANCZOS)
    font_word = ImageFont.truetype(F_LATIN_BOLD, 16 * S)
    word_w = draw.textlength("Ciel", font=font_word)
    total = 28 * S + 7 * S + word_w
    x0 = (w - total) / 2
    base.alpha_composite(icon, (int(x0), int((h - 28 * S) / 2)))
    tx = x0 + 35 * S
    draw.text((tx, h / 2 - 1.5 * S), "Ciel", font=font_word, fill=HEADER_INK + (255,), anchor="lm")
    # Small accent underline under the wordmark.
    draw.rounded_rectangle((tx, h / 2 + 11 * S, tx + 18 * S, h / 2 + 13 * S), radius=1 * S, fill=ACCENT + (235,))
    return base.convert("RGB").resize((W * 2, H * 2), Image.LANCZOS)


if __name__ == "__main__":
    header().save(HERE / "header.bmp", "BMP")
    sidebar().save(HERE / "sidebar.bmp", "BMP")
    print("wrote", HERE / "header.bmp", HERE / "sidebar.bmp")
