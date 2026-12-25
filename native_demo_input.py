"""Windows pointer and keyboard input for the owned food demo tab."""

import time
from uuid import uuid4

from desktop_windows import TaskError


class NativeDemoInput:
    def __init__(self, page):
        import uiautomation as automation
        from desktop_controller import desktop_controller
        from desktop_perception import WindowsAPI, desktop_perceiver

        self.page = page
        self.url = page.url
        self.automation = automation
        self.controller = desktop_controller
        self.windows = WindowsAPI
        self.title = "Campus Kitchen | AegisBot " + uuid4().hex[:12]
        page.evaluate("title => { document.title = title; }", self.title)
        self.hwnd = None
        self.perceiver = desktop_perceiver

    def activate(self):
        from desktop_controller import DesktopSecurityError, EmergencyStopTriggered

        try:
            self.controller.emergency_stop.verify()
            self.page.bring_to_front()
            deadline = time.monotonic() + 2
            while True:
                matches = self.perceiver.list_approved_open_windows()
                handles = [window["hwnd"] for window in matches
                           if window["process_name"] == "chrome.exe" and window["title"].startswith(self.title)]
                if handles or time.monotonic() >= deadline:
                    break
                time.sleep(0.1)
            if len(handles) != 1:
                raise TaskError("Windows could not uniquely identify the AegisBot Chrome window.")
            self.hwnd = handles[0]
            if self.windows.get_foreground_hwnd() != self.hwnd:
                self.controller.switch_to_window(self.hwnd)
            self._check_target()
        except (DesktopSecurityError, EmergencyStopTriggered) as error:
            raise TaskError(str(error)) from None

    def _check_target(self):
        from desktop_controller import EmergencyStopTriggered

        try:
            self.controller.emergency_stop.verify()
        except EmergencyStopTriggered as error:
            raise TaskError(str(error)) from None
        if (self.windows.get_foreground_hwnd() != self.hwnd or self.page.url != self.url
                or self.page.title() != self.title or not self.page.evaluate("document.hasFocus()")):
            raise TaskError("AegisBot stopped Windows input because focus left the food demo window.")

    def arrow(self, direction):
        self._check_target()
        self.automation.SendKeys({"ArrowDown": "{Down}", "ArrowUp": "{Up}"}[direction], waitTime=0.05)

    def click(self, button):
        from comtypes import COMError

        button.scroll_into_view_if_needed(timeout=3000)
        name = button.inner_text(timeout=3000)
        self._check_target()
        try:
            x, y = self._verified_button_point(name)
        except COMError:
            # UI Automation can fail for Chrome even when the page is interactive.
            # Use the verified page button's native keyboard activation instead.
            self._check_target()
            button.focus(timeout=3000)
            if not button.is_enabled() or not button.evaluate("element => element === document.activeElement"):
                raise TaskError(f"Windows could not verify keyboard focus on '{name}'.") from None
            self._check_target()
            self.automation.SendKeys("{Enter}", waitTime=0.35)
            return
        self._check_target()
        self.automation.Click(x, y, waitTime=0.35)

    def _verified_button_point(self, name):
        root = self.automation.ControlFromHandle(self.hwnd)
        if not root:
            raise TaskError("Windows could not inspect the AegisBot Chrome window.")
        control = root.ButtonControl(Name=name, searchDepth=18)
        if not control.Exists(maxSearchSeconds=1):
            raise TaskError(f"Windows could not locate the visible button '{name}'.")
        rect = control.BoundingRectangle
        if rect.width() <= 0 or rect.height() <= 0:
            raise TaskError(f"The button '{name}' is out of view.")
        x, y = (rect.left + rect.right) // 2, (rect.top + rect.bottom) // 2

        self.automation.MoveTo(x, y, moveSpeed=0.65, waitTime=0.15)
        self._check_target()
        hit = self.automation.ControlFromPoint(x, y)
        for _ in range(4):
            if not hit or hit.ControlTypeName == "ButtonControl":
                break
            hit = hit.GetParentControl()
        if not hit or hit.Name != name or hit.ControlTypeName != "ButtonControl" or hit.ProcessId != control.ProcessId:
            raise TaskError("The pointer target changed before the click. AegisBot stopped.")
        return x, y
