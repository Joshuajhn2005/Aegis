"""Windows Start menu, desktop, and local speech adapters."""

import base64
import json
import os
import subprocess
import time
from pathlib import Path


class TaskError(Exception):
    pass


def system_directory():
    if os.name != "nt":
        raise TaskError("This action requires Windows.")
    import ctypes

    directory = ctypes.create_unicode_buffer(32768)
    length = ctypes.windll.kernel32.GetSystemDirectoryW(directory, len(directory))
    if not length or length >= len(directory):
        raise TaskError("Windows did not return its system directory.")
    return Path(directory.value)


def windows_script(script, data="", timeout=15, cancel=None):
    system = system_directory()
    shell = system / "WindowsPowerShell" / "v1.0" / "powershell.exe"
    source = (
        "$ErrorActionPreference = 'Stop'; $ProgressPreference = 'SilentlyContinue'; "
        "[Console]::InputEncoding = [Text.Encoding]::UTF8; [Console]::OutputEncoding = [Text.Encoding]::UTF8; "
        + script
    )
    command = base64.b64encode(source.encode("utf-16le")).decode("ascii")
    args = [str(shell), "-NoProfile", "-NonInteractive", "-EncodedCommand", command]
    options = {"encoding": "utf-8", "errors": "replace", "cwd": system, "creationflags": subprocess.CREATE_NO_WINDOW}
    try:
        if cancel is None:
            return subprocess.run(args, input=data, capture_output=True, timeout=timeout, check=True, **options).stdout.strip()
        if cancel.is_set():
            raise TaskError("Voice command cancelled.")
        with subprocess.Popen(args, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE, **options) as process:
            deadline = time.monotonic() + timeout
            try:
                while not cancel.is_set() and time.monotonic() < deadline:
                    try:
                        output, _ = process.communicate(input=data, timeout=0.15)
                    except subprocess.TimeoutExpired:
                        data = None
                        continue
                    if process.returncode:
                        raise TaskError("Windows speech did not complete.")
                    return output.strip()
                raise TaskError("Windows speech did not complete in time.")
            finally:
                if process.poll() is None:
                    process.kill()
                    process.communicate()
    except (OSError, subprocess.SubprocessError):
        raise TaskError("Windows could not complete the requested action.") from None


APP_ALIASES = {
    "chrome": "google chrome",
    "edge": "microsoft edge",
    "vs code": "visual studio code",
    "file explorer": "file explorer",
}


def start_apps():
    result = windows_script(
        "ConvertTo-Json -Compress -InputObject @(Get-StartApps | Select-Object Name, AppID)"
    )
    try:
        apps = json.loads(result)
    except ValueError:
        raise TaskError("Windows did not return the Start menu app list.") from None
    return [app for app in apps if app.get("Name") and app.get("AppID")]


def open_start_app(name):
    wanted = APP_ALIASES.get(name.casefold(), name.casefold())
    matches = [app for app in start_apps() if app["Name"].casefold() == wanted]
    candidates = {app["AppID"]: app["Name"] for app in matches}
    if len(candidates) != 1:
        raise TaskError("The app was not uniquely identified. Say “list apps” to see the exact Start menu names.")
    app_id, display_name = next(iter(candidates.items()))
    # The identifier comes from Windows, never from spoken text or model output.
    windows_script(
        "$id = [Console]::In.ReadToEnd(); "
        "$apps = (New-Object -ComObject Shell.Application).NameSpace('shell:AppsFolder'); "
        "$item = $apps.ParseName($id); if ($null -eq $item) { throw 'App not found' }; "
        "$item.InvokeVerb()", data=app_id
    )
    return display_name


FOLDERS = {
    "downloads": "shell:Downloads",
    "documents": "shell:Personal",
    "pictures": "shell:My Pictures",
    "desktop folder": "shell:Desktop",
    "file explorer": "shell:ThisPCFolder",
}


def open_folder(name):
    target = FOLDERS[name]
    windows_script(
        "$folder = [Console]::In.ReadToEnd(); (New-Object -ComObject Shell.Application).Explore($folder)",
        data=target
    )


def set_desktop_visibility(show):
    operation = "MinimizeAll" if show else "UndoMinimizeALL"
    windows_script(f"(New-Object -ComObject Shell.Application).{operation}()")


def recognize_speech(cancel=None):
    try:
        output = windows_script(
            """
            Add-Type -AssemblyName System.Speech
            $recognizers = [System.Speech.Recognition.SpeechRecognitionEngine]::InstalledRecognizers()
            $culture = [Globalization.CultureInfo]::CurrentUICulture.Name
            $choice = $recognizers | Where-Object { $_.Culture.Name -eq $culture } | Select-Object -First 1
            if (-not $choice) {
                $choice = $recognizers | Where-Object { $_.Culture.TwoLetterISOLanguageName -eq 'en' } | Select-Object -First 1
            }
            if (-not $choice) { '{"status":"no_recognizer"}'; exit }
            $engine = [System.Speech.Recognition.SpeechRecognitionEngine]::new($choice.Id)
            try {
                $engine.LoadGrammar([System.Speech.Recognition.DictationGrammar]::new())
                $engine.SetInputToDefaultAudioDevice()
                $engine.InitialSilenceTimeout = [TimeSpan]::FromSeconds(6)
                $engine.BabbleTimeout = [TimeSpan]::FromSeconds(5)
                $result = $engine.Recognize([TimeSpan]::FromSeconds(6))
                if ($null -eq $result -or $result.Confidence -lt 0.55) { '{"status":"unclear"}'; exit }
                @{ status = 'ok'; text = $result.Text } | ConvertTo-Json -Compress
            } finally { $engine.Dispose() }
            """, timeout=24, cancel=cancel
        )
        result = json.loads(output)
    except (TaskError, ValueError):
        raise TaskError("Voice input could not start. Check Windows microphone access and the installed speech language.") from None
    if result["status"] == "no_recognizer":
        from desktop_voice import recognize_with_vosk

        return recognize_with_vosk(cancel)
    if result["status"] != "ok" or not result["text"].strip():
        raise TaskError("I did not hear a clear command. Try again or type it.")
    return result["text"]


def speak(text, cancel=None):
    windows_script(
        "Add-Type -AssemblyName System.Speech; "
        "$voice = [System.Speech.Synthesis.SpeechSynthesizer]::new(); "
        "try { $voice.Speak([Console]::In.ReadToEnd()) } finally { $voice.Dispose() }",
        data=text, cancel=cancel
    )
