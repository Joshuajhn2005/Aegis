# AegisBot: Privacy-First Browser Assistant

> **Defining Product Promise:**  
> *The device perceives first. A deterministic privacy layer decides what may leave. The model proposes a plan. A separate policy boundary validates the plan. The browser executes only actions that are authorized and still valid. Human verification remains human-controlled.*

AegisBot is an auditable, privacy-preserving browser automation system. It bridges the gap between brittle DOM-only agents and insecure image-only agents by integrating local visual layout perception, client-side PII detection and pixel redaction, independent server-side plan validation, verified live DOM execution, and a hard CAPTCHA human intervention boundary.

---

## Windows command line

From the AegisBot folder in PowerShell, install Playwright and start the prompt using the same Python environment.

```powershell
.\server\venv\Scripts\python.exe -m pip install -r chrome_requirements.txt
.\server\venv\Scripts\python.exe -B aegis_cli.py --prompt
```

Type `open chrome`, `open youtube`, or `search for train schedules`. `close chrome` closes the Chrome session owned by the current prompt. Use `:voice` for one spoken command and `:quit` to close the prompt and its Chrome session. You can also pass a command directly or use `--voice` as a command-line argument. In single-command mode the terminal waits until the task tab closes. Voice uses the local recognizers in [Offline voice setup](#offline-voice-setup).

The terminal opens installed Google Chrome in a temporary automation session. Chrome sends the search query to Google. AegisBot reports a loaded search only after confirming the query and a visible results area. Resolve any Google consent or human check in the browser. The terminal runs without the extension, FastAPI, or Ollama.

Use `:help` for browser commands. `open example.com` opens an HTTPS website, `search YouTube for train journeys` opens YouTube results, and `play train journeys` tries the first video result and checks playback. `play a video` searches for a nature documentary and `play a song` searches for instrumental music. Use `new tab`, `list tabs`, `switch to tab 2`, `close tab`, `back`, `forward`, and `reload` to manage the current AegisBot session.

## Windows desktop companion

From the AegisBot folder, run `python -B desktop_app.py`. The desktop app uses Python's bundled Tkinter and connects directly to Ollama for model tasks. FastAPI is used by the browser extension.

- Press **F8** with AegisBot focused or click **Speak a command**. Say **Open Chrome**, **Open Downloads**, **List apps**, **Show desktop**, or **Restore windows**. The assistant listens for one command and runs it after recognition. The text box supports the same commands.
- **Open <app name>** uses installed Start menu entries. **List apps** shows the exact names if a request is ambiguous. **Spoken replies** can be turned off in the app.
- **Find files containing notes** searches file names in the folder selected in the desktop app.
- **Read notes.txt** displays a named UTF-8 text file. **Summarize notes.txt** asks local Ollama to summarize it.
- Select a folder and enter **Open Notepad, write "Review tomorrow’s train schedule", and save it as draft.txt in my selected folder.** AegisBot saves the quoted text and opens it in Notepad. An existing file requires approval before replacement.
- The **Activity** panel lists policy checks and action outcomes for the current task. File operations are limited to the selected folder's immediate files. Text reads are limited to 24 KB.

The desktop app checks that Ollama has cloud features disabled before sending instructions or documents. To enable local-only mode, start Ollama with `OLLAMA_NO_CLOUD=1` or use its [local-only configuration instructions](https://docs.ollama.com/faq#how-do-i-disable-ollamas-cloud-features). Restart Ollama after a configuration change. Use a current Ollama version that reports cloud status and install the local `qwen3-vl:2b` model if needed. The direct open, find, and read commands work without Ollama.

### Run a task as an agent

**Run as Agent** in the desktop app takes a task in plain words and works through it: it reads the active window's controls, asks the local model for one action, does it, and reads the window again. It stops after 15 steps.

- Press **Esc** at any time, or click the emergency stop button.
- It asks before actions that can send, delete, save, buy or open something, and before changing a document that already has text.
- It never types into password fields and hands human-verification checks to you.
- It reads Windows accessibility controls, not pixels, so apps that expose no controls are invisible to it.

From a terminal:

```powershell
.\server\venv\Scripts\python.exe -B agent_windows.py "open calculator and work out 12 times 7"
```

The default model is `qwen3:latest`. Set `AEGIS_AGENT_MODEL` to try another.

On a 4 GB GPU, expect 5 to 10 seconds per step, and about 80 seconds for the first one while the model loads. Short tasks work, such as typing a note into a new Notepad tab. Longer ones can fail because the model loses its place: it did not complete a Calculator multiplication in testing.

### Local-only mode is required

Every model request, including the browser planner's, is refused unless Ollama reports that its cloud features are off. Run this once, then quit Ollama from the tray and start it again.

```powershell
setx OLLAMA_NO_CLOUD 1
```

The command center at `/app` needs the server's session token (**Settings → Server Session Token**) for every desktop request.

`POST /desktop/action` runs one action with no approval step, so it is off by default. Set `AEGIS_ENABLE_DIRECT_ACTIONS=1` before starting the server only if you need it.

### Send a desktop search to Brave

1. Restart FastAPI and reload the AegisBot extension. Save FastAPI's current token in the extension's **Planner settings** and enter the same token in Desktop's **Browser bridge token** field.
2. Open the [local search demo](http://127.0.0.1:8000/demo/agent-test.html) in Brave, expand **Desktop bridge** in the extension, and click **Accept one desktop search**. Keep the demo tab and panel open.
3. In Desktop, run **Search Brave for train schedules**. Brave fills and submits the demo form. Desktop reports the verified demo confirmation.
4. To save that confirmation, choose a folder in Desktop and run **Search Brave for train schedules and save the result as browser-result.txt**. Desktop asks before replacing an existing file.

The bridge accepts public search phrases for this demo. It keeps queued requests in memory and expires unclaimed searches. Brave verifies that the demo form produced a fresh confirmation and returns the verification status. The text file contains the demo confirmation, such as `Search executed for: train schedules`.

### Offline voice setup

Voice uses an installed Windows speech recognizer when available. If Windows exposes none, install the optional offline engine using the same Python you use to run AegisBot.

```powershell
python -m pip install -r desktop_voice_requirements.txt
```

Extract the [official Vosk small English model](https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip) into the AegisBot `models` folder. The expected path is `models\vosk-model-small-en-us-0.15`. To use a different local Vosk model, set `AEGIS_VOSK_MODEL` to its extracted folder before starting AegisBot. Restart with `python -B desktop_app.py`, allow Windows microphone access for desktop apps, press **F8**, and say **Open Chrome**. Recognition and spoken replies run on-device.

## 1. Six Core Product Guarantees

1. **Privacy Before Transmission**: The side-panel planner receives sanitized instructions and control metadata. Screenshots and visual previews stay in the extension. The centralized egress guard (`prepareSafeRequest`) checks every planning request.
2. **Models Are Untrusted Proposal Generators**: Vision-Language Models (VLMs) suggest structured action plans; they cannot modify policy, authorize their own target, execute arbitrary code, or override privacy decisions.
3. **Pixels Are Not Executable Targets**: Visual candidate coordinates guide perception but cannot authorize clicking or typing. Execution strictly requires a verified, current, eligible live DOM element (`isConnected`, visible, enabled, non-zero geometry).
4. **Sensitive Tasks Handled Deliberately**: Passwords, credentials, and API keys are stored in an ephemeral, task-scoped local map. The model receives only opaque references (`LOCAL_SECRET_1`). Raw secrets are never sent in prompts, printed in logs, or written to receipts.
5. **Failures Are Safe and Understandable**: Ambiguity, stale elements, malformed geometry, detector exceptions, and CAPTCHA challenges cause a fail-closed stop, bounded retry, or human handoff—never improvisational execution.
6. **Claims Backed by Reproducible Evidence**: Accuracy, leakage, latency, and resource metrics are measured on real browser runs and documented versioned benchmark suites, separating Layer B (image-only heuristics) from Layer D (hybrid fusion).

---

## 2. Supported Environments & Prerequisites

- **Host Operating Systems**: Windows 10/11. The browser extension and planner server also run on macOS and Linux; the desktop companion needs Windows
- **Browsers Supported**: Chromium-based browsers (Brave v1.60+, Google Chrome v120+, Microsoft Edge v120+) with Manifest V3 support
- **Local Model Serving**: [Ollama](https://ollama.com/) running locally (`http://127.0.0.1:11434`)
- **Recommended Planning Model**: `qwen3-vl:2b` (the server default)
- **Python Runtime**: Python 3.10 to 3.12 (standard virtual environment)
- **Node.js**: Node.js v18.0+ (for local test runner and evaluation harness)

---

## 3. Quick Start Guide

### 1. Load the extension

Open `chrome://extensions/` or `edge://extensions/`, enable Developer mode, and load the AegisBot folder as an unpacked extension. Reload the extension there if it was already installed. Copy its extension ID from the details page, then pin AegisBot to the toolbar.

Keep generated Python caches out of the extension root. If Brave reports that `__pycache__` is a reserved name, move that cache folder out of the extension root and retry. Use `python -B` for desktop launches and tests run from this folder.

### 2. Start the local planner

Install Ollama and start it if it is stopped. Run `ollama pull qwen3-vl:2b` once to download the default model.

Run these commands from the AegisBot folder in PowerShell.

```powershell
# Use the existing virtual environment, or create it first with python -m venv server/venv.
.\server\venv\Scripts\python.exe -m pip install -r server/requirements.txt
$env:AEGIS_ALLOWED_EXTENSION_ID = 'paste-your-extension-id-here'
.\server\venv\Scripts\python.exe -B -m uvicorn server.main:app --host 127.0.0.1 --port 8000
```

The server plans with Ollama and reports an error if Ollama cannot answer. Set `AEGIS_AI_PROVIDER=deterministic` to use the built-in rule-based planner instead, or `AEGIS_OLLAMA_FALLBACK=1` to use it only when Ollama fails.

Copy the session token printed when the server starts. Open AegisBot from the toolbar, expand **Planner settings**, paste the token, and select **Save**. Update the saved token after a server restart if the server generates a new one.

If connection setup fails, check the two local endpoints from a regular Windows PowerShell.

```powershell
Invoke-RestMethod http://127.0.0.1:8000/
Invoke-RestMethod http://127.0.0.1:11434/api/version
ollama list
```

The first request checks FastAPI. The second checks Ollama. If both respond, verify the extension ID and token from the running server. An **Ollama unavailable** message means FastAPI received the task but could not connect to the local model service. To test this failure without stopping Ollama, point a test FastAPI session's `AEGIS_OLLAMA_HOST` at a verified unused loopback port and confirm that the demo page remains untouched.

If Ollama's log shows a CUDA failure, set `$env:AEGIS_OLLAMA_CPU_ONLY = '1'` before starting FastAPI and rerun the browser task. This requests CPU inference for AegisBot browser planning. Remove the environment variable to restore Ollama's automatic device selection.

### 3. Try a task

1. Open [the local search demo](http://127.0.0.1:8000/demo/agent-test.html).
2. Open AegisBot and send `Search for train schedules`. The demo prints the submitted search on the page.
3. Review **Activity** for completed steps, privacy decisions, and the exportable receipt.
4. Try the [CAPTCHA demo](http://127.0.0.1:8000/demo/captcha-test.html) or the [credential demo](http://127.0.0.1:8000/demo/negative-test.html) to see a local handoff or block.

---

## 4. Task flow

1. The side panel inspects controls on the current HTTP or HTTPS tab. The extension replaces recognized sensitive task input with local references and omits form values, the document title, and the URL path from the planning context.
2. AegisBot verifies the outbound payload and sends it to the authenticated loopback planner. Ollama proposes actions and the server validates the plan.
3. The extension verifies each action against the original tab, document, and live control. Sensitive writes, link navigation, and detected high-impact actions require step-specific approval. Recognized CAPTCHA challenges call for manual completion.
4. The panel reports individual actions, privacy decisions, and the final task status. Use **Local screen preview** to inspect visual findings on-device.

A successful link action ends the original document's authorization. Send another instruction on the destination page to continue there.

---

## 5. Explicit Non-Promises & Limitations

To maintain scientific integrity and realistic expectations:
- **No "100% Leak-Free" Claims**: PII detection is heuristic and probabilistic upstream. AegisBot mitigates risk by fail-closed blocking on credential contexts and expanding mask margins, but cannot guarantee zero false negatives across arbitrary multilingual or obscured handwriting.
- **Not "Fully Offline" Before Asset Provisioning**: Model weights for Ollama and browser WASM assets require initial download. The system is "local-only" during task execution once assets are cached.
- **No CAPTCHA Bypass**: AegisBot deliberately halts and requests human intervention on bot challenges. It will never attempt to automate CAPTCHA resolution.
- **No Autonomous High-Impact Actions**: Financial transfers, irreversible data deletions, password modifications, and bulk submissions require explicit user confirmation or are blocked outright.
- **No Multi-Tab Autonomous Crawling**: Operations are strictly restricted to the user-selected active tab under explicit user direction.

---

## 6. Running Test Suites

Run the browser-side workflow test and the existing regression suites.

```bash
# Side-panel workflow with a mocked planner
node scratch/test_assistant_workflow.js

# 1. P0 Security Audit & Egress Guard Tests (20 tests)
node scratch/test_p0_security_audit.js

# 2. P0 Server Security & Anti-CSRF Tests (10 tests)
python -B scratch/test_p0_server_security.py

# 3. Server Plan Hardening Suite (14 tests)
python -B scratch/test_step9j_server_plan_hardening.py

# 4. Multi-threshold IoU Evaluation Suite (5 evaluation suites)
node scratch/test_step9k_evaluation.js

# 5. Label Privacy & Sanitization Regression (7 tests)
node scratch/test_step9e_label_privacy_regression.js

# 6. Perception & Hybrid Control Detection (13 tests)
node scratch/test_step9e_browser_control_perception.js

# 7. Adversarial & Security Injection Tests (11 tests)
node scratch/test_step9d_security_adversarial.js

# 8. Privacy Receipt Tamper Evidence & Cryptographic Checksum (11 tests)
node scratch/test_privacy_receipt.js
```

---

## 7. License & Compliance

Distributed under the Apache 2.0 License. See [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for full software bill of materials (SBOM) and third-party notices.
