"""Tray-Symbol mit dem Akkustand des DualSense. Start ohne Konsole: pythonw akku_tray.pyw

Ohne verbundenen Controller ist das Symbol ausgeblendet, das Programm prüft
im Hintergrund weiter und blendet es wieder ein, sobald der Controller da ist.
"""

import ctypes
import sys
import threading
import winreg
from pathlib import Path

import pystray
from pystray._util import serialized_image, win32

sys.path.insert(0, str(Path(__file__).resolve().parent))
import akku  # noqa: E402
import tray_symbol  # noqa: E402

INTERVAL = 30
RUN_KEY = r"Software\Microsoft\Windows\CurrentVersion\Run"
RUN_NAME = "DualSenseAkku"
SM_CXSMICON = 49


class Icon(pystray.Icon):
    """pystray lädt das Bild mit LR_DEFAULTSIZE als 32-px-Symbol, Windows
    verkleinert es dann unscharf. Hier wird es in der echten Tray-Größe geladen."""

    def _assert_icon_handle(self):
        if self._icon_handle:
            return
        size = ctypes.windll.user32.GetSystemMetrics(SM_CXSMICON)
        with serialized_image(self.icon, "ICO") as path:
            self._icon_handle = win32.LoadImage(None, path, win32.IMAGE_ICON, size, size, win32.LR_LOADFROMFILE)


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
    ctypes.windll.shcore.SetProcessDpiAwareness(2)  # echte Tray-Größe bei 125/150/200 % statt 16 px hochskaliert
    stop = threading.Event()
    alarm = akku.LowBatteryAlarm()
    size = ctypes.windll.user32.GetSystemMetrics(SM_CXSMICON)

    def quit_app(icon, _item):
        stop.set()
        icon.stop()

    def poll(icon):
        while not stop.is_set():
            battery = akku.read_battery()
            tray_symbol.refresh(icon, battery, size)
            if alarm.update(battery):
                icon.notify(f"Akku bei {battery.percent} %. Bitte bald laden.", "DualSense-Akku niedrig")
            stop.wait(INTERVAL)

    menu = pystray.Menu(
        pystray.MenuItem("Beim Windows-Start starten", toggle_autostart, checked=autostart_enabled),
        pystray.MenuItem("Beenden", quit_app),
    )
    Icon("dualsense-akku", menu=menu).run(setup=poll)


if __name__ == "__main__":
    main()
