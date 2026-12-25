# AegisBot: Phased Future Roadmap

AegisBot v0.11.0 (*Maker Edition*) establishes the core foundation: on-device perception, deterministic privacy gating, policy validation, hybrid AI planning, and verified loopback desktop companion integration. 

This roadmap outlines planned capabilities for upcoming major releases.

---

## Phase I: v0.11.x — Enhanced Perception & Refinements (Immediate Q1 2027)
- [ ] **WebAssembly (WASM) Local Transformer OCR:** Embed a lightweight WASM-based OCR model directly into the browser extension for reading text inside image overlays without sending visual frames to any external server.
- [ ] **Custom Domain Policy Management UI:** Allow users to define granular, per-domain security policies (e.g., "Always allow clicks on github.com, but require approval for any click on banking portals").
- [ ] **Cross-Platform Companion Support:** Port `desktop_agent.py` launchers and safe allowlists to macOS (`TextEdit.app`, `Calculator.app`) and Linux (`gedit`, `gnome-calculator`).

---

## Phase II: v0.12.0 — Enterprise Governance & Team Telemetry (Q2 2027)
- [ ] **Centralized Policy Orchestration:** Allow enterprise system administrators to distribute cryptographically signed policy rules to employee AegisBot agents.
- [ ] **Encrypted Local SQLite Audit Vault:** Upgrade the append-only activity receipt ledger into an encrypted, indexed SQLite database with instant forensic search and export capabilities.
- [ ] **Custom PII Pattern Definitions:** Support organization-specific regex patterns and dictionary filters (e.g., internal employee ID formats, confidential project codenames).

---

## Phase III: v0.13.0 — Edge Multimodal Model Integration (Q3 2027)
- [ ] **Chrome Built-in Gemini Nano Integration:** Target Chrome's native on-device `window.ai` / Gemini Nano API for zero-latency, 100% on-device neural planning without external server overhead.
- [ ] **Streaming Spatial Perception:** Real-time visual heatmapping of page layout changes and dynamic DOM mutations via `MutationObserver` streaming.
- [ ] **Voice-Driven Local Intent Interface:** Integrate Web Speech API with on-device Whisper models for completely voice-controlled, hands-free browser automation.

---

## Phase IV: v1.0.0 — Production Ecosystem & App Store (Q4 2027)
- [ ] **Chrome Web Store Official Publishing:** Packaged and reviewed for official distribution on the Chrome Web Store.
- [ ] **Community Safe Action Registry:** A peer-reviewed, open-source repository of certified deterministic task recipes for top web applications (Gmail, Jira, Notion, GitHub).
- [ ] **Third-Party Security Audit Certification:** Independent SOC 2 Type II and ISO 27001 readiness review for privacy and security guarantees.
