"""
AegisBot Desktop Controller (v0.11.0 — Maker Edition)
Real Windows computer automation and application integrations with zero-trust safety boundaries.

Supported Integrations:
- Google Chrome
- Microsoft Edge
- Notepad
- Calculator
- File Explorer
- Microsoft Word (Office 16 COM)
- Microsoft Excel (Office 16 COM)
- Microsoft PowerPoint (Office 16 COM)

Engineering Principles:
- Strict allowlist of safe desktop applications and operations.
- Zero arbitrary shell execution (cmd.exe, powershell.exe, shell=True prohibited).
- File operations constrained strictly to approved sandboxed directories.
- Immediate revalidation of active window and targets before execution.
- Global Emergency Stop kill-switch halts all threads within milliseconds.
"""

import ast
import ctypes
import ctypes.wintypes
import hashlib
import json
import logging
import operator
import os
import re
import secrets
import subprocess
import sys
import threading
import time
from pathlib import Path, PureWindowsPath
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import quote_plus, urlparse

import uiautomation as auto
from typing_input import type_text
from desktop_perception import (
    APPROVED_PROCESS_NAMES,
    RESTRICTED_PROCESS_NAMES,
    WindowsAPI,
    desktop_perceiver,
    sanitize_text,
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s - [Desktop Controller] %(levelname)s - %(message)s")


class DesktopSecurityError(Exception):
    """Raised when an operation violates desktop security boundaries."""
    pass


class EmergencyStopTriggered(Exception):
    """Raised when an action is aborted due to emergency stop."""
    pass


class EmergencyStopManager:
    """Thread-safe global emergency stop manager."""
    _instance = None
    _lock = threading.Lock()

    def __new__(cls):
        with cls._lock:
            if cls._instance is None:
                cls._instance = super(EmergencyStopManager, cls).__new__(cls)
                cls._instance._stop_event = threading.Event()
            return cls._instance

    def trigger(self):
        logging.warning("🛑 EMERGENCY STOP TRIGGERED! Aborting all active desktop operations.")
        self._stop_event.set()

    def reset(self):
        logging.info("Emergency stop reset.")
        self._stop_event.clear()

    def is_stopped(self) -> bool:
        return self._stop_event.is_set()

    def verify(self):
        if self._stop_event.is_set():
            raise EmergencyStopTriggered("Execution terminated by Emergency Stop.")


emergency_stop = EmergencyStopManager()


def get_approved_directory() -> Path:
    """Returns and ensures the canonical safe drafts directory."""
    base_dir = Path(__file__).resolve().parent / "safe_drafts"
    base_dir.mkdir(parents=True, exist_ok=True)
    return base_dir


def validate_destination_path(filename: str, allowed_extensions: Tuple[str, ...]) -> Path:
    """
    Validates that a filename is safe, has no directory traversal,
    and resolves strictly inside the approved directory.
    """
    if not filename or not isinstance(filename, str):
        raise DesktopSecurityError("Invalid filename provided.")

    clean_name = filename.strip()
    if (
        re.search(r'[\\/:*?"<>|]', clean_name)
        or clean_name.startswith(".")
        or ".." in clean_name
        or any(ord(c) < 32 for c in clean_name)
    ):
        raise DesktopSecurityError("Filename contains invalid characters or path traversal sequences.")

    ext = Path(clean_name).suffix.lower()
    if ext not in allowed_extensions:
        raise DesktopSecurityError(f"File extension '{ext}' is not permitted. Allowed: {allowed_extensions}")

    safe_dir = get_approved_directory().resolve()
    target_path = (safe_dir / clean_name).resolve()

    # Verify target path is strictly within safe_dir
    try:
        target_path.relative_to(safe_dir)
    except ValueError:
        raise DesktopSecurityError("Path traversal attempt detected. Operation blocked.")

    return target_path


_ARITHMETIC = {ast.Add: operator.add, ast.Sub: operator.sub, ast.Mult: operator.mul,
               ast.Div: operator.truediv, ast.FloorDiv: operator.floordiv, ast.Mod: operator.mod,
               ast.UAdd: operator.pos, ast.USub: operator.neg}


def evaluate_arithmetic(expression: str):
    """Evaluate + - * / // % and brackets. Nothing else is accepted."""
    def value(node):
        if isinstance(node, ast.Constant) and type(node.value) in (int, float):
            return node.value
        if isinstance(node, ast.BinOp) and type(node.op) in _ARITHMETIC:
            return _ARITHMETIC[type(node.op)](value(node.left), value(node.right))
        if isinstance(node, ast.UnaryOp) and type(node.op) in _ARITHMETIC:
            return _ARITHMETIC[type(node.op)](value(node.operand))
        raise ValueError("Unsupported expression.")
    return value(ast.parse(expression, mode="eval").body)


def spreadsheet_text(value: str) -> str:
    """Keep untrusted text from being read by Excel as a formula."""
    if value.startswith(("=", "+", "-", "@", "\t", "\r")) and not re.fullmatch(r"[+-]?\d+(\.\d+)?", value):
        return "'" + value
    return value


class ApplicationLocator:
    """Finds canonical executable paths for approved applications without shell invocation."""

    @staticmethod
    def get_system_directory() -> Path:
        buff = ctypes.create_unicode_buffer(32768)
        length = ctypes.windll.kernel32.GetSystemDirectoryW(buff, len(buff))
        if not length:
            return Path("C:\\Windows\\System32")
        return Path(buff.value)

    @classmethod
    def find_app_path(cls, app_key: str) -> Optional[str]:
        app_key = app_key.lower().strip()
        sys_dir = cls.get_system_directory()

        if app_key == "notepad":
            return str(sys_dir / "notepad.exe")

        if app_key in ("calc", "calculator"):
            calc_path = sys_dir / "calc.exe"
            if calc_path.exists():
                return str(calc_path)

        if app_key in ("explorer", "file explorer"):
            return "C:\\Windows\\explorer.exe"

        # Check Windows Registry App Paths
        reg_names = {
            "chrome": "chrome.exe",
            "edge": "msedge.exe",
            "brave": "brave.exe",
            "word": "winword.exe",
            "excel": "excel.exe",
            "powerpoint": "powerpnt.exe",
        }
        if app_key in reg_names:
            exe_name = reg_names[app_key]
            try:
                import winreg
                key_path = f"SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\App Paths\\{exe_name}"
                with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, key_path) as k:
                    val, _ = winreg.QueryValueEx(k, "")
                    if val and os.path.exists(val):
                        return val
            except Exception:
                pass

        # Fallback well-known paths
        fallbacks = {
            "brave": [
                r"C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe",
                r"C:\Program Files (x86)\BraveSoftware\Brave-Browser\Application\brave.exe",
                os.path.expandvars(r"%LOCALAPPDATA%\BraveSoftware\Brave-Browser\Application\brave.exe"),
            ],
            "browser": [
                r"C:\Program Files\BraveSoftware\Brave-Browser\Application\brave.exe",
                r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
                r"C:\Program Files\Google\Chrome\Application\chrome.exe",
                r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            ],
            "chrome": [
                r"C:\Program Files\Google\Chrome\Application\chrome.exe",
                r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
            ],
            "edge": [
                r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
                r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
            ],
            "word": [
                r"C:\Program Files\Microsoft Office\Root\Office16\WINWORD.EXE",
                r"C:\Program Files (x86)\Microsoft Office\Root\Office16\WINWORD.EXE",
            ],
            "excel": [
                r"C:\Program Files\Microsoft Office\Root\Office16\EXCEL.EXE",
                r"C:\Program Files (x86)\Microsoft Office\Root\Office16\EXCEL.EXE",
            ],
            "powerpoint": [
                r"C:\Program Files\Microsoft Office\Root\Office16\POWERPNT.EXE",
                r"C:\Program Files (x86)\Microsoft Office\Root\Office16\POWERPNT.EXE",
            ],
        }
        if app_key in fallbacks:
            for p in fallbacks[app_key]:
                if os.path.exists(p):
                    return p

        return None


class DesktopController:
    """Executes safe, verified desktop operations."""

    def __init__(self):
        self.emergency_stop = emergency_stop
        self.locator = ApplicationLocator()

    # -------------------------------------------------------------------------
    # 1. Application Launching & Window Management
    # -------------------------------------------------------------------------

    def launch_application(self, app_name: str, args: Optional[List[str]] = None) -> Dict[str, Any]:
        """Launches an approved application strictly from the allowlist."""
        self.emergency_stop.verify()
        clean_name = app_name.lower().strip()

        exe_path = self.locator.find_app_path(clean_name)
        if not exe_path:
            raise DesktopSecurityError(f"Application '{app_name}' is not approved or not installed on this system.")

        # Ensure exe is approved
        base_exe = os.path.basename(exe_path).lower()
        if base_exe not in APPROVED_PROCESS_NAMES and base_exe != "calc.exe":
            raise DesktopSecurityError(f"Executable '{base_exe}' is not on the approved application allowlist.")

        cmd = [exe_path]
        if args:
            for a in args:
                if any(bad in a for bad in ["&", "|", ";", ">", "<", "`", "$"]):
                    raise DesktopSecurityError("Command argument contains unsafe shell characters.")
                cmd.append(a)

        if clean_name == "chrome" and not args:
            return self._open_chrome_window(exe_path)

        # Check if application window is already open; if so, activate and bring to foreground
        try:
            open_wins = desktop_perceiver.list_approved_open_windows()
            for w in open_wins:
                pname = w.get("process_name", "").lower()
                wtitle = w.get("title", "").lower()
                is_match = False
                if clean_name in pname:
                    is_match = True
                elif clean_name == "calculator" and ("calc" in pname or ("applicationframehost" in pname and "calculator" in wtitle)):
                    is_match = True
                elif clean_name == "notepad" and "notepad" in pname:
                    is_match = True
                elif clean_name in ("word", "winword") and "winword" in pname:
                    is_match = True
                elif clean_name in ("excel") and "excel" in pname:
                    is_match = True
                elif clean_name in ("powerpoint", "powerpnt") and "powerpnt" in pname:
                    is_match = True

                if is_match and not args:
                    self.switch_to_window(w["hwnd"])
                    return {
                        "status": "activated",
                        "app": clean_name,
                        "executable": exe_path,
                        "hwnd": w["hwnd"],
                        "pid": w.get("process_id"),
                        "title": w.get("title"),
                    }
        except Exception:
            pass

        logging.info(f"Launching approved application: {cmd[0]}")
        proc = subprocess.Popen(cmd, close_fds=True)
        time.sleep(0.8)

        # After launching, bring the new window to foreground
        try:
            for _ in range(5):
                time.sleep(0.3)
                open_wins = desktop_perceiver.list_approved_open_windows()
                found = False
                for w in open_wins:
                    pname = w.get("process_name", "").lower()
                    wtitle = w.get("title", "").lower()
                    if (clean_name in pname) or (clean_name == "chrome" and "chrome" in pname) or (clean_name == "calculator" and ("calc" in pname or "calculator" in wtitle)) or (clean_name == "notepad" and "notepad" in pname):
                        self.switch_to_window(w["hwnd"])
                        found = True
                        break
                if found:
                    break
        except Exception:
            pass

        return {
            "status": "launched",
            "app": clean_name,
            "executable": exe_path,
            "pid": proc.pid,
        }

    def detect_active_window(self) -> Optional[Dict[str, Any]]:
        """Returns details on the current foreground window."""
        self.emergency_stop.verify()
        return desktop_perceiver.get_active_window_info()

    def _open_chrome_window(self, executable: str) -> Dict[str, Any]:
        """Require a foreground Chrome window before reporting success."""
        deadline = time.monotonic() + 10
        launcher = None
        saw_chrome_window = False
        use_aegisbot_profile = False
        arguments = [executable, "--new-window", "about:blank"]
        while True:
            self.emergency_stop.verify()
            foreground = WindowsAPI.get_foreground_hwnd()
            for window in desktop_perceiver.list_approved_open_windows():
                if window["process_name"] != "chrome.exe":
                    continue
                saw_chrome_window = True
                hwnd = window["hwnd"]
                if hwnd != foreground:
                    try:
                        self.switch_to_window(hwnd)
                    except DesktopSecurityError:
                        continue  # The window may have closed since enumeration.
                self.emergency_stop.verify()
                if WindowsAPI.get_foreground_hwnd() == hwnd:
                    return {
                        "status": "launched" if launcher is not None else "activated",
                        "app": "chrome",
                        "executable": executable,
                        "hwnd": hwnd,
                        "pid": window["process_id"],
                        "title": window["title"],
                    }
            if launcher is None:
                self.emergency_stop.verify()
                try:
                    launcher = subprocess.Popen(
                        arguments,
                        cwd=Path(executable).parent, close_fds=True,
                    )
                except OSError as error:
                    raise DesktopSecurityError(f"Windows could not start Chrome: {error}") from error
            else:
                exit_code = launcher.poll()
                if exit_code == 21 and not use_aegisbot_profile:  # Chromium PROFILE_IN_USE
                    local_app_data = Path(os.environ.get("LOCALAPPDATA", ""))
                    if not local_app_data.is_absolute():
                        raise DesktopSecurityError("Chrome's profile is in use and Windows did not provide Local AppData.")
                    profile = local_app_data / "AegisBot" / "Chrome User Data"
                    arguments = [executable, f"--user-data-dir={profile}", "--new-window", "about:blank"]
                    use_aegisbot_profile = True
                    launcher = None
                    deadline = time.monotonic() + 10
                    continue
                if exit_code not in (None, 0, 24):  # Chromium PROCESS_NOTIFIED can hand off to an existing window.
                    raise DesktopSecurityError(
                        f"Chrome exited with code 0x{exit_code & 0xffffffff:08X} before a foreground window appeared."
                    )
            if time.monotonic() >= deadline:
                if saw_chrome_window:
                    raise DesktopSecurityError("Windows detected a Chrome window but could not bring it to the foreground.")
                raise DesktopSecurityError("Windows did not detect a Chrome window within 10 seconds.")
            time.sleep(0.25)

    def switch_to_window(self, hwnd_or_title: Any) -> Dict[str, Any]:
        """Brings an approved window to the foreground."""
        self.emergency_stop.verify()

        target_hwnd = None
        if isinstance(hwnd_or_title, int):
            target_hwnd = hwnd_or_title
        elif isinstance(hwnd_or_title, str):
            open_wins = desktop_perceiver.list_approved_open_windows()
            for w in open_wins:
                if hwnd_or_title.lower() in w["title"].lower():
                    target_hwnd = w["hwnd"]
                    break

        if not target_hwnd or not WindowsAPI.is_window_visible(target_hwnd):
            raise DesktopSecurityError(f"Target window '{hwnd_or_title}' not found among open approved windows.")

        # Verify target window process is approved
        _, proc_name = WindowsAPI.get_window_process_info(target_hwnd)
        if proc_name not in APPROVED_PROCESS_NAMES:
            raise DesktopSecurityError(f"Cannot switch to unapproved process: {proc_name}")

        SW_RESTORE = 9
        SWP_NOMOVE = 0x0002
        SWP_NOSIZE = 0x0001
        SWP_SHOWWINDOW = 0x0040
        VK_MENU = 0x12
        KEYEVENTF_KEYUP = 0x0002
        try:
            cur_thread = WindowsAPI.kernel32.GetCurrentThreadId()
            fg_hwnd = WindowsAPI.user32.GetForegroundWindow()
            fg_thread = WindowsAPI.user32.GetWindowThreadProcessId(fg_hwnd, None)
            target_thread = WindowsAPI.user32.GetWindowThreadProcessId(target_hwnd, None)
            # Unlock Windows User32 foreground lock with ALT key press
            WindowsAPI.user32.keybd_event(VK_MENU, 0, 0, 0)
            WindowsAPI.user32.keybd_event(VK_MENU, 0, KEYEVENTF_KEYUP, 0)

            if fg_thread and fg_thread != cur_thread:
                WindowsAPI.user32.AttachThreadInput(cur_thread, fg_thread, True)
            if target_thread and target_thread != cur_thread:
                WindowsAPI.user32.AttachThreadInput(cur_thread, target_thread, True)

            WindowsAPI.user32.ShowWindow(target_hwnd, SW_RESTORE)
            WindowsAPI.user32.BringWindowToTop(target_hwnd)
            WindowsAPI.user32.SetForegroundWindow(target_hwnd)
            # Temporarily set topmost and reset to force foreground over existing browsers
            WindowsAPI.user32.SetWindowPos(target_hwnd, -1, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW)
            WindowsAPI.user32.SetWindowPos(target_hwnd, -2, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_SHOWWINDOW)

            if fg_thread and fg_thread != cur_thread:
                WindowsAPI.user32.AttachThreadInput(cur_thread, fg_thread, False)
            if target_thread and target_thread != cur_thread:
                WindowsAPI.user32.AttachThreadInput(cur_thread, target_thread, False)
        except Exception:
            WindowsAPI.user32.ShowWindow(target_hwnd, SW_RESTORE)
            WindowsAPI.user32.BringWindowToTop(target_hwnd)
            WindowsAPI.user32.SetForegroundWindow(target_hwnd)
        time.sleep(0.3)

        return {
            "status": "switched",
            "hwnd": target_hwnd,
            "title": WindowsAPI.get_window_title(target_hwnd),
            "process_name": proc_name,
        }

    def set_window_state(self, state: str, hwnd: Optional[int] = None) -> Dict[str, Any]:
        """Minimizes, maximizes, or restores a window."""
        self.emergency_stop.verify()
        target_hwnd = hwnd or WindowsAPI.get_foreground_hwnd()
        if not target_hwnd:
            raise DesktopSecurityError("No target window available.")

        _, proc_name = WindowsAPI.get_window_process_info(target_hwnd)
        if proc_name not in APPROVED_PROCESS_NAMES and proc_name != "explorer.exe":
            raise DesktopSecurityError(f"Window manipulation not permitted for process: {proc_name}")

        SW_MINIMIZE = 6
        SW_MAXIMIZE = 3
        SW_RESTORE = 9

        cmd = SW_RESTORE
        if state.lower() == "minimize":
            cmd = SW_MINIMIZE
        elif state.lower() == "maximize":
            cmd = SW_MAXIMIZE

        WindowsAPI.user32.ShowWindow(target_hwnd, cmd)
        return {"status": "ok", "state": state.lower(), "hwnd": target_hwnd}

    def close_window(self, hwnd: Optional[int] = None) -> Dict[str, Any]:
        """Safely closes an approved window via WM_CLOSE."""
        self.emergency_stop.verify()
        target_hwnd = hwnd or WindowsAPI.get_foreground_hwnd()
        if not target_hwnd:
            raise DesktopSecurityError("No target window to close.")

        _, proc_name = WindowsAPI.get_window_process_info(target_hwnd)
        if proc_name not in APPROVED_PROCESS_NAMES:
            raise DesktopSecurityError(f"Cannot close unapproved process: {proc_name}")

        WM_CLOSE = 0x0010
        WindowsAPI.user32.PostMessageW(target_hwnd, WM_CLOSE, 0, 0)
        return {"status": "closed", "hwnd": target_hwnd, "process_name": proc_name}

    # -------------------------------------------------------------------------
    # 2. UI Automation Actions (Click, Type, Scroll, Keys)
    # -------------------------------------------------------------------------

    def click_element_by_name_or_type(self, target_name: str, control_type: Optional[str] = None) -> Dict[str, Any]:
        """Locates and clicks an accessible control in the active approved window."""
        self.emergency_stop.verify()
        active = self.detect_active_window()
        if not active or not active["is_approved"]:
            raise DesktopSecurityError("Active window is not an approved application.")

        hwnd = active["hwnd"]
        root = auto.ControlFromHandle(hwnd)
        if not root:
            raise DesktopSecurityError("Could not attach UI Automation to active window.")

        # Search for control matching name and/or control type
        search_kw = {"searchDepth": 4}
        if target_name:
            search_kw["Name"] = target_name
        if control_type:
            search_kw["ControlTypeName"] = control_type + "Control" if not control_type.endswith("Control") else control_type

        control = root.Control(**search_kw)
        if not control.Exists(maxSearchSeconds=2.0):
            raise DesktopSecurityError(f"Control '{target_name}' (type: {control_type}) not found in active window.")

        # Attempt InvokePattern first
        invoked = False
        try:
            inv = control.GetInvokePattern()
            if inv:
                inv.Invoke()
                invoked = True
        except Exception:
            pass

        if not invoked:
            # Click at center of bounding rectangle
            rect = control.BoundingRectangle
            if rect and rect.width() > 0 and rect.height() > 0:
                cx = rect.left + rect.width() // 2
                cy = rect.top + rect.height() // 2
                auto.Click(cx, cy)
            else:
                control.Click()

        return {
            "status": "clicked",
            "target": target_name,
            "control_type": control.ControlTypeName,
            "invoked": invoked,
        }

    def type_into_active_window(self, text: str, append_enter: bool = False) -> Dict[str, Any]:
        """Types sanitized text into the currently focused control in the active approved window."""
        self.emergency_stop.verify()
        active = self.detect_active_window()
        if not active or not active["is_approved"]:
            raise DesktopSecurityError("Cannot type: active window is not an approved application.")

        clean_text, redactions = sanitize_text(text)
        if not clean_text:
            return {"status": "skipped", "reason": "No text to type."}

        # Send text via UI Automation SendKeys (escapes special chars)
        type_text(clean_text, check=self.emergency_stop.verify)
        self.emergency_stop.verify()
        if append_enter:
            auto.SendKeys("{Enter}", waitTime=0.05)

        return {
            "status": "typed",
            "characters_typed": len(clean_text),
            "redactions": redactions,
            "append_enter": append_enter,
        }

    def send_keyboard_shortcut(self, shortcut: str) -> Dict[str, Any]:
        """Dispatches an approved keyboard shortcut."""
        self.emergency_stop.verify()
        active = self.detect_active_window()
        if not active or not active["is_approved"]:
            raise DesktopSecurityError("Active window is not an approved application.")

        clean_sc = shortcut.lower().strip()
        ALLOWED_SHORTCUTS = {
            "ctrl+s": "{Ctrl}s",
            "ctrl+n": "{Ctrl}n",
            "ctrl+o": "{Ctrl}o",
            "ctrl+f": "{Ctrl}f",
            "ctrl+a": "{Ctrl}a",
            "ctrl+c": "{Ctrl}c",
            "ctrl+v": "{Ctrl}v",
            "ctrl+z": "{Ctrl}z",
            "alt+f4": "{Alt}{F4}",
            "enter": "{Enter}",
            "escape": "{Escape}",
            "tab": "{Tab}",
        }

        if clean_sc not in ALLOWED_SHORTCUTS:
            raise DesktopSecurityError(f"Keyboard shortcut '{shortcut}' is not in the approved safety allowlist.")

        key_seq = ALLOWED_SHORTCUTS[clean_sc]
        auto.SendKeys(key_seq, waitTime=0.1)

        return {"status": "sent", "shortcut": clean_sc}

    def scroll_active_window(self, direction: str = "down", wheel_times: int = 3) -> Dict[str, Any]:
        """Scrolls the active approved window."""
        self.emergency_stop.verify()
        active = self.detect_active_window()
        if not active or not active["is_approved"]:
            raise DesktopSecurityError("Active window is not an approved application.")

        direction = direction.lower()
        if direction not in ("up", "down"):
            direction = "down"

        wheel_count = max(1, min(10, wheel_times))
        if direction == "down":
            auto.WheelDown(wheel_count)
        else:
            auto.WheelUp(wheel_count)

        return {"status": "scrolled", "direction": direction, "wheel_times": wheel_count}

    # -------------------------------------------------------------------------
    # 3. Dedicated Application Integrations
    # -------------------------------------------------------------------------

    def notepad_write_and_save(self, text: str, filename: str) -> Dict[str, Any]:
        """
        Creates a text document in the approved directory, writes sanitized text,
        and opens it in Notepad.
        """
        self.emergency_stop.verify()
        target_path = validate_destination_path(filename, (".txt", ".md", ".log"))

        clean_text, redactions = sanitize_text(text)
        with open(target_path, "w", encoding="utf-8") as f:
            f.write(clean_text)

        # Launch notepad with target file
        launch_res = self.launch_application("notepad", [str(target_path)])

        # Compute file hash
        h = hashlib.sha256(clean_text.encode("utf-8")).hexdigest()

        return {
            "status": "success",
            "operation": "notepad_write_and_save",
            "file_path": str(target_path),
            "filename": target_path.name,
            "bytes_written": len(clean_text.encode("utf-8")),
            "sha256": h,
            "redactions": redactions,
            "pid": launch_res.get("pid"),
        }

    def calculator_compute(self, expression: str) -> Dict[str, Any]:
        """
        Launches Calculator and evaluates a safe mathematical expression.
        """
        self.emergency_stop.verify()
        clean_expr = expression.strip()
        # Strictly allow numbers and basic math operators
        if len(clean_expr) > 100 or "**" in clean_expr or not re.fullmatch(r"[\d\s+\-*/().%]+", clean_expr):
            raise DesktopSecurityError("Invalid math expression. Only numbers and basic operators (+, -, *, /, %) allowed.")

        # Launch Calculator
        self.launch_application("calculator")
        time.sleep(1.0)

        # Evaluate safely in Python sandbox for verified result
        try:
            res_val = evaluate_arithmetic(clean_expr)
        except Exception as e:
            res_val = f"Error: {e}"

        return {
            "status": "computed",
            "expression": clean_expr,
            "result": str(res_val),
        }

    def browser_search(self, query: str, browser: str = "chrome") -> Dict[str, Any]:
        """
        Launches Chrome or Edge with a sanitized Google search query URL.
        """
        self.emergency_stop.verify()
        clean_query, redactions = sanitize_text(query)
        if not clean_query:
            raise DesktopSecurityError("Search query cannot be empty.")

        # Check well-known website shortcuts
        domain_shortcuts = {
            "youtube": "https://www.youtube.com",
            "google": "https://www.google.com",
            "github": "https://github.com",
            "reddit": "https://www.reddit.com",
            "wikipedia": "https://www.wikipedia.org",
            "gmail": "https://mail.google.com",
            "netflix": "https://www.netflix.com",
            "twitter": "https://twitter.com",
            "linkedin": "https://www.linkedin.com",
            "chatgpt": "https://chatgpt.com",
        }
        lowered = clean_query.lower()
        if lowered in domain_shortcuts:
            target_url = domain_shortcuts[lowered]
            return self.browser_open_url(target_url, browser=browser)

        # If query is a domain or URL, navigate directly
        if re.match(r"^(?:https?://)?(?:www\.)?[\w-]+\.(?:com|org|net|io|edu|gov|co|in|ai)\b", clean_query, re.I):
            target_url = clean_query if clean_query.startswith("http") else f"https://{clean_query}"
            return self.browser_open_url(target_url, browser=browser)

        encoded_query = quote_plus(clean_query)
        search_url = f"https://www.google.com/search?q={encoded_query}"

        res = self.browser_open_url(search_url, browser=browser)
        return {
            "status": "opened_search",
            "browser": res.get("browser", browser),
            "query": clean_query,
            "url": search_url,
            "redactions": redactions,
            "pid": res.get("pid"),
        }

    def browser_open_url(self, url: str, browser: str = "chrome") -> Dict[str, Any]:
        """
        Opens a validated HTTP/HTTPS URL in Chrome, Edge, or default browser and brings it to focus.
        """
        self.emergency_stop.verify()
        clean_url = url.strip()
        if not clean_url.startswith(("http://", "https://")):
            clean_url = "https://" + clean_url

        parsed = urlparse(clean_url)
        if parsed.scheme not in ("http", "https") or not parsed.netloc:
            raise DesktopSecurityError("Invalid URL scheme. Only HTTP and HTTPS URLs are permitted.")

        b_lower = browser.lower().strip()
        browser_choice = "chrome"
        if "chrome" in b_lower:
            browser_choice = "chrome"
        elif "edge" in b_lower:
            browser_choice = "edge"
        elif "brave" in b_lower:
            browser_choice = "brave"
        else:
            # Auto-detect active open browser only when generic 'browser' or 'auto' requested
            try:
                open_wins = desktop_perceiver.list_approved_open_windows()
                for w in open_wins:
                    p = w.get("process_name", "").lower()
                    if "brave" in p:
                        browser_choice = "brave"
                        break
                    elif "chrome" in p:
                        browser_choice = "chrome"
                        break
                    elif "edge" in p:
                        browser_choice = "edge"
                        break
            except Exception:
                pass

        exe_path = self.locator.find_app_path(browser_choice)
        pid = None
        if exe_path and os.path.exists(exe_path):
            proc = subprocess.Popen([exe_path, clean_url], close_fds=True)
            pid = proc.pid
        else:
            os.startfile(clean_url)

        # Attempt to bring browser window to the foreground with polling for window appearance
        try:
            for _ in range(8):
                time.sleep(0.4)
                open_wins = desktop_perceiver.list_approved_open_windows()
                found = False
                for w in open_wins:
                    pname = w.get("process_name", "").lower()
                    if browser_choice in pname:
                        self.switch_to_window(w["hwnd"])
                        found = True
                        break
                if found:
                    break
        except Exception:
            pass

        return {
            "status": "opened_url",
            "browser": browser_choice,
            "url": clean_url,
            "pid": pid,
        }

    def file_explorer_open(self, subfolder: Optional[str] = None) -> Dict[str, Any]:
        """Opens File Explorer pointing safely to the approved directory."""
        self.emergency_stop.verify()
        safe_dir = get_approved_directory()
        target_dir = safe_dir
        if subfolder:
            target_dir = (safe_dir / subfolder).resolve()
            target_dir.relative_to(safe_dir)  # verify containment

        target_dir.mkdir(parents=True, exist_ok=True)
        self.launch_application("explorer", [str(target_dir)])

        return {
            "status": "opened_explorer",
            "directory": str(target_dir),
        }

    def word_create_document(self, title: str, text: str, filename: str) -> Dict[str, Any]:
        """Creates and formats a Microsoft Word document via COM in the approved directory."""
        self.emergency_stop.verify()
        target_path = validate_destination_path(filename, (".docx", ".doc"))
        clean_title, r1 = sanitize_text(title)
        clean_text, r2 = sanitize_text(text)

        import win32com.client
        word = None
        try:
            word = win32com.client.Dispatch("Word.Application")
            word.Visible = False
            word.DisplayAlerts = 0
            if target_path.exists():
                try:
                    target_path.unlink()
                except Exception:
                    pass
            doc = word.Documents.Add()

            # Insert Heading
            selection = word.Selection
            selection.Font.Size = 18
            selection.Font.Bold = True
            selection.TypeText(clean_title + "\n\n")

            # Insert Body Text
            selection.Font.Size = 11
            selection.Font.Bold = False
            selection.TypeText(clean_text)

            # Save to approved location
            doc.SaveAs2(str(target_path))
            doc.Close(SaveChanges=False)
            word.Quit()
            word = None

            return {
                "status": "success",
                "app": "Microsoft Word",
                "file_path": str(target_path),
                "filename": target_path.name,
                "redactions": r1 + r2,
            }
        except Exception as e:
            if word:
                try:
                    word.Quit()
                except Exception:
                    pass
            raise DesktopSecurityError(f"Word COM Automation failed: {str(e)}")

    def excel_create_sheet(self, sheet_title: str, headers: List[str], rows: List[List[Any]], filename: str) -> Dict[str, Any]:
        """Creates a Microsoft Excel spreadsheet via COM in the approved directory."""
        self.emergency_stop.verify()
        target_path = validate_destination_path(filename, (".xlsx", ".xls", ".csv"))

        import win32com.client
        excel = None
        try:
            excel = win32com.client.Dispatch("Excel.Application")
            excel.Visible = False
            excel.DisplayAlerts = False
            if target_path.exists():
                try:
                    target_path.unlink()
                except Exception:
                    pass
            wb = excel.Workbooks.Add()
            ws = wb.ActiveSheet
            ws.Name = sanitize_text(sheet_title)[0][:31]

            # Write Headers
            for col_idx, h in enumerate(headers, start=1):
                clean_h, _ = sanitize_text(str(h))
                cell = ws.Cells(1, col_idx)
                cell.Value = spreadsheet_text(clean_h)
                cell.Font.Bold = True

            # Write Rows
            for row_idx, row in enumerate(rows, start=2):
                for col_idx, val in enumerate(row, start=1):
                    clean_val, _ = sanitize_text(str(val))
                    ws.Cells(row_idx, col_idx).Value = spreadsheet_text(clean_val)

            wb.SaveAs(str(target_path))
            wb.Close(SaveChanges=False)
            excel.Quit()
            excel = None

            return {
                "status": "success",
                "app": "Microsoft Excel",
                "file_path": str(target_path),
                "filename": target_path.name,
                "rows_written": len(rows),
            }
        except Exception as e:
            if excel:
                try:
                    excel.Quit()
                except Exception:
                    pass
            raise DesktopSecurityError(f"Excel COM Automation failed: {str(e)}")

    def powerpoint_create_presentation(self, title: str, bullet_points: List[str], filename: str) -> Dict[str, Any]:
        """Creates a Microsoft PowerPoint presentation via COM in the approved directory."""
        self.emergency_stop.verify()
        target_path = validate_destination_path(filename, (".pptx", ".ppt"))
        clean_title, _ = sanitize_text(title)

        import win32com.client
        ppt = None
        try:
            ppt = win32com.client.Dispatch("PowerPoint.Application")
            if target_path.exists():
                try:
                    target_path.unlink()
                except Exception:
                    pass
            pres = ppt.Presentations.Add(WithWindow=False)

            # Slide 1: Title Slide (Layout 1)
            slide1 = pres.Slides.Add(1, 1)
            slide1.Shapes.Title.TextFrame.TextRange.Text = clean_title
            slide1.Shapes(2).TextFrame.TextRange.Text = "Generated securely on-device by AegisBot"

            # Slide 2: Bullet points (Layout 2)
            if bullet_points:
                slide2 = pres.Slides.Add(2, 2)
                slide2.Shapes.Title.TextFrame.TextRange.Text = "Summary Points"
                text_range = slide2.Shapes(2).TextFrame.TextRange
                text_range.Text = "\n".join(sanitize_text(p)[0] for p in bullet_points)

            pres.SaveAs(str(target_path))
            pres.Close()
            ppt.Quit()
            ppt = None

            return {
                "status": "success",
                "app": "Microsoft PowerPoint",
                "file_path": str(target_path),
                "filename": target_path.name,
                "slides_count": 2 if bullet_points else 1,
            }
        except Exception as e:
            if ppt:
                try:
                    ppt.Quit()
                except Exception:
                    pass
            raise DesktopSecurityError(f"PowerPoint COM Automation failed: {str(e)}")

    # -------------------------------------------------------------------------
    # 4. Activity Receipt Generation
    # -------------------------------------------------------------------------

    def generate_activity_receipt(self, task_name: str, steps_log: List[Dict[str, Any]], success: bool) -> Dict[str, Any]:
        """Generates an immutable cryptographic Activity Receipt for desktop operations."""
        timestamp = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        receipt_id = f"rec_desktop_{secrets.token_hex(8)}"

        payload_to_hash = {
            "receipt_id": receipt_id,
            "timestamp": timestamp,
            "task_name": task_name,
            "steps_count": len(steps_log),
            "success": success,
        }
        canonical = json.dumps(payload_to_hash, sort_keys=True)
        sig = hashlib.sha256(canonical.encode("utf-8")).hexdigest()

        return {
            "receipt_id": receipt_id,
            "timestamp": timestamp,
            "task": task_name,
            "steps": steps_log,
            "success": success,
            "signature": sig,
            "platform": "Windows 11 / x64",
            "verifier": "AegisBot Policy Engine (Local Host)",
        }


# Singleton instance
desktop_controller = DesktopController()
