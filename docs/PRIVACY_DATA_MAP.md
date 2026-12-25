# AegisBot Privacy Data Map & Data Lifecycle

**Document Version:** 1.0.0  
**Target Release:** 0.10.0 (Industrial Prototype Hardened)  
**Standard Alignment:** NIST Privacy Framework 1.0, GDPR Data Protection Principles (Art. 5), Chrome Web Store User Data Policy  

---

## 1. Data Classification Taxonomy (D0 – D8)

Every datum processed within AegisBot is assigned a strict classification category governing its handling, persistence, and egress eligibility.

| Data Class | Name | Examples | Storage Location | Retention Lifetime | Egress Eligibility |
|---|---|---|---|---|---|
| **D0** | Public UI Geometry | Bounding boxes `[x, y, w, h]`, viewport dimensions, control roles (`BUTTON`, `INPUT`) | Ephemeral Task Memory | Task duration only (purged on completion) | **Eligible** (Included in sanitized context payload) |
| **D1** | Ordinary Page Context | Public headings ("Search Articles"), button labels ("Submit"), page title | Ephemeral Task Memory | Task duration only | **Eligible** (Minimized to task-relevant elements) |
| **D2** | Personal Data (PII) | Email addresses, phone numbers, personal names, street addresses | Ephemeral Memory (Detection only) | Immediate local redaction; discarded after redactor runs | **STRICTLY FORBIDDEN**. Must be replaced with tokens (`[EMAIL]`, `[PHONE]`) or redacted pixels. |
| **D3** | Credentials & Secrets | Passwords, API tokens (`sk_live_...`, `ghp_...`), recovery codes, 2FA codes | Ephemeral Secret Store (`Map<string, string>`) | Task duration only; purged on completion or cancellation | **STRICTLY FORBIDDEN**. Replaced with opaque references (`LOCAL_SECRET_1`). Never sent to model. |
| **D4** | Session & Auth State | Browser cookies, `localStorage`, `sessionStorage`, bearer tokens, profile data | Not accessed | **OUT OF SCOPE**. AegisBot never inspects or reads D4 data. | **STRICTLY FORBIDDEN**. |
| **D5** | Raw Image / OCR Intermediate | Unredacted raw screenshot base64, raw OCR text buffers, raw canvas pixel arrays | Ephemeral Canvas / Memory | Discarded immediately after redaction output generation | **STRICTLY FORBIDDEN**. Centralized egress guard halts on any raw screenshot reference. |
| **D6** | Sanitized Image & Context | Overwritten redacted screenshot, masked DOM labels, IoU relations | Ephemeral Task Memory | Task duration only | **Eligible**. Transmitted to local planning endpoint after `prepareSafeRequest` checks. |
| **D7** | Operational Telemetry | Stage latency (ms), reason codes (`TASK_COMPLETED`), action counts, tamper checksum | Privacy Receipt (Memory / Optional user export) | Session lifetime or until extension popup closes | **Eligible**. Exported receipts contain safe codes only; no raw task text, OCR, or screenshots. |
| **D8** | Benchmark Ground Truth | Synthetic bounding boxes, mock user labels, test control types | Test Fixtures (`scratch/`) | Version-controlled repository assets | **Eligible**. Ground truth must use strictly synthetic canaries, never real PII. |

---

## 2. End-to-End Privacy Lifecycle

```
[ Active Tab ] ──(1: Collection)──► [ D0/D1/D2/D5 Ephemeral Memory ]
                                                 │
                                         (2: Redaction & Masking)
                                                 │
                                                 ▼
[ Model Service ] ◄──(4: Egress Guard)── [ D6 Sanitized Context ]
       │                                         │
 (Plan Proposal)                                 │
       │                                         ▼
       ▼                                 (5: Deletion & Purge)
[ D3 Local Secret ] ──► [ Executor ] ──► [ All Buffers Destroyed ]
 (Resolved locally)
```

### Stage 1: Collection
- **Active Tab Only**: Extension APIs operate exclusively on the single tab active when the user opens the popup.
- **Explicit User Initiation**: Perception does not run passively or monitor browsing history.
- **Narrow Permissions**: Manifest V3 specifies `activeTab`, `scripting`, and `storage` (for user strictness preferences). Broad host permissions (`<all_urls>`) are prohibited.
- **Zero Form Value Harvesting**: `input.value` is not collected during DOM inspection.

### Stage 2: Processing & Association
- **Provenance Preservation**: Every perception candidate records its exact originating layer (`source: "DOM"`, `"YOLOS"`, `"PIXEL_HEURISTIC"`, or `"FUSION"`).
- **Conservative Uncertainty**: If a region has low confidence for sensitive data but resides on a sensitive page (e.g. account profile), the Privacy Gate fails closed or applies broad masking.
- **Label Sanitization**: Content script runs `sanitizeLabelText()` at extraction time; `VisualBrowserControlDetector.sanitizeLabel()` sanitizes visual tokens; `ContextFusionEngine.sanitizeLabel()` provides defense-in-depth sanitization before payload assembly.

### Stage 3: Local Redaction
- **Pixel Overwrite**: Redaction draws solid opaque rectangles (`#000000` or `#1E293B`) into a fresh, isolated offscreen canvas buffer. It never draws a transparent overlay over the source image.
- **Safety Margins**: Bounding boxes include a configurable safety margin (default +4px on all sides) to prevent edge leakage of glyph serifs or descenders.
- **Dimension Clamping**: All coordinates are clamped to `[0, width]` and `[0, height]`. Zero or non-finite coordinates fail closed.

### Stage 4: Centralized Transmission Boundary (`prepareSafeRequest`)
All requests to the planning model must pass through the centralized egress guard:
1. **Decision Gate Check**: If `privacyGateDecision !== 'ALLOW'`, transmission is aborted immediately with `0` network requests.
2. **Schema Allowlist**: Only approved fields (`task`, `page`, `domElements`, `visualContext`, `crossModalRelations`, `sanitizedImage`, `fusionSummary`) are admitted.
3. **Prohibited Field Rejection**: Rejects payloads containing `rawScreenshot`, `originalScreenshot`, `rawOcr`, `passwords`, or `credentials`.
4. **Recursive Canary & PII Scanner**: Recursively scans all strings in the payload for raw email patterns, phone patterns, API key prefixes (`sk_`, `ghp_`, `xoxb-`), and active ephemeral secret values.
5. **Image Dimension Bounds**: Verifies sanitized image dimensions do not exceed 3840x2160 and format is `png`, `jpeg`, or `webp`.

### Stage 5: Ephemeral Secret Handling Protocol
When a legitimate task requires sensitive input (e.g., test login):
- User enters the secret into a dedicated, masked input field in the extension popup.
- The secret is stored in an ephemeral, memory-only `secretMap`: `{ "LOCAL_SECRET_1": "user_provided_value" }`.
- The task representation sent to the model replaces the secret with the opaque token `[LOCAL_SECRET_1]`.
- The planning model returns an action: `{ "type": "TYPE", "target": { "id": "userPass" }, "valueRef": "LOCAL_SECRET_1" }`.
- The client executor resolves `valueRef` against the local `secretMap` immediately before dispatching the keyboard event to the live DOM element.
- The `secretMap` is deleted immediately upon task completion, cancellation, or error.

### Stage 6: Retention & Purge
- **Zero Disk Persistence**: Raw screenshots, OCR text buffers, and canvas pixel arrays exist only in heap memory.
- **Garbage Collection Eligibility**: Buffers and canvas contexts are explicitly nullified (`ctx = null; canvas.width = 0;`) upon task completion.
- **Privacy Receipt Sanitization**: Receipts record only categorical metrics (counts of redacted regions, stage durations, safe termination codes). Raw screenshots and OCR strings are scrubbed.

---

## 3. "Sanitized" vs "Anonymous" Distinction

AegisBot maintains strict terminology discipline:
- **Sanitized / Redacted**: Specific identifiable strings (emails, phone numbers, credit cards, passwords) and pixel regions have been obscured or masked.
- **Anonymous**: Irreversibly stripped of all direct and indirect identifying context.

Masking visible email addresses does not guarantee anonymity. Page URLs, unique logos, account profile IDs, and contextual layouts may still permit re-identification. AegisBot explicitly designates its output as **Sanitized Page Context**, never claiming absolute anonymity.
