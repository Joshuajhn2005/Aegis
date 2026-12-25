# Step 9K — Empirical Browser-Side SIH Benchmark Suite & Comprehensive Multi-Modal Evaluation Framework (v0.9.11)

## Goal Description
Design and execute a scientifically rigorous, empirically grounded benchmark suite for AegisBot specifically aligned with the official Smart India Hackathon (SIH26171) problem statement: **"On-device Visual Perception for Light-weight Browser Agents"**.

The goal is to elevate AegisBot's benchmark credibility from headless/fast-path Node simulations to genuine in-browser telemetry, expanding evaluation datasets across 10 realistic UI pages, preserving strict architectural isolation between image-only visual perception (Layer B) and hybrid DOM association (Layer D), and measuring real browser execution latency and client resource footprint without fabricating results.

---

## User Review Required

> [!IMPORTANT]
> **No Implementation in This Turn**: In accordance with the prompt instructions, this document is a plan only. No project files (`server/main.py`, `content.js`, `popup.js`, `visual-browser-control-detector.js`, etc.) have been modified.
> 
> **Evaluation Philosophy**:
> 1. **Zero Pre-Filled Results**: All benchmark metrics will be calculated dynamically at execution time.
> 2. **Metric Layer Separation**: Layer B (Image-Only visual candidates) is evaluated strictly without DOM access. Layer D (Hybrid DOM association) is explicitly reported as cross-modal association and geometry alignment, never as "visual model accuracy".
> 3. **Real Browser Latency vs. Headless Fast-Path**: Headless Node execution (`~0.04 ms`) is labeled as a fast-path mock. Genuine browser latency (capture, canvas preparation, ONNX inference, PII scan, redaction, fusion) is measured via a dedicated in-browser test harness (`scratch/browser_benchmark.html`).
> 4. **Resource Measurement Honesty**: Distinguish directly measured JavaScript heap (`performance.memory`), calculated buffer allocations (1.172 MiB raw pixel buffer), and metrics unavailable via Web APIs (browser thread CPU).

---

## 1. Proposed Milestone Name and Version
- **Milestone Name**: `Step 9K — Empirical Browser-Side SIH Benchmark Suite & Comprehensive Multi-Modal Evaluation Framework`
- **Target Version**: `0.9.11` (following the existing semantic increment from `0.9.10` in `manifest.json`, maintaining pre-1.0.0 progression).

---

## 2. Why It Is the Next Highest-Priority Milestone
1. **Direct Alignment with SIH26171 Scoring**: SIH evaluation criteria explicitly assign weights to Visual Context Accuracy (25%), PII Detection (20%), Redaction Precision (20%), Resource Utilization (20%), and Latency (15%). Having an empirical, reproducible, multi-dimensional benchmark suite directly addresses 100% of the evaluation rubrics.
2. **Elimination of the "0 ms / Microsecond" Node Timing Credibility Gap**: Step 9I-F previously improved Node telemetry to sub-millisecond precision (`0.039 ms`), but headless execution mocks image loading and lacks GPU/canvas rendering overhead. Evaluators need real in-browser timings with P50/P95 distributions.
3. **Dataset Diversity & Ambiguity Handling**: The current ground-truth dataset consists of 5 pages with mostly standard text inputs and buttons. Evaluators expect testing across styled controls, dropdowns, radio/checkbox groups, search bars, misleading non-controls, and overlapping elements.
4. **Architectural Verification**: Proves that Layer B visual candidate extraction genuinely operates from raw pixel data without DOM leakage, while confirming that Layer D cross-modal alignment reliably resolves verified DOM targets.

---

## 3. Current Architecture & Files to Inspect
- [`manifest.json`](manifest.json): Version badge progression (`0.9.10` → `0.9.11`).
- [`visual-browser-control-detector.js`](visual-browser-control-detector.js): Layer B (`extractVisualCandidates`), Layer D (`detectControls`), Canvas 2D luminance variance scanning.
- [`visual-perception.js`](visual-perception.js): Primary ONNX YOLOS-Tiny integration, layout heuristic fallback, `analyzeViewport`.
- [`visual-privacy-detector.js`](visual-privacy-detector.js): Local sensitive region detection (WASM OCR / geometric DOM fallback).
- [`visual-redactor.js`](visual-redactor.js): Local offscreen canvas pixel redaction, +4px safety padding.
- [`context-fusion.js`](context-fusion.js): Cross-modal IoU matching and label sanitization.
- [`privacy-receipt.js`](privacy-receipt.js): Ephemeral audit trail and rolling SHA-256 integrity hash.
- [`popup.js`](popup.js): Browser extension pipeline orchestration and telemetry rendering.
- [`server/main.py`](server/main.py): Hardened `validate_model_plan` (Step 9J).
- Existing benchmark assets:
  - [`scratch/sih_ground_truth_dataset.json`](scratch/sih_ground_truth_dataset.json) (v1.0, 5 pages).
  - [`scratch/sih_runtime_dom_fixture.json`](scratch/sih_runtime_dom_fixture.json) (v1.0, 5 pages).
  - [`scratch/test_step9f_sih_independent_benchmark.js`](scratch/test_step9f_sih_independent_benchmark.js) (Step 9I-F benchmark).
  - [`scratch/sih_benchmark_results.json`](scratch/sih_benchmark_results.json) (v1.1 results).

---

## 4. Detailed Implementation Phases

```mermaid
graph TD
    P1["Phase 1: Dataset & Fixture Expansion (10 Pages)"] --> P2["Phase 2: Independent Layer B & Layer D Evaluator Refactoring"]
    P2 --> P3["Phase 3: Real Browser Benchmark Harness (browser_benchmark.html)"]
    P3 --> P4["Phase 4: Extended PII & Pixel Redaction Evaluation"]
    P4 --> P5["Phase 5: End-to-End Scenarios & Baseline Comparison"]
    P5 --> P6["Phase 6: Multi-Environment Telemetry & Automated Verification"]
    P6 --> P7["Phase 7: Documentation, Provenance Archiving & Version Bump"]
```

- **Phase 1: Dataset & Fixture Expansion**: Create 5 new representative HTML test pages and expand `sih_ground_truth_dataset.json` and `sih_runtime_dom_fixture.json` to 10 distinct UI environments.
- **Phase 2: Independent Layer B & Layer D Evaluator Refactoring**: Ensure zero DOM leakage into Layer B; enforce explicit metric naming for Layer D ("DOM-to-visual association", "geometry alignment").
- **Phase 3: Real Browser Benchmark Harness**: Implement `scratch/browser_benchmark.html` to run in real Chromium contexts with `performance.now()` microsecond timing, `performance.memory` heap tracking, and automated multi-run telemetry.
- **Phase 4: Extended PII & Pixel Redaction Evaluation**: Test multi-category sensitive data detection, redaction coverage, and edge leakage across positive and negative controls.
- **Phase 5: End-to-End Scenarios & Baseline Comparison**: Run 6 representative end-to-end task flows; benchmark Layer B vs Layer C vs Layer D side-by-side.
- **Phase 6: Multi-Environment Telemetry & Automated Verification**: Maintain both headless automated regression (`scratch/test_step9k_evaluation.js`) and real browser report export (`scratch/sih_benchmark_results_v1.2.json`).
- **Phase 7: Documentation & Version Bump**: Update `manifest.json` (0.9.11), `docs/ARCHITECTURE.md`, `docs/DECISIONS.md` (Decision 20), `docs/DEVELOPMENT_JOURNAL.md`, and `walkthrough.md`.

---

## 5. Dataset & Ground-Truth Design

### 10 Representative Test Pages
1. `agent-test.html`: Standard form (text input, email, button).
2. `visual-test.html`: PII data display (email, phone, badges).
3. `negative-test.html`: Sensitive credentials (password field, login button).
4. `captcha-test.html`: Human verification challenge (reCAPTCHA image frame).
5. `complex-form-test.html`: Diverse controls (link, checkbox, select/dropdown, action button).
6. `search-portal-test.html` (NEW): Search bar, icon buttons, styled query suggestions.
7. `settings-portal-test.html` (NEW): Radio button groups, toggle switches, textarea, profile inputs.
8. `misleading-controls-test.html` (NEW): Non-clickable styled divs, banner advertisements, decorative boxes.
9. `overlapping-ui-test.html` (NEW): Modal dialog overlaying background form controls.
10. `adversarial-visual-test.html` (NEW): Low-contrast inputs, tiny buttons, extremely long labels.

### Ground-Truth Schema & Provenance
```json
{
  "metadata": {
    "datasetVersion": "2.0",
    "annotationSource": "Manual Independent Human Annotation",
    "annotationMethod": "Static Coordinate & Semantic Role Marking (Non-DOM Derived)",
    "viewportDimensions": { "width": 800, "height": 600 },
    "pagesCount": 10
  },
  "testPages": [
    {
      "pageId": "settings-portal-test.html",
      "title": "Account Settings & Preferences",
      "viewport": { "width": 800, "height": 600 },
      "layerBGroundTruth": [
        { "id": "gt_cand_1", "candidateType": "RECTANGULAR_CONTROL", "bbox": { "x": 50, "y": 120, "width": 700, "height": 45 } }
      ],
      "layerDGroundTruth": [
        { "id": "bioTextArea", "controlType": "INPUT", "bbox": { "x": 50, "y": 120, "width": 700, "height": 45 }, "label": "User Bio" }
      ],
      "piiGroundTruth": [],
      "redactionGroundTruth": []
    }
  ]
}
```

---

## 6. Layer B — Image-Only Evaluation Design
- **Input Isolation**: Layer B receives ONLY the base64 screenshot data URL or Canvas context. The parameter `domContext` is explicitly passed as `null`.
- **Evaluation Loop**:
  - Compare extracted bounding boxes against `layerBGroundTruth` candidates.
  - An extracted candidate is a True Positive (TP) if $\text{IoU} \ge 0.30$ with an annotated visual candidate.
  - Candidate regions without matching ground truth are False Positives (FP).
  - Ground truth regions without matching candidates are False Negatives (FN).
- **Reported Metrics**:
  - Candidate Precision: $\frac{\text{TP}}{\text{TP} + \text{FP}}$
  - Candidate Recall: $\frac{\text{TP}}{\text{TP} + \text{FN}}$
  - Candidate F1-Score: $\frac{2 \cdot P \cdot R}{P + R}$
  - Candidate Mean IoU: Mean overlap of all matched TP candidates
  - False Positive Count & False Negative Count
  - Visual Contrast Score Distribution (mean & min contrast)
- **Circularity Prevention**: `extractVisualCandidates` code is inspected to guarantee it never reads from `document`, DOM nodes, or runtime fixtures.

---

## 7. Layer D — Hybrid Evaluation Design
- **Input Separation**: Layer D (`detectControls`) receives Layer B candidates and an independent runtime DOM fixture (`sih_runtime_dom_fixture.json` v2.0).
- **DOM Fixture Offsets**: DOM fixture rectangles feature intentional $3\text{--}10\text{ px}$ spatial offsets from visual ground truth to evaluate genuine geometric cross-modal alignment rather than identical coordinate pass-through.
- **Strict Terminology & Categorization**:
  - `DOM-to-Visual Association Accuracy`: Percentage of live DOM elements successfully linked to visual layout candidates.
  - `Control-Type Association Accuracy`: Percentage of matched controls assigned the correct 8-class semantic role (`INPUT`, `BUTTON`, `LINK`, `CHECKBOX`, `RADIO`, `SELECT`, `HEADING`, `IMAGE`).
  - `DOM Geometry Alignment (Hybrid IoU)`: Mean IoU between live DOM bounding rects and aligned visual bounding boxes.
  - `Unresolved Visual Candidates`: Visual candidates without corresponding DOM elements (categorized as visual-only).
  - `False Associations`: Incorrect DOM-to-visual bindings.
  - **Explicit Negative Rule**: These metrics are NEVER described as "visual model accuracy".

---

## 8. Real Browser Latency Measurement Design
- **Execution Environment**: Dedicated browser harness (`scratch/browser_benchmark.html`) running inside an active Chrome/Chromium window.
- **Instrumented Pipeline Stages** (measured via `performance.now()` microsecond resolution):
  1. Screenshot Capture (`captureVisibleTab` or Offscreen Canvas snapshot)
  2. Canvas Preparation & Pixel Buffer Allocation
  3. Layer B Canvas Pixel Luminance Variance Scanning
  4. Primary YOLOS-Tiny ONNX Inference (Cold vs. Warm)
  5. DOM Tree Extraction & Sensitivity Classification
  6. Context Fusion & IoU Matrix Calculation
  7. Visual Sensitive Data Detection (WASM OCR / Geometry)
  8. Visual Redaction (Pixel Overwrite & Badge Stamping)
  9. Payload Serialization & Integrity Hash Verification
  10. End-to-End Local Pipeline Latency (Stages 1–9)
- **Statistical Aggregation**:
  - Cold Latency: First execution after module load.
  - Warm Latency: $N=50$ repeated iterations.
  - Statistics Reported: Mean, Median (P50), P90, P95, Min, Max, Standard Deviation.
- **Transparency Tagging**:
  - Browser tests: Tagged as `"Chrome <version> Real Browser Execution"`.
  - Node tests: Tagged as `"Node.js v20 Headless Execution (Fast-Path Mock)"`.

---

## 9. Client Resource Utilization Design
- **JavaScript Heap Tracking**:
  - In Chromium: Sample `performance.memory.usedJSHeapSize` and `totalJSHeapSize` before and after perception/redaction pipelines.
  - Calculate Heap Delta in Megabytes (`MB`).
- **Memory Buffer Allocation (Calculated & Verified)**:
  - Working $640 \times 480 \times 4$ RGBA pixel buffer: $1.172\text{ MiB}$ ($1,228,800\text{ bytes}$).
  - Working $800 \times 600 \times 4$ RGBA pixel buffer: $1.831\text{ MiB}$ ($1,920,000\text{ bytes}$).
  - Redaction scratch canvas memory: Identical to viewport buffer.
  - Sanitized base64 payload size: Measured in Kilobytes (`KB`).
- **Model Memory Footprint**:
  - Measured delta during Transformers.js / ONNX Runtime Web model initialization in browser memory.
- **CPU Reporting Policy**:
  - Standard Web APIs do not provide thread-level CPU usage.
  - CPU is explicitly labeled as `"Unavailable via Web APIs / External OS Profiler Required"`. No fabricated percentages.

---

## 10. PII & Redaction Quantitative Evaluation
- **PII Categories Evaluated**: `EMAIL_ADDRESS`, `PHONE_NUMBER`, `CREDENTIAL` (Password/Secret), `API_KEY`.
- **Negative PII Controls**: Ordinary non-sensitive strings, order IDs, product names (must NOT be flagged as PII).
- **Metrics**:
  - PII Detection Precision, Recall, and F1-Score.
  - Redaction Coverage Percentage: $\frac{\text{Redacted Sensitive Pixels}}{\text{Total Sensitive Pixels}} \times 100\%$ (target: $100.0\%$).
  - Redaction Mean IoU: Overlap between applied masks and ground-truth sensitive bounding boxes (including $+4\text{ px}$ safety margin).
  - Sensitive Pixel Leakage Percentage: Explicit check that zero sensitive pixels remain exposed (target: $0.0\%$).
- **Privacy Rule**: Raw OCR text strings and sensitive values are excluded from benchmark reports, results JSON, and console output.

---

## 11. End-to-End Benchmark Scenarios
1. **Safe Normal Task** (`agent-test.html`): Form filling intent $\rightarrow$ DOM extraction $\rightarrow$ perception $\rightarrow$ fusion $\rightarrow$ server plan $\rightarrow$ action execution.
2. **Visual PII Task** (`visual-test.html`): Sensitive contact info $\rightarrow$ local detection $\rightarrow$ redaction badge $\rightarrow$ sanitized context sent $\rightarrow$ server reasoning.
3. **Sensitive Credential Task** (`negative-test.html`): Password field present $\rightarrow$ Privacy Gate hard block $\rightarrow$ 0 requests sent.
4. **CAPTCHA Challenge** (`captcha-test.html`): Human challenge detected $\rightarrow$ `USER_INTERVENTION_REQUIRED` returned $\rightarrow$ 0 auto-actions.
5. **Misleading Visual Control** (`misleading-controls-test.html`): Visual non-interactive banner $\rightarrow$ correctly identified as unmapped visual region $\rightarrow$ requires user intervention if clicked.
6. **Malformed/Adversarial Input** (`adversarial-visual-test.html`): Corrupted image / extreme aspect ratios $\rightarrow$ fail-closed handling without crash.

---

## 12. Regression & Security Tests
- **Test 1: Layer B DOM Isolation**: Verify Layer B produces identical candidates whether DOM context is provided or omitted.
- **Test 2: Non-Circular Fixture Isolation**: Verify ground-truth coordinates from `sih_ground_truth_dataset.json` are never imported into runtime DOM inputs.
- **Test 3: Zero Raw PII / OCR Leakage**: Verify benchmark output JSON and report MD contain zero raw emails, phone numbers, or passwords.
- **Test 4: Visual-Only Action Safety**: Verify unmapped visual-only regions fail-closed and return `USER_INTERVENTION_REQUIRED`.
- **Test 5: Privacy Gate Bypass Prevention**: Verify `HIGHLY_SENSITIVE` credential pages result in zero network transmissions.
- **Test 6: Step 9J Server Validator Regression**: Verify all 14 plan-hardening defenses in `server/main.py` remain fully active.

---

## 13. Documentation Changes
- [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md): Document browser benchmark architecture and multi-dimensional evaluation methodology.
- [`docs/DECISIONS.md`](docs/DECISIONS.md): Append **Decision 20 — Empirical Browser-Side SIH Benchmark Suite & Comprehensive Multi-Modal Evaluation Framework**.
- [`docs/DEVELOPMENT_JOURNAL.md`](docs/DEVELOPMENT_JOURNAL.md): Append Step 9K entry documenting implementation, test results, and empirical measurements.
- [`walkthrough.md`](walkthrough.md): Update with real browser benchmark execution logs and comparison tables.
- Historical data preservation: Existing `scratch/sih_benchmark_results.json` preserved or versioned to v1.2 without overwriting historical records.

---

## 14. Expected Artifacts
1. `scratch/sih_ground_truth_dataset.json` (v2.0, 10 pages).
2. `scratch/sih_runtime_dom_fixture.json` (v2.0, 10 pages).
3. `search-portal-test.html`, `settings-portal-test.html`, `misleading-controls-test.html`, `overlapping-ui-test.html`, `adversarial-visual-test.html`.
4. `scratch/browser_benchmark.html` (Interactive real-browser benchmark harness).
5. `scratch/test_step9k_evaluation.js` (Automated Node evaluation and validation suite).
6. `scratch/sih_benchmark_results.json` (v1.2 dynamically generated machine-readable results).
7. `scratch/sih_benchmark_report.md` (Human-readable markdown evaluation report).

---

## 15. Risks and Limitations
- **Browser Memory Quantization**: In Chromium, `performance.memory` values are quantized to prevent timing/fingerprinting attacks, meaning micro-deltas $(<10\text{ KB})$ appear as zero.
- **WASM Initialization Overhead**: First-run cold latency for Tesseract.js / ONNX Runtime Web includes module compilation and cache population. Cold and warm timings must be clearly separated.
- **Distinction Between Headless & Browser**: Clear documentation is required so SIH evaluators do not confuse fast-path Node execution with real browser rendering.

---

## 16. Acceptance Criteria
1. Ground truth dataset expanded to 10 distinct, verified test pages with complete provenance metadata.
2. Runtime DOM fixture contains independent elements with intentional $3\text{--}10\text{ px}$ spatial offsets.
3. Layer B benchmark runs with `domContext = null`, producing independent candidate precision, recall, F1, and IoU.
4. Layer D benchmark reports cross-modal association and geometry alignment, explicitly separated from vision model accuracy.
5. Browser benchmark harness (`browser_benchmark.html`) runs natively in Chromium and measures all 10 pipeline stages using `performance.now()`.
6. Latency statistics report Cold, Warm, Mean, Median (P50), P90, P95, Min, Max ($N=50$).
7. Memory reporting distinguishes measured V8 heap from calculated pixel buffer size ($1.172\text{ MiB}$).
8. CPU usage is explicitly labeled as `"Unavailable via Web APIs"` rather than fabricated.
9. PII detection and redaction precision/recall evaluated across positive and negative controls with $0.0\%$ leakage.
10. All 6 E2E scenarios pass verification without bypassing Privacy Gate or action safety rules.
11. Step 9J server hardening tests pass 14/14 with zero regressions.
12. Zero raw PII, passwords, or OCR text appear in benchmark JSON, markdown, or logs.
13. `manifest.json` version incremented to `0.9.11`.
14. `docs/ARCHITECTURE.md`, `docs/DECISIONS.md` (Decision 20), `docs/DEVELOPMENT_JOURNAL.md`, and `walkthrough.md` updated.
15. Node syntax (`node -c`) and Python syntax (`py_compile`) pass with 0 errors.
16. All existing system regression tests pass 100%.
