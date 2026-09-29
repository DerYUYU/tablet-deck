import ctypes
import sys
import threading
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
import device_watch as dw  # noqa: E402
from akku import Battery, Scheduler  # noqa: E402

BT_PATH = r"\?\HID#{00001124-0000-1000-8000-00805f9b34fb}_VID&0002054c_PID&0ce6#9&bb4c152&0&0000#{4d1e55b2-f16f-11cf-88cb-001111000030}"
USB_PATH = r"\?\HID#VID_054C&PID_0CE6&MI_03#8&1a2b3c&0&0000#{4d1e55b2-f16f-11cf-88cb-001111000030}"
MOUSE_PATH = r"\?\HID#VID_046D&PID_C539&MI_01&Col01#9&2f6a1f7&0&0000#{4d1e55b2-f16f-11cf-88cb-001111000030}"
BAT = Battery(45, False, False, "Bluetooth")


@pytest.mark.parametrize("path, sony", [(BT_PATH, True), (USB_PATH, True), (MOUSE_PATH, False)])
def test_is_sony(path, sony):
    assert dw.is_sony(path) is sony


def broadcast(path, devicetype=dw.DBT_DEVTYP_DEVICEINTERFACE):
    """Nachgebaute DEV_BROADCAST_DEVICEINTERFACE_W, wie Windows sie schickt."""
    offset = dw.DEV_BROADCAST_DEVICEINTERFACE_W.dbcc_name.offset
    buf = ctypes.create_string_buffer(offset + 2 * (len(path) + 1))
    header = dw.DEV_BROADCAST_DEVICEINTERFACE_W.from_buffer(buf)
    header.dbcc_size = len(buf)
    header.dbcc_devicetype = devicetype
    ctypes.memmove(ctypes.addressof(buf) + offset, ctypes.create_unicode_buffer(path), 2 * (len(path) + 1))
    return buf


def test_device_path_from_message():
    buf = broadcast(BT_PATH)
    assert dw.device_path(ctypes.addressof(buf)) == BT_PATH
    other = broadcast(BT_PATH, devicetype=2)  # z. B. Laufwerk statt Geräteschnittstelle
    assert dw.device_path(ctypes.addressof(other)) is None
    assert dw.device_path(0) is None


def test_watcher_reports_simulated_events_and_stops():
    events, got = [], threading.Event()

    def on_change(arrived, path):
        events.append((arrived, path))
        got.set()

    watcher = dw.DeviceWatcher(on_change)
    assert watcher.start()
    send = ctypes.windll.user32.SendMessageW
    send.argtypes = [ctypes.c_void_p, ctypes.c_uint, ctypes.c_size_t, ctypes.c_void_p]
    for wparam, path in [(dw.DBT_DEVICEARRIVAL, MOUSE_PATH), (dw.DBT_DEVICEARRIVAL, BT_PATH),
                         (dw.DBT_DEVICEREMOVECOMPLETE, USB_PATH)]:
        buf = broadcast(path)
        send(watcher.hwnd, dw.WM_DEVICECHANGE, wparam, ctypes.addressof(buf))
    assert got.wait(2)
    watcher.stop()
    assert events == [(True, BT_PATH), (False, USB_PATH)]  # Maus wird ignoriert
    assert not watcher._thread.is_alive()
    assert watcher.hwnd is None


def test_scheduler_connect_reads_immediately():
    s = Scheduler()
    assert s.decide(False, 0) == "hide"
    assert s.decide(True, 5) == "read"


def test_scheduler_reads_every_30_s_while_connected():
    s = Scheduler()
    assert s.decide(True, 0) == "read"
    s.read_done(BAT, 0)
    assert s.decide(True, 10) is None
    assert s.decide(True, 29.9) is None
    assert s.decide(True, 30) == "read"


def test_scheduler_disconnect_hides_and_reconnect_reads_again():
    s = Scheduler()
    s.decide(True, 0)
    s.read_done(BAT, 0)
    assert s.decide(False, 3) == "hide"
    assert s.decide(True, 4) == "read"   # nicht erst nach 30 s


def test_scheduler_read_error_counts_as_disconnected():
    s = Scheduler()
    s.decide(True, 0)
    s.read_done(None, 0)   # Lesefehler am Gerät
    assert s.decide(True, 1) == "read"
