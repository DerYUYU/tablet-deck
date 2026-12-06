"""Tray-Symbol zeichnen: Controller-Glyphe oben, Akkuzahl darunter."""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

import akku

ASSETS = Path(__file__).resolve().parent / "assets"
GLYPH_SIZES = (16, 20, 24, 32)
COLORS = {"white": (255, 255, 255, 255), "red": (255, 99, 110, 255), "green": (108, 203, 95, 255)}


def _font(px):
    try:
        f = ImageFont.truetype("SegUIVar.ttf", px)  # Segoe UI Variable, Windows 11
        f.set_variation_by_axes([600, min(36, px)])  # Semibold, optische Größe
    except OSError:
        f = ImageFont.truetype("segoeuib.ttf", px)
    return f


def _ink(char, font):
    """Tatsächliche Pixelbox einer Ziffer; textbbox ist je Ziffer 1 px zu breit."""
    m = Image.new("L", (4 * font.size, 2 * font.size))
    ImageDraw.Draw(m).text((font.size, 0), char, font=font, fill=255)
    left, top, right, bottom = m.getbbox()
    return left - font.size, top, right - font.size, bottom


def _draw_number(img, text, top, color):
    """Zahl so groß wie möglich unterhalb von top. Zweistellige Werte immer in
    derselben Größe, 100 ohne Ziffernabstand, damit sie in 16 px lesbar bleibt."""
    size = img.width
    width, height = size, size - top
    ref, gap = (text, 0) if len(text) > 2 else ("88", 1)
    for px in range(2 * size, 5, -1):
        font = _font(px)
        boxes = [_ink(c, font) for c in ref]
        ink_top, ink_bottom = min(b[1] for b in boxes), max(b[3] for b in boxes)
        if sum(b[2] - b[0] for b in boxes) + gap * (len(ref) - 1) <= width and ink_bottom - ink_top <= height:
            break
    boxes = [_ink(c, font) for c in text]
    x = (width - sum(b[2] - b[0] for b in boxes) - gap * (len(text) - 1)) // 2
    y = top + (height - (ink_bottom - ink_top)) // 2 - ink_top
    draw = ImageDraw.Draw(img)
    for char, box in zip(text, boxes):
        draw.text((x - box[0], y), char, font=font, fill=color)
        x += box[2] - box[0] + gap


def render(battery: akku.Battery, size: int = 16) -> Image.Image:
    glyph_size = min(GLYPH_SIZES, key=lambda s: abs(s - size))
    glyph = Image.open(ASSETS / f"controller_{glyph_size}.png").convert("RGBA")
    if glyph_size != size:
        glyph = glyph.resize((round(glyph.width * size / glyph_size), round(glyph.height * size / glyph_size)), Image.LANCZOS)
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    img.alpha_composite(glyph, ((size - glyph.width) // 2, 0))
    _draw_number(img, str(battery.percent), glyph.height + 1, COLORS[akku.number_color(battery)])
    return img


def refresh(icon, battery: akku.Battery | None, size: int = 16):
    """Ohne Controller ausblenden, sonst Bild und Tooltip setzen und einblenden."""
    if battery is None:
        icon.visible = False
        return
    icon.icon = render(battery, size)
    icon.title = akku.tooltip(battery)
    icon.visible = True
