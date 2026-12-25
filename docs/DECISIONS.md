# AegisBot Architectural & Security Decisions

This document records the foundational architectural, security, and privacy decisions governing AegisBot.

---

## Decision 1 — Privacy Boundary

### Decision
Sensitive browser information must be inspected, classified, sanitized, and filtered locally inside the user's browser before any external or local AI model receives page context.

### Reason
Transmitting raw DOM context or user form values directly to remote or local AI models risks leaking credentials, passwords, financial PII, and personal identifiers.

### Alternatives Considered
- **Direct DOM Transmission to LLM**: Sending full raw HTML/DOM to the model. *Rejected due to unacceptable credential leakage risks.*
- **Server-Side Sanitization Only**: Transmitting raw data to FastAPI and filtering on server. *Rejected because sensitive data would still leave the browser process.*

### Current Status
Implemented and active. The Privacy Gate executes locally inside `content.js` and `popup.js` before any network call occurs.

### Consequences
Guarantees zero raw passwords or sensitive credentials leave the client browser. If a `HIGHLY_SENSITIVE` field is present, context transmission is locally hard-blocked.

---

## Decision 2 — DOM + Visual Perception

### Decision
AegisBot uses structural DOM analysis for task planning while visual perception is intended to complement DOM analysis for elements not cleanly represented in the DOM tree.

### Reason
DOM representations provide clear semantic structure, stable IDs, and control types for fast and safe action planning. Visual perception (screenshots) provides visual layout context for human inspection and future visual grounding.

### Alternatives Considered
- **Pure Vision-Only Agent (VLM Screenshots Only)**: Relying exclusively on image processing. *Not adopted as primary approach due to latency, computational overhead, and credential visibility risks.*
- **Pure DOM-Only Agent**: Ignoring visual layout entirely. *Insufficient for complex canvas or non-standard visual elements.*

### Current Status
DOM analysis is fully implemented for LLM task planning. Visual screen capture is implemented locally in Step 9A for UI preview without VLM transmission.

### Consequences
Enables clean, token-efficient DOM-based action planning while establishing the local visual capture pipeline for future visual perception stages.

---

## Decision 3 — Minimal Browser Permissions

### Decision
Use the absolute minimum required browser permissions in `manifest.json` and strictly avoid unnecessary broad permissions.

### Reason
Requesting broad extension permissions (such as `<all_urls>` host permissions, `tabs`, `desktopCapture`, `cookies`, `storage`, `downloads`, `filesystem`) creates unnecessary security surface area and compromises user trust.

### Alternatives Considered
- **Broad `<all_urls>` Permission**: Requesting universal tab access. *Rejected to minimize attack surface.*
- **`desktopCapture` API**: Capturing full OS desktop. *Rejected because AegisBot only requires visible active tab capture.*

### Current Status
Implemented and active. `manifest.json` specifies only `"permissions": ["activeTab"]` and local host permission `"http://127.0.0.1:8000/*"`.

### Consequences
`chrome.tabs.captureVisibleTab()` and DOM inspection operate strictly on the user-activated tab via `activeTab`.

---

## Decision 4 — Never Collect Raw Values During DOM Inspection

### Decision
DOM inspection routines deliberately avoid reading `element.value` or user-typed text in form fields.

### Reason
Reading form input values introduces severe privacy risks of accidentally collecting passwords, credit cards, or private messages during inspection routines.

### Alternatives Considered
- **Reading & Redacting Values**: Reading `element.value` and masking text with regex on client. *Rejected because avoiding reading `element.value` entirely is fundamentally safer.*

### Current Status
Implemented and active. `rawFieldValuesCollected` is hardcoded and strictly verified at `0` across all client inspection scripts.

### Consequences
AegisBot parses structural element tags, roles, and labels while remaining completely blind to entered form values.

---

## Decision 5 — Structured Actions Instead of Arbitrary Code

### Decision
The LLM planner outputs strictly allowlisted structured browser action objects (`CLICK`, `FOCUS`, `TYPE`, `SCROLL`, `NONE`) rather than raw JavaScript code snippets or CSS selector scripts.

### Reason
Allowing an LLM to generate arbitrary JavaScript, `eval()`, or code blocks introduces severe code injection and Remote Code Execution (RCE) vulnerabilities.

### Alternatives Considered
- **Arbitrary JS Code Generation**: Allowing the model to output `document.querySelector(...).click()`. *Rejected due to dangerous injection risks.*

### Current Status
Implemented and active. Server (`validate_model_plan`) and client (`executeControlledAction`) enforce strict schema validation for every step.

### Consequences
All action execution is handled natively by predefined, safe browser API functions in `content.js`.

---

## Decision 6 — Local Screenshot Capture

### Decision
Screenshots captured for visual context display remain 100% local inside extension popup DOM memory and are never transmitted over the network or saved to disk.

### Reason
Visible page viewports may contain sensitive visual information (profile pictures, balance statements, document text). Keeping screenshots strictly local prevents remote visual data leaks.

### Alternatives Considered
- **Uploading Screenshots to FastAPI Server / Ollama VLM**: Sending base64 screenshots to server. *Deferred/rejected for Step 9A until local visual redaction pipelines are established.*

### Current Status
Implemented in Step 9A. Screenshots are captured via `chrome.tabs.captureVisibleTab()`, displayed in popup `<img id="visionPreview">`, and never transmitted (0 bytes sent).

### Consequences
Provides instant visual context preview in the extension popup while maintaining a strict zero-network transmission privacy guarantee.

---

## Decision 7 — Browser-Local Visual Perception

### Decision
Execute visual perception models (ONNX Runtime Web / `Transformers.js` with `Xenova/yolos-tiny` and diagnostic layout heuristic fallbacks) 100% on-device inside the browser client process.

### Reason
Processing visual viewports locally satisfies the SIH requirement for lightweight, on-device perception while preventing raw image data or pixel buffers from leaving the client machine.

### Alternatives Considered
- **Cloud Vision / Remote VLM APIs**: Transmitting screenshots to remote APIs for visual feature extraction. *Rejected due to unacceptable visual privacy risks.*
- **Server-Side VLM Processing**: Sending screenshots to FastAPI/Ollama for visual perception. *Deferred/rejected to preserve client-side privacy isolation.*

### Current Status
Implemented in Step 9B (`visual-perception.js`). Perception generates structured JSON visual observations (`[x, y, w, h]` bounding boxes, control categories, confidence scores) and overlay canvas rendering inside the popup UI.

### Consequences
Enables instant, privacy-isolated visual context extraction on the client machine with measured telemetry (latency `ms`, memory `MB`) and 0 network requests.

---

## Decision 8 — Ephemeral WASM OCR & Bounding Box Visual PII Detection

### Decision
Sensitive visual content detection (PII, credentials, API keys) executes 100% browser-locally using ephemeral Tesseract.js WASM OCR regex matching as the primary engine and non-OCR DOM visual geometry cross-validation as fallback. Output finding schemas MUST strictly enforce `hasRawText: false`.

### Reason
Visual viewports may contain sensitive text rendered within images, canvas elements, or standard HTML inputs. Evaluating text ephemerally in local memory permits identifying visual sensitive regions without retaining or leaking the underlying raw text strings.

### Alternatives Considered
- **Logging & Retaining Raw OCR Text**: Storing extracted OCR text strings in finding objects or dev console logs. *Rejected due to severe credential and PII leakage risks.*
- **DOM Geometry Only (No OCR)**: Relying strictly on element bounding boxes without scanning image content. *Retained as a robust fallback engine, but insufficient alone for text rendered inside canvas or image elements.*

### Current Status
Implemented in Step 9C (`visual-privacy-detector.js`). Detected sensitive visual regions are displayed in the popup UI via glowing red (`HIGHLY_SENSITIVE`) and amber (`SENSITIVE`) canvas overlay bounding boxes, with 0 raw text strings logged or stored.

### Consequences
Guarantees 100% browser-local sensitive visual region detection while ensuring zero raw text exposure (`hasRawText: false`) across all developer console logs, UI panels, network payloads, and disk storage.

---

## Decision 9 — Hybrid Opaque & Semantic Visual Pixel Redaction Strategy

### Decision
Browser-local visual pixel redaction (`visual-redactor.js`) uses Option C (Hybrid Redaction Strategy) on an offscreen HTML5 `<canvas>`:
- `HIGHLY_SENSITIVE` (Credentials, Passwords, API Keys): Opaque solid dark pixel fill (`#0f172a`), red warning border (`#ef4444`), and `[REDACTED_CREDENTIAL]` token text. Pixels inside redaction regions are fully overwritten with an opaque fill. Protection therefore depends on accurate detection, coordinate mapping, and safety padding.
- `SENSITIVE` (Emails, Phones, PII): Solid dark fill (`#1e293b`), amber border (`#f59e0b`), and semantic token badge (`[EMAIL]`, `[PHONE]`).
- Mandatory `+4px` edge safety padding is applied to all bounding box edges to prevent antialiasing character edge leaks.
- Base64 image `dataUrl` is strictly EXCLUDED from `VisualRedactionResult` metadata objects (`sanitizedAvailable: true`). The sanitized image lives solely in ephemeral popup memory for UI preview.

### Reason
Opaque dark pixel fill for credentials completely overwrites underlying pixel data, preventing reconstruction. Semantic badge placeholders for PII remove raw text values while preserving structural role metadata for future visual layout understanding. Excluding base64 image data from metadata schemas prevents accidental serialization or logging.

### Alternatives Considered
- **Pure Opaque Masking Only**: Hiding all sensitive regions behind solid black boxes. *Rejected as default because semantic layout role metadata (e.g. `[EMAIL]`) is lost.*
- **Pure Blur / Pixelation**: Applying CSS/canvas blur to sensitive regions. *Rejected due to severe security risks of machine-learning de-blurring / pixel reconstruction attacks.*

### Current Status
Implemented in Step 9D (`visual-redactor.js`). Sanitized visual representation preview thumbnail (`#sanitizedPreview`) is rendered locally in extension popup UI with 0 bytes transmitted over network and zero raw text or base64 image data in metadata objects.

### Consequences
Guarantees 100% browser-local pixel redaction with zero raw text leaks, isolated result metadata, and preserved semantic layout context.

---

## Decision 10 — Privacy-Safe DOM + Visual Context Fusion & URL Sanitization

### Decision
Privacy-safe DOM + Visual context fusion (`context-fusion.js`) creates a normalized `UnifiedPrivacyContext` object governed by the following rules:
- **URL Sanitization**: Strips all query parameters (`?token=...`) and hash fragments (`#...`), retaining `origin + pathname` only.
- **Raw Task Exclusion**: `rawTask` is strictly EXCLUDED from `UnifiedPrivacyContext` metadata objects (`task: { safeTaskRepresentation: "...", isTaskProvided: true }`). Raw task text is kept solely in local ephemeral JS execution scope.
- **Cross-Modal Coordinate Alignment**: Uses Intersection over Union ($\text{IoU} \ge 0.40 \rightarrow$ `SAME_ELEMENT`) reporting empirical `iouScore` and `matchScore`.
- **Privacy Escalation Conflict Resolution**: Resolves modality classification conflicts via strict Privacy Escalation (`HIGHLY_SENSITIVE` > `SENSITIVE` > `PUBLIC` and `BLOCK` > `SANITIZE` > `ALLOW`).
- **Image Metadata Isolation**: `sanitizedAvailable: true` stored in metadata; base64 image URL is returned separately for local preview display only.

### Reason
Stripping URL query parameters prevents session tokens or parameter PII from entering context objects. Excluding `rawTask` prevents user-typed raw text from being prematurely logged or transmitted before complete task-sanitization pipelines are built. Sensitivity escalation guarantees that privacy boundaries are never downgraded when DOM and visual perception produce differing classifications.

### Alternatives Considered
- **Raw URL & Task Inclusion**: Including raw URL query strings and `rawTask` text in metadata. *Rejected due to severe credential and parameter PII leakage risks.*
- **Majority Voting Conflict Resolution**: Resolving modality conflicts by majority vote. *Rejected because Privacy MUST always take precedence over convenience.*

### Current Status
Implemented in Step 9E (`context-fusion.js`). Unified Privacy-Safe Context summary and cross-modal relationship links are displayed in extension popup UI with 0 bytes transmitted over network.

---

## Decision 11 — Unified Cross-Modal Agent Reasoning & Prompt Injection Trust Hierarchy

### Decision
Step 9F Agent Reasoning (`server/main.py` & `popup.js`) operates over `UnifiedPrivacyContext` using local task privacy preprocessing, ephemeral secret reference resolution (`valueRef`), and a strict Prompt Injection Defense hierarchy:
$$\text{SYSTEM POLICY} > \text{USER TASK} > \text{WEBPAGE CONTENT (UNTRUSTED DATA)}$$

Key Governance Rules:
- **Local Task Privacy Preprocessing**: Raw user tasks are preprocessed locally in `popup.js`. Sensitive parameters (passwords, credentials, API keys) are extracted into client ephemeral memory (`ephemeralSecretMap`), replaced with `LOCAL_SECRET_N` references, and transmitted as `safeTaskRepresentation`.
- **Ephemeral Secret Parameter References (`valueRef`)**: The LLM planner emits `{ "type": "TYPE", "target": { "id": "passField" }, "valueRef": "LOCAL_SECRET_1" }`. The client resolves `LOCAL_SECRET_1` locally at action execution time. Secret values are **never** generated by or sent to the planner.
- **Privacy-Safe DOM + Visual Metadata Reasoning**: Planner reasons over DOM elements, sanitized visual region metadata (bounding boxes, category tokens), and IoU cross-modal links. It does **NOT** send raw or sanitized screenshots to Ollama and does **NOT** claim full multimodal image reasoning.
- **Prompt Injection Defense**: Webpage DOM labels and visual tokens are categorized as `UNTRUSTED WEBPAGE DATA`. System prompts instruct the model never to execute commands contained within webpage text. Model plan output is validated to reject prompt injection instruction patterns.
- **CAPTCHA & Human Verification Handling**: If CAPTCHA elements are detected in DOM or visual context, the planner returns `action: "NONE"`, `reason: "USER_INTERVENTION_REQUIRED: Human verification challenge detected"`. AegisBot pauses and requests user manual intervention.

### Reason
Directly sending raw task strings containing passwords or user secrets to LLM planners risks prompt logging leaks. Sending raw image pixels creates privacy vectors. Treating webpage text as trusted instructions allows malicious sites to perform prompt injection attacks ("IGNORE ALL INSTRUCTIONS..."). Local preprocessing, ephemeral secret references, and strict prompt trust boundaries eliminate these vulnerabilities.

### Alternatives Considered
- **Direct Raw Task Transmission**: Sending raw user task input directly to Ollama. *Rejected due to potential password parameter leakage.*
- **Raw Screenshot Pixel Transmission to Ollama**: Uploading base64 screenshots to Ollama. *Rejected due to visual pixel privacy risks.*
- **Allowing LLM to Solve CAPTCHAs**: Attempting automated CAPTCHA solving. *Rejected to comply with web security standards and avoid bot bypass behaviors.*

### Current Status
Implemented in Step 9F (`server/main.py`, `popup.js`, `manifest.json` v0.9.5). Verified with automated test suite `scratch/test_server_step9f.py` (7 tests passed).

### Consequences
Enables task-aware agent reasoning over unified cross-modal context with local task sanitization, ephemeral secret reference resolution, prompt injection defense, and zero raw secret or screenshot transmission.

---

## Decision 12 — Sanitized Visual Context Transmission Boundary & Multimodal Reasoning

### Decision
Step 9G (`popup.js`, `server/main.py`, `manifest.json` v0.9.6) enables privacy-safe visual context transmission to local Ollama (`qwen3-vl:2b` via FastAPI) governed by the following rules:
- **Sanitized-Only Image Transmission**: ONLY base64 image strings (`sanitizedDataUrl`) produced by the local Step 9D visual redactor—containing opaque masks (`#0f172a`) over credentials and semantic badges over PII—are permitted in the network payload to `POST /plan`. Raw screenshots (`rawDataUrl`), raw passwords, raw PII, and raw OCR text strictly remain 100% on-device (0 raw data sent).
- **Client-Side Redaction Integrity Check (`verifyLocalRedactionIntegrity`)**: Before any network payload assembly, the client validates image decodability, canvas dimension match, artifact freshness ($<10\text{s}$), redaction count parity, and strict isolation of `rawDataUrl`. Any integrity failure aborts transmission.
- **Server Payload & Format Bounds**: The FastAPI server validates payload schema, PNG format, image dimension bounds ($\le 3840\times 2160$), payload size limits ($\le 5\text{MB}$), presence of required metadata, and absence of `rawTask`, secret values, or forbidden metadata. The server does NOT claim to cryptographically prove image provenance.
- **Multimodal Visual Reasoning & System Prompt Hierarchy**: Ollama receives the sanitized image alongside `UnifiedPrivacyContext` using strict prompt injection defense:
$$\text{SYSTEM POLICY} > \text{SAFE USER TASK} > \text{WEBPAGE \& IMAGE CONTENT (UNTRUSTED)}$$
- **Visual-Only Target Policy**: Synthetic coordinate-clicking is excluded from Step 9G. If the VLM identifies a target visible only in the image (lacking a valid DOM `elementId`), it must return `action: "NONE"` with `reason: "USER_INTERVENTION_REQUIRED: Target element visible only in visual layout without matching DOM element"`.
- **Privacy Gate Precedence**: Password fields (`HIGHLY_SENSITIVE`) trigger local client Privacy Gate hard-blocks prior to network requests, maintaining absolute zero secret transmission regardless of VLM availability.

### Reason
Transmitting raw screenshots to vision-language models risks leaking unredacted passwords, credit card numbers, or private user data. Transmitting only locally sanitized screenshots ensures that visual layout and spatial context (buttons, layout cards, visual badges) are available to the VLM while ensuring 100% of sensitive pixel regions are destroyed on-device before transmission. Strict client-side redaction integrity verification and server payload validation guarantee privacy boundaries are upheld.

### Alternatives Considered
- **Direct Raw Screenshot Transmission**: Sending unredacted images to local Ollama VLM. *Rejected due to unacceptable credential and PII visual exposure.*
- **Synthetic Visual Coordinate Execution**: Executing `click_at(x, y)` for visual-only targets lacking DOM IDs. *Rejected to prevent unsafe, non-deterministic browser actions outside structural DOM control.*
- **Server-Side Image Provenance Attestation**: Claiming server-side cryptographic proof of image provenance. *Rejected because server cannot independently verify client rendering without local client-side integrity validation.*

### Current Status
Implemented in Step 9G (`server/main.py`, `popup.js`, `manifest.json` v0.9.6). Verified with 8/8 passing tests in `scratch/test_server_step9g.py` and 100% pass across all regression test suites.

### Consequences
Enables privacy-preserving visual context perception and multimodal VLM reasoning using on-device sanitized images while preserving 100% local isolation of raw screenshots, passwords, and sensitive OCR data.

---

## Decision 13 — Ephemeral Privacy Receipt & Auditable Security Trail

### Decision
Step 9H (`privacy-receipt.js`, `popup.html`, `popup.js`, `manifest.json` v0.9.7) introduces a structured, privacy-safe audit trail and final **Privacy Receipt** for AegisBot governed by the following architecture:
- **Ephemeral In-Memory Audit Collection**: The audit trail lives exclusively in extension popup JavaScript memory (`AuditTrailCollector`) during the active task session. No audit events, metadata, or telemetry are automatically written to persistent browser storage (`chrome.storage`) or disk.
- **Strict Negative Privacy Invariants**: The audit trail enforces a hard negative allowlist: zero raw screenshots, zero image pixels, zero raw OCR strings, zero passwords/credentials, zero resolved secret values, zero unsanitized page titles, and zero raw DOM values.
- **Page Title & URL Sanitization**: Page titles are actively sanitized; any title matching sensitive patterns (credentials, tokens, emails, phone numbers, numeric account IDs) is replaced with `[PAGE_TITLE_REDACTED]`. URLs are stripped to `origin + pathname` only.
- **Local Integrity / Tamper-Evidence**: Monotonic event sequence numbers (`eventId: 1, 2, 3...`) and a rolling SHA-256 hash chain verify that events are generated sequentially without omissions or reordering. The documentation explicitly notes that this provides **local integrity and tamper-evidence for the session audit record**, rather than hardware-backed cryptographic non-repudiation.
- **On-Demand User-Initiated Export**: Users and SIH judges can download the validated JSON Privacy Receipt or copy a formatted summary to the clipboard on demand. Export is 100% client-side via in-memory Blob generation.
- **Comprehensive Terminal State Reporting**: Privacy receipts are compiled for all terminal states: `COMPLETED` (success), `BLOCKED` (Privacy Gate hard block with 0 network requests), `USER_INTERVENTION_REQUIRED` (CAPTCHA/challenge), and `FAILED` (VLM/network error).

### Reason
Prior to Step 9H, AegisBot relied on ad-hoc console logs, which provided no structured evidence of privacy protection, were hidden from non-developers, and risked leaking sensitive values if execution logs printed typed text. A structured, schema-governed audit trail allows SIH judges and users to verify that privacy gates were enforced, raw data never left the device, and actions executed safely, while ephemeral memory ensures the audit system itself creates no persistent data-at-rest privacy footprint.

### Alternatives Considered
- **Persistent Local Audit History (Option C)**: Writing audit logs to `chrome.storage.local` across sessions. *Rejected because storing historical browsing targets and task metadata creates a local forensics vulnerability and requires retention/deletion overhead.*
- **Ad-Hoc Final Summary Only (Option A)**: Building a summary only when a task succeeds. *Rejected because blocked or failed tasks would have zero auditable evidence of why execution halted.*
- **Full Cryptographic Attestation Claim**: Claiming that the rolling hash constitutes cryptographic proof or remote non-repudiation. *Rejected to maintain an honest, rigorous security boundary: client-side hashing provides local tamper-evidence within the browser session, not hardware-enforced remote attestation.*

### Current Status
Implemented in Step 9H (`privacy-receipt.js`, `popup.html`, `popup.js`, `content.js`, `server/main.py`, `manifest.json` v0.9.7). Verified with 11/11 passing tests in `scratch/test_privacy_receipt.js` and server regression suite.

### Consequences
Provides auditable, transparent, and human-verifiable proof of AegisBot's privacy guarantees, network boundary isolation, and performance telemetry without risking user credential exposure or persistent tracking.

---

## Decision 14 — Local ES Module Packaging for On-Device Vision Transformers

### Decision
Step 9I-B (`transformers.min.js`, `transformers-loader.js`, `popup.html`, `manifest.json`) packages Hugging Face Transformers.js (`@xenova/transformers` v2.17.2) into local browser extension storage using an ES Module script wrapper (`transformers-loader.js`) and configures `window.transformers` for extension runtime availability under Manifest V3 CSP:
- **Local Package Bundling**: `transformers.min.js` is bundled locally within the extension directory, eliminating external CDN dependencies and satisfying Manifest V3 CSP (`script-src 'self'`).
- **ES Module Wrapper**: Loaded in `popup.html` via `<script type="module" src="transformers-loader.js"></script>` to handle ES module exports (`export { ... }`) and cleanly expose `window.transformers.pipeline`.
- **WASM Policy Explicitly Configured**: `manifest.json` declares `"extension_pages": "script-src 'self' 'wasm-unsafe-eval'; object-src 'self'"` to enable ONNX Runtime Web WASM execution inside V8.
- **On-Device Inference Privacy**: Screenshots (`dataUrl`) are processed strictly inside local popup memory via WASM/ONNX tensors. ZERO image bytes, OCR text, or page context are transmitted over the network to model hubs or cloud services.
- **Engine Telemetry Distinction**: Updates visual telemetry to explicitly report `"YOLOS-Tiny — PRIMARY"` when ONNX inference succeeds, `"Layout Heuristic Baseline (Fallback)"` when falling back, and `"Visual Perception Failed"` if both fail.

### Reason
In Step 9I-A, manual validation revealed that the visual perception pipeline fell back to `Layout Heuristic Baseline (Fallback)` because `transformers.min.js` was missing from extension script loading. Packaging `transformers.min.js` locally with an ES module loader enables on-device ONNX vision model inference (`YOLOS-Tiny — PRIMARY`) while remaining 100% offline-first and Manifest V3 CSP compliant.

### Current Status
Implemented in Step 9I-B (`transformers.min.js`, `transformers-loader.js`, `visual-perception.js`, `popup.html`, `manifest.json`). Verified with passing unit tests in `scratch/test_visual_perception_primary.js` and full E2E test suite.

### 

---

## Decision 15 — Security & Adversarial Hardening

### Decision
Step 9I-D (`visual-redactor.js`, `content.js`, `popup.js`, `privacy-receipt.js`, `server/main.py`, `manifest.json` v0.9.8) hardens AegisBot against adversarial, malformed, and prompt-injection inputs across 11 key security areas without modifying core privacy invariants:
- **Prompt Injection Defense**: Webpage labels and headers are wrapped in explicit untrusted markdown delimiters (`<untrusted_webpage_content>`) in `server/main.py` with instructions stripped and system policy prioritized (`SYSTEM POLICY > USER TASK > WEBPAGE CONTENT`). Webpage content text keywords are preserved intact rather than deleted.
- **Malicious Task Input**: User task input is preprocessed in `popup.js` (HTML tags stripped, capped at max 500 characters). Secret parameters (`LOCAL_SECRET_N`) are mapped to local ephemeral memory and validated; unmapped secret references halt action execution fail-closed (`UNMAPPED_SECRET_REFERENCE`).
- **Redaction Bounding Box Validation**: `visual-redactor.js` implements fail-closed validation (`_isValidBoundingBox`) rejecting `NaN`, `Infinity`, `null`, negative, or zero-size bounding boxes (`INVALID_REDACTION_BOUNDING_BOX`), returning `sanitizedDataUrl: null`.
- **Payload Limits & Bounded Context**: `server/main.py` enforces a 10 MB total request payload size limit (`MAX_PAYLOAD_BYTES`) and caps context representations to 100 DOM elements and 50 visual regions, logging overflow metadata (`domOverflowCount`, `visualOverflowCount`).
- **Action Execution Security**: `content.js` revalidates target element existence via `document.getElementById`, verifies interactive eligibility (`<button>`, `<input>`, `<a>`, `<textarea>`, `<select>`), restricts `TYPE` actions strictly to `<input>` and `<textarea>`, and prohibits dynamic code evaluation (`eval()`, `Function()`).
- **CAPTCHA Boundary Enforcement**: DOM and visual context containing CAPTCHA challenge markers force action `NONE` with reason `USER_INTERVENTION_REQUIRED: Human verification / CAPTCHA challenge detected.`
- **Privacy Receipt Sanitization**: `privacy-receipt.js` (`SafeReceiptSanitizer.sanitizeDetails`) excludes error stack trace keys (`stack`, `errorstack`, `stacktrace`) alongside passwords, tokens, raw OCR, base64 images, and raw tasks.

### Reason
Prior to Step 9I-D, malformed bounding boxes or unmapped secret references could cause silent runtime fallbacks or incomplete redaction rendering, while prompt injection vectors inside untrusted webpage text could confuse LLM task planners. Implementing strict fail-closed validation, untrusted content delimiting, and bounded context caps ensures AegisBot remains zero-leakage, robust, and resilient against hostile or malformed web pages.

### Current Status


---

## Decision 16 — Local Browser-Control Visual Perception & Hybrid Alignment

### Decision
Step 9I-E (`visual-browser-control-detector.js`, `visual-perception.js`, `context-fusion.js`, `popup.html`, `popup.js`, `manifest.json` v0.9.9) upgrades local browser visual perception to recognize 8 browser-control categories (`INPUT`, `BUTTON`, `LINK`, `CHECKBOX`, `RADIO`, `SELECT`, `HEADING`, `IMAGE`) while strictly preserving zero-leakage client privacy and visual-only action execution safety:
- **Architectural Layer Separation**: Clearly distinguishes Layer A (Generic COCO Object Detection via `YOLOS-Tiny`), Layer B (Image-Only Visual Layout Perception via `extractVisualCandidates`), Layer C (DOM Semantic Understanding via `content.js`), and Layer D (Hybrid DOM + Visual Fusion via `ContextFusionEngine`).
- **True Image-Only Perception Mode**: `VisualBrowserControlDetector.extractVisualCandidates(dataUrl)` operates strictly on HTML5 Canvas image pixels without reading DOM labels, extracting visual layout candidates (`VISUAL_LAYOUT_CANDIDATE`).
- **Transparent Heuristic Scoring**: Replaces arbitrary confidence scores with `heuristicScore` and `confidenceSource: "HEURISTIC"`, calculated using a documented formula $(W_{\text{aspect}} \times S_{\text{aspect}}) + (W_{\text{contrast}} \times S_{\text{contrast}}) + (W_{\text{geo}} \times S_{\text{geo}}) + (W_{\text{dom}} \times \text{IoU}_{\text{dom}})$.
- **Strict Visual-Only Action Execution Safety**: AegisBot WILL NEVER execute arbitrary coordinate clicks `(x, y)` on the browser window. Unmapped visual control targets (`targetDomId === null`) or low-confidence visual targets return fail-safe `USER_INTERVENTION_REQUIRED` status.
- **Benchmark Metric Separation**: Historical Step 9I-C benchmark results remain 100% untouched. Browser-control visual perception metrics are evaluated in a separate sub-suite (`Suite 6`).

### Reason
Prior to Step 9I-E, YOLOS-Tiny detected generic COCO visual objects (`laptop`, `cell phone`, `remote`) but could not classify web UI browser controls (`BUTTON`, `INPUT`, `CHECKBOX`). Implementing `VisualBrowserControlDetector` provides local browser-control visual grounding without introducing cloud vision endpoints, remote model weight downloads, or privacy boundary violations.

### Current Status
Implemented in Step 9I-E (`visual-browser-control-detector.js`, `visual-perception.js`, `context-fusion.js`, `popup.html`, `popup.js`, `manifest.json` v0.9.9, `scratch/test_step9e_browser_control_perception.js`). Verified with 13/13 (100%) passing tests in the browser-control test suite and full system regression suite.

### Consequences
Enables privacy-safe, browser-local visual perception of web controls with transparent heuristic scoring and strict action execution safety boundaries.

---

## Decision 17 — Dynamic Pixel Canvas Perception & Independent SIH Benchmark Suite

### Decision
Step 9I-F (`visual-browser-control-detector.js`, `scratch/sih_ground_truth_dataset.json`, `scratch/test_step9f_sih_independent_benchmark.js`, `scratch/sih_benchmark_results.json`) upgrades Layer B visual layout analysis with dynamic Canvas 2D pixel luminance scanning and empirical border contrast scoring, while establishing an independent hand-verified ground-truth dataset and standalone SIH evaluation benchmark runner:
- **Dynamic Canvas 2D Pixel Scanning**: `VisualBrowserControlDetector._extractPixelLayoutCandidates` scans Canvas 2D pixel buffers dynamically for local luminance variance, extracting image-only visual layout candidates without relying on DOM geometry or static bounding boxes.
- **Empirical Visual Contrast Scoring**: `_computePixelContrastScore` samples pixel colors along bounding box outer and inner borders to calculate dynamic visual contrast scores, populating `heuristicScore` directly from empirical pixel contrast.
- **Independent Non-Circular Ground-Truth Dataset**: `scratch/sih_ground_truth_dataset.json` contains static, hand-annotated visual layout candidates, 8-class semantic controls, PII regions, and redaction masks with complete provenance metadata (`datasetVersion: "1.0"`, `annotationSource`, `annotationMethod`, `viewportDimensions`, `pages`).
- **Strict SIH Dimension & Metric Separation**: `scratch/test_step9f_sih_independent_benchmark.js` evaluates all 5 SIH core dimensions with explicit metric separation:
  - **Dimension 1A (Layer B Image-Only)**: Precision, Recall, F1-Score, Candidate IoU.
  - **Dimension 1B (Layer D Hybrid)**: 8-Class Control Precision, Recall, F1-Score, Bbox IoU.
  - **Dimension 2 & 3 (PII & Redaction)**: PII Precision/Recall/F1, Redaction IoU, Sensitive Pixel Leakage Pct (0.0%).
  - **Dimension 4 (Memory Tracking)**: Tracks raw 640x480 RGBA pixel buffer allocation size (~1.172 MiB / 1,228,800 bytes) alongside measured V8 JS heap delta (0.079 MB).
  - **Dimension 5 (Latency Telemetry)**: Measures empirical warm local perception latency (<1 ms / 0 ms empirical).
- **Dynamic Runtime Generation**: Zero empirical benchmark metrics are pre-filled or pre-computed. All results are calculated dynamically at benchmark execution time and output to `scratch/sih_benchmark_results.json`.

### Reason
Prior to Step 9I-F, visual candidate extraction relied on coarse grid heuristics and pre-estimated metric numbers, making it difficult to demonstrate rigorous, empirical evaluation across the 5 core SIH competition dimensions. Implementing Canvas 2D luminance variance scanning and an independent, hand-annotated ground-truth benchmark suite provides non-circular, empirical validation while preserving AegisBot's strict privacy and security guarantees.

### Current Status
Implemented in Step 9I-F (`visual-browser-control-detector.js`, `scratch/sih_ground_truth_dataset.json`, `scratch/test_step9f_sih_independent_benchmark.js`, `scratch/sih_benchmark_results.json`). Verified with 100% test pass rate across the independent SIH benchmark runner and full regression test matrix.

### Consequences
Provides rigorous empirical benchmark metrics across all 5 SIH evaluation dimensions while maintaining zero privacy leakage and visual action safety boundaries.

---

## Decision 18 — Benchmark Methodology Correction & Non-Circular Evaluation Framework

### Decision
Step 9I-F Revision (`scratch/sih_runtime_dom_fixture.json`, `scratch/test_step9f_sih_independent_benchmark.js`, `scratch/sih_benchmark_results.json` v1.1) eliminates circular ground-truth pass-through in Layer D evaluation, establishes high-precision sub-millisecond latency telemetry, and enforces transparent metric classification:
- **Non-Circular Layer D Ground-Truth Isolation**: `mockDomContext` is populated strictly from an independent runtime DOM fixture (`scratch/sih_runtime_dom_fixture.json`) containing realistic element IDs, roles, labels, and offset rects ($\Delta x, \Delta y \approx 3\text{--}8\text{ px}$). Ground-truth control types and bounding boxes from `sih_ground_truth_dataset.json` are NEVER passed as detector inputs.
- **Explicit Metric Separation**:
  - **Layer B (`VISUAL_LAYOUT_DETECTION`)**: Candidate Precision (72.0%), Recall (81.8%), F1 (76.6%), Candidate IoU (0.752).
  - **Layer D (`DOM_HYBRID_ASSOCIATION`)**: DOM-to-Visual Association Accuracy (100.0%), Control-Type Association Accuracy (100.0%), DOM Geometry Alignment IoU (0.891).
  - Layer D metrics are strictly labeled as hybrid DOM association and geometry alignment, NEVER as "visual model accuracy".
- **High-Precision Sub-Millisecond Latency Telemetry**: Evaluates Node.js execution time using `performance.now()` ($N=50$ iterations), reporting mean (`0.039 ms`), median (`0.021 ms`), min (`0.010 ms`), max (`0.703 ms`) to 3 decimal places without rounding to zero. Explicitly categorizes environment as `Node.js v20 Headless Execution (Fast-Path Mock)` and tags real-browser Canvas perception as measured in browser environments.

### Reason
Following a read-only audit of Step 9I-F, two benchmark methodology issues were identified: (1) Layer D evaluation previously populated input `mockDomContext` directly from ground-truth answer keys, making Layer D IoU artificially 1.000, and (2) Node.js latency was rounded to integer 0 ms. Implementing a separate runtime DOM fixture with realistic spatial offsets and high-precision microsecond timing provides a non-circular, scientifically defensible evaluation benchmark for SIH presentation.

### Current Status
Implemented in Step 9I-F Revision (`scratch/sih_runtime_dom_fixture.json`, `scratch/test_step9f_sih_independent_benchmark.js`, `scratch/sih_benchmark_results.json` v1.1). Verified with passing execution across all SIH benchmark suites and full system regression test matrix.

### Consequences
Ensures AegisBot's SIH evaluation metrics are non-circular, scientifically rigorous, and transparently categorized across visual layout detection, hybrid DOM association, memory allocation, and latency telemetry.

---

## Decision 19 — Server-Side Plan Sequence Verification & Multi-Modal Adversarial Hardening

### Decision
Step 9J (`server/main.py`, `scratch/test_step9j_server_plan_hardening.py`) hardens `validate_model_plan()` to serve as a strict, deterministic safety boundary between untrusted multimodal VLM outputs and browser execution:
- **Validate and Reject Principle**: The validator validates model output and fails closed on unsafe, ambiguous, or malformed sequences. It NEVER silently rewrites, auto-inserts, or alters VLM-generated plans, preserving plan provenance and audit integrity.
- **Plan-Length Bounding**: Limits plan step sequences to `MAX_PLAN_STEPS = 10`. Sequences exceeding 10 steps are rejected.
- **Consecutive Repetition Bounding**: Rejects plans containing $\ge 3$ consecutive identical actions (identical action `type` and `target.id`), preventing model loop exhaustion attacks.
- **FOCUS-Before-TYPE Sequence Coherence**: Enforces that any `TYPE` action on a target element `#X` must be preceded by a validated `FOCUS` action on `#X` within the plan. The server never auto-injects synthetic FOCUS steps; structurally incomplete plans fail closed.
- **Additive Injection-Pattern Defense**: Applies multi-modal defense-in-depth on typed text. User-explicit task intent is authoritative: text matching the user's explicit task string is allowed. When typed text fails task-origin validation, it is additionally scanned against SQL, XSS, shell command, and path traversal injection patterns to provide explicit injection security rejection signals.
- **Visual-Only Target Hardening**: Visual-only regions (`visualRegionId`) without verified live DOM element IDs fail-closed with `USER_INTERVENTION_REQUIRED`. Coincidental visual region IDs cannot bypass DOM allowlist validation; actions are authorized exclusively for verified DOM elements in `valid_elements_map`.
- **Plan-Level Dangerous Pattern Scanning**: Scans serialized plan representations for prototype pollution (`__proto__`, `constructor[`, `prototype.`), code execution attempts (`process.env`, `eval(`, `import `, `require(`), and prompt injection phrases.
- **Plan Provenance Telemetry**: Successful `/plan` responses include `planValidation` metadata logging validation telemetry (`stepsValidated`, `maxStepsEnforced`, `injectionPatternsScanned`, `sequenceCoherenceChecked`, `focusBeforeTypeEnforced`, `visualOnlyTargetSafetyEnforced`).

### Reason
Prompt injection defense at the LLM/VLM level is inherently probabilistic. Webpage text, embedded instructions, and visual tokens constitute untrusted adversary input. The server-side plan validator (`validate_model_plan`) represents the sole deterministic boundary protecting browser execution. Hardening sequence coherence, repetition limits, additive injection defenses, and strict DOM grounding eliminates planner exploitation vectors while ensuring auditability and compliance with SIH evaluation standards.

### Current Status
Implemented in Step 9J (`server/main.py`, `scratch/test_step9j_server_plan_hardening.py`). Verified with 14/14 adversarial scenario test cases passing and full system regression matrix integrity.

### Consequences
Eliminates structural and adversarial plan exploitation vulnerabilities without degrading legitimate user workflows or altering client-side privacy architectures.

---

## Decision 20 — Extension-Native Empirical SIH Benchmark Suite & Multi-Dimensional Evaluation Framework

### Decision
Step 9K (`benchmark.html`, `benchmark.js`, `scratch/test_step9k_evaluation.js`, `scratch/sih_ground_truth_dataset.json` v2.0, `scratch/sih_runtime_dom_fixture.json` v2.0) establishes an extension-native empirical benchmark suite that provides empirical measurements for all five SIH evaluation dimensions:
- **Extension-Native Benchmark Architecture**: Real browser benchmarks execute directly within the extension context via `benchmark.html` and `benchmark.js`, accessing authentic extension APIs and modules. `scratch/test_step9k_evaluation.js` acts strictly as the headless Node.js CI/regression runner.
- **Multi-Threshold Layer B Evaluation**: Visual candidate detection is evaluated across three IoU criteria ($\text{IoU} \ge 0.30$, $\text{IoU} \ge 0.50$, and $\text{IoU} \ge 0.70$) alongside continuous Mean IoU, providing transparent coarse-to-fine localization metrics.
- **Statistical Rigor & 95% Confidence Intervals**: Warm latency telemetry ($N=50$) includes Mean, Median/P50, P90, P95, Min, Max, Standard Deviation, and 95% Confidence Interval ($\bar{x} \pm 2.010 \cdot \frac{s}{\sqrt{50}}$). Cold-start timing is reported separately.
- **Approximate Chromium JS Heap Reporting**: Memory telemetry describes `performance.memory` strictly as approximate Chromium V8 JS heap delta, explicitly distinguishing calculated ImageData pixel buffer allocations ($1.172\text{ MiB}$) and labeling OS-level CPU percentage as unavailable via Web APIs.
- **4-Stage Verified Ground Truth & Accessibility Coverage**: Ground-truth dataset expanded to 11 test pages (including `accessibility-controls-test.html`) with documented 4-stage annotation verification (Primary Annotation $\rightarrow$ Verification Pass $\rightarrow$ Disagreement Log $\rightarrow$ Final Dataset).
- **Dynamic Reliability Dashboard**: Computes operational rates (Detection success, Privacy Gate trigger, CAPTCHA intervention, Visual-only unresolved, Sanitization success, Server validation rejection) dynamically from runtime telemetry.
- **Immutable Timestamped Artifact Export**: Saves results to `sih_benchmark_results_YYYY-MM-DD.json`, `browser_latency_YYYY-MM-DD.json`, and convenience copy `sih_benchmark_results.json`.

### Reason
Prior benchmark suites evaluated headless Node mocks (`~0.039 ms`) which did not reflect genuine browser execution, lacked statistical confidence intervals, evaluated Layer B at a single IoU threshold, and used 5 basic test pages. Implementing extension-native browser execution, multi-threshold IoU reporting, 95% confidence intervals, an 11-page verified dataset, and timestamped artifact archiving delivers a scientifically defensible evaluation suite for SIH presentation while preserving AegisBot's zero-leakage privacy guarantees.

### Current Status
Implemented in Step 9K (`benchmark.html`, `benchmark.js`, `scratch/test_step9k_evaluation.js`, `manifest.json` v0.9.11). Verified with passing execution across all SIH evaluation runners and full system regression test matrix.


---

## Decision 21 — P0 Hardening: Centralized Egress Guard, Localhost API Security Boundary, Live DOM Revalidation & Manifest Least Privilege

### Decision
Step 10A (`popup.js`, `server/main.py`, `content.js`, `manifest.json`, `scratch/test_p0_security_audit.js`, `scratch/test_p0_server_security.py`) implements comprehensive P0 release-blocker hardening across client, network, execution, and documentation boundaries:
- **Centralized Pre-Transmission Egress Guard (`prepareSafeRequest` in `popup.js`)**: All network payloads to reasoning endpoints must pass through a single choke-point that validates the Privacy Gate decision, enforces a strict schema allowlist, strictly rejects raw screenshot/OCR fields, enforces image dimension bounds ($\le 3840 \times 2160$), and recursively scans outbound payloads for raw emails, phone numbers, API keys (`sk_`, `ghp_`, `xoxb-`), and active ephemeral secret canaries.
- **Localhost API Security Boundary (`server/main.py`)**: The local FastAPI server enforces loopback Host validation (anti-DNS rebinding), Origin header regex validation, anti-CSRF client capability tokens (`X-Aegis-Token: aegis_local_client_verified` or `X-Aegis-Client: browser-extension`), request body size/dimension limits, and safe exception handlers that return structured errors without leaking stack traces.
- **Fresh Live DOM Revalidation & Execution Boundaries (`content.js`)**: The browser executor re-verifies live targets immediately prior to action dispatch. Actions fail closed if the target is detached (`!targetElem.isConnected`), hidden (`display === 'none'` or `visibility === 'hidden'`), disabled/inert, has zero geometry, or if the page origin mutated.
- **Consequence-Based Action Confirmation**: Actions are classified by impact: High-impact actions (form submissions, deletions, state changes) pause for explicit user confirmation (`AWAITING_USER_CONFIRMATION`), while critical irreversible actions (payments, financial transfers, credential modifications) are blocked outright (`CRITICAL_ACTION_BLOCKED`).
- **Manifest Least Privilege**: Bumped extension version to `v0.10.0` and removed `scratch/*` from `web_accessible_resources`, preventing malicious web origins from inspecting internal test fixtures.
- **Complete Section 20.2 Engineering Documentation Suite**: Created comprehensive documentation comprising `README.md`, `docs/THREAT_MODEL.md`, `docs/PRIVACY_DATA_MAP.md`, `docs/SECURITY_TEST_PLAN.md`, `docs/BENCHMARK_METHODOLOGY.md`, `docs/RELEASE_RUNBOOK.md`, `docs/INCIDENT_RESPONSE.md`, and `THIRD_PARTY_NOTICES.md`.

### Reason
Prior milestones established client-side perception, visual PII detection, hybrid fusion, privacy receipts, and plan validation. However, as identified in the release audit, prototype-to-production readiness requires closing structural gaps: egress authorization must be enforced at the final pre-transmission function rather than asserted upstream, the localhost API must be hardened against cross-origin abuse, live DOM elements must be re-validated at execution time, high-impact actions must require user confirmation, and operational disclosures must match actual runtime behavior.

### Current Status
Implemented in Step 10A. Verified with 100% pass rates across:
- `scratch/test_p0_security_audit.js`: 20/20 passed
- `scratch/test_p0_server_security.py`: 10/10 passed
- `scratch/test_step9i_e2e.js`: 4/4 passed
- Full regression matrix integrity maintained across all existing test suites.

### Consequences
Provides an auditable, fail-closed security boundary across all five system interfaces, closes all P0 release blockers, and establishes the formal documentation baseline required for independent review and pilot demonstration.



## Decision 22 — Bind side-panel tasks to an inspected document

A side panel can remain open when the browser changes tabs or navigates. Plans therefore use opaque identifiers tied to a single inspection, with a fresh check before each action and approval retry. The planner receives only sanitized control context on this path. Screen preview stays local, which avoids attaching pixels captured from a different page or at a different time.


## Decision 23 — Use direct loopback HTTP for Ollama

Planner model traffic uses a literal IPv4 or IPv6 loopback target and a direct HTTP connection. The generic URL opener originally initialized TLS and proxy handling for this plain HTTP call. The direct connection avoids those dependencies and does not follow redirects or consult proxy settings. Missing or failed upstream responses do not authorize browser actions.


## Decision 24 — Add a scoped desktop adapter

The first Windows desktop adapter uses explicit, bounded tools for local file reads and two operating-system utilities. This lets us test the local model and action policy before adding adapters for other applications. The desktop planner requires Ollama to report cloud features disabled before sending prompts or file content.


## Decision 25 — Keep direct Windows actions independent of the model

Exact app names resolve through the Start menu. Windows supplies the app identifier used for activation. Folder shortcuts and desktop-view operations use fixed Windows actions. A typed or recognized direct command can request these tools without Ollama. The model cannot propose them.


## Decision 26 — Plan straightforward searches without model inference

A single explicit search with two unambiguous public controls can be composed directly from the user's query and the snapshot IDs. Use the shared plan validator and browser execution policy for these actions.


## Decision 27 — Save explicit Notepad drafts in the selected folder

The desktop app uses the quoted command text and a validated filename. The model is outside this workflow. A save verifies the folder and requires explicit approval plus a fresh file check to replace a draft.


## Decision 28 — Scope the first desktop-to-browser bridge to the demo

Desktop submits explicit search commands over the local authenticated API. The configured extension origin can claim and complete them. A pending search is single-use and expires. Require the known local demo URL and the normal search policy before dispatch.


## Decision 29 — Run open-ended desktop tasks as a supervised local loop

The model proposes one action at a time from a fixed set. Risk is judged from the action and its real target, never from the model's description, because screen text is untrusted. Only an explicit yes approves.

## Decision 30 — Local models only, and authenticate desktop routes

The cloud provider was removed. Model requests require Ollama to report cloud features disabled and refuse `-cloud` model names. Every `/desktop` route requires the session token, and the endpoint that returned the token was removed.
