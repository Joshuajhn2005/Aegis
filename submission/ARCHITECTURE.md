# AegisBot: Comprehensive Technical Architecture

## 1. System Architecture Overview

AegisBot is organized as a multi-tier, zero-trust system comprising four primary subsystems:
1. **Perception & Privacy Subsystem:** Embedded in the Chrome Extension MV3 runtime.
2. **AI Planning & Intent Subsystem:** Running on the FastAPI Loopback Bridge with hybrid model support.
3. **Policy & Verification Subsystem:** Deterministic policy engine with user approval gates.
4. **Execution & Auditing Subsystem:** Dual execution paths via Chrome Extension API and the Isolated Desktop Companion.

```
+---------------------------------------------------------------------------------------------------------+
|                                        AEGISBOT ARCHITECTURE                                            |
+---------------------------------------------------------------------------------------------------------+
|                                                                                                         |
|  [ USER INPUT ]                                                                                         |
|         │                                                                                               |
|         ▼                                                                                               |
|  +-------------------------------------------------------------+                                        |
|  | BROWSER RUNTIME (Chrome Extension MV3)                     |                                        |
|  |                                                             |                                        |
|  |  +-----------------------+     +--------------------------+ |                                        |
|  |  |  DOM / Visual Scanner  | ──► | Deterministic Privacy    | |                                        |
|  |  |  - getBoundingClientRect|     | Gate (Regex + Entropy)   | |                                        |
|  |  |  - Interactive Filter |     | - PII Redaction          | |                                        |
|  |  +-----------------------+     +--------------------------+ |                                        |
|  +----------------------------------------------│--------------+                                        |
|                                                 │ Sanitized Perception Payload                          |
|                                                 ▼                                                       |
|  +-------------------------------------------------------------+                                        |
|  | LOCAL FASTAPI BRIDGE (127.0.0.1:8000)                       |                                        |
|  |                                                             |                                        |
|  |  Security Controls:                                         |                                        |
|  |  - Host Header Validation: 127.0.0.1 / localhost only       |                                        |
|  |  - 256-bit Bearer Capability Token Auth                     |                                        |
|  |                                                             |                                        |
|  |  +--------------------------------------------------------+ |                                        |
|  |  | AI Provider Manager (server/ai_provider.py)             | |                                        |
|  |  |                                                        | |                                        |
|  |  |   [ Cloud LLM ]       [ Local Ollama ]  [ Deterministic| |                                        |
|  |  |  (Gemini / OpenAI)     (Air-gapped VLM) |     Planner] | |                                        |
|  |  +--------------------------------------------------------+ |                                        |
|  +----------------------------------------------│--------------+                                        |
|                                                 │ Proposed Action Plan                                  |
|                                                 ▼                                                       |
|  +-------------------------------------------------------------+                                        |
|  | POLICY & APPROVAL ENGINE                                    |                                        |
|  |                                                             |                                        |
|  |  - Origin Boundary Validation                                |                                        |
|  |  - Action Scope Whitelisting                                |                                        |
|  |  - Human Verification Gate (Irreversible state mutations)   |                                        |
|  +----------------------------------------------│--------------+                                        |
|                                                 │ Approved Execution Dispatch                           |
|                         ┌───────────────────────┴───────────────────────┐                               |
|                         ▼                                               ▼                               |
|  +--------------------------------------+     +-------------------------------------------------------+ |
|  | BROWSER EXECUTION                    |     | DESKTOP COMPANION (desktop_agent.py)                  | |
|  | - Tab Navigation / Management        |     |                                                       | |
|  | - DOM Element Click / Scroll / Type  |     | - Hardcoded Safe Binary Allowlist (Notepad/Calc)      | |
|  | - Sandboxed Content Script Dispatch  |     | - Sandboxed Draft File I/O (No Shell / No Subprocess) | |
|  +--------------------------------------+     +-------------------------------------------------------+ |
|                         │                                               │                               |
|                         └───────────────────────┬───────────────────────┘                               |
|                                                 │ Execution State Telemetry                             |
|                                                 ▼                                                       |
|  +-------------------------------------------------------------+                                        |
|  | AUDIT & VERIFICATION LEDGER                                 |                                        |
|  | - SHA-256 Activity Receipts                                 |                                        |
|  | - Tamper-Evident History & Receipt Log                      |                                        |
|  +-------------------------------------------------------------+                                        |
|                                                                                                         |
+---------------------------------------------------------------------------------------------------------+
```

---

## 2. Component Specifications

### 2.1 Browser Extension (Manifest V3)
- **Manifest Version:** 3 (MV3 compliant)
- **Permissions:** `activeTab`, `storage`, `tabs`, `scripting`. Minimum necessary scope. Zero broad `<all_urls>` host permissions requested unless dynamically approved for active origins.
- **Content Scripts (`content.js`):**
  - Runs in an isolated world to inspect DOM elements.
  - Extracts text, roles, labels, and bounding boxes.
  - Sanitizes user input fields immediately before serialization.
  - Injects visual indicators (bounding boxes, execution highlights) without modifying existing DOM state.
- **Service Worker (`background.js`):**
  - Coordinates tab events, companion bridge communication, and secure state storage.
  - Maintains persistent pairing tokens and session tokens.
- **User Interface (`popup.html`, `popup.js`):**
  - OLED Dark visual styling (`#07080B`, `#0F121D`, cyan `#00F2FE`, violet `#A855F7`).
  - Displays Understood User Intent, Proposed Execution Plan, Required Permissions, and Real-time Execution Timeline.

### 2.2 Local FastAPI Bridge (`server/main.py` & `server/ai_provider.py`)
- **Transport:** HTTP / WebSocket bound strictly to `127.0.0.1:8000`.
- **Security Middleware:**
  - `TrustedHostMiddleware`: Blocks HTTP requests with mismatched Host headers to prevent DNS rebinding attacks.
  - `CORSMiddleware`: Restricts origins strictly to extension IDs and verified local interfaces.
  - Bearer Token Authentication: Required on all sensitive `/plan`, `/execute`, and `/telemetry` routes.
- **AI Provider Manager (`AIProviderManager`):**
  - High-availability provider fallback pipeline:
    1. Check for valid user-configured cloud API key (`gemini` / `openai` / `anthropic`).
    2. Check for responsive local Ollama service (`http://127.0.0.1:11434`).
    3. Fallback transparently to `DeterministicPlanner`.
  - Guarantees zero unhandled exceptions and zero blocking when external AI services are offline.

### 2.3 Policy Validation & Human-in-the-Loop Gate
- Every proposed step from the planning engine is evaluated by `validate_plan()`:
  - **Scope Check:** Is the target URL within the authorized domain?
  - **Action Check:** Is the action type in the allowed set (`CLICK`, `TYPE`, `NAVIGATE`, `SCROLL`, `DESKTOP_APP`, `NOTEPAD_DRAFT`)?
  - **Safety Check:** Does the action involve an irreversible state change (e.g., submitting payment, saving a draft, launching a desktop executable)?
- If safety-critical, execution pauses and emits an `APPROVAL_REQUIRED` event. The user must click `Approve` in the popup or desktop UI before execution proceeds.

### 2.4 Desktop Companion (`desktop_agent.py` & `desktop_app.py`)
- **GUI Framework:** PyQt / CustomTkinter with OLED Dark styling.
- **Safety Allowlist:** Only approved safe applications can be launched:
  ```python
  ALLOWED_APPS = {
      "notepad": "C:\\Windows\\System32\\notepad.exe",
      "calculator": "C:\\Windows\\System32\\calc.exe",
  }
  ```
- **File System Sandboxing:** Draft saving is restricted to user-designated directories; path traversal (`../`) is strictly rejected.
- **Emergency Stop:** Immediate kill-switch button (`🛑 EMERGENCY STOP`) that halts active threads, cancels pending execution queues, and restores normal OS control instantly.

---

## 3. Data Flow and Sequence Diagram

```
User          Extension Popup        Content Script       Bridge (FastAPI)      Policy Engine        Desktop Companion
 │                  │                      │                     │                    │                      │
 ├── "Search AI" ──►│                      │                     │                    │                      │
 │                  ├── Scan Page ────────►│                     │                    │                      │
 │                  │                      ├── Extract & Scrub ──┤                    │                      │
 │                  │◄── Clean Percept ────┤                     │                    │                      │
 │                  ├── POST /plan ─────────────────────────────►│                    │                      │
 │                  │                                            ├── Parse Intent     │                      │
 │                  │                                            ├── Generate Plan    │                      │
 │                  │◄── Proposed Plan ──────────────────────────┤                    │                      │
 │                  ├── Validate Plan ───────────────────────────────────────────────►│                      │
 │                  │◄── Plan Validated (Safe: AUTO) ─────────────────────────────────┤                      │
 │                  ├── Execute Step ─────►│                                          │                      │
 │                  │                      ├── Dispatch Event    │                    │                      │
 │                  │◄── Step Done ────────┤                     │                    │                      │
 │                  ├── Generate Receipt   │                     │                    │                      │
 │                  │                                            │                    │                      │
 ├── "Open Notepad"►│                                            │                    │                      │
 │                  ├── POST /plan ─────────────────────────────►│                    │                      │
 │                  │◄── Plan (DESKTOP_APP: notepad) ────────────┤                    │                      │
 │                  ├── Check Policy ────────────────────────────────────────────────►│                      │
 │                  │◄── APPROVAL REQUIRED ───────────────────────────────────────────┤                      │
 │◄─ Show Prompt ───┤                                            │                    │                      │
 ├── "Approve" ────►│                                            │                    │                      │
 │                  ├── POST /execute ──────────────────────────────────────────────────────────────────────►│
 │                  │                                            │                    │                      ├── Spawn notepad.exe
 │                  │◄── Execution Success ──────────────────────────────────────────────────────────────────┤
 │◄─ Done + Receipt─┤                                            │                    │                      │
```

---

## 4. Cryptographic Activity Receipt Specification
Each executed task generates a tamper-evident receipt object:
```json
{
  "receipt_id": "rec_7f8a9d12e4b3",
  "timestamp": "2026-11-24T22:30:00Z",
  "command": "search for artificial intelligence",
  "intent": "WEB_SEARCH",
  "origin": "https://www.google.com",
  "steps_executed": 2,
  "privacy_eval": {
    "pii_detected": 0,
    "pii_redacted": 0,
    "status": "CLEAN"
  },
  "policy_status": "APPROVED_AUTOMATIC",
  "signature": "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
}
```

The signature is generated using SHA-256 over canonicalized payload fields, guaranteeing post-execution integrity for auditing and compliance.
