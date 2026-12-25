# AegisBot: Security and Privacy White Paper

## Abstract
Autonomous browser and desktop agents possess unprecedented access to human digital environments. When configured naively, these agents present severe systemic risks: data leakage through cloud LLM context channels, cross-site request forgery, DNS rebinding, and prompt injection attacks. 

AegisBot establishes a rigorous defense-in-depth model where untrusted data is quarantined, private information is deterministically neutralized prior to model inference, local communication is cryptographically authenticated, and all state mutations are bounded by deterministic policy validation.

---

## 1. Threat Model & Adversarial Assumptions

AegisBot operates under the assumption that multiple components of the operating environment are actively hostile or untrusted:

| Asset / Boundary | Threat Actor / Vector | Impact | AegisBot Countermeasure |
| :--- | :--- | :--- | :--- |
| **Webpage Content** | Adversarial webpage owner; Indirect Prompt Injection | Agent hijacked into performing malicious actions (e.g., exfiltrating cookies) | Data/Instruction segregation: webpage content is quarantined as data; policy engine rejects unapproved intents |
| **Input Fields / Form Data** | Inadvertent user entry or sensitive page scraping | Passwords, credit cards, SSNs leaked to remote AI provider | Client-side deterministic redaction & field-level structural pruning |
| **Local Bridge Port (8000)** | Malicious third-party website running in browser | DNS rebinding / Cross-Site WebSocket hijacking to execute local code | Loopback binding (`127.0.0.1`), Host header enforcement, 256-bit bearer token auth |
| **Desktop Automation** | Rogue agent command or hallucinated tool call | Arbitrary code execution or system file destruction | Strict binary allowlist (`notepad.exe`, `calc.exe`); zero shell access |
| **AI Planning Service** | Compromised or hallucinating LLM | Unauthorized navigation, data deletion, financial transactions | Deterministic policy validation layer; mandatory human-in-the-loop approval |

---

## 2. In-Depth Security Implementations

### 2.1 The Deterministic Privacy Layer
Unlike heuristic or probabilistic filtering models that run inside the cloud, AegisBot's privacy layer executes **strictly inside the local browser sandbox before network packet generation**.

#### 2.1.1 Structural Field Pruning
During DOM tree scanning, elements matching any of the following criteria are immediately stripped of value attributes:
- `input[type="password"]`
- `input[autocomplete*="cc-"]`
- `input[autocomplete*="password"]`
- `input[name*="cvv" i]`, `input[name*="ssn" i]`
- Fields tagged with `aria-hidden="true"` containing sensitive text

#### 2.1.2 Deterministic Regex Scrubbing
Text nodes and readable attributes are filtered across standard regulatory and compliance patterns:
- **Payment Card Numbers:** Evaluated against major IIN prefixes (Visa, Mastercard, Amex) and verified via the Luhn checksum algorithm.
- **Email Addresses & Phone Numbers:** Neutralized using standard RFC-compliant patterns.
- **National Identifiers:** SSN, Aadhaar, and national ID formats are stripped and mapped to ephemeral masked identifiers.

#### 2.1.3 Shannon Entropy Analysis
High-entropy strings are strong indicators of cryptographic secrets, session cookies, and API tokens. The entropy $H(S)$ of a string $S$ over alphabet $\Sigma$ is computed as:
$$H(S) = -\sum_{i=1}^{|\Sigma|} p(c_i) \log_2 p(c_i)$$
Where $p(c_i)$ is the empirical probability of character $c_i$ in string $S$.
Any continuous alphanumeric token exceeding length 16 with $H(S) \ge 3.85$ is classified as a secret credential and redacted to `<REDACTED_SECRET_TOKEN>`.

---

### 2.2 Host Security & Anti-DNS Rebinding
Local companion servers are frequent targets for DNS rebinding attacks, where an attacker maps a public domain to `127.0.0.1` to bypass the Same-Origin Policy (SOP).

AegisBot neutralizes this attack vector via three synchronized controls:
1. **Loopback Adapter Binding:** The server explicitly binds to `127.0.0.1`. It never listens on `0.0.0.0` or external network adapters.
2. **Host Header Validation:** Using FastAPI's `TrustedHostMiddleware`, incoming requests must strictly possess a `Host` header matching:
   - `127.0.0.1:8000`
   - `localhost:8000`
   Any request with a spoofed or rebinding domain header is rejected with `400 Bad Request` prior to routing.
3. **High-Entropy Capability Bearer Tokens:** Endpoints require an `Authorization: Bearer <TOKEN>` header. The token is generated via `secrets.token_hex(32)` on companion startup and securely transferred to the browser extension via an explicit, authenticated local pairing ceremony.

---

### 2.3 Prompt Injection Defense & Data/Instruction Boundary
Indirect prompt injection is the primary vulnerability affecting web agents. When an agent reads an article or reviews an email, hidden instructions can masquerade as system prompts.

AegisBot prevents injection-based exploitation through structural partitioning:
1. **Quarantined Data Payloads:** Scraped text and DOM labels are passed to the AI provider enclosed strictly within an untrusted context container.
2. **Independent Intent Anchoring:** The user's original natural-language command is preserved in an immutable root-level property (`user_intent`).
3. **Deterministic Policy Boundary:** Before any action from the planner is executed, the Policy Engine compares the proposed action's domain and target against the anchored `user_intent`.
   - *Example:* If user command is *"Summarize the current news article"* and the planner attempts to dispatch `NAVIGATE: https://malicious-site.com/steal`, the policy engine flags an unauthorized domain departure and halts execution immediately.

---

### 2.4 Human-in-the-Loop Policy Gate
AegisBot categorizes all actions into three safety classes:

```
[ ACTION PROPOSAL ]
         │
         ├── Safe / Read-Only (SCROLL, READ, GOOGLE_SEARCH) ──► AUTO_EXECUTE
         │
         ├── Moderate Mutation (CLICK navigation, TAB_SWITCH) ──► AUTO_EXECUTE (Origin-bounded)
         │
         └── Critical / Irreversible (DESKTOP_APP, FORM_SUBMIT, NOTEPAD_DRAFT) ──► USER_APPROVAL_REQUIRED
```

For Critical actions, the execution engine enters a suspended state. The user is presented with a clear visual card detailing:
- The exact target application or URL
- The complete text or payload being submitted
- The security risk profile
Execution resumes if and only if the user provides explicit, active consent.

---

### 2.5 Cryptographic Verification & Auditability
For post-execution verification, every completed task writes an entry to a local append-only ledger. Each entry is hashed with SHA-256 over canonical JSON fields:
$$\text{Hash} = \text{SHA256}(\text{Index} \parallel \text{Timestamp} \parallel \text{Origin} \parallel \text{Action} \parallel \text{PayloadHash})$$

This ledger allows users and system administrators to prove whether an action originated from human interaction or the automated agent, providing total accountability for autonomous tasks.
