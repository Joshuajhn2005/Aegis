"""Type text into the focused control one character at a time.

Characters are sent as Unicode input, so nothing in the text can act as a key command.
"""

import ctypes
import time
from ctypes import wintypes


class _KeyboardInput(ctypes.Structure):
    _fields_ = [("wVk", wintypes.WORD), ("wScan", wintypes.WORD), ("dwFlags", wintypes.DWORD),
                ("time", wintypes.DWORD), ("dwExtraInfo", ctypes.c_size_t)]


class _MouseInput(ctypes.Structure):  # only here so the union has the size Windows expects
    _fields_ = [("dx", wintypes.LONG), ("dy", wintypes.LONG), ("mouseData", wintypes.DWORD),
                ("dwFlags", wintypes.DWORD), ("time", wintypes.DWORD), ("dwExtraInfo", ctypes.c_size_t)]


class _Union(ctypes.Union):
    _fields_ = [("ki", _KeyboardInput), ("mi", _MouseInput)]


class _Input(ctypes.Structure):
    _anonymous_ = ("u",)
    _fields_ = [("type", wintypes.DWORD), ("u", _Union)]


KEYUP, UNICODE, VK_RETURN = 0x0002, 0x0004, 0x0D


def key_events(text):
    """(virtual key, scan code, flags) pairs: a press and a release for each UTF-16 unit."""
    events = []
    data = text.replace("\r\n", "\n").encode("utf-16-le")
    for i in range(0, len(data), 2):
        unit = int.from_bytes(data[i:i + 2], "little")
        key, scan, flags = (VK_RETURN, 0, 0) if unit == 10 else (0, unit, UNICODE)
        events += [(key, scan, flags), (key, scan, flags | KEYUP)]
    return events


def type_text(text, delay=0.05, check=lambda: None):
    user32 = ctypes.windll.user32
    for index, (key, scan, flags) in enumerate(key_events(text)):
        event = _Input(type=1, ki=_KeyboardInput(key, scan, flags, 0, 0))
        if user32.SendInput(1, ctypes.byref(event), ctypes.sizeof(event)) != 1:
            raise OSError("Windows rejected the keyboard input.")
        if index % 2:
            check()  # raises to stop partway through
            # Windows 11 Notepad garbles what follows a line break unless given a moment.
            time.sleep(0.3 if key == VK_RETURN else delay)
