"""Tray-Symbol mit dem Akkustand des DualSense. Start ohne Konsole: pythonw akku_tray.pyw"""

import sys
import threading
import winreg
from pathlib import Path

import pystray
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, str(Path(__file__).resolve().parent))
import akku  # noqa: E402

INTERVAL = 30
RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
RUN_NAME = "DualSenseAkku"
COLORS = {"green": ((40, 170, 60), "black"), "yellow": ((240, 200, 0), "black"),
          "red": ((210, 30, 30), "white")}


def make_icon(battery: akku.Battery | None) -> Image.Image:
    size = 64
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)
    if battery is None:
        bg, fg, text = (128, 128, 128), "white", "–"
    else:
        (bg, fg), text = COLORS[akku.color_for(battery.percent)], str(battery.percent)
    draw.rounded_rectangle((0, 0, size - 1, size - 1), radius=8, fill=bg)
    text_height = size
    if battery and (battery.charging or battery.full):
        # Ladezeichen: weißer Balken unten
        draw.rectangle((0, size - 12, size - 1, size - 1), fill="white")
        text_height = size - 12
    # größte Schrift, die in die freie Fläche passt
    for font_size in range(60, 10, -2):
        try:
            font = ImageFont.truetype("arialbd.ttf", font_size)
        except OSError:
            font = ImageFont.load_default(font_size)
        left, top, right, bottom = draw.textbbox((0, 0), text, font=font, anchor="mm")
        if right - left <= size - 2 and bottom - top <= text_height - 4:
            break
    draw.text((size / 2, text_height / 2), text, fill=fg, font=font, anchor="mm")
    return img


def autostart_command() -> str:
    pythonw = Path(sys.executable).with_name("pythonw.exe")
    return f'"{pythonw}" "{Path(__file__).resolve()}"'


def autostart_enabled(_item=None) -> bool:
    try:
        with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY) as key:
            winreg.QueryValueEx(key, RUN_NAME)
            return True
    except OSError:
        return False


def toggle_autostart(_icon=None, _item=None):
    with winreg.OpenKey(winreg.HKEY_CURRENT_USER, RUN_KEY, 0, winreg.KEY_SET_VALUE) as key:
        if autostart_enabled():
            winreg.DeleteValue(key, RUN_NAME)
        else:
            winreg.SetValueEx(key, RUN_NAME, 0, winreg.REG_SZ, autostart_command())


def main():
    stop = threading.Event()
    alarm = akku.LowBatteryAlarm()

    def quit_app(icon, _item):
        stop.set()
        icon.stop()

    def poll(icon):
        icon.visible = True
        while not stop.is_set():
            battery = akku.read_battery()
            icon.icon = make_icon(battery)
            icon.title = akku.tooltip(battery)
            if alarm.update(battery):
                icon.notify(f"Akku bei {battery.percent} %. Bitte bald laden.", "DualSense-Akku niedrig")
            stop.wait(INTERVAL)

    menu = pystray.Menu(
        pystray.MenuItem("Beim Windows-Start starten", toggle_autostart, checked=autostart_enabled),
        pystray.MenuItem("Beenden", quit_app),
    )
    icon = pystray.Icon("dualsense-akku", make_icon(None), "DualSense: wird gelesen …", menu)
    icon.run(setup=poll)


if __name__ == "__main__":
    main()
