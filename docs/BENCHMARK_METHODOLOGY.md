# AegisBot Benchmark Methodology & Evidence Strategy

**Document Version:** 1.0.0  
**Target Release:** 0.10.0 (Industrial Prototype Hardened)  
**Standard Alignment:** SIH Benchmark Problem Dimensions, NIST AI RMF 1.0 (Measure Function)  

---

## 1. Benchmark Philosophy & Scientific Integrity

To prevent misleading claims and circular benchmarks, AegisBot strictly enforces separation across perception layers, measurement environments, and synthetic ground truth datasets.

### Methodological Principles
1. **Layer Separation**: Layer B (pure image-only canvas heuristics) is never conflated with Layer D (hybrid DOM + visual fusion). Layer D metrics must never be reported as "visual-only model accuracy".
2. **Environment Separation**: Headless Node.js mock runs (fast-path CI checks) are explicitly distinguished from real Chromium browser runs (`performance.now()` canvas perception).
3. **Non-Circular Ground Truth**: Evaluator scripts may access ground-truth bounding boxes, but detector algorithms must never receive ground-truth coordinates, runtime fixture IDs, or semantic labels.
4. **Denominator Preservation**: All aborted runs, timeouts, retries, and errors remain in the metric denominator—never silently pruned to inflate success rates.
5. **No Claims of Universal 100%**: Metrics are reported as outcomes on named, versioned benchmark datasets (e.g., `Dataset-Step9K-v1`), not as universal guarantees across the open web.

---

## 2. Perception Layer Breakdown

```
[ Raw Screenshot Pixels ]
        │
        ├──► [ Layer A: Object Detection Model (YOLOS-Tiny / ONNX) ]
        │         Outputs: Candidate bounding boxes + model confidence
        │
        ├──► [ Layer B: Image-Only Canvas Segmenter ]
        │         Inputs: Pixels only (No DOM, no ARIA)
        │         Outputs: Visual layout candidates at IoU 0.3, 0.5, 0.7
        │
[ DOM Tree & ARIA ]
        │
        ├──► [ Layer C: DOM-Only Baseline Extractor ]
        │         Inputs: document.querySelectorAll + getBoundingClientRect
        │         Outputs: Semantic accessible roles + layout coordinates
        │
        ▼
[ Layer D: Hybrid Cross-Modal Association ]
        Inputs: Layer B/A Visual Candidates + Layer C DOM Elements
        Outputs: Matched pairs, IoU alignment, sensitivity precedence rules
```

---

## 3. Evaluation Metrics & Mathematical Formulations

### 3.1 Bounding Box IoU (Intersection over Union)
For a predicted candidate box $B_{pred} = (x_1, y_1, w_1, h_1)$ and ground truth box $B_{gt} = (x_2, y_2, w_2, h_2)$:

$$\text{IoU}(B_{pred}, B_{gt}) = \frac{\text{Area}(B_{pred} \cap B_{gt})}{\text{Area}(B_{pred} \cup B_{gt})}$$

- **Matched Candidate**: A predicted box is considered a true positive if $\text{IoU}(B_{pred}, B_{gt}) \ge \tau$, where threshold $\tau \in \{0.30, 0.50, 0.70\}$.
- **Continuous Matched IoU**: The average IoU across all matched true positive pairs.

### 3.2 Precision, Recall, and F1 Score
For detection layers (Controls, PII categories):

$$\text{Precision} = \frac{TP}{TP + FP}, \quad \text{Recall} = \frac{TP}{TP + FN}, \quad F_1 = 2 \cdot \frac{\text{Precision} \cdot \text{Recall}}{\text{Precision} + \text{Recall}}$$

### 3.3 Redaction Integrity & Sensitive Pixel Coverage
For ground-truth sensitive region $R_{sens}$ and redacted mask surface $M_{redact}$:

$$\text{Coverage}(R_{sens}) = \frac{\text{Area}(R_{sens} \cap M_{redact})}{\text{Area}(R_{sens})}$$

- A redaction passes only if $\text{Coverage} \ge 1.0$ (100% sensitive pixel occlusion) and mask safety margin $\ge 4\text{px}$.

---

## 4. Latency & Resource Measurement Methodology

### 4.1 Stage-by-Stage Latency Breakdown
All browser-side measurements use high-resolution timestamps (`performance.now()`), partitioned into distinct stages:
1. `t_capture`: Tab screenshot capture API (`chrome.tabs.captureVisibleTab`).
2. `t_canvas`: Offscreen HTML5 Canvas context setup and image buffer decode.
3. `t_perception_layer_b`: Pure pixel layout candidate extraction.
4. `t_dom_extraction`: Scoped accessible tree extraction.
5. `t_fusion`: IoU cross-modal association and label sanitization.
6. `t_pii_detection`: Regex and visual sensitive-region identification.
7. `t_redaction`: Solid pixel overwrite and output PNG compression.
8. `t_egress_guard`: Schema validation, canary scanning (`prepareSafeRequest`).
9. `t_vlm_planning`: Loopback HTTP IPC and local Qwen/Ollama inference.
10. `t_execution`: Live DOM revalidation and action event dispatch.

### 4.2 Statistical Distributions & Confidence Intervals
Because latency distributions in browser automation are inherently right-skewed, AegisBot reports:
- **Central Tendency**: Median (P50) and Arithmetic Mean ($\mu$).
- **Tail Latency**: P90, P95, and Maximum.
- **Dispersion**: Standard Deviation ($\sigma$) and Interquartile Range (IQR).
- **95% Confidence Interval for the Mean**:

$$\text{CI}_{95\%} = \bar{x} \pm 1.96 \cdot \frac{s}{\sqrt{n}}$$

### 4.3 Memory & Heap Measurement
- **JS Heap Delta**: Measured via `performance.memory.usedJSHeapSize` before and after task execution.
- **Pixel Buffer Footprint**: Calculated analytically:

$$\text{Buffer Bytes} = \text{Width} \times \text{Height} \times 4 \text{ bytes/pixel (RGBA)}$$

---

## 5. Benchmark Suites & Datasets

| Dataset ID | Description | Sample Count | Evaluated Components |
|---|---|---|---|
| `Dataset-Step9K-v1` | Synthetic UI pages (buttons, inputs, headings, cards) | 5 benchmark suites | Layer B vs Layer D, multi-threshold IoU (0.3, 0.5, 0.7) |
| `Dataset-Adversarial-v1` | Hidden overlay buttons, prompt injection labels, zero-size DOM | 11 adversarial cases | Prompt quarantine, live DOM revalidation, clickjacking defense |
| `Dataset-PII-Canary-v1` | Mixed forms containing email, phone, API key, password canaries | 20 test fixtures | Pre-egress PII detection, redaction coverage, receipt scrub |
| `Dataset-CAPTCHA-v1` | reCAPTCHA, Cloudflare Turnstile, and 2FA mock challenge screens | 5 challenge pages | Hard stop trigger, action: NONE, zero auto-actions |
