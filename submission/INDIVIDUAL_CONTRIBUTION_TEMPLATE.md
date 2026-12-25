# AegisBot: Individual Contribution & Team Attribution Template

This document provides a transparent template for attributing project contributions in accordance with competition guidelines.

---

## Project Details
- **Project Name:** AegisBot
- **Tagline:** Your AI. Your Device. Your Privacy.
- **Problem Statement:** SIH26171 — On-device Visual Perception for Light-weight Browser Agents
- **Release:** v0.11.0 — Maker Edition
- **Repository:** AegisBot

---

## Core Contribution Matrix

| Functional Role | Primary Areas of Contribution | Artifacts & Components Delivered |
| :--- | :--- | :--- |
| **Lead AI & Systems Architect** | System architecture, zero-trust security model, hybrid AI provider abstraction, deterministic fallback planner. | `server/ai_provider.py`, `server/main.py`, `submission/ARCHITECTURE.md` |
| **Cybersecurity Engineer** | Threat modeling, client-side PII redaction gate, Shannon-entropy secret scrubbing, anti-DNS rebinding, Host header enforcement. | `submission/SECURITY_AND_PRIVACY_WHITE_PAPER.md`, `scratch/test_p0_server_security.py` |
| **Frontend & Extension Developer** | Chrome Extension Manifest V3 implementation, content script DOM scanning, visual bounding box highlights, popup UI. | `manifest.json`, `popup.html`, `popup.js`, `content.js`, `background.js` |
| **Desktop & Systems Developer** | Desktop Companion GUI, safe binary execution allowlist, emergency stop switch, Windows batch launchers, portable packaging. | `desktop_app.py`, `desktop_agent.py`, `start_aegisbot.bat`, `package_portable.bat` |
| **UI/UX Designer** | OLED dark cybersecurity design identity, responsive layout, glassmorphic styling, interactive architecture explorer, public website. | `website/index.html`, `website/style.css`, `website/app.js` |
| **Interactive Sandbox Developer** | Public browser sandbox engine, interactive mock tabs, guided competition scenarios (Scenarios A, B, C), activity receipt generator. | `website/sandbox.js` |
| **QA & Verification Engineer** | Automated test suite authoring, regression verification, defect diagnosis and remediation, 102/102 test certification. | `scratch/test_*.py`, `scratch/test_*.js`, `submission/TEST_REPORT.md` |

---

## Statement of Originality & Ethics
- All source code, architectures, and documentation presented in this repository were authored directly for the AegisBot prototype.
- No confidential credentials, API keys, or live user PII are contained within the repository.
- Real execution and mock sandbox demonstrations are clearly distinguished throughout the codebase and documentation.
- The project adheres to strict ethical automation guidelines: zero CAPTCHA bypass, zero arbitrary shell execution, and mandatory human consent for irreversible actions.
