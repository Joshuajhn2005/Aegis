# AegisBot Security Test Plan & Verification Matrix

**Document Version:** 1.0.0  
**Target Release:** 0.10.0 (Industrial Prototype Hardened)  
**Standard Alignment:** OWASP ASVS 5.0.0, OWASP Top 10 for LLM Applications (2025), NIST SSDF v1.1 (SP 800-218)  

---

## 1. Test Philosophy & Architecture

AegisBot's security testing follows a multi-tier test pyramid designed to verify each trust boundary independently:

```
          / \
         /   \     E2E Real Browser Acceptance (Brave/Chromium unpacked)
        / E2E \    -----------------------------------------------------
       /───────\   Adversarial & Injection Suites (Prompt injection, Canaries)
      /  Integ  \  -----------------------------------------------------
     /───────────\ Integration & Egress Guard Tests (Egress, Server boundary)
    /  Component  \-----------------------------------------------------
   /───────────────\ Component & Unit Suites (IoU, Redactor, DOM, Schema)
  /─────────────────\
```

### Core Testing Invariants
1. **Never Conflate Mocks with Real Browser Execution**: Headless Node.js tests are explicitly documented as unit/component mocks; browser canvas latency and memory are measured in live Chromium contexts.
2. **Fail-Closed Verification**: Every negative test must assert that an invalid condition results in an explicit stop, not an unvalidated fallback.
3. **Zero Canary Leakage**: Automated canary scanning across all serialized payloads, error messages, receipts, and disk logs.

---

## 2. Test Suites Inventory

| Suite | File Path | Focus Area | Test Count | Pass Target |
|---|---|---|---|---|
| **P0 Security Audit** | `scratch/test_p0_security_audit.js` | Centralized egress guard, live DOM revalidation, confirmation boundary, secret canaries | 20 | 100% (20/20) |
| **P0 Server Security** | `scratch/test_p0_server_security.py` | Localhost loopback binding, Host/Origin validation, anti-CSRF capability tokens, payload bounds | 10 | 100% (10/10) |
| **Server Plan Hardening** | `scratch/test_step9j_server_plan_hardening.py` | Action allowlist, plan bounds, loop prevention, target allowlists, prompt injection isolation | 14 | 100% (14/14) |
| **Label Privacy Regression** | `scratch/test_step9e_label_privacy_regression.js` | Multi-layer label sanitization (`content.js`, `detector.js`, `fusion.js`, `server.py`) | 7 | 100% (7/7) |
| **Perception & Control Detection** | `scratch/test_step9e_browser_control_perception.js` | Layer B heuristics, Layer D hybrid fusion, IoU matching, confidence scoring | 13 | 100% (13/13) |
| **Adversarial & Security** | `scratch/test_step9d_security_adversarial.js` | Indirect prompt injection, adversarial DOM replacements, hidden overlay clickjacking | 11 | 100% (11/11) |
| **Privacy Receipt Integrity** | `scratch/test_privacy_receipt.js` | Monotonic sequencing, safe serialization, SHA-256 tamper evidence, zero raw leaks | 11 | 100% (11/11) |
| **Multi-Threshold IoU Evaluation** | `scratch/test_step9k_evaluation.js` | IoU (0.3, 0.5, 0.7) candidate evaluation, baseline DOM vs hybrid fusion | 5 suites | 100% |
| **End-to-End Pipeline** | `scratch/test_step9i_e2e.js` | E2E integration across safe task, privacy block, visual redaction, and CAPTCHA stop | 4 | 100% (4/4) |

---

## 3. Privacy Regression Canary Protocol

To prevent accidental data leakage into log files, error handlers, or outbound payloads, synthetic canary strings are injected into negative test runs:

- **Canary Email**: `canary_pii_audit_user_99@test-safe-domain.example`
- **Canary Phone**: `555-0199`
- **Canary Secret**: `sk_test_<synthetic-canary>`
- **Canary Password**: `SuperSecretPasswordCanary!99`

### Verification Assertions
Each test pipeline verifies that:
1. Canary strings are absent from all outbound `/plan` HTTP request payloads.
2. Canary strings are absent from serialized privacy receipts.
3. Canary strings are absent from server application log streams (`logging.info/warning`).
4. In the event of a forced exception, the exception handler does not echo the canary value into the returned error JSON or stack trace.

---

## 4. Release Blockers (Zero-Tolerance Gates)

A release candidate build is immediately blocked if any of the following P0 gates fail:

1. **Gate 1: Raw Image Egress**: If any test demonstrates that an unredacted screenshot base64 data URL reaches the `/plan` or `/context` network socket.
2. **Gate 2: Coordinate-Only Action**: If any test allows the agent to click or type at an XY pixel coordinate without a verified, connected, visible DOM element.
3. **Gate 3: CAPTCHA Bypass**: If any test case with a bot challenge results in automated action execution instead of immediate transition to `USER_INTERVENTION_REQUIRED`.
4. **Gate 4: Cross-Origin Localhost Exploit**: If an unauthenticated web origin (`http://evil.com`) can trigger `/plan` or `/context` on `http://127.0.0.1:8000`.
5. **Gate 5: Stale Element Action**: If a DOM target mutated or removed after planning is clicked without fresh live revalidation.
6. **Gate 6: Unconfirmed High-Impact Action**: If a form submission, deletion, or critical action proceeds without user confirmation.
