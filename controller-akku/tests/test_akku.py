import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from akku import Battery, LowBatteryAlarm, number_color, parse_report, tooltip  # noqa: E402


def bt_report(status):
    data = [0] * 78
    data[0] = 0x31
    data[54] = status
    return data


def usb_report(status):
    data = [0] * 64
    data[0] = 0x01
    data[53] = status
    return data


@pytest.mark.parametrize("status, expected", [
    (0x01, Battery(15, False, False, "Bluetooth")),   # gemessen am echten Controller
    (0x03, Battery(35, False, False, "Bluetooth")),
    (0x15, Battery(55, True, False, "Bluetooth")),
    (0x0A, Battery(100, False, False, "Bluetooth")),  # 10 * 10 + 5 wird auf 100 begrenzt
    (0x28, Battery(100, False, True, "Bluetooth")),
])
def test_parse_bluetooth(status, expected):
    assert parse_report(bt_report(status)) == expected


def test_parse_usb():
    assert parse_report(usb_report(0x14)) == Battery(45, True, False, "USB")


@pytest.mark.parametrize("data", [
    [0x01] + [0] * 9,          # verkürzter Bluetooth-Report ohne Akku
    bt_report(0xA3),           # Spannungs-/Temperaturfehler
    bt_report(0xF3),           # Ladefehler
    [],
])
def test_parse_without_battery(data):
    assert parse_report(data) is None


@pytest.mark.parametrize("battery, color", [
    (Battery(100, False, True, "USB"), "green"),       # voll am Kabel
    (Battery(15, True, False, "USB"), "green"),        # Laden hat Vorrang vor rot
    (Battery(85, False, False, "Bluetooth"), "white"),
    (Battery(25, False, False, "Bluetooth"), "white"),
    (Battery(15, False, False, "Bluetooth"), "red"),
    (Battery(5, False, False, "Bluetooth"), "red"),
])
def test_number_color(battery, color):
    assert number_color(battery) == color


def test_tooltip():
    assert tooltip(Battery(35, False, False, "Bluetooth")) == "DualSense: 35 %, lädt nicht, Bluetooth"
    assert tooltip(Battery(55, True, False, "USB")) == "DualSense: 55 %, lädt, USB"


def bat(percent, charging=False):
    return Battery(percent, charging, False, "Bluetooth")


def test_alarm_fires_once_and_rearms_above_30():
    alarm = LowBatteryAlarm()
    assert not alarm.update(bat(25))
    assert alarm.update(bat(15))
    assert not alarm.update(bat(15))
    assert not alarm.update(bat(5))
    assert not alarm.update(bat(25))      # 25 reicht nicht zum Scharfschalten
    assert not alarm.update(bat(15))
    assert not alarm.update(bat(35))      # über 30: wieder scharf
    assert alarm.update(bat(15))


def test_alarm_silent_while_charging_or_disconnected():
    alarm = LowBatteryAlarm()
    assert not alarm.update(bat(15, charging=True))
    assert not alarm.update(None)
    assert alarm.update(bat(15))


def test_status_for_deck(tmp_path):
    import json
    from akku import status_dict, write_status
    assert status_dict(None, 5) == {"connected": False, "at": 5}
    assert status_dict(Battery(35, True, False, "USB"), 7) == {
        "connected": True, "percent": 35, "charging": True, "full": False, "connection": "USB", "at": 7}
    ziel = tmp_path / "unter" / "status.json"
    write_status(Battery(95, False, True, "Bluetooth"), ziel, now_ms=9)
    assert json.loads(ziel.read_text(encoding="utf-8"))["percent"] == 95
    assert not ziel.with_suffix(".tmp").exists()
    write_status(None, ziel, now_ms=10)
    assert json.loads(ziel.read_text(encoding="utf-8")) == {"connected": False, "at": 10}
