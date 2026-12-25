"""Windowed controls for recording the AegisBot demo."""

from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack
import tkinter as tk
from tkinter import ttk

from aegis_cli import listen, run_command
from chrome_session import ChromeSession
from desktop_windows import TaskError


DEMO_COMMAND = "order 2 paneer wraps and 1 lime soda under 500 in the demo"


class DemoApp:
    def __init__(self, root):
        self.root = root
        self.worker = ThreadPoolExecutor(max_workers=1, thread_name_prefix="aegis-demo")
        self.resources = ExitStack()
        self.chrome = None
        self.native_initialized = False
        self.busy = False
        self.closing = False

        root.title("AegisBot Demo")
        root.geometry("550x500")
        root.minsize(390, 360)
        root.option_add("*Font", ("Segoe UI", 10))
        root.configure(background="#101b28")
        style = ttk.Style(root)
        style.theme_use("clam")
        style.configure("Demo.TFrame", background="#101b28")
        style.configure("Demo.TLabel", background="#101b28", foreground="#e6edf5")
        style.configure("Title.Demo.TLabel", font=("Segoe UI", 23, "bold"))
        style.configure("Demo.TCheckbutton", background="#101b28", foreground="#e6edf5")
        style.map("Demo.TCheckbutton", background=[("active", "#1b3044")])
        style.configure("Approve.TButton", background="#a4e4b2", foreground="#152c20")

        panel = ttk.Frame(root, style="Demo.TFrame", padding=22)
        panel.pack(fill="both", expand=True)
        ttk.Label(panel, text="AegisBot Demo", style="Title.Demo.TLabel").pack(anchor="w")
        ttk.Label(panel, text="Local restaurant simulation", style="Demo.TLabel").pack(anchor="w", pady=(0, 18))
        ttk.Label(panel, text="Command", style="Demo.TLabel").pack(anchor="w")
        self.command = tk.StringVar(value=DEMO_COMMAND)
        entry = ttk.Entry(panel, textvariable=self.command)
        entry.pack(fill="x", pady=(4, 9), ipady=5)
        entry.bind("<Return>", lambda _: self.start(self.command.get()))
        self.native = tk.BooleanVar(value=True)
        ttk.Checkbutton(panel, text="Use Windows mouse and keyboard", variable=self.native,
                        style="Demo.TCheckbutton").pack(anchor="w", pady=(0, 12))

        actions = ttk.Frame(panel, style="Demo.TFrame")
        actions.pack(fill="x")
        self.run = ttk.Button(actions, text="Run command", command=lambda: self.start(self.command.get()))
        self.speak = ttk.Button(actions, text="Speak", command=lambda: self.start(None))
        self.approve = ttk.Button(actions, text="Approve", style="Approve.TButton",
                                  command=self.approve_order, state="disabled")
        self.run.pack(side="left")
        self.speak.pack(side="left", padx=8)
        self.approve.pack(side="right")
        self.approval_command = None
        self.status = tk.StringVar(value="Ready")
        ttk.Label(panel, textvariable=self.status, style="Demo.TLabel").pack(anchor="w", pady=(16, 6))
        self.log = tk.Text(panel, height=9, wrap="word", padx=10, pady=8, borderwidth=0,
                           background="#1b2a39", foreground="#e6edf5", state="disabled")
        self.log.pack(fill="both", expand=True)
        entry.focus_set()
        root.protocol("WM_DELETE_WINDOW", self.close)

    def start(self, command):
        if self.busy or self.closing or (command is not None and not command.strip()):
            return
        self.busy = True
        self.status.set("Listening…" if command is None else "AegisBot is working in Chrome…")
        for button in (self.run, self.speak, self.approve):
            button.config(state="disabled")
        future = self.worker.submit(self.execute, command, self.native.get())
        self.root.after(60, self.finish, future)

    def execute(self, command, native):
        # Playwright starts, runs, and closes on this same worker thread.
        if self.chrome is None:
            self.chrome = ChromeSession(self.resources)
        self.chrome.native_input = native
        try:
            if native and not self.native_initialized:
                import uiautomation

                self.resources.enter_context(uiautomation.UIAutomationInitializerInThread())
                self.native_initialized = True
            command = listen() if command is None else command.strip()
            result, failed = run_command(command, self.chrome), False
        except TaskError as error:
            result, failed = str(error), True
        approval = None
        if self.chrome.pending_order:
            approval = "confirm demo order"
        elif self.chrome.pending_demo:
            approval = "confirm demo booking"
        return command, result, failed, approval

    def finish(self, future):
        if self.closing:
            return
        if not future.done():
            self.root.after(60, self.finish, future)
            return
        try:
            command, result, failed, self.approval_command = future.result()
        except Exception as error:
            command, result, failed, self.approval_command = None, str(error), True, None
        self.log.config(state="normal")
        if command:
            self.log.insert("end", f"{command}\n")
        self.log.insert("end", result + "\n\n")
        self.log.see("end")
        self.log.config(state="disabled")
        self.busy = False
        self.status.set("Check the activity below" if failed else "Waiting for approval" if self.approval_command else "Ready")
        self.run.config(state="normal")
        self.speak.config(state="normal")
        self.approve.config(state="normal" if self.approval_command else "disabled")

    def approve_order(self):
        if self.approval_command:
            self.start(self.approval_command)

    def close(self):
        if self.closing:
            return
        self.closing = True
        for button in (self.run, self.speak, self.approve):
            button.config(state="disabled")
        self.status.set("Closing Chrome…")
        future = self.worker.submit(self.resources.close)
        self.root.after(60, self.finish_close, future)

    def finish_close(self, future):
        if not future.done():
            self.root.after(60, self.finish_close, future)
            return
        self.worker.shutdown(wait=False)
        self.root.destroy()


if __name__ == "__main__":
    window = tk.Tk()
    DemoApp(window)
    window.mainloop()
