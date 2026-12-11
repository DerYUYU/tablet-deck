"""DualSense-Akku auslesen (nur lesend) und die reine Anzeige-/Warnlogik.

Report-Layout nach dem Linux-Treiber drivers/hid/hid-playstation.c:
- USB: Input-Report 0x01 (64 Byte), Nutzdaten ab data[1]
- Bluetooth: Input-Report 0x31 (78 Byte), Nutzdaten ab data[2]
- Im Nutzdatenblock liegt status[0] an Offset 52:
  Bits 0-3 Akkustufe (x * 10 + 5, max. 100), Bits 4-7 Ladezustand.
Über Bluetooth sendet der Controller anfangs nur einen verkürzten 0x01-Report
ohne Akku. Erst ein Feature-Report-Abruf (hier 0x05, Kalibrierung, 41 Byte)
schaltet ihn auf 0x31 um.
"""

import json
import os
import time
from dataclasses import dataclass
from pathlib import Path

import hid

SONY_VID = 0x054C
DUALSENSE_PIDS = (0x0CE6, 0x0DF2)  # DualSense, DualSense Edge
FEATURE_CALIBRATION = 0x05
FEATURE_CALIBRATION_SIZE = 41
STATUS_OFFSET = 52


@dataclass(frozen=True)
class Battery:
    percent: int
    charging: bool
    full: bool
    connection: str  # "Bluetooth" oder "USB"


def parse_report(data) -> Battery | None:
    """Wertet einen Input-Report aus. None, wenn er keinen Akkuwert enthält."""
    if len(data) >= 78 and data[0] == 0x31:
        status, connection = data[2 + STATUS_OFFSET], "Bluetooth"
    elif len(data) >= 64 and data[0] == 0x01:
        status, connection = data[1 + STATUS_OFFSET], "USB"
    else:
        return None  # verkürzter Bluetooth-Report 0x01 ohne Akku
    level, charge = status & 0x0F, status >> 4
    if charge in (0x0, 0x1):
        return Battery(min(level * 10 + 5, 100), charge == 0x1, False, connection)
    if charge == 0x2:
        return Battery(100, False, True, connection)
    return None  # 0xa/0xb/0xf: Temperatur-, Spannungs- oder Ladefehler


# Statusdatei für andere Anzeigen (Tablet-Deck): bei jedem Lesen und Ausblenden neu geschrieben.
STATUS_PATH = Path(os.environ.get("LOCALAPPDATA", Path.home())) / "controller-akku" / "status.json"


def status_dict(battery: Battery | None, now_ms: int) -> dict:
    """Inhalt der Statusdatei; `at` ist die Zeit des Schreibens in Millisekunden (Unix)."""
    if battery is None:
        return {"connected": False, "at": now_ms}
    return {"connected": True, "percent": battery.percent, "charging": battery.charging,
            "full": battery.full, "connection": battery.connection, "at": now_ms}


def write_status(battery: Battery | None, path: Path = STATUS_PATH, now_ms: int | None = None):
    """Schreibt die Statusdatei atomar (erst .tmp, dann umbenennen). Fehler werden geschluckt."""
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_suffix(".tmp")
        tmp.write_text(json.dumps(status_dict(battery, now_ms if now_ms is not None else int(time.time() * 1000))), encoding="utf-8")
        os.replace(tmp, path)
    except OSError:
        pass


def number_color(battery: Battery) -> str:
    """Farbe der Zahl: grün am Kabel, rot bis 20 %, sonst weiß."""
    if battery.charging or battery.full:
        return "green"
    return "red" if battery.percent <= 20 else "white"


def tooltip(battery: Battery) -> str:
    state = "voll" if battery.full else "lädt" if battery.charging else "lädt nicht"
    return f"DualSense: {battery.percent} %, {state}, {battery.connection}"


class LowBatteryAlarm:
    """Meldet einmalig unter 20 %, wird erst über 30 % wieder scharf."""

    LOW, REARM = 20, 30

    def __init__(self):
        self.armed = True

    def update(self, battery: Battery | None) -> bool:
        if battery is None:
            return False
        if battery.percent > self.REARM:
            self.armed = True
        elif battery.percent < self.LOW and self.armed and not battery.charging:
            self.armed = False
            return True
        return False


def _read_battery(dev, seconds: float) -> Battery | None:
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        data = dev.read(128, 250)
        if data and (battery := parse_report(data)):
            return battery
    return None


def _dualsenses():
    return [info for info in hid.enumerate(SONY_VID) if info["product_id"] in DUALSENSE_PIDS]


def controller_present() -> bool:
    """Nur die Geräteliste prüfen, ohne das Gerät zu öffnen."""
    return bool(_dualsenses())


def read_battery() -> Battery | None:
    """Öffnet den Controller geteilt (hidapi nutzt unter Windows Share-Modus),
    liest einen Report und schließt wieder. Sendet nie Output-Reports.
    Lesefehler (z. B. Controller gerade getrennt) ergeben None, also "getrennt"."""
    for info in _dualsenses():
        dev = hid.device()
        try:
            dev.open_path(info["path"])
            battery = _read_battery(dev, 1.0)
            if battery is None:
                # Nur verkürzte Reports: Kalibrierung lesen schaltet auf 0x31.
                dev.get_feature_report(FEATURE_CALIBRATION, FEATURE_CALIBRATION_SIZE)
                battery = _read_battery(dev, 1.5)
            if battery:
                return battery
        except OSError:
            pass  # Gerät während des Lesens verschwunden
        finally:
            dev.close()
    return None


class Scheduler:
    """Entscheidet pro Durchlauf: ausblenden, Akku lesen oder nichts tun.

    Durchläufe kommen sofort bei einem Geräteereignis und sonst alle 10 s.
    Ist der Controller neu da, wird sofort gelesen, danach alle 30 s.
    """

    READ_INTERVAL = 30

    def __init__(self):
        self.last_read = None  # Zeitpunkt des letzten erfolgreichen Lesens, None = getrennt

    def decide(self, present: bool, now: float) -> str | None:
        if not present:
            self.last_read = None
            return "hide"
        if self.last_read is None or now - self.last_read >= self.READ_INTERVAL:
            return "read"
        return None

    def read_done(self, battery: Battery | None, now: float):
        self.last_read = None if battery is None else now
