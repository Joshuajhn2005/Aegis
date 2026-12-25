# AegisBot Incident Response Playbook & Vulnerability Disclosure

**Document Version:** 1.0.0  
**Target Release:** 0.10.0 (Industrial Prototype Hardened)  
**Standard Alignment:** NIST SP 800-61 Rev. 2 (Computer Security Incident Handling Guide)  

---

## 1. Security Incident Response Team (SIRT) Contacts

- **Security Lead & Code Owner**: AegisBot Core Security Team (`security@aegisbot.local` / GitHub Security Advisories)
- **Emergency Escalation Channel**: Internal Engineering Security Channel
- **Vulnerability Reporting Policy**: Responsible disclosure via GitHub Security Advisory; reporters are asked to provide synthetic reproduction steps only—never raw user passwords, tokens, or live customer screenshots.

---

## 2. Six-Phase Incident Response Lifecycle

```
[ Phase 1: Triage ] ──► [ Phase 2: Containment ] ──► [ Phase 3: Assessment ]
                                                              │
[ Phase 6: Post-Mortem ] ◄── [ Phase 5: Recovery ] ◄── [ Phase 4: Remediation ]
```

### Phase 1: Triage & Classification
Upon report of an incident or failed regression check, classify into one of five severity categories:

| Class | Type | Examples | Target SLA |
|---|---|---|---|
| **SEV-1** | Critical Privacy Leak | Unredacted PII (D2) or Secret (D3) transmitted to network model socket | 2 Hours |
| **SEV-1** | Unauthorized Action | Autonomous execution of payment, deletion, or credential modification | 2 Hours |
| **SEV-2** | Localhost Service Abuse | Untrusted web origin able to trigger planning or read local status | 6 Hours |
| **SEV-3** | False Negative Redaction | OCR detector missed visible sensitive email on tested page layout | 24 Hours |
| **SEV-4** | Availability / Denial of Service | Memory exhaustion or loopback crash on extreme image resolution | 48 Hours |

### Phase 2: Containment
1. **Immediate Task Halting**: Trigger the extension emergency stop; content scripts immediately abort pending tasks and invalidate ephemeral `secretMap`.
2. **Local Server Isolation**: Terminate the local FastAPI process (`server/main.py`) to prevent any further plan generation.
3. **Evidence Preservation**: Save sanitized telemetry logs and SHA-256 privacy receipts. **CRITICAL**: Do not dump raw user screenshots or unredacted memory buffers into incident tickets.

### Phase 3: Forensic Assessment
- Identify affected software versions and commit hashes.
- Determine the scope of compromised data classes (D0–D8).
- Reproduce the failure using purely **synthetic canaries** (e.g., `canary_user@test.example`) to model the exact breach mechanics safely.

### Phase 4: Remediation & Fix
- Implement fix at the earliest deterministic policy layer (prefer client egress guard or server plan validator over prompting).
- Add a permanent regression test to the automated test suite (e.g., `scratch/test_p0_security_audit.js`).
- Re-run all release gates defined in `docs/RELEASE_RUNBOOK.md`.

### Phase 5: Recovery & Patch Deployment
- Cut a patched minor/patch release (e.g., `v0.10.1`).
- Sign and checksum release zip files.
- Publish release notes highlighting the vulnerability classification, CVE (if assigned), affected versions, and upgrade instructions.

### Phase 6: Post-Mortem & Continuous Learning
- Document root cause in `docs/DEVELOPMENT_JOURNAL.md` (append-only entry).
- Add new architecture decisions to `docs/DECISIONS.md`.
- Review threat model in `docs/THREAT_MODEL.md` to update residual risks.
