# AegisBot: Proposed Solution

## 1. Executive Summary

AegisBot resolves the fundamental tension in autonomous agent design: the conflict between **agentic capability** and **user privacy & safety**. Conventional browser automation agents rely on indiscriminate data exfiltration—streaming complete visual screenshots, entire DOM trees, and unredacted page text to remote Large Language Models (LLMs). This architecture exposes enterprise intranets, authenticated sessions, banking details, personal communications, and confidential credentials to third-party model inference endpoints, third-party loggers, and potential interception.

AegisBot v0.11.0 (*Maker Edition*) implements an **on-device, zero-trust, privacy-first perception and execution engine**. Built specifically for the SIH26171 challenge (*On-device Visual Perception for Light-weight Browser Agents*), AegisBot guarantees that **the device perceives first**, a **deterministic privacy filter** sanitizes and scrubs all contextual data before any AI model sees it, a **policy validation engine** restricts operations to validated capabilities, and a **human verification gate** guarantees explicit consent for irreversible state mutations.

---

## 2. Core Architectural Philosophy

```
User Intent (Natural Language)
               │
               ▼
   [On-Device Perception] ──► Local DOM Tree Pruning & Visual Coordinate Normalization
               │
               ▼
    [Privacy Filter Layer] ──► Ephemeral Secret Masking, Regex & Entropy PII Redaction
               │
               ▼
      [AI Planner Module]  ──► Cloud LLM / Local Ollama VLM / Deterministic Parser (Offline Fallback)
               │
               ▼
   [Policy Validation Gate] ──► Scope Checking, Origin Validation, Domain Whitelisting
               │
               ▼
   [Human Verification UI] ──► Irreversible Action Confirmation (Form Submit, App Launch, Draft Save)
               │
               ▼
  [Controlled Execution]   ──► Chrome Extension MV3 / Isolated Loopback Desktop Companion
               │
               ▼
   [Activity Receipt Log]  ──► SHA-256 Cryptographic Audit Ledger & State Reset
```

AegisBot enforces four non-negotiable boundaries:
1. **Perception Boundary:** Raw DOM nodes containing passwords, payment card numbers, social security identifiers, auth tokens, and session secrets are pruned *inside the client JavaScript execution environment*. They never leave the browser sandbox.
2. **Sanitization Boundary:** Extracted text and visual labels undergo dual-tier filtering: deterministic regex redaction for known identifier shapes and Shannon-entropy analysis for high-randomness tokens (API keys, session cookies).
3. **Execution Boundary:** The planning AI is treated as an **untrusted advisory component**. An AI model cannot directly execute code or dispatch browser events. It emits declarative action intents (`CLICK`, `TYPE`, `NAVIGATE`, `SCROLL`, `DESKTOP_APP`) which are strictly parsed, validated against the current tab origin, and checked against a strict security policy.
4. **Host Security Boundary:** The Desktop Companion and Local FastAPI Bridge bind exclusively to loopback addresses (`127.0.0.1`), enforce strict HTTP Host header validation against DNS rebinding, require cryptographically random pairing tokens, and reject any attempt to invoke arbitrary shell commands or spawn unapproved binaries.

---

## 3. Detailed Component Breakdown

### 3.1 On-Device Visual & Structural Perception
- **Lightweight DOM Scanning:** AegisBot scans interactive web elements using specialized tree-walking heuristics. Rather than serializing mega-byte sized HTML trees, AegisBot identifies interactive candidates (`button`, `a`, `input`, `select`, `textarea`, `role="button"`), measures their viewport bounding coordinates via `getBoundingClientRect()`, and normalizes them into relative coordinates.
- **Cross-Modal Spatial Fusion:** AegisBot calculates Intersection-over-Union (IoU) overlap metrics between DOM bounding boxes and detected visual interactive regions. This enables accurate target disambiguation without requiring heavy on-device neural networks.

### 3.2 Deterministic Privacy Gate & Masking Engine
- **Field-Level Automatic Pruning:** Elements with `type="password"`, `autocomplete="cc-number"`, `autocomplete="new-password"`, or security-sensitive name attributes are classified as `CONFIDENTIAL` and replaced with masked tokens before serialized perception payloads are generated.
- **Canary Marker Insertion:** To guarantee zero-leakage, AegisBot injects synthetic zero-width canary tokens into memory during sanitization tests to verify that no downstream AI API payload ever transmits raw unmasked secrets.
- **Ephemeral Value Substitutions:** When a user explicitly approves filling a field, AegisBot performs runtime value substitution locally in browser memory immediately prior to execution, ensuring sensitive variables never enter the planning prompt history.

### 3.3 Hybrid AI Provider Abstraction
AegisBot provides a robust 3-tier planning engine:
1. **Cloud AI Provider:** Integrates with Gemini / OpenAI / Anthropic APIs for complex multi-step reasoning, operating strictly on anonymized perception payloads.
2. **Local Ollama VLM Provider:** Enables 100% air-gapped, zero-cloud execution utilizing local models (such as `llama3`, `mistral`, or `llava`) running over the authenticated loopback companion bridge.
3. **Deterministic Rule-Based Planner (Offline Guarantee):** When no API key is supplied and no local Ollama instance is running, AegisBot automatically activates its deterministic natural-language intent parser. It resolves standard web operations (Google search, Wikipedia navigation, tab switching, element clicking, text input, scrolling, page summarization) and safe desktop automation (opening Notepad/Calculator, drafting text) with zero latency and 100% offline availability.

### 3.4 Isolated Desktop Companion & Loopback Bridge
- **Restricted Safe Allowlist:** The Desktop Companion (`desktop_agent.py`) strictly permits only a pre-approved, immutable set of safe operations:
  - Spawning `notepad.exe` or `calc.exe`
  - Reading or drafting text into user-specified `.txt` files in a sandboxed directory
  - Retrieving system time or basic hardware metrics
- **Zero Shell Invocation:** Arbitrary shell execution (`cmd.exe`, `powershell.exe`, `bash`, `sh`, `subprocess.Popen(shell=True)`) is strictly prohibited and architecturally blocked.
- **Loopback Origin & Host Header Checking:** The Companion Bridge validates that `Host: 127.0.0.1:8000` or `localhost:8000` is present on all incoming HTTP requests to thwart external DNS rebinding attacks. All endpoints require a 32-byte cryptographically secure session bearer token.

---

## 4. Key Differentiators vs. State-of-the-Art

| Dimension | Standard Web Agents (AutoGPT, MultiOn, Operator) | AegisBot (v0.11.0 Maker Edition) |
| :--- | :--- | :--- |
| **Data Transmission** | Full screenshots & complete raw DOM sent to cloud APIs | Zero-knowledge perception; PII scrubbed on-device prior to egress |
| **AI Fallback** | Hard failure if cloud API key or internet is unavailable | Seamless fallback to deterministic parser; 100% functional offline |
| **Execution Authority** | LLM output piped directly into browser driver (`page.evaluate`) | LLM outputs advisory action; deterministic policy engine verifies and binds action |
| **Desktop Security** | Broad OS automation (mouse coordinates, bash scripts) | Immutable safe application allowlist; zero arbitrary shell execution |
| **Auditability** | Ephemeral or non-existent action logging | Cryptographically signed SHA-256 Activity Receipts for all actions |
| **Prompt Injection** | High vulnerability: web content can hijack agent instructions | Semantic boundary separation: web text treated as untrusted data |

---

## 5. Conclusion
AegisBot proves that powerful autonomous agency does not require sacrificing personal privacy or system security. By combining client-side deterministic sanitization, flexible hybrid planning, and strict human-in-the-loop validation, AegisBot delivers a production-grade, competition-winning foundation for the next generation of safe, privacy-preserving personal AI assistants.
