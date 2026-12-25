# AegisBot Current Architecture

## Product
**AegisBot — Privacy-First Browser Agent**

## Core Principle
The local browser/client machine must inspect, classify, sanitize, and enforce privacy boundaries locally before any external or local AI model receives page context. Sensitive credentials, raw passwords, and unapproved PII must **never** be transmitted or logged.

---

## Current Architecture Pipeline

```
User Task (Popup Input)
   ↓
Local Task Privacy Preprocessor (popup.js - extracts secrets to ephemeral memory -> safeTaskRepresentation)
   ↓
Browser Web Page (Active Tab)
   ↓
Local DOM Inspection (content.js Semantic Role & Control Parsing)
   +
Local Viewport Capture (chrome.tabs.captureVisibleTab - ephemeral local memory)
   ↓
Local Visual Perception (visual-perception.js - bounding box observations & layout heuristics)
   ↓
Local Visual Sensitive-Data Detection (visual-privacy-detector.js - WASM OCR / DOM Cross-Val findings)
   ↓
Local Visual Redaction & Pixel Sanitization (visual-redactor.js - Option C hybrid pixel masking)
   ↓
Privacy-Safe DOM + Visual Context Fusion (context-fusion.js - IoU matching, URL sanitization, escalation)
   ↓
Client Local Redaction Integrity Verification (popup.js - fresh artifact, decodability, dimension & count check)
   ↓
Local Privacy Gate Evaluation (Local HARD BLOCK if credential field present or status == BLOCKED)
   ↓
[STEP 9G] Sanitized Visual Context Transmission -> Multimodal VLM Reasoning (POST /plan to server/main.py -> local Ollama qwen3-vl:2b)
   ↓
[STEP 9J] Server Payload & Hardened Plan Validation (validate_model_plan - MAX_PLAN_STEPS, repetition bounding, FOCUS-before-TYPE, injection scanning, DOM target verification, plan provenance)
   ↓
Validated Action Sequence Returned to Client
   ↓
Controlled Client Action Execution (content.js native DOM interaction & ephemeral valueRef secret resolution)
   ↓
[STEP 9H] Ephemeral Audit Trail Finalization & Privacy Receipt Generation (privacy-receipt.js -> popup.html)
   ↓
User-Initiated Safe Export (On-Demand Safe JSON / Clipboard Text Summary)
```

---

## Implemented Components vs. Planned/Future Components

### Currently Implemented Components (Steps 1–9H)

1. **Local DOM Parsing & Semantic Role Engine (`content.js`)**:
   - Parses inputs, textareas, selects, buttons, and ARIA interactive elements.
   - Extracts labels from `<label for="...">`, parent containers, placeholders, and `aria-label`.
   - **Strict Rule**: `element.value` is strictly ignored and never read during page inspection.

2. **Local Sensitivity Classification & Sanitization (`content.js`)**:
   - Classifies DOM controls into `PUBLIC`, `SENSITIVE`, and `HIGHLY_SENSITIVE`.
   - Converts DOM controls into safe abstract tokens (`PUBLIC_TEXT_FIELD`, `BUTTON`, `[EMAIL]`, `[PHONE]`, `[PASSWORD]`, `[REDACTED_CREDENTIAL]`).

3. **Browser Privacy Gate (`content.js` & `popup.js`)**:
   - Evaluates element policy decisions (`ALLOW`, `SANITIZE`, `BLOCK`).
   - Enforces immediate local hard block if `HIGHLY_SENSITIVE` elements exist (e.g. `#userPassword` on `negative-test.html`), preventing context transmission.

4. **Local Task Privacy Preprocessor & Ephemeral Secret Reference Engine (`popup.js`)**:
   - Scans raw user task input locally before network request.
   - Extracts sensitive parameters (passwords, credentials, API keys), replaces them with `LOCAL_SECRET_N` references, and stores secrets in client ephemeral memory.
   - Transmits `safeTaskRepresentation` in `UnifiedPrivacyContext.task`.
   - Resolves `valueRef` secret references locally at action execution time.

5. **Local Redaction Integrity Verification Engine (`popup.js`)**:
   - Executes client-side safety verification before payload construction.
   - Verifies sanitized image decodes cleanly, dimensions match viewport, artifact is freshly generated, and redaction count matches privacy findings.
   - Isolates `rawDataUrl` strictly from payload assembly (only `sanitizedDataUrl` base64 is attached).

6. **Privacy-Safe Multimodal VLM Planner & Validator (`server/main.py`)**:
   - FastAPI server (`http://127.0.0.1:8000/plan`) accepting `UnifiedPrivacyContext` + `sanitizedImage` base64 payload.
   - Prompts local Ollama VLM (`qwen3-vl:2b`) with DOM elements, sanitized visual region metadata, IoU cross-modal links, sanitized image buffer, and strict Prompt Injection Defense boundaries (`SYSTEM POLICY > SAFE USER TASK > WEBPAGE & IMAGE CONTENT`).
   - Hardened multi-step action plan sequence validator (`validate_model_plan`) enforcing:
     - **Plan-Length Bounding**: `MAX_PLAN_STEPS = 10` cap.
     - **Repetition Bounding**: Rejection of $\ge 3$ consecutive identical actions.
     - **Sequence Coherence**: Mandatory `FOCUS` preceding `TYPE` on the same target.
     - **Additive Injection Scanning**: Defense-in-depth SQL, XSS, shell injection, and path traversal scanning on `TYPE` text not explicitly authorized by user task.
     - **Visual-Only Target Hardening**: Visual-only regions lacking verified DOM IDs fail-closed with `USER_INTERVENTION_REQUIRED`; visualRegionId presence never bypasses DOM element verification.
     - **Plan-Level Dangerous Pattern Scanning**: Prototype pollution (`__proto__`, `constructor[`, `prototype.`), code execution (`process.env`, `eval`, `import`), and prompt injection scanning on the serialized plan string.
     - **Plan Provenance Metadata**: Attaches `planValidation` telemetry to valid responses.
   - Rejects visual-only targets lacking DOM IDs, returning `action: "NONE"`, `reason: "USER_INTERVENTION_REQUIRED: Visual-only target requires manual user interaction."`.
   - Handles CAPTCHA / human verification detection returning `action: "NONE"`, `reason: "USER_INTERVENTION_REQUIRED"`.

7. **Controlled Local Action Executor (`content.js` & `popup.js`)**:
   - Executes allowlisted actions (`CLICK`, `FOCUS`, `TYPE`, `SCROLL`, `NONE`).
   - For `TYPE` actions: populates input value natively, resolves `valueRef` from ephemeral local secret map, and dispatches `input` and `change` events.
   - Rejects arbitrary JavaScript, `eval()`, script tags, and unapproved selectors.

8. **Local Browser Screen Capture & Visual Perception Engine (`popup.js`, `visual-perception.js`, `transformers-loader.js`, `transformers.min.js`)**:
   - Captures active tab visible viewport into popup ephemeral memory (`rawDataUrl`).
   - Executes client-side visual perception via `VisualPerceptionEngine` (ONNX Runtime Web / `Transformers.js` with `Xenova/yolos-tiny` object detection loaded locally via ES module packaging `transformers-loader.js` reporting `"YOLOS-Tiny — PRIMARY"`, with deterministic `"Layout Heuristic Baseline (Fallback)"` engine).
   - Renders glowing bounding box overlays (`<canvas id="visionOverlayCanvas">`) over preview thumbnail.

9. **Local Visual Sensitive-Data Detector (`visual-privacy-detector.js`)**:
   - Primary Engine: Ephemeral Tesseract.js WASM OCR scanning in-memory canvas against sensitive regex patterns (`EMAIL`, `PHONE`, `CREDENTIAL`, `API_KEY`).
   - Fallback Engine: Non-OCR DOM + Visual Geometry Cross-Validation Engine mapping `domContext` sensitive element bounds to visual regions.
   - Strict Privacy Guarantee: `hasRawText: false` across all returned findings. Transient OCR strings are immediately discarded.

10. **Local Visual Redactor & Sanitizer (`visual-redactor.js`)**:
    - Executes 100% browser-locally on offscreen HTML5 `<canvas>`.
    - Option C Hybrid Redaction: Opaque dark pixel fill (`#0f172a` + red border) for `HIGHLY_SENSITIVE` credentials; Semantic Badge Placeholders (`#1e293b` + amber border + tokens `[EMAIL]`, `[PHONE]`) for `SENSITIVE` PII.

11. **Privacy-Safe DOM + Visual Context Fusion Engine (`context-fusion.js`)**:
    - Combines structural DOM context and sanitized visual context into `UnifiedPrivacyContext`.
    - Strips URL query parameters and fragments, retaining `origin + pathname` only.
    - Computes deterministic IoU cross-modal coordinate alignment ($\text{IoU} \ge 0.40 \rightarrow$ `SAME_ELEMENT`).

12. **Ephemeral Audit Trail Collector & Privacy Receipt Generator (`privacy-receipt.js`)**:
    - Ephemeral, in-memory structured audit event collector tracking every pipeline stage from task start to completion or termination.
    - Strict privacy invariants: 0 raw screenshots, 0 raw OCR text, 0 passwords, 0 credentials, and 0 raw DOM values.
    - Page Title Privacy Sanitizer: Redacts titles containing sensitive tokens (passwords, tokens, credentials, emails) to `[PAGE_TITLE_REDACTED]`.
    - Monotonic event sequence ordering with rolling SHA-256 local integrity / tamper-evidence checksum.
    - Generates structured, machine-readable Privacy Receipts in popup UI and provides on-demand safe user exports (`Download Safe JSON`, `Copy Summary`).

13. **Local Browser-Control Visual Layout Analysis & Extension Empirical Benchmark Suite (`visual-browser-control-detector.js`, `benchmark.html`, `benchmark.js`, `scratch/test_step9k_evaluation.js`, `scratch/sih_ground_truth_dataset.json`, `scratch/sih_runtime_dom_fixture.json`)**:
    - **Layer B (Image-Only Mode)**: Analyzes Canvas screenshot pixel boundaries via dynamic Canvas 2D pixel luminance variance scanning (`_extractPixelLayoutCandidates`) and dynamic border contrast calculation (`_computePixelContrastScore`) to extract visual layout candidate bounding boxes (`VISUAL_LAYOUT_CANDIDATE`) with zero DOM tree access.
    - **Layer D (Hybrid Mode)**: Correlates visual layout candidates with DOM element rects via IoU matching to assign semantic control categories (`INPUT`, `BUTTON`, `LINK`, `CHECKBOX`, `RADIO`, `SELECT`, `HEADING`, `IMAGE`).
    - **Extension-Native Benchmark Architecture (`benchmark.html` / `benchmark.js`)**: Executes directly within the Chrome Extension environment, exercising authentic extension pipeline stages and privileged APIs. Measures latency distributions ($N=50$) with calculated 95% Confidence Intervals ($\bar{x} \pm 2.010 \cdot \frac{s}{\sqrt{50}}$), tracks Chromium JS heap delta (`performance.memory`), calculates working pixel buffer allocations ($1.172\text{ MiB}$), and monitors execution reliability metrics (successful, failed, aborted, timeouts, retries).
    - **Multi-Threshold Layer B IoU Evaluation**: Evaluates visual layout candidate proposals across $\text{IoU} \ge 0.30$ (coarse layout localization), $\text{IoU} \ge 0.50$ (standard object detection), and $\text{IoU} \ge 0.70$ (strict boundary alignment), complemented by continuous Mean IoU.
    - **4-Stage Dataset Provenance & Accessibility Suite**: Evaluates 11 representative UI test pages (including `accessibility-controls-test.html` for ARIA labels, icon-only buttons, and visually hidden labels) backed by a 4-stage annotation workflow (Primary Annotation $\rightarrow$ Verification Pass $\rightarrow$ Disagreement Log $\rightarrow$ Final Dataset).
    - **Dynamic Reliability Dashboard**: Computes operational metrics dynamically from runtime telemetry (Detection success rate, Privacy Gate trigger rate, CAPTCHA intervention rate, Visual-only unresolved rate, Sanitization success rate, Server validation rejection rate).
    - **Immutable Timestamped Artifact Export**: Exports results to `sih_benchmark_results_YYYY-MM-DD.json`, `browser_latency_YYYY-MM-DD.json`, and convenience copy `sih_benchmark_results.json`. Headless Node.js CI runner provided via `scratch/test_step9k_evaluation.js`.

14. **Centralized Egress Guard, Localhost API Boundary & Live DOM Revalidation (Step 10A P0 Hardening)**:
    - **Centralized Egress Guard (`prepareSafeRequest` in `popup.js`)**: Single choke-point for all network payloads. Rejects unapproved fields, blocks unallowed privacy decisions, verifies image dimensions ($\le 3840 \times 2160$) and formats, and recursively scans outbound payloads for raw emails, phone numbers, API keys (`sk_`, `ghp_`, `xoxb-`), and active ephemeral secret canaries.
    - **Localhost API Security Boundary (`server/main.py`)**: Restricts Host headers strictly to loopback (`127.0.0.1`, `localhost`, `testserver`) to prevent DNS rebinding; restricts Origin headers via `ALLOWED_ORIGIN_REGEX` (`chrome-extension://*`, `moz-extension://*`, `http://127.0.0.1:*`); enforces anti-CSRF / client capability token requirement (`X-Aegis-Token: aegis_local_client_verified` or `X-Aegis-Client: browser-extension`); enforces dimension/size limits and safe exception wrapping without stack traces.
    - **Fresh Live DOM Revalidation & Execution Boundaries (`content.js`)**: Immediately prior to action dispatch, verifies element is still connected (`isConnected`), computed style is visible (`display !== 'none'`, `visibility !== 'hidden'`), has non-zero client rect geometry, is not disabled or inert, and matches the task origin (`ORIGIN_MISMATCH`).
    - **Consequence-Based Action Boundaries (`content.js`)**: Categorizes actions:
      - *Low / Moderate*: Executed under task authorization.
      - *High-Impact* (Form submit, delete, publish): Pauses for explicit user confirmation (`AWAITING_USER_CONFIRMATION`).
      - *Critical* (Financial transactions, password resets, transfers): Blocked outright in prototype (`CRITICAL_ACTION_BLOCKED`).
    - **Data Classification Taxonomy (D0–D8)**: Formalizes data classes from public geometry (D0) to benchmark ground truth (D8) with explicit handling and retention rules documented in `docs/PRIVACY_DATA_MAP.md`.

---

### Planned / Future Components (Not Yet Implemented)

- ❌ **Embedded On-Device LLM (WebGPU / WASM)**: Transitioning from local Ollama prototype to embedded WebGPU/WASM client inference is reserved for future SIH deployment steps.
- ❌ **Raw Screenshot Transmission / Cloud Vision**: Strictly forbidden by privacy policy.
- ❌ **Synthetic Coordinate Click Execution**: Visual-only targets return `USER_INTERVENTION_REQUIRED`; coordinate clicking requires future security analysis.
- ❌ **Autonomous Multi-Tab Browsing / CAPTCHA Auto-Solving**: Not implemented.

---

## Local Visual Perception & Multimodal Reasoning Pipeline (Step 10A Hardened)

```
User Task Input (e.g. "Search for hello world" or "Login with [LOCAL_SECRET_1]")
   ↓
LocalTaskPrivacyPreprocessor (popup.js)
   ├── Ephemeral Secret Map ({ "LOCAL_SECRET_1": "MySecret123" }) [CLIENT LOCAL MEMORY ONLY]
   └── safeTaskRepresentation ("Login with [LOCAL_SECRET_1]")
   ↓
Capture Visible Viewport (chrome.tabs.captureVisibleTab) -> Popup Ephemeral Memory
   ↓
Execute Visual Perception (visual-perception.js / visual-browser-control-detector.js)
   ↓
Execute Visual Privacy Detector (visual-privacy-detector.js) -> Sensitive Region Findings (hasRawText: false)
   ↓
Execute Visual Redactor (visual-redactor.js) -> Pixel-Level Redaction (Offscreen Canvas)
   ↓
Execute Context Fusion (context-fusion.js) -> UnifiedPrivacyContext (DOM + Visual Metadata + IoU Links + URL Sanitization)
   ↓
Verify Local Redaction Integrity (verifyLocalRedactionIntegrity -> decodability, viewport match, count check)
   ↓
Check Privacy Gate (If BLOCKED -> Hard stop, 0 requests sent)
   ↓
[STEP 10A CENTRALIZED EGRESS GUARD] prepareSafeRequest()
   ├── Schema Allowlist & Raw Field Rejection (rawScreenshot, rawOcr, passwords)
   ├── Image Dimension Bounds Check (<= 3840x2160, png/jpeg/webp)
   └── Recursive Canary Leakage Scan (Emails, phones, API keys, canary secrets)
   ↓
Loopback HTTP IPC with Capability Headers (X-Aegis-Token / X-Aegis-Client -> 127.0.0.1:8000)
   ↓
[STEP 10A LOCALHOST SECURITY BOUNDARY] server/main.py
   ├── Host Header Check (Anti-DNS Rebinding)
   ├── Origin Allowlist Regex & Anti-CSRF Token Check
   ├── CAPTCHA Challenge Detection -> action: NONE, USER_INTERVENTION_REQUIRED
   └── Multimodal Prompt Construction (Untrusted Webpage Data Quarantined)
   ↓
Local Reasoning Model (Ollama @ 127.0.0.1:11434 -> qwen3-vl:2b / qwen2.5)
   ↓
[STEP 9J] Server Plan Validation (validate_model_plan -> bounds, repetition, FOCUS-before-TYPE, injection scan)
   ↓
Return Plan ({ status: "ok", actions: [...] })
   ↓
[STEP 10A LIVE DOM REVALIDATION & EXECUTION BOUNDARY] content.js
   ├── Target Freshness Check (isConnected, visibility, non-zero geometry)
   ├── Consequence Check (Critical actions BLOCKED; High-impact pauses for confirmation)
   └── Safe DOM Action Dispatch (Resolves valueRef from Ephemeral Map locally)
   ↓
Ephemeral Audit Trail Finalization & Tamper-Evident Privacy Receipt (privacy-receipt.js)
```



## Browser assistant side panel

The toolbar opens the extension side panel. The panel requests a bounded DOM snapshot for a task and binds the returned plan to the inspected tab and the content script's snapshot identifier. The content script retains the origin document URL and mappings from opaque control IDs to live elements. It checks the current URL, control signature, and challenge markers before dispatch. Navigation by link invalidates that snapshot.

The normal side-panel flow sends an explicit projection of sanitized page origin, task, control metadata, and privacy evaluation to the loopback planner. The screen preview and visual diagnostics remain local. The existing visual benchmarks and server support for sanitized multimodal requests are available independently of the side-panel task path.

The panel displays pending, completed, skipped, and failed steps. A high-impact action remains pending until an explicit approval in the extension. The subsequent execution goes through the same snapshot and target checks. The latest task receipt can be copied or downloaded.


## Loopback planner transport

The extension calls FastAPI on IPv4 loopback using the configured extension origin and session token. FastAPI contacts Ollama with direct HTTP to a literal loopback address and performs the blocking model call in a worker thread. Upstream failures return a stable error code and no action list. The side panel requires server validation metadata to cover all proposed steps before dispatch.


## Windows desktop companion

The Tkinter app passes tasks to a desktop dispatcher. Built-in open, find, and read commands have a deterministic path. The local model can propose a bounded file plan. Its entire plan is validated before execution, each file read requires a named file and a selected local folder, and opening a Windows utility requires a direct command. The file adapter uses a flat, read-only folder scope and checks paths and file identities. Results and recent activity are held in the application session.

Desktop and browser share the loopback Ollama HTTP client. The desktop path checks the cloud setting before every inference request and withholds the prompt if the setting cannot be confirmed. Desktop tools do not use FastAPI.


## Desktop agent loop

`agent_loop.py` holds the policy and the loop and has no Windows dependencies: observe, ask the model for one JSON action, validate it against what was observed, require approval for risky actions, act, observe again. `agent_windows.py` supplies the window through UI Automation and performs actions. `typing_input.py` sends text as Unicode input so it cannot act as key commands, and the loop reads the field back afterwards.

The taskbar, desktop, terminals and password managers are never targets. Esc, the emergency stop, a repeated action with no effect, or 15 steps end the task.

## Desktop voice commands

The user starts one recognition session with the voice button or F8. The speech adapters use Windows speech recognition or an installed local Vosk model. Recognized text goes through the same desktop policy as typed commands. Spoken replies report task status without reading displayed document content aloud.

The Windows CLI routes typed and locally transcribed commands to the same deterministic dispatcher. Playwright opens installed Chrome visibly in a temporary automation session with Chromium sandboxing enabled. The CLI constructs a fixed Google Search URL and checks the response, destination, query, and visible results before reporting success. It surfaces consent and human checks for the user to resolve.


An explicit search request on a snapshot containing one public Search field and one public Search button can be planned locally by the server. The request still passes the same privacy, authentication, target validation, approval, and execution checks. Other requests use Ollama.


The browser text-planning request sends sanitized control IDs, roles, labels, privacy decisions, the page origin and title, and the task. Viewport and control geometry remain in local perception.


Desktop accepts an explicit Notepad draft instruction with quoted content and a plain text filename. It saves to the selected local folder and passes the saved file to Notepad. Replacement requires confirmation tied to that file. The browser extension directs Notepad requests to the desktop app.


The desktop bridge exchanges a single public search phrase and completion status through the authenticated loopback server. A browser panel claims work only after one-shot opt-in on the local demo tab. It inspects a fresh snapshot and requests the deterministic search plan, then executes through the same action validator. The content script verifies the expected demo result against the snapshot's search counter and returns a boolean. Desktop builds the confirmation from its original query and may write it to a selected folder with the existing replacement approval.
