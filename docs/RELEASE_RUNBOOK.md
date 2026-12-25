# AegisBot Release Runbook & Verification Protocol

**Document Version:** 1.0.0  
**Target Release:** 0.10.0 (Industrial Prototype Hardened)  
**Standard Alignment:** NIST SP 800-218 SSDF v1.1, Chrome Web Store Store Review Policy  

---

## 1. Release Philosophy & Gates

A release of AegisBot is a cryptographic commitment to security, privacy, and reproducibility. No build may be published without passing all five release gates defined below.

### Release Gate Checklist
- [ ] **Gate 1 (Security & P0 Suites)**: `scratch/test_p0_security_audit.js` (20/20) and `scratch/test_p0_server_security.py` (10/10) pass 100%.
- [ ] **Gate 2 (E2E Integration)**: `scratch/test_step9i_e2e.js` passes all 4 core scenarios.
- [ ] **Gate 3 (Manifest Least Privilege)**: `manifest.json` contains no unneeded permissions and no broad `<all_urls>` web accessible resources.
- [ ] **Gate 4 (Clean Install & Offline Test)**: Clean installation verified on freshly booted Chromium browser with external network blocked.
- [ ] **Gate 5 (Provenance & Hash Signing)**: SHA-256 checksums generated for all release zip archives and server source files.

---

## 2. Step-by-Step Release Procedure

### Step 1: Pre-Release Code Audit & Linting
Verify working tree is clean and version strings match across all manifests and UI headers:
```bash
# Verify manifest version
node -e "const m = require('./manifest.json'); console.log('Manifest version:', m.version);"

# Verify Python syntax across server components
python -m py_compile server/main.py
```

### Step 2: Execute Mandatory Regression Suites
Run the full test suite sequentially:
```bash
# 1. P0 Security Audit (Egress guard, DOM revalidation, Secrets)
node scratch/test_p0_security_audit.js

# 2. P0 Server Security (Host, Origin, Anti-CSRF, Bounds)
python scratch/test_p0_server_security.py

# 3. Server Plan Hardening (Action allowlists, scope limits)
python scratch/test_step9j_server_plan_hardening.py

# 4. Label Privacy Regression (Multi-layer sanitization)
node scratch/test_step9e_label_privacy_regression.js

# 5. Hybrid Perception & Control Detection
node scratch/test_step9e_browser_control_perception.js

# 6. Adversarial Security Suites
node scratch/test_step9d_security_adversarial.js

# 7. Privacy Receipt Tamper Evidence
node scratch/test_privacy_receipt.js

# 8. Step 9K Benchmark Evaluation
node scratch/test_step9k_evaluation.js

# 9. Step 9I E2E Pipeline
node scratch/test_step9i_e2e.js
```

### Step 3: Manifest & Resource Hygiene Check
Verify that `manifest.json`:
- Contains only `["activeTab", "scripting", "storage"]`.
- `web_accessible_resources` exposes only necessary assets (e.g., `icons/*`, `transformers-loader.js`), never exposing `scratch/*`, test scripts, or internal fixtures.

### Step 4: Offline Verification Protocol
To substantiate the "Local-Only Task Processing" claim:
1. Ensure Ollama model weights (`qwen2.5`) and browser assets are cached locally.
2. Disconnect the test host from external Wi-Fi / Ethernet or disable external egress at OS firewall.
3. Launch `server/main.py` on loopback:
   ```bash
   python -B -m uvicorn server.main:app --host 127.0.0.1 --port 8000
   ```
4. Execute `node scratch/test_step9i_e2e.js`.
5. Verify all four tests complete successfully with 0 external network requests initiated.

### Step 5: Packaging & Cryptographic Hashes
Create the unpacked distribution archive:
```bash
# Generate release ZIP excluding scratch, venv, and git metadata
# PowerShell:
Compress-Archive -Path manifest.json, popup.html, popup.js, content.js, context-fusion.js, visual-browser-control-detector.js, visual-perception.js, visual-privacy-detector.js, visual-redactor.js, privacy-receipt.js, transformers-loader.js, icons -DestinationPath aegisbot-extension-v0.10.0.zip -Force

# Generate SHA-256 Checksum
Get-FileHash -Algorithm SHA256 aegisbot-extension-v0.10.0.zip | Out-File -Encoding utf8 aegisbot-extension-v0.10.0.zip.sha256
```

---

## 3. Rollback & Emergency Response Protocol

### Emergency Disable Switch
If a critical vulnerability (such as an unredacted PII leak or target manipulation bug) is discovered in a deployed build:
1. **Immediate Local Kill Switch**: Users can toggle off the extension in `chrome://extensions/` or click the emergency "Stop Agent" button in the popup, which aborts in-flight tasks and invalidates active task secrets.
2. **Localhost Server Isolation**: Terminate the local FastAPI process (`kill <PID>`); without the local validation server, the extension fails closed and refuses all automated planning.
3. **Rollback Procedure**:
   - Revert extension files to the prior signed release tag (e.g., `git checkout tags/v0.9.1`).
   - Reload unpacked extension in `chrome://extensions/`.
   - Update `docs/DEVELOPMENT_JOURNAL.md` documenting root cause and mitigation.
