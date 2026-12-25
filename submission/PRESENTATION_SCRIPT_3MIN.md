# AegisBot: 3-Minute Competition Presentation Script

- **Format:** In-person / Virtual Jury Presentation
- **Duration:** Exactly 3 Minutes (approx. 400 words)
- **Target Audience:** Technical Judges, Venture Evaluators, Competition Jury Panel

---

### Minute 1: The Core Problem & Architectural Breakthrough (0:00 - 1:00)

**Speaker:**
"Distinguished judges, autonomous web agents are one of the most promising frontiers of AI. Yet in their current form, they represent an unacceptable privacy and security liability.

Standard commercial agents take full desktop screenshots and serialize unredacted DOM trees to remote cloud LLMs. This means that if you ask an agent to navigate to your banking portal, your account balances, login tokens, and payment credentials are sent directly to external inference endpoints.

For Smart India Hackathon problem statement **SIH26171 — On-device Visual Perception for Light-weight Browser Agents**, we designed **AegisBot**.

AegisBot reverses this architecture. Our core premise is deterministic: **The device perceives first. A deterministic privacy layer decides what may leave. The AI proposes a plan. A separate policy boundary validates the plan. And the human operator retains final approval.**"

---

### Minute 2: Technical Highlights & Defense-in-Depth (1:00 - 2:00)

**Speaker:**
"How does AegisBot achieve this?

First, **On-Device Perception & Fusion:** We extract lightweight DOM bounding boxes and correlate them with rendered visual elements using an Intersection-over-Union spatial heuristic. This gives us sub-pixel precision for clicking and typing without needing heavy on-device neural models.

Second, **Deterministic Privacy Filtering:** Before any perceptual data is dispatched to an AI model, our client-side privacy gate scans for passwords, credit cards, and sensitive identifiers using deterministic regexes and Shannon-entropy heuristics. High-entropy API tokens and credit card numbers are masked into synthetic placeholders right in browser memory. Raw secrets never cross the network boundary.

Third, **Untrusted Content Quarantine:** Webpage instructions are strictly segregated from user intent. If an adversarial webpage attempts an indirect prompt injection—such as ordering the agent to exfiltrate session cookies—our Policy Engine detects the unauthorized domain violation and halts execution.

Fourth, **Hybrid AI & Offline Reliability:** AegisBot supports Cloud LLMs, local Ollama models, and an offline deterministic natural-language planner that requires zero external API keys and functions 100% offline."

---

### Minute 3: Results, Verification & Live Prototype (2:00 - 3:00)

**Speaker:**
"We built AegisBot not as a concept, but as a fully verified, working prototype.

- Our Manifest V3 Chrome Extension is live and paired securely with our desktop companion via authenticated loopback tokens and anti-DNS rebinding defenses.
- Our Desktop Companion restricts OS interactions strictly to a safe allowlist—such as Notepad and Calculator—with zero arbitrary shell execution and an instant Emergency Stop.
- We have executed **102 out of 102 automated tests across all security and functional suites with a 100% pass rate**.
- For this competition, we have deployed a complete public showcase and a self-contained interactive sandbox that allows anyone to test AegisBot's perception, privacy redaction, and prompt injection defenses directly in their browser without installing any software.

AegisBot proves that intelligent automation and uncompromising privacy can coexist.

**AegisBot: Your AI. Your Device. Your Privacy.** Thank you, and I welcome your questions."
