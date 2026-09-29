import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import tray_symbol  # noqa: E402
from akku import Battery  # noqa: E402


class FakeIcon:
    """Merkt sich, was refresh am pystray-Symbol setzt."""

    def __init__(self):
        self.visible = False
        self.icon = None
        self.title = ""


def bat(percent, charging=False):
    return Battery(percent, charging, False, "Bluetooth")


def test_hidden_without_controller():
    icon = FakeIcon()
    icon.visible = True
    tray_symbol.refresh(icon, None)
    assert icon.visible is False


def test_shown_with_controller():
    icon = FakeIcon()
    tray_symbol.refresh(icon, bat(35))
    assert icon.visible is True
    assert icon.title == "DualSense: 35 %, lädt nicht, Bluetooth"
    assert icon.icon.size == (16, 16)


def test_hide_and_show_repeatedly():
    icon = FakeIcon()
    for battery in [bat(45), None, bat(45), None, None, bat(15)]:
        tray_symbol.refresh(icon, battery)
        assert icon.visible is (battery is not None)
    assert icon.title.startswith("DualSense: 15 %")


def colors_in_number(img, glyph_height):
    """Deckende Pixelfarben im Zahlenbereich unterhalb der Glyphe."""
    number = img.crop((0, glyph_height + 1, img.width, img.height))
    return {px[:3] for px in number.getdata() if px[3] == 255}


@pytest.mark.parametrize("battery, color", [
    (bat(85), "white"), (bat(15), "red"), (bat(45, charging=True), "green"),
])
def test_number_color_in_image(battery, color):
    img = tray_symbol.render(battery)
    assert colors_in_number(img, 6) == {tray_symbol.COLORS[color][:3]}


def test_glyph_on_top_is_white():
    img = tray_symbol.render(bat(15))
    top = {px[:3] for px in img.crop((0, 0, 16, 6)).getdata() if px[3] == 255}
    assert top == {(255, 255, 255)}


@pytest.mark.parametrize("percent", [5, 45, 88, 100])
@pytest.mark.parametrize("size", [16, 20, 24, 32])
def test_number_fits_below_glyph(percent, size):
    img = tray_symbol.render(bat(percent), size)
    alpha = img.getchannel("A")
    assert img.size == (size, size)
    glyph_bottom = next(y for y in range(size - 1, -1, -1)
                        if any(alpha.getpixel((x, y)) for x in range(size)) and y < size // 2)
    number_rows = [y for y in range(glyph_bottom + 1, size) if any(alpha.getpixel((x, y)) for x in range(size))]
    assert number_rows, "Zahl fehlt"
    assert len(number_rows) >= size // 2 - 1   # Zahl nutzt die untere Hälfte


def test_100_as_large_as_possible_in_16px():
    alpha = tray_symbol.render(bat(100)).getchannel("A")
    rows = [y for y in range(7, 16) if any(alpha.getpixel((x, y)) > 128 for x in range(16))]
    assert len(rows) >= 8
