/**
 * AegisBot - Popup Script (Step 8B: Task-Aware LLM Planning)
 * Controls user task capture, Privacy Gate validation, context transmission,
 * task-aware LLM plan requesting, and step-by-step browser action execution.
 * 
 * STRICT PRIVACY GUARANTEE:
 * - NO field values or credentials are read, saved, displayed, or transmitted.
 * - Raw field values transmitted is STRICTLY ALWAYS 0.
 * - Actions are validated locally before execution.
 */

/**
 * P0 Centralized Final Egress Guard (prepareSafeRequest)
 * Enforces strict pre-transmission policy boundary at the single point of network egress.
 *
 * Guarantees:
 * 1. Privacy Gate Decision: Fails closed if gate is BLOCKED or not explicitly ALLOW.
 * 2. Schema Allowlisting: Permitted top-level keys only.
 * 3. Raw Data Exclusion: Prohibits rawScreenshot, originalScreenshot, rawOcr, cookies, credentials, secretMap.
 * 4. Image Provenance & Redaction: Ensures sanitizedImage has valid dimensions and format.
 * 5. Recursive Sensitive Pattern & Canary Scan: Scans entire serialized payload for raw emails,
 *    phone numbers, API keys, and ephemeral secrets.
 * 6. Size Bounding: Caps serialized payload at 10MB.
 */
function prepareSafeRequest(payload, gateDecision, secretMap = null) {
  // 1. Gate Decision Enforcement
  if (gateDecision !== 'ALLOW') {
    return {
      safe: false,
      reasonCode: 'GATE_BLOCKED',
      error: 'Transmission blocked: Privacy Gate decision is BLOCK.'
    };
  }

  // 2. Schema Allowlisting: Permitted top-level keys only
  const ALLOWED_TOP_LEVEL_KEYS = new Set([
    'task', 'page', 'domElements', 'visualContext', 'crossModalRelations',
    'sanitizedImage', 'fusionSummary', 'clientSessionId', 'timestamp'
  ]);

  if (!payload || typeof payload !== 'object') {
    return {
      safe: false,
      reasonCode: 'INVALID_PAYLOAD',
      error: 'Transmission blocked: Payload must be a non-null object.'
    };
  }

  for (const key of Object.keys(payload)) {
    if (!ALLOWED_TOP_LEVEL_KEYS.has(key)) {
      return {
        safe: false,
        reasonCode: 'FORBIDDEN_FIELD_PRESENT',
        error: `Transmission blocked: Disallowed top-level payload field detected: '${key}'.`
      };
    }
  }

  // Prohibit raw/original screenshot, raw OCR, cookies, or secret store explicitly
  if (payload.rawScreenshot || payload.originalScreenshot || payload.rawOcr || payload.cookies || payload.secretMap) {
    return {
      safe: false,
      reasonCode: 'RAW_DATA_ATTACHED',
      error: 'Transmission blocked: Unsanitized raw screenshot or session state detected in payload.'
    };
  }

  // 3. Sanitized Image Provenance Check
  if (payload.sanitizedImage) {
    const img = payload.sanitizedImage;
    if (typeof img !== 'object' || !img.base64 || typeof img.base64 !== 'string') {
      return {
        safe: false,
        reasonCode: 'INVALID_IMAGE_ARTIFACT',
        error: 'Transmission blocked: Malformed sanitized image object.'
      };
    }
    const fmt = String(img.format || 'png').toLowerCase();
    if (!['png', 'jpeg', 'jpg', 'webp'].includes(fmt)) {
      return {
        safe: false,
        reasonCode: 'UNSUPPORTED_IMAGE_FORMAT',
        error: `Transmission blocked: Unsupported image format '${fmt}'.`
      };
    }
    if (typeof img.width === 'number' && typeof img.height === 'number') {
      if (img.width <= 0 || img.height <= 0 || img.width > 3840 || img.height > 2160) {
        return {
          safe: false,
          reasonCode: 'IMAGE_DIMENSIONS_OUT_OF_BOUNDS',
          error: `Transmission blocked: Sanitized image dimensions (${img.width}x${img.height}) exceed limits.`
        };
      }
    }
  }

  // 4. Serialization & Size Bounding
  let serialized;
  try {
    serialized = JSON.stringify(payload);
  } catch (err) {
    return {
      safe: false,
      reasonCode: 'SERIALIZATION_ERROR',
      error: 'Transmission blocked: Payload failed JSON serialization.'
    };
  }

  const MAX_BYTES = 10 * 1024 * 1024; // 10MB
  if (serialized.length > MAX_BYTES) {
    return {
      safe: false,
      reasonCode: 'PAYLOAD_OVERFLOW',
      error: `Transmission blocked: Serialized payload (${serialized.length} bytes) exceeds 10MB limit.`
    };
  }

  // 5. Recursive Sensitive Pattern & Canary Scan
  // Scan for unmasked raw emails
  const rawEmailMatch = serialized.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/);
  if (rawEmailMatch) {
    return {
      safe: false,
      reasonCode: 'RAW_EMAIL_LEAK',
      error: 'Transmission blocked: Raw email pattern detected in payload.'
    };
  }

  // Scan for credentials / API keys
  const apiKeyMatch = serialized.match(/(?:sk_live_|sk_test_|ghp_|AKIA[0-9A-Z]{16})/);
  if (apiKeyMatch) {
    return {
      safe: false,
      reasonCode: 'RAW_API_KEY_LEAK',
      error: 'Transmission blocked: Raw API key credential pattern detected in payload.'
    };
  }

  // Scan for unmasked raw phone numbers (with word boundary)
  const rawPhoneMatch = serialized.match(/(?<![a-zA-Z0-9_])(?:\+\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/);
  if (rawPhoneMatch) {
    return {
      safe: false,
      reasonCode: 'RAW_PHONE_LEAK',
      error: 'Transmission blocked: Raw phone number pattern detected in payload.'
    };
  }

  // Scan for ephemeral secret canaries
  if (secretMap && typeof secretMap.forEach === 'function') {
    let leakedSecretFound = false;
    secretMap.forEach((secretVal, refKey) => {
      if (secretVal && secretVal.length >= 3 && serialized.includes(secretVal)) {
        leakedSecretFound = true;
      }
    });
    if (leakedSecretFound) {
      return {
        safe: false,
        reasonCode: 'CANARY_SECRET_LEAK',
        error: 'Transmission blocked: Ephemeral secret canary detected in outgoing payload.'
      };
    }
  }

  return {
    safe: true,
    sanitizedPayload: payload,
    payloadSizeBytes: serialized.length
  };
}

if (typeof document !== 'undefined') {
document.addEventListener('DOMContentLoaded', () => {
  const taskInput = document.getElementById('taskInput');
  const planTaskDisplay = document.getElementById('planTaskDisplay');

  const runTaskBtn = document.getElementById('runTaskBtn');
  const inspectBtn = document.getElementById('inspectBtn');

  const taskStatus = document.getElementById('taskStatus');
  const desktopBridgeBtn = document.getElementById('desktopBridgeBtn');
  const desktopBridgeStatus = document.getElementById('desktopBridgeStatus');
  const desktopDemoUrl = 'http://127.0.0.1:8000/demo/agent-test.html';
  const approvalBox = document.getElementById('approvalBox');
  const approvalPrompt = document.getElementById('approvalPrompt');
  const approveBtn = document.getElementById('approveBtn');
  const cancelBtn = document.getElementById('cancelBtn');
  const captureBtn = document.getElementById('captureBtn');
  const visionStatusText = document.getElementById('visionStatusText');
  const visionPreview = document.getElementById('visionPreview');
  const visionPreviewBox = document.getElementById('visionPreviewBox');
  const statusActRecv = document.getElementById('statusActRecv');
  const statusActExec = document.getElementById('statusActExec');
  const statusActRej = document.getElementById('statusActRej');
  const evNetMade = document.getElementById('evNetMade');
  const evRawValues = document.getElementById('evRawValues');
  const evSanitizedCount = document.getElementById('evSanitizedCount');

  let currentAnalysisData = null;
  let currentServerPlan = null;
  let networkRequestAttempted = false;
  const planBtn = document.getElementById('planBtn');
  const execBtn = document.getElementById('execBtn');

  const resultsCard = document.getElementById('resultsCard');
  const errorMsg = document.getElementById('errorMsg');

  const statusBanner = document.getElementById('statusBanner');
  const sumAllow = document.getElementById('sumAllow');
  const sumSanitize = document.getElementById('sumSanitize');
  const sumBlock = document.getElementById('sumBlock');

  const decisionList = document.getElementById('decisionList');
  const previewList = document.getElementById('previewList');
  const planStepsList = document.getElementById('planStepsList');

  const actionDisplay = document.getElementById('actionDisplay');
  const modelDisplay = document.getElementById('modelDisplay');
  const plannerDisplay = document.getElementById('plannerDisplay');
  const actionPlanDisplay = document.getElementById('actionPlanDisplay');

  const visionOverlayCanvas = document.getElementById('visionOverlayCanvas');
  const visionTelemetryBox = document.getElementById('visionTelemetryBox');
  const telemetryEngine = document.getElementById('telemetryEngine');
  const telemetryLatency = document.getElementById('telemetryLatency');
  const telemetryMemory = document.getElementById('telemetryMemory');
  const telemetryCount = document.getElementById('telemetryCount');
  const visualObservationsList = document.getElementById('visualObservationsList');

  // Step 9H: Privacy Receipt UI Elements & Session State
  const privacyReceiptCard = document.getElementById('privacyReceiptCard');
  const receiptStatusBadge = document.getElementById('receiptStatusBadge');
  const receiptTaskDisplay = document.getElementById('receiptTaskDisplay');
  const receiptPageTitleDisplay = document.getElementById('receiptPageTitleDisplay');
  const receiptSessionDisplay = document.getElementById('receiptSessionDisplay');
  const receiptSanitizedImgRow = document.getElementById('receiptSanitizedImgRow');
  const receiptGateRow = document.getElementById('receiptGateRow');
  const receiptExecRow = document.getElementById('receiptExecRow');
  const receiptPerfVisual = document.getElementById('receiptPerfVisual');
  const receiptPerfFusion = document.getElementById('receiptPerfFusion');
  const receiptPerfVlm = document.getElementById('receiptPerfVlm');
  const receiptPerfTotal = document.getElementById('receiptPerfTotal');
  const downloadReceiptBtn = document.getElementById('downloadReceiptBtn');
  const copyReceiptBtn = document.getElementById('copyReceiptBtn');
  const receiptExportFeedback = document.getElementById('receiptExportFeedback');

  const sessionTokenInput = document.getElementById('sessionTokenInput');
  const saveTokenBtn = document.getElementById('saveTokenBtn');
  const tokenStatusMsg = document.getElementById('tokenStatusMsg');

  // Load session token from chrome.storage.local on startup
  if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
    chrome.storage.local.get(['aegisSessionToken'], (res) => {
      if (res && res.aegisSessionToken && sessionTokenInput) {
        sessionTokenInput.value = res.aegisSessionToken;
      }
    });
  }

  if (saveTokenBtn && sessionTokenInput) {
    saveTokenBtn.addEventListener('click', () => {
      const val = sessionTokenInput.value.trim();
      if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
        chrome.storage.local.set({ aegisSessionToken: val }, () => {
          if (tokenStatusMsg) {
            tokenStatusMsg.textContent = 'Token saved.';
            tokenStatusMsg.style.display = 'inline';
            setTimeout(() => { tokenStatusMsg.style.display = 'none'; }, 2000);
          }
        });
      } else {
        if (tokenStatusMsg) {
          tokenStatusMsg.textContent = 'Token saved (session).';
          tokenStatusMsg.style.display = 'inline';
          setTimeout(() => { tokenStatusMsg.style.display = 'none'; }, 2000);
        }
      }
    });
  }

  async function getAegisSessionToken() {
    if (typeof chrome !== 'undefined' && chrome.storage && chrome.storage.local) {
      try {
        const stored = await new Promise(resolve => {
          chrome.storage.local.get(['aegisSessionToken'], resolve);
        });
        if (stored && stored.aegisSessionToken) {
          return stored.aegisSessionToken;
        }
      } catch (e) {
        console.warn('[CLIENT] Error retrieving token from storage:', e);
      }
    }
    if (sessionTokenInput && sessionTokenInput.value) {
      return sessionTokenInput.value.trim();
    }
    return null;
  }

  let currentAuditCollector = null;
  let lastGeneratedReceipt = null;

  // Step 9A & 9B: Local Screen Capture & Local Visual Perception Handler
  if (captureBtn) {
    captureBtn.addEventListener('click', async () => {
      hideError();
      console.log('[LOCAL-VISION] Screen capture requested');
      captureBtn.disabled = true;

      try {
        const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });

        if (!activeTab || !activeTab.id || isRestrictedUrl(activeTab.url)) {
          showError('Screen capture unavailable on this page.');
          if (visionStatusText) {
            visionStatusText.textContent = 'UNAVAILABLE ON THIS PAGE';
            visionStatusText.style.color = '#f87171';
          }
          console.warn('[LOCAL-VISION] Screen capture unavailable on restricted or missing tab.');
          captureBtn.disabled = false;
          return;
        }

        chrome.tabs.captureVisibleTab(null, { format: 'png' }, async (dataUrl) => {
          captureBtn.disabled = false;

          if (chrome.runtime.lastError || !dataUrl) {
            const errDetail = chrome.runtime.lastError ? chrome.runtime.lastError.message : 'No image captured';
            console.error('[LOCAL-VISION] Capture failed:', errDetail);
            showError('Screen capture unavailable on this page.');
            if (visionStatusText) {
              visionStatusText.textContent = 'CAPTURE FAILED';
              visionStatusText.style.color = '#f87171';
            }
            return;
          }

          // Step 9A: Ephemeral memory display
          console.log('[LOCAL-VISION] Screen captured locally');

          if (typeof AuditTrailCollector !== 'undefined' && !currentServerPlan && !runTaskBtn.disabled) {
            if (!currentAuditCollector) {
              currentAuditCollector = new AuditTrailCollector();
            }
            currentAuditCollector.recordEvent('SCREEN_CAPTURE', 'SCREEN_CAPTURED_LOCAL', 'SUCCESS', { localOnly: true });
          }

          if (visionPreview) {
            visionPreview.src = dataUrl;
          }
          if (visionPreviewBox) {
            visionPreviewBox.style.display = 'block';
          }
          if (visionStatusText) {
            visionStatusText.textContent = 'SCREEN CAPTURED LOCALLY';
            visionStatusText.style.color = '#34d399';
          }

          let perceptionResult = null;
          let privacyFindings = [];
          let redactionResult = null;

          // Step 9B: Execute Local Visual Perception Engine
          try {
            if (typeof VisualPerceptionEngine !== 'undefined') {
              perceptionResult = await VisualPerceptionEngine.analyzeViewport(dataUrl, currentAnalysisData);
              console.log('[LOCAL-VISION] Visual perception completed locally:', perceptionResult);

              if (currentAuditCollector && perceptionResult) {
                currentAuditCollector.recordTiming('visualPerceptionMs', perceptionResult.executionTimeMs);
                currentAuditCollector.recordEvent('VISUAL_PERCEPTION', 'VISUAL_PERCEPTION_COMPLETED', 'SUCCESS', {
                  engine: perceptionResult.engine,
                  observationsCount: perceptionResult.observationsCount
                });
              }

              // Update Telemetry UI
              if (visionTelemetryBox) visionTelemetryBox.style.display = 'block';
              if (telemetryEngine) telemetryEngine.textContent = perceptionResult.engine;
              if (telemetryLatency) telemetryLatency.textContent = `${perceptionResult.executionTimeMs} ms`;
              if (telemetryMemory) telemetryMemory.textContent = `${perceptionResult.memoryHeapUsedMb} MB`;
              if (telemetryCount) telemetryCount.textContent = `${perceptionResult.observationsCount}`;

              // Render Canvas Overlay & Observation Cards
              renderVisualOverlayCanvas(visionOverlayCanvas, visionPreview, perceptionResult.observations);
              renderVisualObservationsList(visualObservationsList, perceptionResult.observations);
            }
          } catch (perceptionErr) {
            console.warn('[LOCAL-VISION] Visual perception processing error:', perceptionErr);
          }

          // Step 9C: Execute Local Visual Sensitive-Data Detector
          try {
            if (typeof VisualPrivacyDetector !== 'undefined') {
              privacyFindings = await VisualPrivacyDetector.detectSensitiveRegions(dataUrl, currentAnalysisData);
              console.log('[LOCAL-PRIVACY] Visual privacy scan completed count=' + privacyFindings.length);

              if (currentAuditCollector) {
                currentAuditCollector.recordTiming('sensitiveDetectionMs', 25.0);
                currentAuditCollector.recordEvent('SENSITIVE_DETECTION', 'SENSITIVE_CONTENT_DETECTED', 'SUCCESS', {
                  findingsCount: privacyFindings.length
                });
              }

              // Log safe dev traces for each detected region
              privacyFindings.forEach(item => {
                console.log(`[LOCAL-PRIVACY] Sensitive visual region detected category=${item.category} confidence=${item.confidence} source=${item.source}`);
              });

              // UI rendering for privacy findings
              const visualFindingsBox = document.getElementById('visualFindingsBox');
              const visualFindingsList = document.getElementById('visualFindingsList');
              if (visualFindingsBox) visualFindingsBox.style.display = 'block';
              
              renderVisualPrivacyFindings(visualFindingsList, privacyFindings);
              renderPrivacyOverlayCanvas(visionOverlayCanvas, visionPreview, privacyFindings);
            }
          } catch (privacyErr) {
            console.warn('[LOCAL-PRIVACY] Visual privacy detector error:', privacyErr);
          }

          // Step 9D: Execute Local Visual Redactor & Sanitizer
          try {
            if (typeof VisualRedactor !== 'undefined') {
              redactionResult = await VisualRedactor.redactViewport(dataUrl, privacyFindings);
              const { result, sanitizedDataUrl } = redactionResult;
              console.log('[LOCAL-REDACTION] Visual redaction completed count=' + result.redactionsAppliedCount + ' sanitizedAvailable=' + result.sanitizedAvailable + ' latency=' + result.executionTimeMs + 'ms');

              if (currentAuditCollector && result) {
                currentAuditCollector.recordTiming('visualRedactionMs', result.executionTimeMs);
                currentAuditCollector.recordEvent('VISUAL_REDACTION', 'REDACTION_COMPLETED', 'SUCCESS', {
                  redactionsApplied: result.redactionsAppliedCount,
                  method: 'hybrid_badge_mask'
                });
              }

              // Display Sanitized Preview Image in Ephemeral Memory Only
              const sanitizedPreviewBox = document.getElementById('sanitizedPreviewBox');
              const sanitizedPreview = document.getElementById('sanitizedPreview');
              const redactionCount = document.getElementById('redactionCount');
              const redactionLatency = document.getElementById('redactionLatency');

              if (sanitizedPreview && sanitizedDataUrl) {
                sanitizedPreview.src = sanitizedDataUrl;
              }
              if (sanitizedPreviewBox) {
                sanitizedPreviewBox.style.display = 'block';
              }
              if (redactionCount) {
                redactionCount.textContent = `${result.redactionsAppliedCount}`;
              }
              if (redactionLatency) {
                redactionLatency.textContent = `${result.executionTimeMs} ms`;
              }
            }
          } catch (redactErr) {
            console.warn('[LOCAL-REDACTION] Visual redactor processing error:', redactErr);
          }

          // Step 9E: Execute Privacy-Safe DOM + Visual Context Fusion Engine
          try {
            if (typeof ContextFusionEngine !== 'undefined') {
              const currentTaskText = taskInput ? taskInput.value : '';
              const { unifiedContext } = ContextFusionEngine.fuseContext(
                currentAnalysisData,
                perceptionResult,
                privacyFindings,
                redactionResult,
                currentTaskText
              );

              if (currentAuditCollector && unifiedContext) {
                currentAuditCollector.recordTiming('contextFusionMs', unifiedContext.fusionSummary ? unifiedContext.fusionSummary.fusionTimeMs : 0);
                currentAuditCollector.recordEvent('CONTEXT_FUSION', 'CONTEXT_FUSED', 'SUCCESS', {
                  matchedCount: unifiedContext.fusionSummary ? unifiedContext.fusionSummary.crossModalMatchedCount : 0
                });
              }

              console.log(`[LOCAL-FUSION] Context fusion completed elements=${unifiedContext.fusionSummary.totalDomElements} visual=${unifiedContext.fusionSummary.totalVisualRegions} matched=${unifiedContext.fusionSummary.crossModalMatchedCount} status=${unifiedContext.fusionSummary.effectivePrivacyStatus}`);

              // Update Fusion UI
              const unifiedContextBox = document.getElementById('unifiedContextBox');
              const fusionSanitizedUrl = document.getElementById('fusionSanitizedUrl');
              const fusionDomCount = document.getElementById('fusionDomCount');
              const fusionVisCount = document.getElementById('fusionVisCount');
              const fusionMatchCount = document.getElementById('fusionMatchCount');
              const fusionRelationsList = document.getElementById('fusionRelationsList');
              const fusionStatusBadge = document.getElementById('fusionStatusBadge');

              if (unifiedContextBox) unifiedContextBox.style.display = 'block';
              if (fusionSanitizedUrl) fusionSanitizedUrl.textContent = unifiedContext.page.url || '-';
              if (fusionDomCount) fusionDomCount.textContent = `${unifiedContext.fusionSummary.totalDomElements}`;
              if (fusionVisCount) fusionVisCount.textContent = `${unifiedContext.fusionSummary.totalVisualRegions}`;
              if (fusionMatchCount) fusionMatchCount.textContent = `${unifiedContext.fusionSummary.crossModalMatchedCount}`;
              if (fusionStatusBadge) {
                const isBlocked = unifiedContext.fusionSummary.effectivePrivacyStatus.includes('BLOCKED');
                fusionStatusBadge.textContent = isBlocked ? 'BLOCKED' : 'FUSED';
                fusionStatusBadge.style.color = isBlocked ? '#f87171' : '#c084fc';
                fusionStatusBadge.style.background = isBlocked ? 'rgba(248, 113, 113, 0.15)' : 'rgba(192, 132, 252, 0.15)';
              }

              renderFusionRelationsList(fusionRelationsList, unifiedContext.crossModalRelations);
            }
          } catch (fusionErr) {
            console.warn('[LOCAL-FUSION] Context fusion processing error:', fusionErr);
          }

          // Strict Privacy Log Requirement:
          console.log('[LOCAL-VISION] Screenshot not transmitted');
        });

      } catch (err) {
        console.error('[LOCAL-VISION] Screen capture exception:', err);
        showError('Screen capture unavailable on this page.');
        if (visionStatusText) {
          visionStatusText.textContent = 'CAPTURE UNAVAILABLE';
          visionStatusText.style.color = '#f87171';
        }
        captureBtn.disabled = false;
      }
    });
  }

  /**
   * Render glowing bounding boxes on canvas layered over preview thumbnail.
   */
  function renderVisualOverlayCanvas(canvas, imgElem, observations) {
    if (!canvas || !imgElem || !observations) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Match canvas coordinate space to displayed image preview size
    const rect = imgElem.getBoundingClientRect();
    const width = rect.width || canvas.clientWidth || 340;
    const height = rect.height || canvas.clientHeight || 180;

    canvas.width = width;
    canvas.height = height;
    ctx.clearRect(0, 0, width, height);

    // Scale factors assuming original viewport scale
    const origW = imgElem.naturalWidth || 550;
    const origH = imgElem.naturalHeight || 650;
    const scaleX = width / origW;
    const scaleY = height / origH;

    observations.forEach((obs) => {
      if (!Array.isArray(obs.bbox) || obs.bbox.length < 4) return;
      const [bx, by, bw, bh] = obs.bbox;
      const x = bx * scaleX;
      const y = by * scaleY;
      const w = bw * scaleX;
      const h = bh * scaleY;

      ctx.save();
      if (obs.type === 'object_detection') {
        ctx.strokeStyle = '#38bdf8'; // Sky blue for model detections
        ctx.lineWidth = 2;
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(56, 189, 248, 0.12)';
      } else {
        ctx.strokeStyle = '#f59e0b'; // Amber for layout heuristics
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 3]);
        ctx.fillStyle = 'rgba(245, 158, 11, 0.08)';
      }

      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);

      // Label text pill
      ctx.fillStyle = obs.type === 'object_detection' ? '#38bdf8' : '#f59e0b';
      ctx.font = 'bold 9px monospace';
      const labelStr = `${obs.label} (${obs.confidence})`;
      ctx.fillText(labelStr, x + 2, Math.max(y - 3, 10));
      ctx.restore();
    });
  }

  /**
   * Render text list of visual observations in popup UI.
   */
  function renderVisualObservationsList(listElem, observations) {
    if (!listElem) return;
    listElem.innerHTML = '';

    if (!observations || observations.length === 0) {
      listElem.innerHTML = '<li style="color: var(--text-sub);">No observations detected.</li>';
      return;
    }

    observations.forEach((obs) => {
      const li = document.createElement('li');
      li.style.display = 'flex';
      li.style.justifyContent = 'space-between';
      li.style.alignItems = 'center';
      li.style.padding = '3px 5px';
      li.style.background = 'rgba(255, 255, 255, 0.03)';
      li.style.borderRadius = '4px';

      const bboxStr = obs.bbox ? `[${obs.bbox.join(',')}]` : '[0,0,0,0]';
      const isModel = obs.type === 'object_detection';
      const typeBadge = isModel ? '<span style="color: #38bdf8;">[MODEL]</span>' : '<span style="color: #f59e0b;">[HEURISTIC]</span>';

      li.innerHTML = `
        <span>${typeBadge} <strong>${escapeHtml(obs.label)}</strong> <span style="color: var(--text-sub);">${bboxStr}</span></span>
        <span style="font-weight: 700; color: #34d399;">${obs.confidence}</span>
      `;
      listElem.appendChild(li);
    });
  }

  /**
   * Step 9C: Render glowing red/amber bounding boxes for sensitive visual regions on overlay canvas.
   */
  function renderPrivacyOverlayCanvas(canvas, imgElem, findings) {
    if (!canvas || !imgElem || !findings || findings.length === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const rect = imgElem.getBoundingClientRect();
    const width = rect.width || canvas.clientWidth || 340;
    const height = rect.height || canvas.clientHeight || 180;

    const origW = imgElem.naturalWidth || 550;
    const origH = imgElem.naturalHeight || 650;
    const scaleX = width / origW;
    const scaleY = height / origH;

    findings.forEach(item => {
      if (!item.bbox) return;
      const x = (item.bbox.x || 0) * scaleX;
      const y = (item.bbox.y || 0) * scaleY;
      const w = (item.bbox.width || 50) * scaleX;
      const h = (item.bbox.height || 20) * scaleY;

      const isHighRisk = item.sensitivity === 'HIGHLY_SENSITIVE';
      const color = isHighRisk ? '#ef4444' : '#f59e0b';
      const fill = isHighRisk ? 'rgba(239, 68, 68, 0.25)' : 'rgba(245, 158, 11, 0.2)';

      ctx.save();
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.setLineDash(isHighRisk ? [] : [3, 2]);
      ctx.fillStyle = fill;

      ctx.fillRect(x, y, w, h);
      ctx.strokeRect(x, y, w, h);

      // Label text
      ctx.fillStyle = color;
      ctx.font = 'bold 9px monospace';
      ctx.fillText(`🔒 ${item.category} [${item.source}]`, x + 2, Math.max(y - 3, 10));
      ctx.restore();
    });
  }

  /**
   * Step 9C: Render text list of visual privacy findings in popup UI.
   * GUARANTEE: Zero raw text displayed.
   */
  function renderVisualPrivacyFindings(listElem, findings) {
    if (!listElem) return;
    listElem.innerHTML = '';

    if (!findings || findings.length === 0) {
      listElem.innerHTML = '<li style="color: #34d399; font-weight: 600;">✓ No visual PII or credentials detected.</li>';
      return;
    }

    findings.forEach(item => {
      const li = document.createElement('li');
      li.style.display = 'flex';
      li.style.justifyContent = 'space-between';
      li.style.alignItems = 'center';
      li.style.padding = '4px 6px';
      li.style.background = 'rgba(255, 255, 255, 0.03)';
      li.style.borderRadius = '4px';
      li.style.borderLeft = item.sensitivity === 'HIGHLY_SENSITIVE' ? '3px solid #ef4444' : '3px solid #f59e0b';

      const color = item.sensitivity === 'HIGHLY_SENSITIVE' ? '#f87171' : '#fb923c';

      li.innerHTML = `
        <div>
          <span style="font-weight: 700; color: ${color};">[${escapeHtml(item.category)}]</span>
          <span style="color: var(--text-sub); font-size: 9px; margin-left: 4px;">(${escapeHtml(item.source)})</span>
        </div>
        <span style="font-size: 9px; font-weight: 700; color: #34d399; background: rgba(52, 211, 153, 0.15); padding: 1px 4px; border-radius: 3px;">PROTECTED (NO TEXT LOGGED)</span>
      `;
      listElem.appendChild(li);
    });
  }

  /**
   * Step 9E: Render text list of cross-modal relationship links in popup UI.
   */
  function renderFusionRelationsList(listElem, relations) {
    if (!listElem) return;
    listElem.innerHTML = '';

    if (!relations || relations.length === 0) {
      listElem.innerHTML = '<li style="color: var(--text-sub);">No cross-modal relations detected.</li>';
      return;
    }

    relations.forEach(rel => {
      const li = document.createElement('li');
      li.style.display = 'flex';
      li.style.justifyContent = 'space-between';
      li.style.alignItems = 'center';
      li.style.padding = '3px 5px';
      li.style.background = 'rgba(255, 255, 255, 0.03)';
      li.style.borderRadius = '4px';

      const isHighRisk = rel.effectiveSensitivity === 'HIGHLY_SENSITIVE';
      const color = isHighRisk ? '#f87171' : (rel.effectiveSensitivity === 'SENSITIVE' ? '#fb923c' : '#38bdf8');
      
      const domLabel = rel.domId || 'DOM?';
      const visLabel = rel.visualRegionId || 'VIS?';
      const typeBadge = `<span style="color: ${color};">[${rel.relationType}]</span>`;
      const scoreStr = rel.iouScore > 0 ? ` iou=${rel.iouScore}` : '';

      li.innerHTML = `
        <span>${typeBadge} <strong>${escapeHtml(domLabel)}</strong> ↔ <span>${escapeHtml(visLabel)}</span><span style="color: var(--text-sub);">${scoreStr}</span></span>
        <span style="font-weight: 700; color: ${color};">${rel.effectiveDecision}</span>
      `;
      listElem.appendChild(li);
    });
  }

  // Query server config on load
  fetch('http://127.0.0.1:8000/config')
    .then(r => r.json())
    .then(cfg => {
      if (cfg && cfg.model && modelDisplay) {
        modelDisplay.textContent = cfg.model;
      }
      if (cfg && cfg.planner && plannerDisplay) {
        plannerDisplay.textContent = cfg.planner;
      }
    })
    .catch(() => {
      // Server may not be running yet
    });

  // 1. Inspect & Local Privacy Check
  if (inspectBtn) {
    inspectBtn.addEventListener('click', async () => {
      hideError();
      resultsCard.classList.remove('active');
      inspectBtn.disabled = true;
      inspectBtn.textContent = 'Evaluating Policy...';

      try {
        const data = await requestTabInspection();
        if (data) {
          currentAnalysisData = data;
          renderPrivacyGateResults(currentAnalysisData);
        }
      } catch (err) {
        showError(err.message);
      } finally {
        inspectBtn.disabled = false;
        inspectBtn.textContent = '1. Inspect & Local Privacy Check';
      }
    });
  }

  // 2. Run Task Button (Request Plan & Auto-Execute)
  if (runTaskBtn) {
    runTaskBtn.addEventListener('click', async () => {
      const planSuccess = await requestTaskPlanSequence();
      if (planSuccess && currentServerPlan && currentServerPlan.length > 0) {
        await executeTaskPlanSequence();
      }
    });
  }


  taskInput.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
      event.preventDefault();
      if (!runTaskBtn.disabled) runTaskBtn.click();
    }
  });

  // 3. Request Task Plan Button
  if (planBtn) {
    planBtn.addEventListener('click', async () => {
      await requestTaskPlanSequence();
    });
  }

  // 4. Execute Task Plan Button
  if (execBtn) {
    execBtn.addEventListener('click', async () => {
      await executeTaskPlanSequence();
    });
  }

  desktopBridgeBtn?.addEventListener('click', async () => {
    desktopBridgeBtn.disabled = true;
    try {
      const token = await getAegisSessionToken();
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!token) throw new Error('Save the local server token in Planner settings first.');
      if (!tab || tab.url !== desktopDemoUrl) throw new Error('Open the local search demo before accepting a desktop search.');

      async function bridge(message) {
        const response = await fetch('http://127.0.0.1:8000/bridge', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Aegis-Token': token },
          body: JSON.stringify(message),
          signal: AbortSignal.timeout(5000),
          redirect: 'error'
        });
        if (response.status === 403) throw new Error('FastAPI rejected the bridge token or extension ID. Check the current token in Planner settings and the extension ID in FastAPI.');
        if (response.status === 404 && message.op === 'claim') {
          throw new Error('FastAPI does not have the current desktop bridge. Restart FastAPI and save its new token.');
        }
        if (response.status === 404 || response.status === 409) {
          throw new Error('This desktop search is no longer active. Accept one new desktop search on the demo.');
        }
        if (!response.ok) throw new Error(`The local bridge returned HTTP ${response.status}. Check the FastAPI terminal for the matching POST /bridge entry.`);
        return response.json();
      }

      desktopBridgeStatus.textContent = 'Waiting for one desktop search. Keep this panel open.';
      const deadline = Date.now() + 120000;
      while (Date.now() < deadline) {
        const [active] = await chrome.tabs.query({ active: true, currentWindow: true });
        if (active?.id !== tab.id || active.url !== desktopDemoUrl) {
          throw new Error('The demo tab changed. Accept a new search on the demo page.');
        }
        if (!runTaskBtn.disabled && !currentServerPlan) {
          const { job } = await bridge({ op: 'claim' });
          if (job) {
            let completed = false;
            if (!runTaskBtn.disabled && !currentServerPlan) {
              desktopBridgeStatus.textContent = 'Running the desktop search on this demo tab.';
              taskInput.value = `Search for ${job.query}`;
              if (await requestTaskPlanSequence(tab.id)) {
                completed = await executeTaskPlanSequence({ offerApproval: false });
              }
            }
            let verified = false;
            if (completed) {
              const [current] = await chrome.tabs.query({ active: true, currentWindow: true });
              if (current?.id === tab.id && current.url === desktopDemoUrl) {
                const verification = await chrome.tabs.sendMessage(tab.id, {
                  action: 'AEGIS_VERIFY_DEMO_SEARCH', snapshotId: currentAnalysisData?.snapshotId, query: job.query
                }, { frameId: 0 }).catch(() => null);
                verified = verification?.verified === true;
              }
            }
            await bridge({ op: 'complete', id: job.id, outcome: verified ? 'completed' : 'failed', verified });
            desktopBridgeStatus.textContent = verified ? 'Demo search verified. Sent the result status to Desktop.'
              : completed ? 'Browser actions ran, but the demo result could not be verified.'
                : 'Desktop search stopped. See task status.';
            return;
          }
        }
        await new Promise(resolve => setTimeout(resolve, 1000));
      }
      desktopBridgeStatus.textContent = 'The desktop search invitation expired.';
    } catch (error) {
      desktopBridgeStatus.textContent = error instanceof TypeError ? 'Could not reach FastAPI on port 8000.' : error.message;
    } finally {
      desktopBridgeBtn.disabled = false;
    }
  });

  // Step 9F Ephemeral Local Secret Map & Task Privacy Preprocessor
  let ephemeralSecretMap = new Map();

  /**
   * LocalTaskPrivacyPreprocessor
   * Scans raw task input locally, extracts sensitive parameters (passwords, credentials, API keys, emails),
   * replaces them with safe placeholders (LOCAL_SECRET_N), and stores secrets in ephemeral memory.
   */
  function preprocessUserTask(rawTaskText) {
    ephemeralSecretMap.clear();
    // Strip HTML tags and cap at 500 chars to prevent prompt injection or payload bloat
    let safeTask = String(rawTaskText).replace(/<[^>]*>/g, '').trim();
    let secretIndex = 1;
    let hasSecrets = false;


    const protect = value => {
      const reference = `LOCAL_SECRET_${secretIndex++}`;
      ephemeralSecretMap.set(reference, value);
      hasSecrets = true;
      return reference;
    };

    const unquote = value => value.trim().replace(/^(['"])(.*)\1$/, '$2');
    // Redacting too much is safer than too little: after "is", "to" or ":" the whole clause is private.
    const labelledSecret = /\b(password|passcode|passwd|pwd|secret|token|api[_ -]?key|full name|street address|date of birth)\b(?:((?:(?:\s+(?:for|of|on)\s+[^\s,;:=]+){0,3}?(?:\s+(?:is|was|to|as)\b)?\s*[:=]\s*|(?:\s+(?:for|of|on)\s+[^\s,;:=]+){0,3}?\s+(?:is|was|to|as)\s+))("[^"\n]*"|'[^'\n]*'|[^\n]+?(?=[,;]\s|\s+(?:and|then)\s|[.!?,;]?$))|(\s+)("[^"\n]+"|'[^'\n]+'|[^\s,;]+))/gim;

    safeTask = safeTask
      .replace(/("[^"\n]+"|'[^'\n]+'|[^\s,;]+)(?=\s+as\s+(?:(?:the|my|your)\s+)?(?:password|passcode|passwd|pwd|secret|token|api[_ -]?key)\b)/gi,
        value => protect(unquote(value)))
      .replace(labelledSecret, (match, label, connector, value, gap, word) => {
        if (connector !== undefined) return `${label}${connector}${protect(unquote(value))}`;
        if (/^(?:full name|street address|date of birth)$/i.test(label) || /^(?:LOCAL_SECRET_|as$)/i.test(word)) return match;
        return `${label}${gap}${protect(unquote(word))}`;
      })
      .replace(/\b(otp|pin|cvv|one[- ]time code)\b((?:\s+(?:is|was|code|number))*\s*[:=]?\s*)(\d{3,8})\b/gi,
        (_, label, between, digits) => `${label}${between}${protect(digits)}`)
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, protect)
      .replace(/\+?\d(?:[ ().-]?\d){9,14}\b/g, protect)
      .replace(/\b(?:sk[-_]|ghp_|AIza)[A-Za-z0-9_-]{8,}\b/g, protect);

    return {
      safeTaskRepresentation: safeTask,
      hasLocalSecretReferences: hasSecrets
    };
  }

  async function requestTaskPlanSequence(desktopTabId = null) {
    hideError();
    const rawUserTask = taskInput.value.trim();
    if (!rawUserTask || rawUserTask.length > 500) {
      showError('Describe what you want AegisBot to do.');
      taskInput.focus();
      return false;
    }
    taskStatus.textContent = 'Inspecting this page…';
    networkRequestAttempted = false;
    currentAnalysisData = null;
    lastGeneratedReceipt = null;
    resultsCard.classList.remove('active');
    privacyReceiptCard.style.display = 'none';
    evNetMade.textContent = 'NO';
    evSanitizedCount.textContent = '0';
    updateStatusBadge(statusActRecv, false);
    updateStatusBadge(statusActExec, false);
    updateStatusBadge(statusActRej, false);

    if (/^open\s+notepad\b/i.test(rawUserTask)) {
      currentServerPlan = null;
      ephemeralSecretMap.clear();
      if (execBtn) execBtn.disabled = true;
      showError('Open AegisBot Desktop to run this Windows task.');
      return false;
    }

    // Preprocess task locally to extract secrets
    const taskPrivacyResult = preprocessUserTask(rawUserTask);
    planTaskDisplay.textContent = taskPrivacyResult.safeTaskRepresentation;

    // Step 9H: Initialize fresh audit session collector
    if (typeof AuditTrailCollector !== 'undefined') {
      currentAuditCollector = new AuditTrailCollector();
      currentAuditCollector.setTask(taskPrivacyResult.safeTaskRepresentation, taskPrivacyResult.hasLocalSecretReferences, ephemeralSecretMap.size);
      currentAuditCollector.recordEvent('TASK_INIT', 'TASK_STARTED', 'SUCCESS', { hasSecrets: taskPrivacyResult.hasLocalSecretReferences });
    }

    if (runTaskBtn) runTaskBtn.disabled = true;
    captureBtn.disabled = true;
    if (planBtn) planBtn.disabled = true;
    if (execBtn) execBtn.disabled = true;
    currentServerPlan = null;
    renderPlanSteps([]);

    try {
      // 1. Inspect active tab context using content.js pipeline
      const inspectionStarted = performance.now();
      const data = await requestTabInspection(desktopTabId);
      currentAnalysisData = data;
      renderPrivacyGateResults(currentAnalysisData);

      if (currentAuditCollector) {
        currentAuditCollector.setPage(data.pageTitle, data.url);
        currentAuditCollector.recordTiming('domInspectionMs', performance.now() - inspectionStarted);
        currentAuditCollector.recordEvent('DOM_INSPECTION', 'DOM_INSPECTION_COMPLETED', 'SUCCESS', { totalElements: data.elements.length });
      }

      if (data.humanChallenge) {
        const reason = 'Complete the verification on the website, then send your task again.';
        showError(reason);
        renderPlanBlocked(reason);
        finishAndRenderReceipt('USER_INTERVENTION_REQUIRED', 'CAPTCHA_CHALLENGE_DETECTED', {
          requiresUserIntervention: true,
          userInterventionReason: reason
        });
        return false;
      }

      // Screen previews remain local. Planning uses sanitized DOM controls.
      const { unifiedContext: fusedUnifiedContext } = ContextFusionEngine.fuseContext(
        data, null, [], null, taskPrivacyResult.safeTaskRepresentation
      );
      fusedUnifiedContext.task.hasLocalSecretReferences = taskPrivacyResult.hasLocalSecretReferences;

      // 4. Privacy Gate Check (Step 5/9E/9F/9G)
      const effectiveStatus = fusedUnifiedContext.fusionSummary ? fusedUnifiedContext.fusionSummary.effectivePrivacyStatus : "READY";
      if (data.blockedCount > 0 || (effectiveStatus && effectiveStatus.includes('BLOCKED'))) {
        console.warn('[AegisBot Popup] Task blocked by local privacy policy.');
        showError('🔴 Task blocked by local privacy policy: credential field present on page.');
        if (statusBanner) {
          statusBanner.textContent = '🔴 TRANSMISSION BLOCKED — PRIVACY POLICY VIOLATION';
          statusBanner.className = 'status-banner blocked';
        }
        updateStatusBadge(statusActRecv, false);
        renderPlanBlocked('Task blocked by local privacy policy.');

        if (currentAuditCollector) {
          currentAuditCollector.recordEvent('PRIVACY_GATE', 'TRANSMISSION_BLOCKED', 'BLOCKED', { reasonCode: 'HIGHLY_SENSITIVE_CONTENT' });
          finishAndRenderReceipt('BLOCKED', 'HIGHLY_SENSITIVE_CONTENT', {
            domElementsCount: data.elements.length,
            privacyGateDecision: 'BLOCK',
            sanitizedVisualTransmitted: false,
            networkRequestAttempted: false
          });
        }
        return false;
      }

      if (currentAuditCollector) {
        currentAuditCollector.recordEvent('PRIVACY_GATE', 'PRIVACY_GATE_EVALUATED', 'SUCCESS', { decision: 'ALLOW' });
      }

      // P0 Centralized Egress Guard (prepareSafeRequest)
      const { task, page, domElements, fusionSummary } = fusedUnifiedContext;
      // Layout measurements are used by local perception, not by the text planner.
      const plannerContext = {
        task,
        page: { title: page.title, url: page.url },
        domElements: domElements.map(({ id, role, label, sensitivity, safeRepresentation, privacyDecision }) => ({
          id, role, label, sensitivity, safeRepresentation, privacyDecision
        })),
        fusionSummary: { effectivePrivacyStatus: fusionSummary.effectivePrivacyStatus }
      };
      const egressCheck = prepareSafeRequest(plannerContext, 'ALLOW', ephemeralSecretMap);
      if (!egressCheck.safe) {
        console.error('[CLIENT] Final Egress Guard BLOCKED transmission:', egressCheck.error);
        showError(`Egress Guard Blocked: ${egressCheck.error}`);
        if (currentAuditCollector) {
          currentAuditCollector.recordEvent('NETWORK_TRANSMISSION', 'TRANSMISSION_BLOCKED', 'BLOCKED', {
            reasonCode: egressCheck.reasonCode,
            blockedAtEgressGuard: true
          });
          finishAndRenderReceipt('BLOCKED', egressCheck.reasonCode, {
            error: egressCheck.error,
            sanitizedVisualTransmitted: false,
            networkRequestAttempted: false
          });
        }
        return false;
      }

      const netStartTime = performance.now();
      const sessionToken = await getAegisSessionToken();
      if (!sessionToken) throw new Error('Save the local planner token in Planner settings to continue.');

      taskStatus.textContent = 'Requesting a plan from AegisBot.';
      renderPlanSteps([], 'Waiting for a plan.');
      networkRequestAttempted = true;
      evNetMade.textContent = 'YES';
      const res = await fetch(desktopTabId === null ? 'http://127.0.0.1:8000/plan' : 'http://127.0.0.1:8000/plan?desktop_demo=1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Aegis-Token': sessionToken },
        body: JSON.stringify(egressCheck.sanitizedPayload),
        redirect: 'error',
        signal: AbortSignal.timeout(desktopTabId === null ? 120000 : 8000)
      }).catch(error => {
        const timeout = error.name === 'TimeoutError';
        throw Object.assign(new Error(timeout
          ? 'The local planner did not respond in time.'
          : 'Could not reach FastAPI at 127.0.0.1:8000. Check that the AegisBot server is running.'),
        { code: timeout ? 'PLANNER_TIMEOUT' : 'PLANNER_UNREACHABLE' });
      });

      currentAuditCollector?.recordEvent('NETWORK_TRANSMISSION', 'PLANNER_RESPONSE_RECEIVED', 'SUCCESS', {
        payloadSizeBytes: egressCheck.payloadSizeBytes
      });

      const netDuration = ((typeof performance !== 'undefined') ? performance.now() : Date.now()) - netStartTime;
      if (currentAuditCollector) {
        currentAuditCollector.recordTiming('vlmReasoningMs', netDuration);
      }

      const resJson = await res.json();
      if (!res.ok) {
        const errors = {
          DEMO_SEARCH_UNAVAILABLE: 'The demo search controls did not match the approved task. Refresh the demo page.',
          INVALID_PRIVACY_PAYLOAD: 'The local planner rejected the request at its privacy check. No actions were executed.',
          FORBIDDEN_ORIGIN: 'FastAPI rejected this extension ID. Set AEGIS_ALLOWED_EXTENSION_ID to the ID shown in your browser.',
          UNAUTHORIZED_CAPABILITY: 'FastAPI rejected the token. Save the current server token in Planner settings.',
          OLLAMA_UNAVAILABLE: 'FastAPI is running, but it could not reach Ollama. Start Ollama and try again.',
          OLLAMA_MODEL_UNAVAILABLE: 'FastAPI reached Ollama, but the configured model is unavailable. Check the model in Planner settings.',
          OLLAMA_TIMEOUT: 'Ollama did not return a plan in time. Try again once the local model is ready.',
          OLLAMA_INVALID_RESPONSE: 'Ollama returned an unusable response. No actions were executed.',
          OLLAMA_INVALID_ENDPOINT: 'Set AEGIS_OLLAMA_HOST to the local Ollama HTTP address.'
        };
        const code = Object.hasOwn(errors, resJson?.code) ? resJson.code : 'PLANNER_HTTP_ERROR';
        currentAuditCollector?.recordEvent('NETWORK_TRANSMISSION', code, 'FAILED', { httpStatus: res.status });
        throw Object.assign(new Error(errors[code] || (res.status === 400
          ? 'The local planner rejected the request. No actions were executed.'
          : `FastAPI returned HTTP ${res.status}.`)), { code });
      }

      // Check for human verification / CAPTCHA response
      const handoff = Array.isArray(resJson.actions) && resJson.actions.find(action =>
        action?.type === 'NONE' && typeof action.reason === 'string' && action.reason.includes('USER_INTERVENTION_REQUIRED')
      );
      if (handoff) {
        const reason = 'This task needs your help on the website. Complete that step and send your task again.';
        showError(reason);
        renderPlanBlocked(reason);
        if (currentAuditCollector) {
          currentAuditCollector.recordEvent('VLM_REASONING', 'USER_INTERVENTION_REQUIRED', 'WARN', { reason: reason });
          finishAndRenderReceipt('USER_INTERVENTION_REQUIRED', 'PLANNER_HANDOFF', {
            domElementsCount: data.elements.length,
            sanitizedVisualTransmitted: false,
            networkRequestAttempted: true,
            vlmModel: resJson.model,
            payloadSizeBytes: resJson.payloadSizeBytes || 0,
            requiresUserIntervention: true,
            userInterventionReason: reason,
            actionsProposed: resJson.actions
          });
        }
        return false;
      }

      if (resJson.status === 'ok' && Array.isArray(resJson.actions) && resJson.actions.length) {
        if (resJson.planValidation?.stepsValidated !== resJson.actions.length ||
            resJson.planValidation.sequenceCoherenceChecked !== true) {
          throw Object.assign(new Error('FastAPI did not confirm that it validated the entire plan.'),
            { code: 'PLAN_VALIDATION_MISSING' });
        }
        currentServerPlan = resJson.actions;

        if (resJson.intent) {
          const intentBox = document.getElementById('intentDisplayBox');
          const intentType = document.getElementById('intentTypeBadge');
          const intentDesc = document.getElementById('intentDesc');
          const permsList = document.getElementById('requiredPermsList');
          if (intentBox) intentBox.style.display = 'block';
          if (intentType) intentType.textContent = resJson.intent.type || 'AUTOMATION';
          if (intentDesc) intentDesc.textContent = resJson.intent.description || '';
          if (permsList && resJson.requiredPermissions) {
            permsList.textContent = resJson.requiredPermissions.join(', ');
          }
        }

        renderPlanSteps(currentServerPlan);
        taskStatus.textContent = 'Plan ready to run.';

        if (actionPlanDisplay) {
          actionPlanDisplay.textContent = `Plan Ready (${currentServerPlan.length} steps)`;
        }
        if (resJson.model && modelDisplay) {
          modelDisplay.textContent = resJson.model;
        }

        if (execBtn) execBtn.disabled = false;
        updateStatusBadge(statusActRecv, true);
        if (evNetMade) {
          evNetMade.textContent = 'YES';
          evNetMade.style.color = '#34d399';
        }
        if (evRawValues) evRawValues.textContent = '0';
        if (evSanitizedCount) {
          const domCount = fusedUnifiedContext.domElements ? fusedUnifiedContext.domElements.length : 0;
          evSanitizedCount.textContent = `${domCount}`;
        }

        if (currentAuditCollector) {
          currentAuditCollector.recordEvent('VLM_REASONING', 'VLM_PLAN_RECEIVED', 'SUCCESS', { actionsCount: currentServerPlan.length });
          currentAuditCollector.recordEvent('PLAN_VALIDATION', 'PLAN_VALIDATED', 'SUCCESS', { actionsCount: currentServerPlan.length });
        }
        return true;
      } else {
        const errorReason = 'The local planner did not return a usable plan.';
        showError(`Plan rejected by server: ${errorReason}`);
        renderPlanBlocked(`Plan Rejected: ${errorReason}`);
        updateStatusBadge(statusActRecv, false);
        if (currentAuditCollector) {
          currentAuditCollector.recordEvent('VLM_REASONING', 'TASK_FAILED', 'FAILED', { reason: errorReason });
          finishAndRenderReceipt('FAILED', 'VLM_PLAN_REJECTED', {
            domElementsCount: data.elements.length,
            sanitizedVisualTransmitted: false,
            networkRequestAttempted: true,
            vlmModel: resJson.model,
            payloadSizeBytes: resJson.payloadSizeBytes || 0
          });
        }
        return false;
      }

    } catch (err) {
      const reasonCode = err.code || 'PLANNER_REQUEST_FAILED';
      if (reasonCode === 'OLLAMA_TIMEOUT') {
        console.info('[AegisBot] Local planner timed out.');
      } else {
        console.error('[AegisBot Popup] Plan Request Error:', err);
      }
      showError(err.message);
      renderPlanBlocked(`Error: ${err.message}`);
      updateStatusBadge(statusActRecv, false);
      if (currentAuditCollector) {
        currentAuditCollector.recordEvent('TASK_TERMINATION', 'TASK_FAILED', 'FAILED', { error: err.message });
        finishAndRenderReceipt('FAILED', reasonCode, { error: err.message });
      }
      return false;
    } finally {
      if (runTaskBtn) runTaskBtn.disabled = false;
      if (planBtn) planBtn.disabled = false;
      captureBtn.disabled = false;
      if (!currentServerPlan) ephemeralSecretMap.clear();
    }
  }

  /**
   * Executes the returned task plan sequence step-by-step.
   * Resolves valueRef secret references locally from ephemeralSecretMap.
   */
  async function executeTaskPlanSequence({ offerApproval = true } = {}) {
    if (!currentServerPlan) return;
    const plan = currentServerPlan;
    const { tabId, snapshotId, url, elements } = currentAnalysisData;
    const labels = new Map(elements.map(element => [element.id, element.label]));
    const executedActions = [];
    const started = performance.now();
    let status = 'COMPLETED';
    let code = 'EXECUTION_SUCCESS';

    runTaskBtn.disabled = planBtn.disabled = execBtn.disabled = captureBtn.disabled = true;
    hideError();

    try {
      for (const [index, action] of plan.entries()) {
        if (action.type === 'NONE') {
          updateStepStatusUI(index, 'SKIPPED');
          continue;
        }
        const label = labels.get(action.target?.id) || 'the page';
        taskStatus.textContent = `Step ${index + 1} of ${plan.length} · ${action.type} ${label}`;
        updateStepStatusUI(index, 'EXECUTING');

        try {
          const payload = { ...action, userConfirmed: false };
          if (action.type === 'TYPE' && action.valueRef) {
            payload.text = ephemeralSecretMap.get(action.valueRef);
            if (payload.text === undefined) throw new Error('Private input is unavailable. Send your task again.');
          }

          let result = await sendActionToTab(tabId, snapshotId, payload);
          if (result?.code === 'AWAITING_USER_CONFIRMATION') {
            if (!offerApproval) {
              status = 'USER_INTERVENTION_REQUIRED';
              code = 'AWAITING_USER_CONFIRMATION';
              throw new Error('Run this task from the browser panel to review and approve the action.');
            }
            updateStepStatusUI(index, 'APPROVAL');
            taskStatus.textContent = 'Waiting for your approval.';
            const actionLabel = action.type === 'TYPE' ? 'Fill private information in' : 'Click';
            const approved = await askForApproval(`${actionLabel} “${label}” on ${new URL(url).host}?`);
            if (!approved) {
              status = 'CANCELLED';
              code = 'USER_DECLINED';
              updateStepStatusUI(index, 'SKIPPED');
              currentAuditCollector?.recordEvent('ACTION_APPROVAL', code, 'WARN', { step: index + 1 });
              break;
            }
            currentAuditCollector?.recordEvent('ACTION_APPROVAL', 'USER_APPROVED', 'SUCCESS', { step: index + 1 });
            result = await sendActionToTab(tabId, snapshotId, { ...payload, userConfirmed: true });
          }

          if (!result?.success) {
            code = result?.code || 'EXECUTION_STEP_FAILED';
            status = ['CRITICAL_ACTION_BLOCKED', 'HUMAN_VERIFICATION', 'MANUAL_INPUT', 'MANUAL_NAVIGATION'].includes(code)
              ? 'USER_INTERVENTION_REQUIRED' : 'FAILED';
            throw new Error(result?.reason || 'The browser did not confirm this action.');
          }

          executedActions.push({ step: index + 1, type: action.type, target: action.target?.id || '', status: 'SUCCESS' });
          currentAuditCollector?.recordEvent('ACTION_EXECUTION', 'ACTION_EXECUTED', 'SUCCESS', {
            step: index + 1, type: action.type, targetId: action.target?.id || ''
          });
          updateStepStatusUI(index, 'SUCCESS');
          updateStatusBadge(statusActExec, true);
          if (result.result?.navigationStarted && index + 1 < plan.length) {
            status = 'USER_INTERVENTION_REQUIRED';
            code = 'CONTINUE_ON_DESTINATION';
            for (let remaining = index + 1; remaining < plan.length; remaining++) {
              updateStepStatusUI(remaining, 'SKIPPED');
            }
            break;
          }
        } catch (error) {
          if (status === 'COMPLETED') {
            status = 'FAILED';
            code = 'EXECUTION_STEP_FAILED';
          }
          currentAuditCollector?.recordEvent('ACTION_EXECUTION', code, 'FAILED', { step: index + 1 });
          updateStepStatusUI(index, 'FAILED', error.message);
          updateStatusBadge(statusActRej, true);
          showError(error.message);
          break;
        }
      }
    } finally {
      currentServerPlan = null;
      ephemeralSecretMap.clear();
      runTaskBtn.disabled = planBtn.disabled = captureBtn.disabled = false;
      currentAuditCollector?.recordTiming('actionExecutionMs', performance.now() - started);
      if (status === 'COMPLETED' && executedActions.length === 0) {
        status = 'NO_ACTION';
        code = 'NO_ACTION';
      }
      finishAndRenderReceipt(status, code, {
        actionsProposed: plan,
        actionsExecuted: executedActions,
        requiresUserIntervention: status === 'USER_INTERVENTION_REQUIRED'
      });
      if (status === 'COMPLETED') {
        taskStatus.textContent = `Completed ${executedActions.length} browser ${executedActions.length === 1 ? 'action' : 'actions'}.`;
      } else if (status === 'CANCELLED') {
        taskStatus.textContent = 'Cancelled. Earlier actions are listed in Activity.';
      } else if (status === 'NO_ACTION') {
        taskStatus.textContent = 'The planner found no browser action to take.';
      } else if (code === 'CONTINUE_ON_DESTINATION') {
        taskStatus.textContent = 'Link opened. Send a new task to continue on the destination page.';
      }
    }
    return status === 'COMPLETED';
  }

  function askForApproval(prompt) {
    approvalPrompt.textContent = prompt;
    approvalBox.hidden = false;
    cancelBtn.focus();
    return new Promise(resolve => {
      function decide(approved) {
        approvalBox.hidden = true;
        approveBtn.onclick = cancelBtn.onclick = null;
        resolve(approved);
      }
      approveBtn.onclick = () => decide(true);
      cancelBtn.onclick = () => decide(false);
    });
  }

  async function sendActionToTab(tabId, snapshotId, payload) {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (activeTab?.id !== tabId) {
      return { success: false, code: 'TAB_CHANGED', reason: 'Return to the original tab and send your task again.' };
    }
    try {
      return await chrome.tabs.sendMessage(tabId, { action: 'AEGIS_EXECUTE_ACTION', snapshotId, payload }, { frameId: 0 });
    } catch {
      return { success: false, code: 'PAGE_CHANGED', reason: 'The original page is no longer available. Send a new task for the current page.' };
    }
  }

  function renderPlanSteps(actions, emptyMessage = 'No plan requested yet.') {
    if (!planStepsList) return;
    planStepsList.innerHTML = '';

    if (!actions || actions.length === 0) {
      planStepsList.innerHTML = `<li style="color: var(--text-sub);">${escapeHtml(emptyMessage)}</li>`;
      return;
    }

    actions.forEach((act, idx) => {
      const li = document.createElement('li');
      li.id = `planStepItem_${idx}`;
      li.style.display = 'flex';
      li.style.justifyContent = 'space-between';
      li.style.alignItems = 'center';
      li.style.padding = '4px 6px';
      li.style.background = 'rgba(255, 255, 255, 0.03)';
      li.style.borderRadius = '4px';

      const label = currentAnalysisData?.elements.find(element => element.id === act.target?.id)?.label;
      const description = document.createElement('span');
      const stepStatus = document.createElement('span');
      description.textContent = `${idx + 1}. ${act.type}${label ? ' · ' + label : ''}`;
      stepStatus.className = 'step-status';
      stepStatus.textContent = 'Pending';
      li.append(description, stepStatus);
      planStepsList.appendChild(li);
    });
  }

  function updateStepStatusUI(index, state, reason) {
    const li = document.getElementById(`planStepItem_${index}`);
    if (!li) return;
    const statusSpan = li.querySelector('.step-status');
    if (!statusSpan) return;

    if (state === 'EXECUTING') {
      statusSpan.textContent = '⚡ RUNNING';
      statusSpan.style.color = '#38bdf8';
    } else if (state === 'SUCCESS') {
      statusSpan.textContent = '✅';
      statusSpan.style.color = '#34d399';
    } else if (state === 'FAILED') {
      statusSpan.textContent = `❌ ${reason ? '(' + escapeHtml(reason) + ')' : ''}`;
      statusSpan.style.color = '#f87171';
    } else {
      statusSpan.textContent = state === 'APPROVAL' ? 'Needs approval' : 'Skipped';
    }
  }

  function renderPlanBlocked(reason) {
    if (!planStepsList) return;
    planStepsList.innerHTML = `
      <li style="color: #f87171; font-weight: 700;">
        🔴 ${escapeHtml(reason)}
      </li>
    `;
  }

  // Helper functions
  async function requestTabInspection(desktopTabId = null) {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });

    if (!activeTab || !activeTab.id) {
      throw new Error('Unable to identify active browser tab.');
    }
    if (desktopTabId !== null && (activeTab.id !== desktopTabId || activeTab.url !== desktopDemoUrl)) {
      throw new Error('The approved demo tab changed. Accept a new desktop search on the demo page.');
    }

    if (isRestrictedUrl(activeTab.url)) {
      throw new Error('Cannot run AegisBot on restricted browser pages (e.g., chrome:// URLs).');
    }

    return new Promise((resolve, reject) => {
      const message = { action: 'AEGIS_INSPECT_PAGE' };
      if (desktopTabId !== null) message.expectedUrl = desktopDemoUrl;
      chrome.tabs.sendMessage(activeTab.id, message, { frameId: 0 }, (response) => {
        if (chrome.runtime.lastError) {
          reject(new Error('Could not communicate with webpage. Please refresh the target tab.'));
          return;
        }

        if (response && response.success && response.data) {
          resolve({ ...response.data, tabId: activeTab.id });
        } else {
          reject(new Error(response?.error || 'Failed to retrieve page inspection data.'));
        }
      });
    });
  }

  function buildSanitizedPayload(data) {
    return {
      pageTitle: data.pageTitle,
      url: data.url,
      elements: data.elements.map(item => ({
        role: item.role,
        id: item.id || '',
        label: item.label || '',
        representation: item.safeRepresentation,
        decision: item.privacyDecision
      }))
    };
  }

  function renderPrivacyGateResults(data) {
    let allowedCount = 0;
    let sanitizedCount = 0;
    let blockedCount = 0;

    decisionList.innerHTML = '';
    previewList.innerHTML = '';

    if (data.elements && data.elements.length > 0) {
      data.elements.forEach(item => {
        const role = escapeHtml(item.role || 'UNKNOWN');
        const safeRep = escapeHtml(item.safeRepresentation || item.role || 'UNKNOWN');

        let decision = item.privacyDecision;
        let reason = item.privacyReason;

        if (!decision || !reason) {
          const fallback = derivePrivacyPolicy(item);
          decision = decision || fallback.decision;
          reason = reason || fallback.reason;
        }

        if (decision === 'ALLOW') allowedCount++;
        else if (decision === 'SANITIZE') sanitizedCount++;
        else if (decision === 'BLOCK') blockedCount++;

        let icon = '🟢';
        if (decision === 'SANITIZE') icon = '🟠';
        if (decision === 'BLOCK') icon = '🔴';

        const decLi = document.createElement('li');
        decLi.className = 'decision-item';
        decLi.innerHTML = `
          <div class="item-top">
            <span class="role-title">${role} ${item.id ? '(#' + escapeHtml(item.id) + ')' : ''}</span>
            <span class="decision-pill ${decision}">
              <span>${icon}</span> ${decision}
            </span>
          </div>
          <div class="reason-text">Reason: ${escapeHtml(reason)}</div>
        `;
        decisionList.appendChild(decLi);

        const prevLi = document.createElement('li');
        prevLi.className = 'preview-item';
        prevLi.innerHTML = `
          <span>${role} ${item.id ? '(#' + escapeHtml(item.id) + ')' : ''}</span>
          <span class="safe-code">${safeRep}</span>
        `;
        previewList.appendChild(prevLi);
      });
    }

    ({ allowedCount, sanitizedCount, blockedCount } = data);

    if (sumAllow) sumAllow.textContent = `Allowed: ${allowedCount}`;
    if (sumSanitize) sumSanitize.textContent = `Sanitized: ${sanitizedCount}`;
    if (sumBlock) sumBlock.textContent = `Blocked: ${blockedCount}`;

    if (blockedCount > 0) {
      if (statusBanner) {
        statusBanner.textContent = '🔴 TRANSMISSION BLOCKED — PRIVACY POLICY VIOLATION';
        statusBanner.className = 'status-banner blocked';
      }
    } else {
      if (statusBanner) {
        statusBanner.textContent = '🟢 READY FOR SAFE TRANSMISSION';
        statusBanner.className = 'status-banner ready';
      }
    }

    resultsCard.classList.add('active');
  }

  function derivePrivacyPolicy(item) {
    const sensitivity = item.sensitivity || (
      item.role === 'PASSWORD_FIELD' ? 'HIGHLY_SENSITIVE' :
      (item.role === 'EMAIL_FIELD' || item.role === 'PHONE_FIELD') ? 'SENSITIVE' : 'PUBLIC'
    );

    switch (sensitivity) {
      case 'PUBLIC': return { decision: 'ALLOW', reason: 'Non-sensitive structural element.' };
      case 'SENSITIVE': return { decision: 'SANITIZE', reason: 'Sensitive PII data must be sanitized before transmission.' };
      case 'HIGHLY_SENSITIVE': return { decision: 'BLOCK', reason: 'Highly sensitive credential must not be transmitted.' };
      default: return { decision: 'BLOCK', reason: 'Uncertain sensitivity must be blocked by default.' };
    }
  }

  function updateStatusBadge(badgeElem, active) {
    if (!badgeElem) return;
    if (active) {
      badgeElem.classList.add('active');
      badgeElem.classList.remove('rejected');
    } else {
      badgeElem.classList.remove('active');
    }
  }

  function isRestrictedUrl(url) {
    if (!url) return false;
    return (
      url.startsWith('chrome://') ||
      url.startsWith('chrome-extension://') ||
      url.startsWith('edge://') ||
      url.startsWith('about:') ||
      url.startsWith('https://chrome.google.com/webstore') ||
      url.startsWith('https://chromewebstore.google.com/')
    );
  }

  function showError(msg) {
    taskStatus.textContent = 'Task needs attention.';
    if (errorMsg) {
      errorMsg.textContent = msg;
      errorMsg.classList.add('active');
    }
  }

  function hideError() {
    if (errorMsg) {
      errorMsg.textContent = '';
      errorMsg.classList.remove('active');
    }
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // Step 9H: Privacy Receipt Finalizer & UI Renderer
  function finishAndRenderReceipt(status, reasonCode, extra = {}) {
    if (!currentAuditCollector) return;
    const receipt = currentAuditCollector.generateReceipt(status, reasonCode, {
      domElementsCount: currentAnalysisData?.elements.length || 0,
      screenshotCapturedLocally: false,
      networkRequestAttempted,
      ...extra
    });
    lastGeneratedReceipt = receipt;
    renderPrivacyReceiptUI(receipt);
  }

  function renderPrivacyReceiptUI(receipt) {
    if (!receipt || !privacyReceiptCard) return;

    if (receiptStatusBadge) {
      receiptStatusBadge.textContent = receipt.status;
      receiptStatusBadge.className = `decision-pill ${receipt.status === 'COMPLETED' ? 'ALLOW' : (receipt.status === 'BLOCKED' ? 'BLOCK' : 'SANITIZE')}`;
    }

    if (receiptTaskDisplay && receipt.task) {
      receiptTaskDisplay.textContent = receipt.task.safeRepresentation || '-';
    }

    if (receiptPageTitleDisplay && receipt.page) {
      receiptPageTitleDisplay.textContent = receipt.page.sanitizedTitle || '-';
    }

    if (receiptSessionDisplay) {
      receiptSessionDisplay.textContent = receipt.sessionId || '-';
    }

    if (receiptSanitizedImgRow) {
      const isSent = receipt.privacyBoundary && receipt.privacyBoundary.sanitizedVisualTransmitted;
      receiptSanitizedImgRow.textContent = isSent ? '✓ Sanitized Visual: TRANSMITTED' : '✓ Sanitized Visual: NOT TRANSMITTED';
      receiptSanitizedImgRow.style.color = isSent ? '#38bdf8' : '#94a3b8';
    }

    if (receiptGateRow) {
      const dec = (receipt.privacyBoundary && receipt.privacyBoundary.privacyGateDecision) || 'ALLOW';
      receiptGateRow.textContent = `✓ Privacy Gate: ${dec}`;
      receiptGateRow.style.color = dec === 'BLOCK' ? '#f87171' : '#34d399';
    }

    if (receiptExecRow) {
      const isSuccess = receipt.actionExecution && receipt.actionExecution.executionSuccess;
      const count = receipt.actionExecution && receipt.actionExecution.executed ? receipt.actionExecution.executed.length : 0;
      if (receipt.status === 'BLOCKED') {
        receiptExecRow.textContent = '✓ Execution: BLOCKED BY PRIVACY GATE';
        receiptExecRow.style.color = '#f87171';
      } else if (receipt.status === 'USER_INTERVENTION_REQUIRED') {
        receiptExecRow.textContent = '⚠️ Execution: PAUSED FOR USER INTERVENTION';
        receiptExecRow.style.color = '#fb923c';
      } else if (isSuccess) {
        receiptExecRow.textContent = `✓ Execution: ${count} Actions Executed Safely`;
        receiptExecRow.style.color = '#34d399';
      } else {
        receiptExecRow.textContent = '✓ Execution: Incomplete / Skipped';
        receiptExecRow.style.color = '#94a3b8';
      }
    }

    // Performance telemetry
    const perf = receipt.performance || {};
    const visTime = Math.round(((perf.visualPerceptionMs || 0) + (perf.visualRedactionMs || 0)) * 10) / 10;
    if (receiptPerfVisual) receiptPerfVisual.textContent = `${visTime} ms`;
    if (receiptPerfFusion) receiptPerfFusion.textContent = `${perf.contextFusionMs || 0} ms`;
    if (receiptPerfVlm) receiptPerfVlm.textContent = `${perf.vlmReasoningMs || 0} ms`;
    if (receiptPerfTotal) receiptPerfTotal.textContent = `${perf.endToEndTotalMs || 0} ms`;

    privacyReceiptCard.style.display = 'block';
  }

  // Step 9H: Export Event Listeners
  if (downloadReceiptBtn) {
    downloadReceiptBtn.addEventListener('click', () => {
      if (!lastGeneratedReceipt) return;
      const jsonStr = JSON.stringify(lastGeneratedReceipt, null, 2);
      const blob = new Blob([jsonStr], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `aegis-privacy-receipt-${lastGeneratedReceipt.sessionId}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      if (receiptExportFeedback) {
        receiptExportFeedback.textContent = '✓ Safe Privacy Receipt JSON downloaded.';
        receiptExportFeedback.style.display = 'block';
        setTimeout(() => { receiptExportFeedback.style.display = 'none'; }, 3000);
      }
    });
  }

  if (copyReceiptBtn) {
    copyReceiptBtn.addEventListener('click', async () => {
      if (!lastGeneratedReceipt) return;
      try {
        const textReport = (typeof AuditTrailCollector !== 'undefined') ? AuditTrailCollector.toFormattedText(lastGeneratedReceipt) : JSON.stringify(lastGeneratedReceipt, null, 2);
        await navigator.clipboard.writeText(textReport);
        if (receiptExportFeedback) {
          receiptExportFeedback.textContent = '✓ Privacy Receipt summary copied to clipboard.';
          receiptExportFeedback.style.display = 'block';
          setTimeout(() => { receiptExportFeedback.style.display = 'none'; }, 3000);
        }
      } catch (e) {
        console.warn('Clipboard write error:', e);
      }
    });
  }
});
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    prepareSafeRequest
  };
}

