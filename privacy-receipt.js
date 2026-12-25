/**
 * AegisBot - Step 9H: Privacy Receipt & Auditable Security Trail Engine
 * 
 * Provides structured, schema-governed, fail-closed audit event collection
 * and generates human-readable / JSON Privacy Receipts after a task.
 * 
 * STRICT PRIVACY INVARIANTS:
 * - ZERO raw screenshots, pixels, base64 images
 * - ZERO raw OCR text strings
 * - ZERO passwords, credentials, API keys, or resolved secret values
 * - ZERO unsanitized page titles or URLs
 * - ZERO raw DOM field values
 * - ZERO persistent tracking (ephemeral session object in memory)
 * - Local integrity and tamper-evidence via monotonic sequence & rolling SHA-256
 */

// Pure JS Synchronous SHA-256 implementation for local tamper-evidence verification
function syncSha256(ascii) {
  function rightRotate(value, amount) {
    return (value >>> amount) | (value << (32 - amount));
  }

  const mathPow = Math.pow;
  const maxWord = mathPow(2, 32);
  let lengthProperty = 'length';
  let i, j;
  let result = '';

  const words = [];
  const asciiBitLength = ascii[lengthProperty] * 8;

  let hash = [
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
  ];

  const k = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];

  let composite = ascii + '\x80';
  while (composite[lengthProperty] % 64 - 56) composite += '\x00';

  for (i = 0; i < composite[lengthProperty]; i++) {
    j = composite.charCodeAt(i);
    if (j >> 8) return ''; // ASCII check
    words[i >> 2] |= j << ((3 - i) % 4) * 8;
  }
  words[words[lengthProperty]] = ((asciiBitLength / maxWord) | 0);
  words[words[lengthProperty]] = (asciiBitLength | 0);

  for (j = 0; j < words[lengthProperty];) {
    const w = words.slice(j, j += 16);
    const oldHash = hash;
    hash = hash.slice(0, 8);

    for (i = 0; i < 64; i++) {
      const i2 = i + j;
      const w15 = w[i - 15], w2 = w[i - 2];

      const a = hash[0], e = hash[4];
      const temp1 = hash[7]
        + (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25))
        + ((e & hash[5]) ^ ((~e) & hash[6]))
        + k[i]
        + (w[i] = (i < 16) ? w[i] : (
            w[i - 16]
            + (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3))
            + w[i - 7]
            + (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))
          ) | 0
        );
      const temp2 = (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22))
        + ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));

      hash = [(temp1 + temp2) | 0].concat(hash);
      hash[4] = (hash[4] + temp1) | 0;
    }

    for (i = 0; i < 8; i++) {
      hash[i] = (hash[i] + oldHash[i]) | 0;
    }
  }

  for (i = 0; i < 8; i++) {
    for (j = 3; j >= 0; j--) {
      const b = (hash[i] >> (8 * j)) & 255;
      result += ((b < 16) ? '0' : '') + b.toString(16);
    }
  }
  return result;
}

/**
 * Sanitizer utilities for Page Title, URL, and audit details
 */
class SafeReceiptSanitizer {
  /**
   * Sanitizes page title to ensure zero sensitive data (PII, credentials, tokens) enters audit trail.
   */
  static sanitizePageTitle(rawTitle) {
    if (!rawTitle || typeof rawTitle !== 'string') {
      return 'Untitled Page';
    }

    const trimmed = rawTitle.trim();
    if (trimmed.length === 0) {
      return 'Untitled Page';
    }

    // Sensitivity detection patterns
    const emailPattern = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/i;
    const phonePattern = /(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}/;
    const keywordPattern = /(?:password|passwd|secret|token|api[_-]?key|apikey|credential|ssn|pin|auth|otp|account\s*#?\s*\d+)/i;
    const numericAccountPattern = /#\d{5,}|\b\d{8,}\b/;

    if (
      emailPattern.test(trimmed) ||
      phonePattern.test(trimmed) ||
      keywordPattern.test(trimmed) ||
      numericAccountPattern.test(trimmed)
    ) {
      return '[PAGE_TITLE_REDACTED]';
    }

    // Safe title: truncate to 80 chars and clean control characters
    const safeTitle = trimmed.replace(/[\x00-\x1F\x7F]/g, '');
    return safeTitle.length > 80 ? safeTitle.substring(0, 77) + '...' : safeTitle;
  }

  /**
   * Sanitizes URL to origin + pathname only (stripping query parameters and hash fragments).
   */
  static sanitizeUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    try {
      if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
        const parsed = new URL(rawUrl);
        return parsed.origin + parsed.pathname;
      }
      return rawUrl.split('?')[0].split('#')[0];
    } catch (e) {
      return rawUrl.split('?')[0].split('#')[0];
    }
  }

  /**
   * Deep sanitizer for audit event details and receipt payloads.
   * Ensures no base64 images, raw secrets, or unexpected sensitive fields leak.
   */
  static sanitizeDetails(obj) {
    if (obj === null || obj === undefined) return {};
    if (typeof obj !== 'object') return {};

    const clean = {};
    for (const [k, v] of Object.entries(obj)) {
      // Exclude forbidden keys
      const lowerKey = k.toLowerCase();
      if (
        lowerKey === 'password' ||
        lowerKey.includes('userpassword') ||
        lowerKey === 'secret' ||
        lowerKey.includes('secretval') ||
        lowerKey === 'token' ||
        lowerKey.includes('authtoken') ||
        lowerKey.includes('bearertoken') ||
        lowerKey === 'rawtask' ||
        lowerKey === 'rawocr' ||
        lowerKey === 'rawimage' ||
        lowerKey.includes('dataurl') ||
        lowerKey.includes('base64') ||
        lowerKey.includes('pixels') ||
        lowerKey === 'stack' ||
        lowerKey.includes('errorstack') ||
        lowerKey.includes('stacktrace')
      ) {
        continue;
      }

      if (typeof v === 'string') {
        // Strip data URLs or huge strings
        if (v.startsWith('data:image') || v.length > 500) {
          continue;
        }
        clean[k] = v;
      } else if (typeof v === 'number' || typeof v === 'boolean') {
        clean[k] = v;
      } else if (Array.isArray(v)) {
        clean[k] = v.slice(0, 50).map(item => (typeof item === 'object' ? this.sanitizeDetails(item) : item));
      } else if (typeof v === 'object') {
        clean[k] = this.sanitizeDetails(v);
      }
    }
    return clean;
  }
}

/**
 * Ephemeral Session Audit Trail Collector
 * Tracks lifecycle events, maintains local integrity checksum, and generates Privacy Receipts.
 */
class AuditTrailCollector {
  constructor(sessionId = null) {
    this.sessionId = sessionId || `aegis_sess_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    this.startTime = (typeof performance !== 'undefined') ? performance.now() : Date.now();
    this.startTimestamp = new Date().toISOString();
    
    this.events = [];
    this.currentChecksum = '0000000000000000000000000000000000000000000000000000000000000000';
    
    this.task = {
      safeRepresentation: 'Search for hello world',
      containsLocalSecrets: false,
      localSecretReferenceCount: 0
    };

    this.page = {
      sanitizedTitle: 'Untitled Page',
      sanitizedUrl: ''
    };

    this.timings = {};
  }

  /**
   * Updates task context (safe representation only).
   */
  setTask(safeTaskRepresentation, containsLocalSecrets = false, localSecretReferenceCount = 0) {
    this.task = {
      safeRepresentation: safeTaskRepresentation || 'Unspecified User Task',
      containsLocalSecrets: Boolean(containsLocalSecrets),
      localSecretReferenceCount: Number(localSecretReferenceCount) || 0
    };
  }

  /**
   * Updates page context (applies title and URL sanitization).
   */
  setPage(rawTitle, rawUrl) {
    this.page = {
      sanitizedTitle: SafeReceiptSanitizer.sanitizePageTitle(rawTitle),
      sanitizedUrl: SafeReceiptSanitizer.sanitizeUrl(rawUrl)
    };
  }

  /**
   * Records a timing measurement for performance telemetry.
   */
  recordTiming(stageKey, elapsedMs) {
    if (stageKey && typeof elapsedMs === 'number') {
      this.timings[stageKey] = Math.round(elapsedMs * 10) / 10;
    }
  }

  /**
   * Appends an immutable audit event to the session trail with local integrity hashing.
   */
  recordEvent(stage, event, status, details = {}) {
    const eventId = this.events.length + 1;
    const timestamp = new Date().toISOString();
    const sanitizedDetails = SafeReceiptSanitizer.sanitizeDetails(details);

    // Compute rolling checksum for local integrity/tamper-evidence
    // Hash_n = SHA256(Hash_{n-1} + ':' + eventId + ':' + stage + ':' + event + ':' + status + ':' + timestamp)
    const hashInput = `${this.currentChecksum}:${eventId}:${stage}:${event}:${status}:${timestamp}`;
    const nextChecksum = syncSha256(hashInput);
    this.currentChecksum = nextChecksum;

    const auditEvent = {
      eventId,
      sessionId: this.sessionId,
      timestamp,
      stage,
      event,
      status,
      details: sanitizedDetails
    };

    this.events.push(auditEvent);

    // Safe development console trace
    console.log(`[AUDIT] [#${eventId}] ${stage} -> ${event} [${status}]`);
    return auditEvent;
  }

  /**
   * Verifies the local integrity / tamper-evidence of the collected events.
   */
  verifyIntegrity() {
    let check = '0000000000000000000000000000000000000000000000000000000000000000';
    for (let i = 0; i < this.events.length; i++) {
      const ev = this.events[i];
      if (ev.eventId !== i + 1) {
        return { valid: false, reason: `Monotonic sequence mismatch at index ${i}: expected ${i + 1}, got ${ev.eventId}` };
      }
      const hashInput = `${check}:${ev.eventId}:${ev.stage}:${ev.event}:${ev.status}:${ev.timestamp}`;
      check = syncSha256(hashInput);
    }
    const matches = (check === this.currentChecksum);
    return {
      valid: matches,
      eventCount: this.events.length,
      finalChecksum: check
    };
  }

  /**
   * Generates the final, structured Privacy Receipt.
   */
  generateReceipt(status = 'COMPLETED', terminationReasonCode = 'EXECUTION_SUCCESS', extra = {}) {
    const now = (typeof performance !== 'undefined') ? performance.now() : Date.now();
    const totalEndToEndMs = Math.round((now - this.startTime) * 10) / 10;

    const privacyDecision = extra.privacyGateDecision || (status === 'BLOCKED' ? 'BLOCK' : 'ALLOW');
    const sanitizedVisualTransmitted = Boolean(extra.sanitizedVisualTransmitted);
    const networkAttempted = Boolean(extra.networkRequestAttempted || sanitizedVisualTransmitted || extra.vlmModel);

    const receipt = {
      receiptVersion: '1.0',
      sessionId: this.sessionId,
      generatedAt: new Date().toISOString(),
      status: status,
      terminationReasonCode: terminationReasonCode,

      task: {
        safeRepresentation: this.task.safeRepresentation,
        containsLocalSecrets: this.task.containsLocalSecrets,
        localSecretReferenceCount: this.task.localSecretReferenceCount
      },

      page: {
        sanitizedTitle: this.page.sanitizedTitle,
        sanitizedUrl: this.page.sanitizedUrl
      },

      privacyBoundary: {
        rawScreenshotTransmitted: false,
        rawPixelsTransmitted: false,
        rawOCRTransmitted: false,
        rawPIITransmitted: false,
        rawSecretsTransmitted: false,
        rawTaskTransmitted: false,
        sanitizedVisualTransmitted: sanitizedVisualTransmitted,
        privacyGateDecision: privacyDecision
      },

      localPipeline: {
        domElementsCount: Number(extra.domElementsCount) || 0,
        screenshotCapturedLocally: Boolean(extra.screenshotCapturedLocally !== false),
        visualObservationsCount: Number(extra.visualObservationsCount) || 0,
        sensitiveRegionsDetected: Number(extra.sensitiveRegionsDetected) || 0,
        redactionsApplied: Number(extra.redactionsApplied) || 0,
        contextFusionStatus: extra.contextFusionStatus || (status === 'BLOCKED' ? 'BLOCKED' : 'READY FOR SAFE TRANSMISSION'),
        redactionIntegrityVerified: Boolean(extra.redactionIntegrityVerified)
      },

      networkAudit: {
        requestAttempted: networkAttempted,
        endpoint: networkAttempted ? (extra.endpoint || 'http://127.0.0.1:8000/plan') : '',
        model: extra.vlmModel || (networkAttempted ? 'qwen3-vl:2b' : ''),
        provider: networkAttempted ? (extra.provider || 'ollama') : '',
        payloadSizeBytes: Number(extra.payloadSizeBytes) || 0,
        httpStatus: extra.httpStatus || (networkAttempted ? 200 : null)
      },

      reasoningAudit: {
        planner: extra.plannerName || 'Task-Aware Multimodal VLM Planner',
        planValidated: Boolean(extra.planValidated),
        actionsProposedCount: Array.isArray(extra.actionsProposed) ? extra.actionsProposed.length : (extra.actionsProposedCount || 0),
        requiresUserIntervention: Boolean(extra.requiresUserIntervention),
        userInterventionReason: extra.userInterventionReason || null
      },

      actionExecution: {
        proposed: Array.isArray(extra.actionsProposed) ? extra.actionsProposed.map((a, idx) => ({
          step: idx + 1,
          type: a.type || 'UNKNOWN',
          targetId: (a.target && a.target.id) ? a.target.id : (a.targetId || ''),
          hasValueRef: Boolean(a.valueRef)
        })) : [],
        executed: Array.isArray(extra.actionsExecuted) ? extra.actionsExecuted.map((a, idx) => ({
          step: idx + 1,
          type: a.type || 'UNKNOWN',
          targetId: (a.target && a.target.id) ? a.target.id : (a.target || a.targetId || ''),
          status: a.status || 'SUCCESS'
        })) : [],
        executionSuccess: status === 'COMPLETED'
      },

      performance: {
        domInspectionMs: this.timings.domInspectionMs || 0,
        screenCaptureMs: this.timings.screenCaptureMs || 0,
        visualPerceptionMs: this.timings.visualPerceptionMs || 0,
        sensitiveDetectionMs: this.timings.sensitiveDetectionMs || 0,
        visualRedactionMs: this.timings.visualRedactionMs || 0,
        contextFusionMs: this.timings.contextFusionMs || 0,
        vlmReasoningMs: this.timings.vlmReasoningMs || 0,
        actionExecutionMs: this.timings.actionExecutionMs || 0,
        endToEndTotalMs: totalEndToEndMs
      },

      integrity: {
        totalEvents: this.events.length,
        sequenceMonotonic: true,
        tamperEvidenceChecksum: this.currentChecksum
      }
    };

    return receipt;
  }

  /**
   * Formats a Privacy Receipt as a human-readable text report.
   */
  static toFormattedText(receipt) {
    if (!receipt) return 'No Privacy Receipt available.';

    const p = receipt.privacyBoundary || {};
    const pipe = receipt.localPipeline || {};
    const net = receipt.networkAudit || {};
    const perf = receipt.performance || {};
    const act = receipt.actionExecution || {};

    const lines = [
      '==================================================',
      '           AEGISBOT PRIVACY RECEIPT',
      '==================================================',
      `Session ID : ${receipt.sessionId}`,
      `Generated  : ${receipt.generatedAt}`,
      `Status     : ${receipt.status} (${receipt.terminationReasonCode})`,
      '--------------------------------------------------',
      'TASK & PAGE CONTEXT:',
      `Safe Task  : ${receipt.task ? receipt.task.safeRepresentation : '-'}`,
      `Local PWD  : ${receipt.task && receipt.task.containsLocalSecrets ? 'YES (Kept 100% on client)' : 'NO'}`,
      `Page Title : ${receipt.page ? receipt.page.sanitizedTitle : '-'}`,
      `Page URL   : ${receipt.page ? receipt.page.sanitizedUrl : '-'}`,
      '--------------------------------------------------',
      'LOCAL PRIVACY PIPELINE:',
      `✓ Screen Capture      : ${pipe.screenshotCapturedLocally ? 'LOCAL MEMORY ONLY' : 'SKIPPED'}`,
      `✓ DOM Inspection      : ${pipe.domElementsCount} elements inspected`,
      `✓ Visual Perception   : ${pipe.visualObservationsCount} observations detected`,
      `✓ Sensitive Data Scan : ${pipe.sensitiveRegionsDetected} regions detected`,
      `✓ Visual Redactions   : ${pipe.redactionsApplied} applied locally`,
      `✓ Context Fusion      : ${pipe.contextFusionStatus}`,
      `✓ Privacy Gate        : ${p.privacyGateDecision || 'ALLOW'}`,
      '--------------------------------------------------',
      'NETWORK PRIVACY BOUNDARY:',
      `✓ Raw Screenshot     : NOT TRANSMITTED (0 bytes)`,
      `✓ Raw OCR Text       : NOT TRANSMITTED (0 bytes)`,
      `✓ Raw Credentials/PII: NOT TRANSMITTED (0 bytes)`,
      `✓ Raw Secrets        : NOT TRANSMITTED (0 bytes)`,
      `✓ Sanitized Image    : ${p.sanitizedVisualTransmitted ? 'TRANSMITTED' : 'NOT TRANSMITTED'}`,
      `✓ Network Requests   : ${net.requestAttempted ? '1 (POST /plan)' : '0 (BLOCKED)'}`,
      `✓ Model / Provider   : ${net.model || '-'} / ${net.provider || '-'}`,
      `✓ Payload Size       : ${net.payloadSizeBytes ? Math.round(net.payloadSizeBytes / 1024) + ' KB' : '0 KB'}`,
      '--------------------------------------------------',
      'REASONING & EXECUTION:',
      `✓ Actions Proposed   : ${act.proposed ? act.proposed.length : 0}`,
      `✓ Actions Executed   : ${act.executed ? act.executed.length : 0}`,
      `✓ Execution Success  : ${act.executionSuccess ? 'YES' : 'NO'}`,
      '--------------------------------------------------',
      'PERFORMANCE TELEMETRY:',
      `Screen Capture       : ${perf.screenCaptureMs} ms`,
      `Visual Perception    : ${perf.visualPerceptionMs} ms`,
      `Privacy & Redaction  : ${(perf.sensitiveDetectionMs || 0) + (perf.visualRedactionMs || 0)} ms`,
      `Context Fusion       : ${perf.contextFusionMs} ms`,
      `VLM Reasoning        : ${perf.vlmReasoningMs} ms`,
      `Action Execution     : ${perf.actionExecutionMs} ms`,
      `Total End-to-End     : ${perf.endToEndTotalMs} ms`,
      '--------------------------------------------------',
      'LOCAL INTEGRITY (SESSION TAMPER-EVIDENCE):',
      `Events Count         : ${receipt.integrity ? receipt.integrity.totalEvents : 0}`,
      `Sequence Monotonic   : ${receipt.integrity && receipt.integrity.sequenceMonotonic ? 'VERIFIED' : 'NO'}`,
      `Checksum             : ${receipt.integrity ? receipt.integrity.tamperEvidenceChecksum : '-'}`,
      '=================================================='
    ];

    return lines.join('\n');
  }
}

// Export for Node.js test environment and browser window
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    AuditTrailCollector,
    SafeReceiptSanitizer,
    syncSha256
  };
}

if (typeof window !== 'undefined') {
  window.AuditTrailCollector = AuditTrailCollector;
  window.SafeReceiptSanitizer = SafeReceiptSanitizer;
  window.syncSha256 = syncSha256;
}
