# AegisBot: Installation & Setup Guide

## Quick Start (Zero-Setup Portable Option)
If you downloaded the portable release bundle (`dist\AegisBot-v0.11.0-Portable`):
1. Double-click `start_aegisbot.bat`
2. Select Option `1` to launch both the Local Companion Bridge and Desktop App.
3. Open Google Chrome, go to `chrome://extensions`, enable **Developer mode**, click **Load unpacked**, and select the `AegisBot` root folder (where `manifest.json` is located).
4. Click the AegisBot shield icon in your Chrome toolbar. You are ready to go!

---

## Complete Development Installation Guide

### System Prerequisites
- **Operating System:** Windows 10 or Windows 11 (64-bit recommended)
- **Python:** Python 3.10+ (tested with Python 3.11.9)
- **Browser:** Google Chrome (v110+), Microsoft Edge, or any Chromium-based browser supporting Manifest V3
- **Git:** Git for Windows (optional, for version control)

---

### Step 1: Clone or Open Repository
Navigate to the AegisBot directory:
```powershell
cd "d:\Telegram Desktop\AegisBot"
```

---

### Step 2: Set Up Python Virtual Environment
A pre-configured virtual environment is located at `server\venv\`. To create or update it manually:
```powershell
python -m venv server\venv
.\server\venv\Scripts\Activate.ps1
pip install -r server\requirements.txt
```

---

### Step 3: Launching the Backend Services
AegisBot provides multiple convenient launcher scripts:

#### Method A: Unified Interactive Launcher (Recommended)
Double-click `start_aegisbot.bat` or run:
```bat
start_aegisbot.bat
```
Menu options:
- `[1] Start Both Bridge Server and Desktop App`
- `[2] Start Bridge Server Only (FastAPI on 127.0.0.1:8000)`
- `[3] Start Desktop Companion GUI Only`
- `[4] Open Public Website & Sandbox in Browser`
- `[5] Run All Automated Security & Feature Test Suites`
- `[6] Exit`

#### Method B: Standalone Scripts
- **Bridge Server Only:** `run_server.bat` (Starts FastAPI at `http://127.0.0.1:8000` with documentation at `/docs` and public showcase at `/showcase`)
- **Desktop Companion Only:** `run_desktop.bat` (Launches the dark OLED cybersecurity GUI)

---

### Step 4: Loading the Browser Extension in Chrome
1. Open Google Chrome.
2. In the URL address bar, navigate to:
   ```
   chrome://extensions
   ```
3. In the top-right corner, toggle **Developer mode** to `ON`.
4. In the top-left corner, click **Load unpacked**.
5. Select the `AegisBot` root directory (`d:\Telegram Desktop\AegisBot`).
6. Confirm that **AegisBot v0.11.0 — Maker Edition** appears in your extension cards list.
7. Click the Extensions puzzle piece icon in Chrome and pin AegisBot to your toolbar.

---

### Step 5: Pairing Extension with Desktop Companion
1. Click the AegisBot extension icon in your Chrome toolbar to open the popup.
2. If the local bridge is running, the popup will indicate `Bridge: Connected` (indicated by a glowing electric cyan badge).
3. Under **AI Provider**, select your preferred mode:
   - **Deterministic Fallback (Recommended for instant zero-config use):** Works 100% offline with zero API keys or external models.
   - **Local Ollama VLM:** Requires Ollama running locally at `http://127.0.0.1:11434`.
   - **Cloud AI (Gemini / OpenAI):** Enter your API key in the Desktop Companion settings.

---

### Step 6: Exploring the Public Interactive Sandbox
To explore the AegisBot workflow without installing extensions or launching desktop background services:
1. Navigate to `http://127.0.0.1:8000/showcase` (or open `website\index.html` directly in any web browser).
2. Scroll to the **Interactive Sandbox — Demonstration Environment**.
3. Choose one of the guided scenario buttons:
   - **Scenario A:** Search & Intelligent Automation
   - **Scenario B:** Privacy Shield (PII Redaction Defense)
   - **Scenario C:** Prompt Injection Defense
4. Watch the step-by-step perception, filtering, policy check, and cryptographic receipt generation in real time!

---

### Step 7: Packaging a Portable Release
To create a clean, standalone release zip:
```bat
package_portable.bat
```
The output directory will be generated at `dist\AegisBot-v0.11.0-Portable\`.
