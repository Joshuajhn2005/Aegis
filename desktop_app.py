"""
AegisBot Desktop Companion (v0.11.0 — Maker Edition)
Privacy-first Windows desktop automation assistant.
Run with: python -B desktop_app.py
"""

import os
import queue
import sys
import threading
import tkinter as tk
from tkinter import filedialog, messagebox, ttk
from tkinter.scrolledtext import ScrolledText

if __name__ == "__main__":
    sys.dont_write_bytecode = True

from desktop_agent import DesktopAgent, TaskError, Workspace
from desktop_windows import recognize_speech, speak
from desktop_perception import desktop_perceiver
from desktop_controller import desktop_controller, emergency_stop, get_approved_directory


class DesktopApp:
    def __init__(self, root):
        self.root = root
        self.root.title("AegisBot Desktop Companion — v0.11.0 Maker Edition")
        self.root.geometry("860x700")
        self.root.minsize(640, 560)
        try:
            safe_dir = get_approved_directory()
            self.workspace = Workspace(str(safe_dir))
        except Exception:
            self.workspace = None
        self.events = queue.Queue()
        self.closed = threading.Event()
        self.audio_in_progress = threading.Event()
        self.current_worker = None
        self.cancel = threading.Event()
        self.root.protocol("WM_DELETE_WINDOW", self.close)

        model = os.getenv("AEGIS_LLM_MODEL", "qwen3-vl:2b")
        ollama_host = os.getenv("AEGIS_OLLAMA_HOST", "http://127.0.0.1:11434")
        self.agent = DesktopAgent(model, ollama_host)

        # Apply OLED Dark Cybersecurity Theme
        self.apply_cyber_theme()

        main = ttk.Frame(root, padding=16)
        main.pack(fill="both", expand=True)

        # Header with Logo & Version Badge
        header = ttk.Frame(main)
        header.pack(fill="x", pady=(0, 10))
        
        title_box = ttk.Frame(header)
        title_box.pack(side="left", fill="x", expand=True)
        ttk.Label(title_box, text="AEGISBOT", font=("Segoe UI", 18, "bold"), foreground="#00f2fe").pack(anchor="w")
        ttk.Label(title_box, text="Privacy-First Desktop Automation • Your AI. Your Device. Your Privacy.",
                  font=("Segoe UI", 9), foreground="#8492a6").pack(anchor="w")

        # Security Status Pill
        shield_frame = tk.Frame(header, bg="#07080b", bd=1, relief="solid", padx=10, pady=5)
        shield_frame.pack(side="right")
        tk.Label(shield_frame, text="🛡️ STRICT POLICY BOUNDARY", font=("Segoe UI", 9, "bold"),
                 bg="#07080b", fg="#10b981").pack()

        # Status & Telemetry Bar
        status_bar = tk.Frame(main, bg="#07080b", bd=1, relief="solid", padx=10, pady=6)
        status_bar.pack(fill="x", pady=(0, 12))
        
        self.agent_status_lbl = tk.Label(status_bar, text="Agent: READY (Loopback)", font=("Segoe UI", 9),
                                         bg="#07080b", fg="#00f2fe")
        self.agent_status_lbl.pack(side="left", padx=(0, 15))

        self.bridge_status_lbl = tk.Label(status_bar, text="Bridge: 127.0.0.1:8000", font=("Segoe UI", 9),
                                          bg="#07080b", fg="#a855f7")
        self.bridge_status_lbl.pack(side="left", padx=(0, 15))

        self.provider_lbl = tk.Label(status_bar, text="Model: local Ollama only", font=("Segoe UI", 9),
                                     bg="#07080b", fg="#10b981")
        self.provider_lbl.pack(side="left")

        # Emergency Stop Button
        self.stop_btn = tk.Button(status_bar, text="🛑 EMERGENCY STOP", font=("Segoe UI", 8, "bold"),
                                  bg="#dc2626", fg="#ffffff", activebackground="#b91c1c", activeforeground="#ffffff",
                                  bd=0, padx=8, pady=2, cursor="hand2", command=self.emergency_stop)
        self.stop_btn.pack(side="right")

        # Voice Controls
        ctrl_row = ttk.Frame(main)
        ctrl_row.pack(fill="x", pady=(0, 10))

        self.voice_button = ttk.Button(ctrl_row, text="🎤 Speak Command (F8)", style="Accent.TButton", command=self.listen)
        self.voice_button.pack(side="left", padx=(0, 8))

        self.perceive_button = ttk.Button(ctrl_row, text="🖥️ Perceive Active Window (F7)", command=self.perceive_desktop)
        self.perceive_button.pack(side="left", padx=(0, 10))
        self.root.bind("<F7>", lambda e: self.perceive_desktop())

        self.spoken_replies = tk.BooleanVar(value=True)
        ttk.Checkbutton(ctrl_row, text="Spoken replies", variable=self.spoken_replies).pack(side="left", padx=(0, 15))
        self.root.bind("<F8>", self.listen)

        # Workspace Folder Row
        folder_row = ttk.Frame(main)
        folder_row.pack(fill="x", pady=(0, 8))
        self.folder_button = ttk.Button(folder_row, text="Choose Folder", command=self.choose_folder)
        self.folder_button.pack(side="left", padx=(0, 10))
        folder_text = str(self.workspace.root) if self.workspace else "No folder selected (required for file & Notepad tasks)"
        folder_color = "#10b981" if self.workspace else "#8492a6"
        self.folder_label = ttk.Label(folder_row, text=folder_text, foreground=folder_color)
        self.folder_label.pack(side="left", fill="x", expand=True)

        # Browser Bridge Token Row
        bridge_row = ttk.Frame(main)
        bridge_row.pack(fill="x", pady=(0, 10))
        ttk.Label(bridge_row, text="Browser Bridge Token:").pack(side="left", padx=(0, 10))
        self.browser_token = ttk.Entry(bridge_row, show="*")
        self.browser_token.insert(0, os.getenv("AEGIS_CLIENT_TOKEN", ""))
        self.browser_token.pack(side="left", fill="x", expand=True)

        # Command Input Box
        cmd_box = ttk.Frame(main)
        cmd_box.pack(fill="x", pady=(0, 8))
        ttk.Label(cmd_box, text="Natural Language Command:", font=("Segoe UI", 10, "bold"),
                  foreground="#00f2fe").pack(anchor="w", pady=(0, 4))
        
        input_row = ttk.Frame(cmd_box)
        input_row.pack(fill="x")
        self.task = ttk.Entry(input_row, font=("Segoe UI", 11))
        self.task.pack(side="left", fill="x", expand=True, padx=(0, 8))
        self.task.bind("<Return>", self.run_task)
        self.task.focus()

        self.run_button = ttk.Button(input_row, text="Execute Task", style="Accent.TButton", command=self.run_task)
        self.run_button.pack(side="right")

        self.agent_button = ttk.Button(input_row, text="Run as Agent", command=self.run_agent_task)
        self.agent_button.pack(side="right", padx=(0, 8))

        ttk.Label(main, text="Run as Agent takes any task and works step by step (press Esc to stop). Execute Task supports: 'Open Notepad', 'Open Calculator', 'Find files containing notes', 'Search Brave for train schedules', 'Show desktop'",
                  font=("Segoe UI", 8), foreground="#8492a6").pack(anchor="w", pady=(0, 10))

        # Paned view for Result & Activity
        paned = ttk.PanedWindow(main, orient="vertical")
        paned.pack(fill="both", expand=True)

        # Result Card
        res_frame = ttk.Frame(paned)
        paned.add(res_frame, weight=1)
        ttk.Label(res_frame, text="Execution Result & Output", font=("Segoe UI", 10, "bold"),
                  foreground="#00f2fe").pack(anchor="w", pady=(0, 4))
        self.output = ScrolledText(res_frame, height=6, wrap="word", state="disabled", font=("Consolas", 10),
                                   bg="#07080b", fg="#f1f5f9", insertbackground="#00f2fe",
                                   relief="solid", bd=1)
        self.output.pack(fill="both", expand=True)

        # Activity Audit Trail
        act_frame = ttk.Frame(paned)
        paned.add(act_frame, weight=1)
        ttk.Label(act_frame, text="Deterministic Activity Audit Trail", font=("Segoe UI", 10, "bold"),
                  foreground="#a855f7").pack(anchor="w", pady=(6, 4))
        self.log = ScrolledText(act_frame, height=5, wrap="word", state="disabled", font=("Consolas", 9),
                                bg="#07080b", fg="#8492a6", insertbackground="#00f2fe",
                                relief="solid", bd=1)
        self.log.pack(fill="both", expand=True)

        self.root.after(75, self.read_events)

    def apply_cyber_theme(self):
        style = ttk.Style(self.root)
        try:
            style.theme_use("clam")
        except Exception:
            pass

        self.root.configure(bg="#0f121d")
        style.configure(".", background="#0f121d", foreground="#f1f5f9", font=("Segoe UI", 10))
        style.configure("TFrame", background="#0f121d")
        style.configure("TLabel", background="#0f121d", foreground="#f1f5f9")
        style.configure("TCheckbutton", background="#0f121d", foreground="#f1f5f9")
        style.configure("TEntry", fieldbackground="#07080b", foreground="#f1f5f9", insertcolor="#00f2fe",
                        bordercolor="#1e2538", lightcolor="#1e2538", darkcolor="#1e2538")
        style.configure("TCombobox", fieldbackground="#07080b", background="#1e2538", foreground="#f1f5f9",
                        arrowcolor="#00f2fe")
        style.configure("TButton", background="#1e2538", foreground="#f1f5f9", borderwidth=1,
                        bordercolor="#2d3748", focuscolor="#00f2fe", padding=(10, 6))
        style.map("TButton", background=[("active", "#2d3748"), ("disabled", "#141824")])
        style.configure("Accent.TButton", background="#00f2fe", foreground="#07080b", font=("Segoe UI", 10, "bold"))
        style.map("Accent.TButton", background=[("active", "#38bdf8"), ("disabled", "#141824")],
                  foreground=[("disabled", "#475569")])

    def emergency_stop(self):
        self.closed.set()
        self.cancel.set()
        emergency_stop.trigger()
        self.update_text(self.log, "[EMERGENCY STOP] Automation halted immediately by user command.\n", append=True)
        self.agent_status_lbl.configure(text="Agent: HALTED (Emergency Stop)", fg="#f87171")
        self.set_busy(False)
        self.root.after(1500, lambda: self.closed.clear())

    def perceive_desktop(self):
        active = desktop_perceiver.get_active_window_info()
        controls = desktop_perceiver.perceive_active_window_controls(max_elements=15)
        title = active["title"] if active else "No active window"
        proc = active["process_name"] if active else "None"
        out = f"Active Window: {title}\nProcess: {proc} (Approved: {active['is_approved'] if active else False})\n"
        out += f"Detected Accessible Controls: {controls.get('elements_count', 0)}\n\n"
        for el in controls.get("elements", []):
            out += f"- [{el['control_type']}] \"{el['name']}\" (ID: {el['id']})\n"
        self.update_text(self.output, out)
        self.update_text(self.log, f"[PERCEPTION] Inspected {proc} ({len(controls.get('elements', []))} accessible controls detected)\n", append=True)

    @staticmethod
    def update_text(widget, text, append=False):
        widget.configure(state="normal")
        if not append:
            widget.delete("1.0", "end")
        widget.insert("end", text)
        widget.see("end" if append else "1.0")
        widget.configure(state="disabled")

    def choose_folder(self):
        selected = filedialog.askdirectory(parent=self.root, mustexist=True, title="Choose a folder for AegisBot's file tasks")
        if not selected:
            return
        try:
            workspace = Workspace(selected)
        except (OSError, TaskError) as error:
            self.agent_status_lbl.configure(text="Agent: Folder Error", fg="#f87171")
            self.update_text(self.output, str(error))
            return
        self.workspace = workspace
        self.folder_label.configure(text=str(workspace.root), foreground="#10b981")
        self.agent_status_lbl.configure(text="Agent: READY", fg="#00f2fe")

    def run_task(self, event=None):
        if self.run_button.instate(("disabled",)):
            return
        task = self.task.get().strip()
        if not task:
            self.agent_status_lbl.configure(text="Agent: Enter a task", fg="#f87171")
            return
        self.start_task(task, listen=False)

    def run_agent_task(self):
        if self.agent_button.instate(("disabled",)):
            return
        task = self.task.get().strip()
        if not task:
            self.agent_status_lbl.configure(text="Agent: Enter a task", fg="#f87171")
            return
        self.begin_work("Agent: Working (press Esc to stop)")
        self.current_worker = threading.Thread(target=self.perform_agent_task, args=(task, self.cancel), daemon=True)
        self.current_worker.start()

    def perform_agent_task(self, task, cancel):
        try:
            from agent_windows import run_agent

            result = run_agent(
                task, cancel=cancel, report=lambda line: self.events.put(("activity", line)),
                approve=lambda step: self.ask_user("Allow the agent to do this?", step),
            )
        except Exception as error:
            self.events.put(("stopped", f"The agent could not run: {type(error).__name__}: {error}"))
        else:
            prefix = "The model reports: " if result.status == "done" else ""
            outcome = "completed" if result.status == "done" else result.status.replace("_", " ")
            self.events.put((outcome, prefix + result.message))
        self.events.put(("ready", ""))

    def begin_work(self, status):
        emergency_stop.reset()  # a new task is an explicit decision to resume
        self.cancel = threading.Event()
        self.set_busy(True)
        self.agent_status_lbl.configure(text=status, fg="#00f2fe")
        self.update_text(self.output, "")
        self.update_text(self.log, "")

    def listen(self, event=None):
        if not self.voice_button.instate(("disabled",)):
            self.start_task("", listen=True)

    def start_task(self, task, listen):
        self.begin_work("Agent: Listening for voice..." if listen else "Agent: Running on this device")
        self.current_worker = threading.Thread(
            target=self.perform_task,
            args=(task, self.workspace, listen, self.spoken_replies.get(), self.browser_token.get().strip()),
            daemon=True
        )
        self.current_worker.start()

    def set_busy(self, busy):
        state = "disabled" if busy else "!disabled"
        for button in (self.run_button, self.agent_button, self.folder_button, self.voice_button, self.perceive_button):
            button.state((state,))

    def close(self):
        self.closed.set()
        self.cancel.set()
        if self.audio_in_progress.is_set():
            self.root.withdraw()
            self.root.after(80, self.close)
        else:
            self.root.destroy()

    def use_audio(self, operation, *args):
        self.audio_in_progress.set()
        try:
            return operation(*args, self.closed)
        finally:
            self.audio_in_progress.clear()

    def perform_task(self, task, workspace, listen, spoken_replies, browser_token):
        try:
            if listen:
                task = self.use_audio(recognize_speech)
                if self.closed.is_set():
                    return
                self.events.put(("transcript", task))
            result = self.agent.run(
                task, workspace, lambda line: self.events.put(("activity", line)),
                confirm_replace=self.confirm_replace, approve=self.confirm_step,
                browser_token=browser_token, cancel=self.closed,
            )
        except TaskError as error:
            outcome, result = "stopped", str(error)
        except OSError:
            outcome, result = "stopped", "Could not access the selected file, folder, or Windows app."
        except Exception:
            outcome, result = "stopped", "An unexpected local error stopped the task."
        else:
            outcome = "completed"
        if self.closed.is_set():
            return
        self.events.put((outcome, result))
        if spoken_replies:
            message = "Done. The result is on screen." if outcome == "completed" else "I couldn't complete that command. Check the screen."
            try:
                self.use_audio(speak, message)
            except TaskError:
                self.events.put(("activity", "Windows speech output was unavailable."))
        self.events.put(("ready", ""))

    def confirm_step(self, step):
        return self.ask_user("Approve this step?", f"{step.get('title', '')}\n\n{step.get('description', '')}")

    def confirm_replace(self, destination):
        return self.ask_user("Replace existing draft?",
                             f"Replace the contents of this file with your new draft?\n\n{destination}")

    def ask_user(self, title, message):
        answer = queue.Queue(maxsize=1)
        self.events.put(("ask", (title, message, answer)))
        while not self.closed.is_set():
            try:
                return answer.get(timeout=0.1)
            except queue.Empty:
                continue
        return False

    def read_events(self):
        while True:
            try:
                event, text = self.events.get_nowait()
            except queue.Empty:
                break
            if event == "activity":
                self.update_text(self.log, text + "\n", append=True)
                continue
            if event == "transcript":
                self.task.delete(0, "end")
                self.task.insert(0, text)
                self.agent_status_lbl.configure(text="Agent: Running", fg="#00f2fe")
                continue
            if event == "ready":
                self.set_busy(False)
                self.agent_status_lbl.configure(text="Agent: READY", fg="#00f2fe")
                continue
            if event == "ask":
                title, message, answer = text
                self.agent_status_lbl.configure(text="Agent: Awaiting Approval", fg="#fb923c")
                # The agent may have another app in front; the question must be visible.
                self.root.deiconify()
                self.root.attributes("-topmost", True)
                self.root.lift()
                self.root.attributes("-topmost", False)
                answer.put(messagebox.askyesno(title, message, parent=self.root, default=messagebox.NO))
                continue
            self.update_text(self.output, text)
            self.update_text(self.log, f"Task {event}.\n", append=True)
            self.agent_status_lbl.configure(
                text=f"Agent: {event.upper()}",
                fg="#10b981" if event == "completed" else "#f87171"
            )
        self.root.after(75, self.read_events)


if __name__ == "__main__":
    window = tk.Tk()
    DesktopApp(window)
    window.mainloop()
