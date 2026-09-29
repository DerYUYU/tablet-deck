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

import time
from dataclasses import dataclass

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


def read_battery() -> Battery | None:
    """Öffnet den Controller geteilt (hidapi nutzt unter Windows Share-Modus),
    liest einen Report und schließt wieder. Sendet nie Output-Reports."""
    for info in hid.enumerate(SONY_VID):
        if info["product_id"] not in DUALSENSE_PIDS:
            continue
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
            pass
        finally:
            dev.close()
    return None
