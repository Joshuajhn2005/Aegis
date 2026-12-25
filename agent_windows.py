"""Windows side of the agent loop: read a window through UI Automation and act on it.

Run from a terminal with:  python -B agent_windows.py "open calculator and work out 12 * 7"
Press Esc at any time to stop.
"""

import argparse
import ctypes
import os
import re
import sys
import threading
import time

import uiautomation as auto

from agent_loop import AgentError, AgentLoop, Element, Observation, StopRequested
from desktop_controller import (DesktopSecurityError, EmergencyStopTriggered, desktop_controller,
                                emergency_stop)
from desktop_perception import RESTRICTED_PROCESS_NAMES, WindowsAPI, desktop_perceiver, sanitize_text
from server.ollama_client import query_ollama
from typing_input import type_text

DEFAULT_MODEL = os.getenv("AEGIS_AGENT_MODEL", "qwen3:latest")
DEFAULT_HOST = os.getenv("AEGIS_OLLAMA_HOST", "http://127.0.0.1:11434")

APP_PROCESSES = {
    "notepad": {"notepad.exe"},
    "calculator": {"calculatorapp.exe", "applicationframehost.exe", "calc.exe"},
    "chrome": {"chrome.exe"},
    "edge": {"msedge.exe"},
    "brave": {"brave.exe"},
    "explorer": {"explorer.exe"},
    "word": {"winword.exe"},
    "excel": {"excel.exe"},
    "powerpoint": {"powerpnt.exe"},
}
# The taskbar and desktop can start any program, so they are never a target.
SHELL_CLASSES = {"Shell_TrayWnd", "Shell_SecondaryTrayWnd", "Progman", "WorkerW"}
CONTROL_ROLES = {"Button", "Edit", "Document", "Hyperlink", "MenuItem", "TabItem", "ComboBox",
                 "CheckBox", "RadioButton", "ListItem", "TreeItem", "SplitButton"}
KEY_CODES = {
    "enter": "{Enter}", "tab": "{Tab}", "escape": "{Esc}", "backspace": "{Back}", "delete": "{Delete}",
    "up": "{Up}", "down": "{Down}", "left": "{Left}", "right": "{Right}", "pageup": "{PageUp}",
    "pagedown": "{PageDown}", "ctrl+a": "{Ctrl}a", "ctrl+c": "{Ctrl}c", "ctrl+v": "{Ctrl}v",
    "ctrl+s": "{Ctrl}s", "ctrl+n": "{Ctrl}n", "ctrl+f": "{Ctrl}f",
}
MODEL_ERRORS = {
    "OLLAMA_UNAVAILABLE": "Ollama is not running on this computer.",
    "OLLAMA_MODEL_UNAVAILABLE": "That model is not installed in Ollama.",
    "OLLAMA_TIMEOUT": "The local model took too long to answer.",
    "OLLAMA_PRIVACY_UNVERIFIED": "Ollama's cloud features are not switched off. Set OLLAMA_NO_CLOUD=1 and restart Ollama.",
}
MAX_CONTROLS, MAX_TEXTS, MAX_NODES, WALK_SECONDS = 60, 30, 1500, 8.0


def walk(root):
    """Yield the controls under root in reading order, bounded in size and time."""
    stack, seen, deadline = [root], 0, time.monotonic() + WALK_SECONDS
    while stack and seen < MAX_NODES and time.monotonic() < deadline:
        control = stack.pop()
        seen += 1
        yield control
        try:
            stack.extend(reversed(control.GetChildren()))
        except Exception:
            continue


def clean(text, limit):
    text = re.sub("[\ue000-\uf8ff]", "", text or "")  # icon-font glyphs mean nothing to the model
    return sanitize_text(text)[0][:limit]


def control_value(control, limit=300):
    for read in (lambda: control.GetPattern(auto.PatternId.ValuePattern).Value,
                 lambda: control.GetPattern(auto.PatternId.TextPattern).DocumentRange.GetText(limit)):
        try:
            return clean(read(), limit)
        except Exception:
            continue
    return ""


def approved_windows():
    windows = []
    for window in desktop_perceiver.list_approved_open_windows():
        name = ctypes.create_unicode_buffer(256)
        WindowsAPI.user32.GetClassNameW(window["hwnd"], name, 256)
        if name.value in SHELL_CLASSES:
            continue
        # Apps keep helper pop-ups (menus, tooltips) as separate top-level windows.
        style = WindowsAPI.user32.GetWindowLongW(window["hwnd"], -20)  # GWL_EXSTYLE
        if style & 0x80 or window["title"].lower() in ("popuphost", "pop-uphost"):  # WS_EX_TOOLWINDOW
            continue
        # This host process also runs Windows Settings; only Calculator is wanted.
        if window["process_name"] == "applicationframehost.exe" and "Calculator" not in window["title"]:
            continue
        windows.append(window)
    return windows


def read_window_text(hwnd, limit=4000):
    """Visible text of one window, with personal data and secrets removed."""
    parts, size = [], 0
    with auto.UIAutomationInitializerInThread():
        for control in walk(auto.ControlFromHandle(hwnd)):
            try:
                if control.ControlTypeName not in ("TextControl", "HyperlinkControl") or control.IsOffscreen:
                    continue
                text = clean(control.Name, 600).strip()
            except Exception:
                continue
            if text and text not in parts[-3:]:
                parts.append(text)
                size += len(text)
                if size >= limit:
                    break
    return "\n".join(parts)[:limit]


class WindowsEnvironment:
    def __init__(self, stop_event, settle_seconds=1.0):
        self.stop_event = stop_event
        self.settle_seconds = settle_seconds
        self.target = None  # hwnd the agent is working in
        self.handles = {}  # element id -> (control, name as observed)
        self.window_numbers = {}
        self.sending_escape = False

    def _follow_dialog(self):
        """If the target app opened a dialog, work in the dialog."""
        front = WindowsAPI.get_foreground_hwnd()
        if not front or front == self.target or not WindowsAPI.is_window_visible(front):
            return
        if WindowsAPI.get_window_process_info(front)[0] == WindowsAPI.get_window_process_info(self.target)[0]:
            if any(w["hwnd"] == front for w in approved_windows()):
                self.target = front

    def observe(self):
        self.handles, self.window_numbers = {}, {}
        if self.target and not WindowsAPI.is_window_visible(self.target):
            self.target = None
        if self.target:
            self._follow_dialog()
        obs = Observation()
        others = [w for w in approved_windows() if w["hwnd"] != self.target]
        for number, window in enumerate(others[:12], 1):
            self.window_numbers[number] = window["hwnd"]
            obs.windows.append((number, window["title"][:80], window["process_name"]))
        if not self.target:
            return obs

        _, process = WindowsAPI.get_window_process_info(self.target)
        if process in RESTRICTED_PROCESS_NAMES:
            obs.blocked_reason = f"{process} is off limits to the agent."
            return obs
        obs.title = clean(WindowsAPI.get_window_title(self.target), 100)
        obs.process = process
        for control in walk(auto.ControlFromHandle(self.target)):
            try:
                role = control.ControlTypeName.removesuffix("Control")
                if role not in CONTROL_ROLES and role != "Text":
                    continue
                rect = control.BoundingRectangle
                if control.IsOffscreen or rect.width() <= 0 or rect.height() <= 0:
                    continue
                raw_name = control.Name or ""
                name = clean(raw_name, 80).strip()
                if role == "Text":
                    if name and name not in obs.texts and len(obs.texts) < MAX_TEXTS:
                        obs.texts.append(name)
                    continue
                if len(obs.elements) >= MAX_CONTROLS or (not name and role not in ("Edit", "Document")):
                    continue
                secret = bool(control.IsPassword)
                value = control_value(control) if role in ("Edit", "Document", "ComboBox") and not secret else ""
                number = len(obs.elements) + 1
                obs.elements.append(Element(number, role, name, value, bool(control.IsEnabled), secret))
                self.handles[number] = (control, raw_name)
            except Exception:
                continue
        return obs

    def _check_stop(self):
        if self.stop_event.is_set() or emergency_stop.is_stopped():
            raise StopRequested("Stopped by the user.")

    def _focus_target(self):
        if not self.target:
            raise AgentError("No window is selected.")
        desktop_controller.switch_to_window(self.target)
        if WindowsAPI.get_foreground_hwnd() != self.target:
            raise AgentError("Windows would not bring the target window to the front.")

    def _open(self, app):
        names = APP_PROCESSES[app]
        before = {w["hwnd"] for w in approved_windows()}
        desktop_controller.launch_application(app)
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            self._check_stop()
            matches = [w["hwnd"] for w in approved_windows() if w["process_name"] in names]
            fresh = [h for h in matches if h not in before]
            front = WindowsAPI.get_foreground_hwnd()
            if fresh or front in matches:
                self.target = fresh[0] if fresh else front
                return
            if matches and time.monotonic() > deadline - 6:
                self.target = matches[0]
                return
            time.sleep(0.4)
        raise AgentError(f"{app} did not show a window.")

    def _element(self, number):
        control, name = self.handles.get(number, (None, None))
        try:
            if control is None or (control.Name or "") != name or control.IsOffscreen:
                raise AgentError("The control changed before it could be used.")
        except AgentError:
            raise
        except Exception:
            raise AgentError("The control is no longer there.")
        return control

    def _click(self, control):
        for pattern, method in ((auto.PatternId.InvokePattern, "Invoke"), (auto.PatternId.TogglePattern, "Toggle"),
                                (auto.PatternId.SelectionItemPattern, "Select"),
                                (auto.PatternId.ExpandCollapsePattern, "Expand")):
            found = control.GetPattern(pattern)
            if found:
                getattr(found, method)()
                return
        self._click_point(control)

    def _click_point(self, control):
        rect = control.BoundingRectangle
        x, y = (rect.left + rect.right) // 2, (rect.top + rect.bottom) // 2
        hit = WindowsAPI.user32.WindowFromPoint(ctypes.wintypes.POINT(x, y))
        if WindowsAPI.user32.GetAncestor(hit, 2) != self.target:  # 2 = GA_ROOT
            raise AgentError("Another window covers that control.")
        auto.Click(x, y)

    def _type(self, control, text):
        control.SetFocus()
        time.sleep(0.2)
        if not auto.ControlsAreSame(auto.GetFocusedControl(), control):
            self._click_point(control)
            time.sleep(0.2)
            if not auto.ControlsAreSame(auto.GetFocusedControl(), control):
                raise AgentError("Could not put the cursor in that field.")
        self._check_stop()
        if control.ControlTypeName != "DocumentControl":
            auto.SendKeys("{Ctrl}a", waitTime=0.05)  # single-line fields are replaced, documents appended to
        type_text(text, check=self._check_stop)
        time.sleep(0.3)
        shown = control_value(control, limit=4000)
        # Apps may autocorrect or drop fast input, so confirm what actually arrived.
        if shown and "".join(clean(text, 4000).split()) not in "".join(shown.split()):
            raise AgentError(f"The field does not show the typed text. It now reads: {shown[-120:]!r}")

    def perform(self, action, obs):
        self._check_stop()
        kind = action["action"]
        try:
            if kind == "open_app":
                self._open(action["app"])
            elif kind == "switch_window":
                self.target = self.window_numbers[action["window"]]
                self._focus_target()
            else:
                self._focus_target()
                self._check_stop()
                if kind == "click":
                    self._click(self._element(action["element"]))
                elif kind == "type":
                    self._type(self._element(action["element"]), action["text"])
                elif kind == "press":
                    self.sending_escape = action["key"] == "escape"
                    auto.SendKeys(KEY_CODES[action["key"]], waitTime=0.2)
                    self.sending_escape = False
                elif kind == "scroll":
                    desktop_controller.scroll_active_window(action["direction"])
        except EmergencyStopTriggered:
            raise StopRequested("Stopped by the user.")
        except DesktopSecurityError as error:
            raise AgentError(str(error))
        except AgentError:
            raise
        except Exception as error:
            raise AgentError(f"Windows reported an error ({type(error).__name__}).")
        finally:
            self.sending_escape = False
        time.sleep(self.settle_seconds)


def watch_escape(env, finished):
    """Set the stop event when the user presses Esc anywhere."""
    state = ctypes.windll.user32.GetAsyncKeyState
    state(0x1B)  # discard a press from before this task
    while not finished.wait(0.05):
        if state(0x1B) & 0x8000 and not env.sending_escape:
            env.stop_event.set()


def local_model(model, host):
    def ask(prompt, schema):
        # A first call loads the model, which can take well over a minute on a small GPU.
        reply = query_ollama(prompt, model, host, require_local_only=True, plan_only=True, response_schema=schema,
                             timeout=300)
        if not reply.get("success"):
            raise AgentError(MODEL_ERRORS.get(reply.get("code"), "The local model returned no usable answer."))
        return reply["output"]
    return ask


def run_agent(task, *, approve, report, cancel=None, model=DEFAULT_MODEL, host=DEFAULT_HOST, max_steps=15):
    task = task.strip()
    if not task or len(task) > 1000:
        raise ValueError("Enter a task of up to 1,000 characters.")
    env = WindowsEnvironment(cancel or threading.Event())
    finished = threading.Event()
    watcher = threading.Thread(target=watch_escape, args=(env, finished), daemon=True)
    watcher.start()
    try:
        with auto.UIAutomationInitializerInThread():
            loop = AgentLoop(env, local_model(model, host), approve=approve, report=report,
                             should_stop=lambda: env.stop_event.is_set() or emergency_stop.is_stopped(),
                             max_steps=max_steps)
            return loop.run(task)
    finally:
        finished.set()


def main(argv=None):
    parser = argparse.ArgumentParser(description="Run one task with the local agent.")
    parser.add_argument("task")
    parser.add_argument("--model", default=DEFAULT_MODEL)
    parser.add_argument("--host", default=DEFAULT_HOST)
    parser.add_argument("--max-steps", type=int, default=15)
    args = parser.parse_args(argv)

    def approve(description):
        try:
            return input(f"\nAllow this?\n{description}\n[y/N] ").strip().lower() == "y"
        except EOFError:
            return False

    result = run_agent(args.task, approve=approve, report=lambda line: print(line, flush=True),
                       model=args.model, host=args.host, max_steps=args.max_steps)
    print(f"\n{result.status}: {result.message}")
    return 0 if result.status == "done" else 1


if __name__ == "__main__":
    sys.dont_write_bytecode = True
    sys.exit(main())
