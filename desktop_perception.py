"""
AegisBot Desktop Perception Engine (v0.11.0 — Maker Edition)
On-device structured Windows accessibility perception with deterministic privacy filtering.

Principles:
1. Prefer structured accessibility information over screenshots.
2. The device perceives first.
3. Passwords, auth tokens, and PII are deterministically redacted on-device.
4. Screenshots captured only when explicitly authorized and never streamed to cloud providers.
"""

import ctypes
import ctypes.wintypes
import json
import logging
import math
import os
import re
import sys
import time
from typing import Any, Dict, List, Optional, Tuple

import uiautomation as auto

# Configure logging
logging.basicConfig(level=logging.INFO, format="%(asctime)s - [Desktop Perception] %(levelname)s - %(message)s")

# Approved applications for interaction
APPROVED_PROCESS_NAMES = {
    "notepad.exe",
    "calc.exe",
    "calculatorapp.exe",
    "applicationframehost.exe",
    "chrome.exe",
    "msedge.exe",
    "brave.exe",
    "firefox.exe",
    "explorer.exe",
    "winword.exe",
    "excel.exe",
    "powerpnt.exe",
}

# Blocked or highly sensitive processes that AegisBot will never automate
RESTRICTED_PROCESS_NAMES = {
    "keepass.exe",
    "1password.exe",
    "bitwarden.exe",
    "regedit.exe",
    "taskmgr.exe",
    "cmd.exe",
    "powershell.exe",
    "pwsh.exe",
}

# Regex patterns for PII redaction
RE_CREDIT_CARD = re.compile(r"\b(?:\d{4}[ -]?){3}\d{4}\b")
RE_EMAIL = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b")
RE_PHONE = re.compile(r"\b(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b")
RE_SSN = re.compile(r"\b\d{3}-\d{2}-\d{4}\b")
RE_SECRET_KEY = re.compile(r"\b(?:sk-[a-zA-Z0-9]{20,}|ghp_[a-zA-Z0-9]{20,}|bearer\s+[a-zA-Z0-9._-]{20,})\b", re.I)


def compute_shannon_entropy(data: str) -> float:
    """Calculates the Shannon entropy of a string."""
    if not data:
        return 0.0
    entropy = 0.0
    length = len(data)
    frequencies = {}
    for char in data:
        frequencies[char] = frequencies.get(char, 0) + 1
    for count in frequencies.values():
        p = count / length
        entropy -= p * math.log2(p)
    return entropy


def sanitize_text(text: str) -> Tuple[str, int]:
    """Deterministically sanitizes text by scrubbing PII, high-entropy tokens, and secrets."""
    if not text or not isinstance(text, str):
        return "", 0

    redactions = 0
    clean = text

    # Credit cards
    clean, n = RE_CREDIT_CARD.subn("<REDACTED_CARD_NUMBER>", clean)
    redactions += n

    # SSN
    clean, n = RE_SSN.subn("<REDACTED_SSN>", clean)
    redactions += n

    # Email
    clean, n = RE_EMAIL.subn("<REDACTED_EMAIL>", clean)
    redactions += n

    # Phone
    clean, n = RE_PHONE.subn("<REDACTED_PHONE>", clean)
    redactions += n

    # Secret Keys
    clean, n = RE_SECRET_KEY.subn("<REDACTED_API_KEY>", clean)
    redactions += n

    # Shannon Entropy check on long alphanumeric tokens
    words = clean.split()
    sanitized_words = []
    for word in words:
        clean_word = word.strip(",.;:()[]{}\"'")
        if len(clean_word) >= 20 and compute_shannon_entropy(clean_word) > 3.85:
            sanitized_words.append("<REDACTED_HIGH_ENTROPY_TOKEN>")
            redactions += 1
        else:
            sanitized_words.append(word)

    return " ".join(sanitized_words), redactions


class WindowsAPI:
    """Low-level Windows User32/Kernel32 helper functions via ctypes."""
    user32 = ctypes.windll.user32
    kernel32 = ctypes.windll.kernel32

    @classmethod
    def ensure_interactive_desktop(cls):
        """Ensures the current thread is attached to the active user interactive desktop."""
        try:
            DESKTOP_ENUMERATE = 0x0040
            DESKTOP_READOBJECTS = 0x0001
            h_desk = cls.user32.OpenInputDesktop(0, False, DESKTOP_ENUMERATE | DESKTOP_READOBJECTS)
            if not h_desk:
                h_desk = cls.user32.OpenDesktopW("Default", 0, False, DESKTOP_ENUMERATE | DESKTOP_READOBJECTS)
            if h_desk:
                cls.user32.SetThreadDesktop(h_desk)
                return h_desk
        except Exception:
            pass
        return None

    @classmethod
    def get_foreground_hwnd(cls) -> int:
        cls.ensure_interactive_desktop()
        return cls.user32.GetForegroundWindow()

    @classmethod
    def get_window_title(cls, hwnd: int) -> str:
        length = cls.user32.GetWindowTextLengthW(hwnd)
        if length <= 0:
            return ""
        buff = ctypes.create_unicode_buffer(length + 1)
        cls.user32.GetWindowTextW(hwnd, buff, length + 1)
        return buff.value

    @classmethod
    def get_window_process_info(cls, hwnd: int) -> Tuple[int, str]:
        pid = ctypes.wintypes.DWORD()
        cls.user32.GetWindowThreadProcessId(hwnd, ctypes.byref(pid))
        process_id = pid.value
        process_name = ""

        # Open process query limited information
        PROCESS_QUERY_LIMITED_INFORMATION = 0x1000
        h_process = cls.kernel32.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, False, process_id)
        if h_process:
            try:
                name_buff = ctypes.create_unicode_buffer(1024)
                size = ctypes.wintypes.DWORD(len(name_buff))
                if cls.kernel32.QueryFullProcessImageNameW(h_process, 0, name_buff, ctypes.byref(size)):
                    process_name = os.path.basename(name_buff.value).lower()
            finally:
                cls.kernel32.CloseHandle(h_process)
        return process_id, process_name

    @classmethod
    def get_window_rect(cls, hwnd: int) -> Dict[str, int]:
        rect = ctypes.wintypes.RECT()
        if cls.user32.GetWindowRect(hwnd, ctypes.byref(rect)):
            return {
                "left": rect.left,
                "top": rect.top,
                "right": rect.right,
                "bottom": rect.bottom,
                "width": max(0, rect.right - rect.left),
                "height": max(0, rect.bottom - rect.top),
            }
        return {"left": 0, "top": 0, "right": 0, "bottom": 0, "width": 0, "height": 0}

    @classmethod
    def is_window_visible(cls, hwnd: int) -> bool:
        return bool(cls.user32.IsWindowVisible(hwnd))

    @classmethod
    def is_window_minimized(cls, hwnd: int) -> bool:
        return bool(cls.user32.IsIconic(hwnd))


class DesktopPerceiver:
    """Perceives and structured-audits Windows desktop accessibility tree."""

    def __init__(self):
        auto.SetGlobalSearchTimeout(1.0)

    def get_active_window_info(self) -> Optional[Dict[str, Any]]:
        hwnd = WindowsAPI.get_foreground_hwnd()
        if not hwnd or not WindowsAPI.is_window_visible(hwnd) or not WindowsAPI.get_window_title(hwnd):
            # Fallback to topmost approved visible window in Z-order
            approved_wins = self.list_approved_open_windows()
            if approved_wins:
                hwnd = approved_wins[0]["hwnd"]
            else:
                return None

        raw_title = WindowsAPI.get_window_title(hwnd)
        clean_title, redactions = sanitize_text(raw_title)
        pid, proc_name = WindowsAPI.get_window_process_info(hwnd)
        rect = WindowsAPI.get_window_rect(hwnd)
        is_minimized = WindowsAPI.is_window_minimized(hwnd)

        is_restricted = proc_name in RESTRICTED_PROCESS_NAMES
        is_approved = proc_name in APPROVED_PROCESS_NAMES

        return {
            "hwnd": hwnd,
            "title": clean_title,
            "process_name": proc_name,
            "process_id": pid,
            "rect": rect,
            "is_minimized": is_minimized,
            "is_approved": is_approved,
            "is_restricted": is_restricted,
            "redactions": redactions,
        }

    def list_approved_open_windows(self) -> List[Dict[str, Any]]:
        """Enumerates visible top-level windows matching the safe allowlist."""
        h_desk = WindowsAPI.ensure_interactive_desktop()
        windows = []

        def enum_window_proc(hwnd, lparam):
            if not WindowsAPI.is_window_visible(hwnd):
                return True
            title = WindowsAPI.get_window_title(hwnd)
            if not title:
                return True
            pid, proc_name = WindowsAPI.get_window_process_info(hwnd)
            if proc_name in APPROVED_PROCESS_NAMES:
                clean_title, _ = sanitize_text(title)
                windows.append({
                    "hwnd": hwnd,
                    "title": clean_title,
                    "process_name": proc_name,
                    "process_id": pid,
                    "rect": WindowsAPI.get_window_rect(hwnd),
                    "is_minimized": WindowsAPI.is_window_minimized(hwnd),
                })
            return True

        WNDENUMPROC = ctypes.WINFUNCTYPE(ctypes.wintypes.BOOL, ctypes.wintypes.HWND, ctypes.wintypes.LPARAM)
        cb = WNDENUMPROC(enum_window_proc)
        if h_desk:
            WindowsAPI.user32.EnumDesktopWindows(h_desk, cb, 0)
        else:
            WindowsAPI.user32.EnumWindows(cb, 0)
        return windows

    def perceive_active_window_controls(self, max_elements: int = 50) -> Dict[str, Any]:
        """
        Inspects the accessibility tree of the currently active window.
        Returns structured control definitions (buttons, text inputs, menus, tabs).
        """
        active = self.get_active_window_info()
        if not active:
            return {
                "status": "no_active_window",
                "active_window": None,
                "elements": [],
                "total_redactions": 0,
            }

        if active["is_restricted"]:
            logging.warning(f"Active window {active['process_name']} is restricted. Blocking perception.")
            return {
                "status": "restricted_process",
                "active_window": active,
                "elements": [],
                "reason": "Process is marked RESTRICTED by security policy (credential vault or system tool).",
                "total_redactions": 0,
            }

        hwnd = active["hwnd"]
        elements = []
        total_redactions = active["redactions"]

        try:
            # Locate root window control via UI Automation
            control_root = None
            try:
                control_root = auto.ControlFromHandle(hwnd)
            except Exception as e:
                logging.debug(f"ControlFromHandle not available for hwnd {hwnd}: {e}")

            if control_root:
                element_index = 0
                stack = []
                try:
                    stack = control_root.GetChildren()
                except Exception:
                    pass

                while stack and element_index < max_elements:
                    curr = stack.pop(0)
                    if not curr:
                        continue

                    try:
                        ctrl_type = curr.ControlTypeName or "Control"
                        name = curr.Name or ""
                        auto_id = curr.AutomationId or ""
                        class_name = curr.ClassName or ""
                        is_enabled = getattr(curr, "IsEnabled", True)
                        bounding_rect = getattr(curr, "BoundingRectangle", None)

                        # Check if control is a password field
                        is_password = False
                        try:
                            is_password = bool(getattr(curr, "IsPassword", False))
                        except Exception:
                            pass

                        # Sanitize name and values
                        if is_password:
                            clean_name = "<PASSWORD_FIELD>"
                            clean_value = "<REDACTED_PASSWORD>"
                            total_redactions += 1
                        else:
                            clean_name, r_name = sanitize_text(name)
                            clean_value = ""
                            total_redactions += r_name

                            if ctrl_type in ("EditControl", "DocumentControl", "TextControl"):
                                try:
                                    val_pattern = curr.GetValuePattern()
                                    if val_pattern and val_pattern.Value:
                                        raw_val = val_pattern.Value[:500]
                                        clean_value, r_val = sanitize_text(raw_val)
                                        total_redactions += r_val
                                except Exception:
                                    pass

                        if ctrl_type in (
                            "ButtonControl",
                            "EditControl",
                            "MenuItemControl",
                            "TabItemControl",
                            "ComboBoxControl",
                            "CheckBoxControl",
                            "RadioButtonControl",
                            "HyperlinkControl",
                            "DocumentControl",
                        ) or clean_name:
                            rect_dict = {
                                "left": bounding_rect.left if bounding_rect else 0,
                                "top": bounding_rect.top if bounding_rect else 0,
                                "right": bounding_rect.right if bounding_rect else 0,
                                "bottom": bounding_rect.bottom if bounding_rect else 0,
                                "width": bounding_rect.width() if bounding_rect else 0,
                                "height": bounding_rect.height() if bounding_rect else 0,
                            }
                            elements.append({
                                "id": f"elem_{element_index:02d}",
                                "control_type": ctrl_type.removesuffix("Control"),
                                "name": clean_name or f"<{ctrl_type}>",
                                "automation_id": auto_id,
                                "class_name": class_name,
                                "is_enabled": is_enabled,
                                "is_password": is_password,
                                "value": clean_value,
                                "rect": rect_dict,
                            })
                            element_index += 1

                        # Add sub-children
                        try:
                            sub_children = curr.GetChildren()
                            if sub_children and len(stack) < 80:
                                stack.extend(sub_children)
                        except Exception:
                            pass

                    except Exception as ex:
                        logging.debug(f"Error inspecting control node: {ex}")
                        continue

        except Exception as e:
            logging.debug(f"UI Automation traversal note for hwnd {hwnd}: {e}")

        # Fallback to Win32 / standard child controls if UIA returned zero
        if not elements:
            try:
                import win32gui
                child_count = 0
                def child_proc(child_hwnd, _):
                    nonlocal child_count, total_redactions
                    if child_count >= max_elements:
                        return False
                    if not WindowsAPI.is_window_visible(child_hwnd):
                        return True
                    c_name = win32gui.GetClassName(child_hwnd)
                    text = win32gui.GetWindowText(child_hwnd)
                    rect = WindowsAPI.get_window_rect(child_hwnd)
                    if rect["width"] > 0 and rect["height"] > 0:
                        clean_text, r = sanitize_text(text)
                        total_redactions += r
                        elements.append({
                            "id": f"elem_{child_count:02d}",
                            "control_type": c_name,
                            "name": clean_text or f"<{c_name}>",
                            "automation_id": str(child_hwnd),
                            "class_name": c_name,
                            "is_enabled": True,
                            "is_password": False,
                            "value": "",
                            "rect": rect,
                        })
                        child_count += 1
                    return True

                win32gui.EnumChildWindows(hwnd, child_proc, None)
            except Exception:
                pass

        # If still empty, provide the verified window representation
        if not elements and active:
            elements.append({
                "id": "elem_00",
                "control_type": "Window",
                "name": active["title"],
                "automation_id": str(active["hwnd"]),
                "class_name": active["process_name"],
                "is_enabled": True,
                "is_password": False,
                "value": "",
                "rect": active["rect"],
            })

        return {
            "status": "ok",
            "active_window": active,
            "elements": elements,
            "total_redactions": total_redactions,
            "elements_count": len(elements),
        }

    def capture_authorized_screenshot(self, approved: bool = False) -> Dict[str, Any]:
        """Captures a screenshot of the active window ONLY when explicitly authorized."""
        if not approved:
            return {
                "status": "blocked",
                "reason": "Security Boundary: Desktop screenshot requires explicit user authorization.",
            }

        active = self.get_active_window_info()
        if not active or active["is_restricted"]:
            return {
                "status": "blocked",
                "reason": "Active window is restricted or unavailable.",
            }

        try:
            import io
            from PIL import ImageGrab

            rect = active["rect"]
            bbox = (rect["left"], rect["top"], rect["right"], rect["bottom"])
            if rect["width"] <= 0 or rect["height"] <= 0:
                return {"status": "error", "reason": "Invalid window dimensions."}

            image = ImageGrab.grab(bbox=bbox)
            buffer = io.BytesIO()
            image.save(buffer, format="JPEG", quality=75)
            import base64
            encoded = base64.b64encode(buffer.getvalue()).decode("utf-8")

            return {
                "status": "captured",
                "width": rect["width"],
                "height": rect["height"],
                "format": "jpeg",
                "base64": encoded,
                "note": "LOCAL_INSPECT_ONLY. Never streamed to external AI providers.",
            }
        except Exception as e:
            return {
                "status": "error",
                "reason": f"Screenshot capture failed: {str(e)}",
            }


# Singleton instance
desktop_perceiver = DesktopPerceiver()

if __name__ == "__main__":
    print("Testing Desktop Perception...")
    active_info = desktop_perceiver.get_active_window_info()
    print("Active Window:", json.dumps(active_info, indent=2))
    controls = desktop_perceiver.perceive_active_window_controls(max_elements=10)
    print("Detected Controls Sample:", json.dumps(controls, indent=2))
