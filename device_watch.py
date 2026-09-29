"""Meldet sofort, wenn ein HID-Gerät von Sony (VID 054C) an- oder abgemeldet wird.

Unsichtbares Nachrichtenfenster in eigenem Thread mit eigener Nachrichtenschleife,
RegisterDeviceNotification auf GUID_DEVINTERFACE_HID, WM_DEVICECHANGE mit
DBT_DEVICEARRIVAL / DBT_DEVICEREMOVECOMPLETE. Nur ctypes, keine Dependency.
"""

import ctypes
import threading
from ctypes import wintypes

WM_DEVICECHANGE = 0x0219
WM_CLOSE = 0x0010
DBT_DEVICEARRIVAL = 0x8000
DBT_DEVICEREMOVECOMPLETE = 0x8004
DBT_DEVTYP_DEVICEINTERFACE = 5
DEVICE_NOTIFY_WINDOW_HANDLE = 0
HWND_MESSAGE = wintypes.HWND(-3)
SONY_VID = "054c"

LRESULT = ctypes.c_ssize_t
WNDPROC = ctypes.WINFUNCTYPE(LRESULT, wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM)


class GUID(ctypes.Structure):
    _fields_ = [("Data1", wintypes.DWORD), ("Data2", wintypes.WORD),
                ("Data3", wintypes.WORD), ("Data4", ctypes.c_ubyte * 8)]


# {4D1E55B2-F16F-11CF-88CB-001111000030}
GUID_DEVINTERFACE_HID = GUID(0x4D1E55B2, 0xF16F, 0x11CF, (ctypes.c_ubyte * 8)(0x88, 0xCB, 0x00, 0x11, 0x11, 0x00, 0x00, 0x30))


class DEV_BROADCAST_DEVICEINTERFACE_W(ctypes.Structure):
    _fields_ = [("dbcc_size", wintypes.DWORD), ("dbcc_devicetype", wintypes.DWORD),
                ("dbcc_reserved", wintypes.DWORD), ("dbcc_classguid", GUID),
                ("dbcc_name", wintypes.WCHAR * 1)]


class WNDCLASSW(ctypes.Structure):
    _fields_ = [("style", wintypes.UINT), ("lpfnWndProc", WNDPROC), ("cbClsExtra", ctypes.c_int),
                ("cbWndExtra", ctypes.c_int), ("hInstance", wintypes.HINSTANCE), ("hIcon", wintypes.HICON),
                ("hCursor", wintypes.HANDLE), ("hbrBackground", wintypes.HBRUSH),
                ("lpszMenuName", wintypes.LPCWSTR), ("lpszClassName", wintypes.LPCWSTR)]


user32 = ctypes.WinDLL("user32", use_last_error=True)
kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
user32.DefWindowProcW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
user32.DefWindowProcW.restype = LRESULT
user32.RegisterClassW.argtypes = [ctypes.POINTER(WNDCLASSW)]
user32.RegisterClassW.restype = wintypes.ATOM
user32.UnregisterClassW.argtypes = [wintypes.LPCWSTR, wintypes.HINSTANCE]
user32.CreateWindowExW.argtypes = [wintypes.DWORD, wintypes.LPCWSTR, wintypes.LPCWSTR, wintypes.DWORD,
                                   ctypes.c_int, ctypes.c_int, ctypes.c_int, ctypes.c_int,
                                   wintypes.HWND, wintypes.HMENU, wintypes.HINSTANCE, wintypes.LPVOID]
user32.CreateWindowExW.restype = wintypes.HWND
user32.DestroyWindow.argtypes = [wintypes.HWND]
user32.RegisterDeviceNotificationW.argtypes = [wintypes.HANDLE, wintypes.LPVOID, wintypes.DWORD]
user32.RegisterDeviceNotificationW.restype = wintypes.HANDLE
user32.UnregisterDeviceNotification.argtypes = [wintypes.HANDLE]
user32.GetMessageW.argtypes = [ctypes.POINTER(wintypes.MSG), wintypes.HWND, wintypes.UINT, wintypes.UINT]
user32.TranslateMessage.argtypes = [ctypes.POINTER(wintypes.MSG)]
user32.DispatchMessageW.argtypes = [ctypes.POINTER(wintypes.MSG)]
user32.PostMessageW.argtypes = [wintypes.HWND, wintypes.UINT, wintypes.WPARAM, wintypes.LPARAM]
kernel32.GetModuleHandleW.argtypes = [wintypes.LPCWSTR]
kernel32.GetModuleHandleW.restype = wintypes.HMODULE


def is_sony(device_path: str) -> bool:
    """USB: ...VID_054C&PID_0CE6..., Bluetooth: ..._VID&0002054c_PID&0ce6..."""
    return SONY_VID in device_path.lower()


def device_path(lparam) -> str | None:
    """Gerätepfad aus der WM_DEVICECHANGE-Nachricht, None bei anderem Typ."""
    if not lparam:
        return None
    header = DEV_BROADCAST_DEVICEINTERFACE_W.from_address(lparam)
    if header.dbcc_devicetype != DBT_DEVTYP_DEVICEINTERFACE:
        return None
    return ctypes.wstring_at(lparam + DEV_BROADCAST_DEVICEINTERFACE_W.dbcc_name.offset)


class DeviceWatcher:
    """Ruft on_change(arrived: bool, path: str) im Watcher-Thread auf, wenn ein
    Sony-HID-Gerät an- oder abgemeldet wird. start() / stop()."""

    def __init__(self, on_change):
        self.on_change = on_change
        self.hwnd = None
        self._ready = threading.Event()
        self._thread = threading.Thread(target=self._run, name="DeviceWatcher", daemon=True)
        self._wndproc = WNDPROC(self._wnd_proc)  # Referenz halten, sonst räumt der GC den Callback ab

    def start(self):
        self._thread.start()
        self._ready.wait(5)
        return self.hwnd is not None

    def stop(self):
        if self.hwnd:
            user32.PostMessageW(self.hwnd, WM_CLOSE, 0, 0)
        self._thread.join(5)

    def _wnd_proc(self, hwnd, msg, wparam, lparam):
        if msg == WM_DEVICECHANGE and wparam in (DBT_DEVICEARRIVAL, DBT_DEVICEREMOVECOMPLETE):
            path = device_path(lparam)
            if path and is_sony(path):
                try:
                    self.on_change(wparam == DBT_DEVICEARRIVAL, path)
                except Exception:  # ein Fehler im Callback darf die Nachrichtenschleife nicht beenden
                    pass
            return 1
        if msg == WM_CLOSE:
            user32.DestroyWindow(hwnd)
            user32.PostQuitMessage(0)
            return 0
        return user32.DefWindowProcW(hwnd, msg, wparam, lparam)

    def _run(self):
        hinstance = kernel32.GetModuleHandleW(None)
        class_name = f"DualSenseAkkuWatcher{id(self)}"
        wc = WNDCLASSW(lpfnWndProc=self._wndproc, hInstance=hinstance, lpszClassName=class_name)
        notify = None
        try:
            if not user32.RegisterClassW(ctypes.byref(wc)):
                return
            self.hwnd = user32.CreateWindowExW(0, class_name, class_name, 0, 0, 0, 0, 0,
                                               HWND_MESSAGE, None, hinstance, None)
            if not self.hwnd:
                return
            filt = DEV_BROADCAST_DEVICEINTERFACE_W(dbcc_size=ctypes.sizeof(DEV_BROADCAST_DEVICEINTERFACE_W),
                                                   dbcc_devicetype=DBT_DEVTYP_DEVICEINTERFACE,
                                                   dbcc_classguid=GUID_DEVINTERFACE_HID)
            notify = user32.RegisterDeviceNotificationW(self.hwnd, ctypes.byref(filt), DEVICE_NOTIFY_WINDOW_HANDLE)
            if not notify:
                user32.DestroyWindow(self.hwnd)
                self.hwnd = None
                return
            self._ready.set()
            msg = wintypes.MSG()
            while user32.GetMessageW(ctypes.byref(msg), None, 0, 0) > 0:
                user32.TranslateMessage(ctypes.byref(msg))
                user32.DispatchMessageW(ctypes.byref(msg))
        finally:
            if notify:
                user32.UnregisterDeviceNotification(notify)
            user32.UnregisterClassW(class_name, hinstance)
            self.hwnd = None
            self._ready.set()
