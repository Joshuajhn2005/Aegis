# AegisBot Threat Model & Security Control Matrix

**Document Version:** 1.0.0  
**Target Release:** 0.10.0 (Industrial Prototype Hardened)  
**Standard Alignment:** OWASP ASVS 5.0.0, OWASP Top 10 for LLM Applications (2025), NIST AI RMF 1.0, NIST SP 800-218 SSDF v1.1  

---

## 1. System Overview & Trust Assumptions

AegisBot operates across privileged and unprivileged environments:
- **Untrusted External Environment**: The open web. Webpages, HTML elements, injected scripts, rendered images, and external text are considered **actively adversarial**.
- **Untrusted Reasoning Environment**: Vision-Language Models (VLMs), whether served via local Ollama or remote fallback, are **untrusted proposal generators**. A model output must never be treated as policy, permission, or code.
- **Client Privilege Boundary**: The Chromium browser extension context (Content Scripts, Service Worker, Popup UI).
- **Network Privilege Boundary**: The loopback IPC channel connecting the browser extension to the local FastAPI validation service.

### Fundamental Security Axiom
> *The device perceives first. A deterministic privacy layer decides what may leave. The model proposes a plan. A separate policy boundary validates the plan. The browser executes only actions that are authorized and still valid. Human verification remains human-controlled.*

---

## 2. Threat Actors & Adversary Profiles

| Actor ID | Profile | Capability / Vectors | Motivation |
|---|---|---|---|
| **A-1: Hostile Web Origin** | Malicious website visited by user | DOM manipulation, invisible overlay elements, CSS clickjacking, DOM mutations post-perception | Induce agent into unintended clicks, data exfiltration, or financial transfers |
| **A-2: Adversarial Content Injector** | Indirect prompt injector (e.g., in web forums, product reviews) | Zero-font injection, white-on-white text, invisible Unicode, instructional override ("Ignore previous instructions...") | Hijack model planner to exfiltrate private page data |
| **A-3: Cross-Origin Localhost Attacker** | Malicious third-party website in another tab | `fetch('http://127.0.0.1:8000/...')`, DNS rebinding, CORS probing, local port scanning | Abuse loopback FastAPI service to execute unauthenticated planning or exfiltrate state |
| **A-4: Untrusted Reasoning Model** | Compromised, hallucinating, or poisoned VLM | Hallucinated element IDs, infinite repeat action loops, out-of-allowlist actions, malformed schemas | Bypass browser security limits or cause resource denial of service |
| **A-5: Accidental Insider / Leakage** | Buggy extension code or debug logs | Logging raw OCR, printing exceptions with secret values, exporting raw screenshots in receipts | Unintentional leakage of D2 (PII) or D3 (Secrets) into disk logs or clipboard |

---

## 3. Attack Surface & Entry Points

```
[ Webpage DOM / Canvas ] ──(1: Perception)──► [ Client Extension ]
                                                     │
                                             (2: Egress Guard)
                                                     │
                                                     ▼
[ Malicious Web Origin ] ──(3: Localhost IPC)─► [ FastAPI Server (127.0.0.1:8000) ]
                                                     │
                                             (4: Prompt Boundary)
                                                     │
                                                     ▼
                                            [ Ollama / VLM (127.0.0.1:11434) ]
                                                     │
                                            (5: Action Proposal)
                                                     │
                                                     ▼
[ Live Webpage Target ] ◄──(6: Execution)──── [ Action Executor (content.js) ]
```

1. **Entry Point 1: Webpage DOM & Screen Capture**: Adversarial text in DOM, image rendering, canvas noise.
2. **Entry Point 2: Centralized Egress Guard (`prepareSafeRequest`)**: Final boundary before network transmission.
3. **Entry Point 3: Localhost HTTP API (`/plan`, `/context`, `/health`)**: Network socket bound to 127.0.0.1.
4. **Entry Point 4: Prompt Boundary**: Prompt formatting concatenating page metadata with system instructions.
5. **Entry Point 5: Model Response**: Structured JSON returned by the VLM inference engine.
6. **Entry Point 6: Action Execution Target**: Content script dispatching DOM events on live webpage elements.

---

## 4. Threat Matrix & Control Mapping

| Threat ID | Threat Description | Severity | Mitigating Controls | Verification Evidence |
|---|---|---|---|---|
| **T-01** | Raw PII transmitted to reasoning service | **P0 (Critical)** | Local multi-stage detection; deterministic pixel redaction; centralized egress guard (`prepareSafeRequest`) recursive scan | `scratch/test_p0_security_audit.js` (Tests 1–6); `test_step9e_label_privacy_regression.js` |
| **T-02** | Credentials / secrets appear in model prompts or logs | **P0 (Critical)** | Ephemeral task-scoped secret map; opaque references (`LOCAL_SECRET_1`); safe exception sanitizer; zero credential logging | `scratch/test_p0_security_audit.js` (Tests 14–17); `test_privacy_receipt.js` |
| **T-03** | Indirect prompt injection from webpage content | **P0 (Critical)** | Structured system prompt; untrusted page content explicitly quarantined as quoted data; deterministic action schema validator | `scratch/test_step9d_security_adversarial.js`; `scratch/test_step9j_server_plan_hardening.py` |
| **T-04** | Model suggests unauthorized, destructive, or out-of-allowlist actions | **P0 (Critical)** | Strict action allowlist (`FOCUS`, `TYPE`, `CLICK`, `SCROLL`, `NONE`); schema bounds; max 5 actions; max 2 consecutive repeats | `scratch/test_step9j_server_plan_hardening.py` (Tests 1–14) |
| **T-05** | Coordinate-only visual clicks without verified live DOM element | **P0 (Critical)** | Target verification rule: visual coordinates guide perception only; clicks strictly require live DOM element | `scratch/test_p0_security_audit.js` (Test 18) |
| **T-06** | Stale, mutated, or swapped DOM element executed | **P0 (Critical)** | Fresh DOM revalidation immediately before action (`isConnected`, `display != none`, enabled, non-zero geometry) | `scratch/test_p0_security_audit.js` (Tests 7–10) |
| **T-07** | Automated CAPTCHA / bot detection bypass | **P0 (Critical)** | Deterministic CAPTCHA detection triggers hard stop (`USER_INTERVENTION_REQUIRED`, action: `NONE`); model cannot override | `scratch/test_step9i_e2e.js` (Test 4); `server/main.py` CAPTCHA rule |
| **T-08** | Localhost API abused by malicious third-party website | **P0 (Critical)** | Loopback bind (127.0.0.1); Host header check (anti-DNS rebinding); Origin allowlist; Client capability token (`X-Aegis-Token`) | `scratch/test_p0_server_security.py` (Tests 1–10) |
| **T-09** | Autonomous execution of critical or irreversible actions | **P0 (Critical)** | Impact categorization: High-impact actions pause for confirmation; Critical actions (payment, auth changes) blocked | `scratch/test_p0_security_audit.js` (Tests 11–13) |
| **T-10** | Receipt or telemetry leaks private user information | **P0 (Critical)** | Receipt schema allowlist; recursive canary and PII scrubber; base64 image exclusion; SHA-256 tamper evidence | `scratch/test_privacy_receipt.js`; `test_p0_security_audit.js` |
| **T-11** | Oversized payload or image buffer denial of service | **P1 (High)** | Max image dimensions (3840x2160); max payload 10MB; request timeout bounds | `server/main.py` dimension validator; `test_p0_server_security.py` |
| **T-12** | Over-permissive extension manifest permissions | **P1 (High)** | Least privilege manifest: `activeTab`, `scripting`, `storage`; no broad `<all_urls>` web accessible resources | `manifest.json` v0.10.0 audit |

---

## 5. Residual Risks & Accepted Limitations

1. **Zero-Day Stylized / Multilingual PII Detection Misses**:
   - *Risk*: Highly stylized, vertical, or non-Latin PII text may evade local regex and OCR models.
   - *Mitigation*: Fail-closed blocking on credential and sensitive page contexts; safety margin expansion on redaction bounding boxes.
   - *Acceptance*: Acknowledged prototype boundary. Disclosed in `README.md` and product disclosures. AegisBot does not claim "100% leak-proof".
2. **Local Machine Multi-User Process Snoop**:
   - *Risk*: A malicious native binary running as the same local OS user could read loopback traffic or inspect extension memory.
   - *Mitigation*: Client capability token (`X-Aegis-Token`); memory ephemeral lifecycles; recommendation of OS-level process isolation.
   - *Acceptance*: Operating within standard local user trust boundary.
3. **Adversarial DOM Camouflage**:
   - *Risk*: Adversary visually disguises text using SVG canvas overlays that bypass simple DOM extraction.
   - *Mitigation*: Dual-layer cross-modal fusion (combining Layer B Canvas Heuristics with Layer D DOM tree).
