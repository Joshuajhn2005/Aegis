# AegisBot: Honest Technical Limitations & Security Scope

In adherence to our mandatory engineering principles, we believe in complete transparency regarding the boundaries and constraints of the current prototype. AegisBot v0.11.0 (*Maker Edition*) does not claim capabilities that are not genuinely implemented and verified.

---

## 1. Perception & Structural Limitations

| Limitation | Technical Reason | Current Behavior / Mitigation |
| :--- | :--- | :--- |
| **Complex Canvas / WebGL UI** | Canvas-rendered applications (e.g., Figma, WebGL games) do not expose semantic DOM trees. | AegisBot relies on DOM element tree inspection. For pure non-semantic Canvas elements without accessibility labels, coordinate-based clicks fall back to manual user guidance. |
| **Multi-Frame / Nested Cross-Origin iFrames** | Browser Same-Origin Policy (SOP) restricts content script access to cross-origin iFrames. | Elements inside third-party payment iFrames (e.g., Stripe, PayPal popups) are restricted by browser security policies from content-script DOM traversal. |
| **Dynamic SPA Obfuscation** | Dynamic Single Page Applications with heavily obfuscated or randomized class names. | AegisBot uses semantic ARIA roles, input types, and text labels rather than fragile CSS classes to locate interactive targets. |

---

## 2. Privacy & Redaction Limitations

| Limitation | Technical Reason | Current Behavior / Mitigation |
| :--- | :--- | :--- |
| **Heuristic & Regex PII Scoping** | Deterministic regex and Shannon-entropy filters detect known standard formats (credit cards, SSNs, phone numbers, API keys). | Non-standard unstructured personal secrets (e.g., a proprietary custom project code embedded inside normal prose) may not match standard regex patterns. |
| **Visual OCR on Complex Images** | Client-side visual perception in v0.11.0 is lightweight and optimized for speed and privacy. | Embedded raster images containing burned-in text (e.g., image-only memes or graphic flyers) are not OCR-extracted locally unless connected to a local multimodal VLM like Ollama Llava. |

---

## 3. Automation & Anti-Bot Limitations

| Limitation | Technical Reason | Current Behavior / Mitigation |
| :--- | :--- | :--- |
| **CAPTCHA & Anti-Bot Challenges** | Mandatory engineering principle and ethical agent design: Never solve, click through, or bypass human verification gates (Cloudflare Turnstile, reCAPTCHA, hCaptcha). | When a CAPTCHA or bot check is encountered, AegisBot pauses execution, alerts the user, and yields control so the human operator can complete the verification directly. |
| **Single Active Tab Focus** | Content script execution operates on the currently focused or active tab. | Background tabs that are discarded or frozen by Chrome memory saver may require reactivation before execution resumes. |

---

## 4. Desktop Companion Limitations

| Limitation | Technical Reason | Current Behavior / Mitigation |
| :--- | :--- | :--- |
| **Strict Application Allowlist** | By design, AegisBot prohibits arbitrary shell execution or spawning arbitrary binaries to prevent malware vector creation. | Only pre-approved utilities (`notepad.exe`, `calc.exe`) can be launched. Generic third-party software automation requires explicit user policy registration. |
| **OS Platform Specifics** | Primary companion automation and launcher scripts are targeted for Windows 10/11. | Companion features relying on Windows-specific binary paths (`notepad.exe`) require environment configuration when deployed on Linux or macOS. |

---

## 5. Summary
These limitations reflect deliberate, security-first engineering decisions rather than oversights. By enforcing strict boundaries, AegisBot ensures that automation remains controllable, predictable, and safe for everyday personal and enterprise use.
