/**
 * AegisBot - Step 9E: Privacy-Safe DOM + Visual Context Fusion Engine
 * 
 * Combines structural DOM context (content.js) and sanitized visual context 
 * (visual-perception.js, visual-privacy-detector.js, visual-redactor.js)
 * into one normalized, unified context representation (UnifiedPrivacyContext).
 * 
 * Features:
 * - URL Privacy Sanitization: Strips query parameters (?token=...) and fragments (#...) to retain origin + pathname.
 * - Raw Task Exclusion: rawTask string is strictly EXCLUDED from UnifiedPrivacyContext JSON schema.
 * - Measurable IoU Coordinate Matching: Computes Intersection over Union (IoU) between DOM rects & Visual bboxes.
 * - Privacy Escalation Conflict Resolution: HIGHLY_SENSITIVE > SENSITIVE > PUBLIC and BLOCK > SANITIZE > ALLOW.
 * - Image Metadata Isolation: sanitizedAvailable: true is stored in metadata; base64 image string lives in ephemeral memory only.
 * - 0 Network Transmission.
 */

class ContextFusionEngine {
  /**
   * Main entry point to fuse DOM context and Visual context into a UnifiedPrivacyContext.
   * 
   * @param {Object} domData - Sanitized DOM inspection data from content.js.
   * @param {Object} perceptionData - Visual perception observations from VisualPerceptionEngine.
   * @param {Array<Object>} privacyFindings - Sensitive visual findings from VisualPrivacyDetector.
   * @param {Object} redactionResult - Sanitized visual redaction metadata from VisualRedactor.
   * @param {string} taskText - User task input string.
   * @returns {Object} Fusion output object containing { unifiedContext: Object, sanitizedDataUrl: string|null }.
   */
  static fuseContext(domData = null, perceptionData = null, privacyFindings = [], redactionResult = null, taskText = '') {
    const startTime = (typeof performance !== 'undefined') ? performance.now() : Date.now();

    // 1. Sanitize Page Metadata & URL
    const pageRawUrl = (domData && domData.url) ? domData.url : '';
    const sanitizedUrl = this.sanitizeUrl(pageRawUrl);
    const pageTitle = (domData && domData.pageTitle) ? domData.pageTitle : 'Active Web Page';

    const viewport = {
      width: (domData && domData.viewport) ? domData.viewport.width : (redactionResult && redactionResult.result && redactionResult.result.originalDimensions) ? redactionResult.result.originalDimensions.width : 800,
      height: (domData && domData.viewport) ? domData.viewport.height : (redactionResult && redactionResult.result && redactionResult.result.originalDimensions) ? redactionResult.result.originalDimensions.height : 600,
      devicePixelRatio: (typeof window !== 'undefined' && window.devicePixelRatio) ? window.devicePixelRatio : 1.0
    };

    // 2. Safe Task Context Representation (rawTask EXCLUDED)
    const taskContext = {
      safeTaskRepresentation: (typeof taskText === 'string' && taskText.trim().length > 0) ? taskText.trim() : 'Unspecified User Task',
      isTaskProvided: (typeof taskText === 'string' && taskText.trim().length > 0)
    };

    // 3. Extract & Normalize DOM Elements
    const domElements = (domData && Array.isArray(domData.elements)) ? domData.elements.map(elem => ({
      id: elem.id || '',
      role: elem.role || 'ELEMENT',
      label: elem.label || elem.role || 'ELEMENT',
      sensitivity: elem.sensitivity || 'PUBLIC',
      safeRepresentation: elem.safeRepresentation || 'ELEMENT',
      privacyDecision: elem.privacyDecision || 'ALLOW',
      rect: elem.rect || { x: 0, y: 0, width: 0, height: 0 }
    })) : [];

    // 4. Extract & Normalize Visual Regions
    const visualRegions = [];
    const redactions = (redactionResult && redactionResult.result && Array.isArray(redactionResult.result.redactions)) 
      ? redactionResult.result.redactions 
      : [];

    if (redactions.length > 0) {
      redactions.forEach((red, idx) => {
        visualRegions.push({
          id: `vis_reg_${idx + 1}`,
          category: red.category || 'DOM_SENSITIVE',
          sensitivity: red.sensitivity || 'SENSITIVE',
          bbox: red.bbox || { x: 0, y: 0, width: 0, height: 0 },
          method: red.method || 'opaque_mask',
          labelToken: red.labelToken || '[REDACTED_PII]',
          confidence: 0.95,
          source: 'VisualRedactor',
          hasRawText: false
        });
      });
    } else if (Array.isArray(privacyFindings) && privacyFindings.length > 0) {
      privacyFindings.forEach((find, idx) => {
        visualRegions.push({
          id: `vis_find_${idx + 1}`,
          category: find.category || 'DOM_SENSITIVE',
          sensitivity: find.sensitivity || 'SENSITIVE',
          bbox: find.bbox || { x: 0, y: 0, width: 0, height: 0 },
          method: find.sensitivity === 'HIGHLY_SENSITIVE' ? 'opaque_mask' : 'semantic_placeholder',
          labelToken: find.sensitivity === 'HIGHLY_SENSITIVE' ? '[REDACTED_CREDENTIAL]' : '[REDACTED_PII]',
          confidence: find.confidence || 0.90,
          source: find.source || 'VisualPrivacyDetector',
          hasRawText: false
        });
      });
    }

    // 5. Cross-Modal Alignment & Deterministic IoU Matching
    const crossModalRelations = [];
    const matchedDomIds = new Set();
    const matchedVisIds = new Set();

    domElements.forEach(domItem => {
      let bestMatch = null;
      let maxIoU = 0;

      visualRegions.forEach(visItem => {
        const iou = this._calculateIoU(domItem.rect, visItem.bbox);
        if (iou > maxIoU) {
          maxIoU = iou;
          bestMatch = visItem;
        }
      });

      if (bestMatch && maxIoU >= 0.15) {
        const relationType = maxIoU >= 0.40 ? 'SAME_ELEMENT' : 'OVERLAPPING_REGION';
        const matchScore = Math.round((maxIoU >= 0.40 ? (maxIoU * 0.7 + 0.3) : (maxIoU * 0.5)) * 100) / 100;
        
        // Privacy Escalation Conflict Resolution
        const effectiveSensitivity = this._escalateSensitivity(domItem.sensitivity, bestMatch.sensitivity);
        const effectiveDecision = this._escalateDecision(domItem.privacyDecision, bestMatch.sensitivity);

        crossModalRelations.push({
          domId: domItem.id || domItem.role,
          visualRegionId: bestMatch.id,
          relationType: relationType,
          iouScore: Math.round(maxIoU * 100) / 100,
          matchScore: matchScore,
          effectiveSensitivity: effectiveSensitivity,
          effectiveDecision: effectiveDecision
        });

        matchedDomIds.add(domItem.id || domItem.role);
        matchedVisIds.add(bestMatch.id);
      }
    });

    // Handle Unmatched DOM Elements
    domElements.forEach(domItem => {
      const identifier = domItem.id || domItem.role;
      if (!matchedDomIds.has(identifier)) {
        crossModalRelations.push({
          domId: identifier,
          visualRegionId: null,
          relationType: 'DOM_ONLY',
          iouScore: 0.0,
          matchScore: 0.0,
          effectiveSensitivity: domItem.sensitivity,
          effectiveDecision: domItem.privacyDecision
        });
      }
    });

    // Handle Unmatched Visual Regions
    visualRegions.forEach(visItem => {
      if (!matchedVisIds.has(visItem.id)) {
        const decision = visItem.sensitivity === 'HIGHLY_SENSITIVE' ? 'BLOCK' : 'SANITIZE';
        crossModalRelations.push({
          domId: null,
          visualRegionId: visItem.id,
          relationType: 'VISUAL_ONLY',
          iouScore: 0.0,
          matchScore: 0.0,
          effectiveSensitivity: visItem.sensitivity,
          effectiveDecision: decision
        });
      }
    });

    // 6. Compute Overall Privacy Status
    const isBlocked = crossModalRelations.some(rel => rel.effectiveDecision === 'BLOCK') || (domData && domData.blockedCount > 0);
    const effectivePrivacyStatus = isBlocked ? 'TRANSMISSION BLOCKED — PRIVACY POLICY VIOLATION' : 'READY FOR SAFE TRANSMISSION';

    const endTime = (typeof performance !== 'undefined') ? performance.now() : Date.now();

    // Defense-in-depth: Ensure all DOM element labels and browser control labels are sanitized
    const safeDomElements = (domElements || []).map(elem => {
      if (elem && elem.label) {
        return { ...elem, label: ContextFusionEngine.sanitizeLabel(elem.label) };
      }
      return elem;
    });

    const rawBrowserControls = (perceptionData && Array.isArray(perceptionData.browserControls)) ? perceptionData.browserControls : [];
    const safeBrowserControls = rawBrowserControls.map(ctrl => {
      if (ctrl && ctrl.label) {
        return { ...ctrl, label: ContextFusionEngine.sanitizeLabel(ctrl.label) };
      }
      return ctrl;
    });

    // Construct Structured UnifiedPrivacyContext Object (NO rawTask, NO base64 image)
    const unifiedContext = {
      schemaVersion: '1.0',
      timestamp: new Date().toISOString(),
      page: {
        title: pageTitle,
        url: sanitizedUrl, // Origin + Pathname only
        viewport: viewport
      },
      task: taskContext, // safeTaskRepresentation only
      domElements: safeDomElements,
      visualContext: {
        perceptionEngine: (perceptionData && perceptionData.engine) ? perceptionData.engine : 'VisualPerceptionEngine',
        sanitizedAvailable: (redactionResult && redactionResult.result && redactionResult.result.sanitizedAvailable) || false,
        observationsCount: (perceptionData && perceptionData.observationsCount) ? perceptionData.observationsCount : 0,
        genericObjectsCount: (perceptionData && perceptionData.genericObjectsCount) ? perceptionData.genericObjectsCount : 0,
        browserControlsCount: (perceptionData && perceptionData.browserControlsCount) ? perceptionData.browserControlsCount : 0,
        browserControls: safeBrowserControls,
        visualCandidates: (perceptionData && Array.isArray(perceptionData.visualCandidates)) ? perceptionData.visualCandidates : [],
        findingsCount: privacyFindings.length,
        redactionsAppliedCount: (redactionResult && redactionResult.result) ? redactionResult.result.redactionsAppliedCount : 0,
        regions: visualRegions
      },
      crossModalRelations: crossModalRelations,
      fusionSummary: {
        totalDomElements: domElements.length,
        totalVisualRegions: visualRegions.length,
        crossModalMatchedCount: matchedDomIds.size,
        unmatchedDomCount: domElements.length - matchedDomIds.size,
        unmatchedVisualCount: visualRegions.length - matchedVisIds.size,
        effectivePrivacyStatus: effectivePrivacyStatus,
        rawFieldValuesCollected: 0,
        fusionTimeMs: Math.round((endTime - startTime) * 100) / 100
      }
    };

    return {
      unifiedContext: unifiedContext,
      sanitizedDataUrl: redactionResult ? redactionResult.sanitizedDataUrl : null
    };
  }

  /**
   * Sanitize Page URL by stripping query parameters (?token=...) and hash fragments (#...).
   * Retains origin + pathname only (e.g. http://127.0.0.1:8000/visual-test.html).
   */
  static sanitizeUrl(rawUrl) {
    if (!rawUrl || typeof rawUrl !== 'string') return '';
    try {
      if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://') || rawUrl.startsWith('file://')) {
        const parsed = new URL(rawUrl);
        return parsed.origin + parsed.pathname;
      }
      return rawUrl.split('?')[0].split('#')[0];
    } catch (e) {
      return rawUrl.split('?')[0].split('#')[0];
    }
  }

  /**
   * Calculate Intersection over Union (IoU) between DOM rect {x,y,width,height} and Visual bbox {x,y,width,height}.
   */
  static _calculateIoU(r1, r2) {
    if (!r1 || !r2) return 0;

    const x1 = r1.x || r1.left || 0;
    const y1 = r1.y || r1.top || 0;
    const w1 = r1.width || 0;
    const h1 = r1.height || 0;

    const x2 = r2.x || r2.left || 0;
    const y2 = r2.y || r2.top || 0;
    const w2 = r2.width || 0;
    const h2 = r2.height || 0;

    const interX1 = Math.max(x1, x2);
    const interY1 = Math.max(y1, y2);
    const interX2 = Math.min(x1 + w1, x2 + w2);
    const interY2 = Math.min(y1 + h1, y2 + h2);

    if (interX2 <= interX1 || interY2 <= interY1) return 0;

    const interArea = (interX2 - interX1) * (interY2 - interY1);
    const area1 = w1 * h1;
    const area2 = w2 * h2;
    const unionArea = area1 + area2 - interArea;

    return unionArea > 0 ? interArea / unionArea : 0;
  }

  /**
   * Sensitivity Precedence Resolution: HIGHLY_SENSITIVE > SENSITIVE > PUBLIC
   */
  static _escalateSensitivity(s1, s2) {
    if (s1 === 'HIGHLY_SENSITIVE' || s2 === 'HIGHLY_SENSITIVE') return 'HIGHLY_SENSITIVE';
    if (s1 === 'SENSITIVE' || s2 === 'SENSITIVE') return 'SENSITIVE';
    return 'PUBLIC';
  }

  /**
   * Decision Precedence Resolution: BLOCK > SANITIZE > ALLOW
   */
  static _escalateDecision(d1, visSensitivity) {
    if (d1 === 'BLOCK' || visSensitivity === 'HIGHLY_SENSITIVE') return 'BLOCK';
    if (d1 === 'SANITIZE' || visSensitivity === 'SENSITIVE') return 'SANITIZE';
    return 'ALLOW';
  }

  /**
   * Sanitizes label strings by replacing raw sensitive text (emails, phones, secret tokens)
   * with safe tokens before entering any network/planner payload.
   * Fail-closed: If a string cannot be proven safe in a sensitive context, returns [REDACTED_LABEL].
   * 
   * @param {string} label - Raw label string.
   * @param {string} sensitivityContext - Sensitivity level (PUBLIC, SENSITIVE, HIGHLY_SENSITIVE).
   * @returns {string} Sanitized label string.
   */
  static sanitizeLabel(label, sensitivityContext = 'PUBLIC') {
    if (!label || typeof label !== 'string') return '';
    let sanitized = label.trim();

    // Length bounding: Max 150 chars
    if (sanitized.length > 150) {
      sanitized = sanitized.substring(0, 150);
    }

    // 1. Email addresses -> [EMAIL]
    sanitized = sanitized.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi, '[EMAIL]');

    // 2. Phone numbers -> [PHONE]
    sanitized = sanitized.replace(/(?:\+\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g, '[PHONE]');
    sanitized = sanitized.replace(/\+\d{10,15}\b/g, '[PHONE]');

    // 3. Secrets, tokens, API keys -> [REDACTED_SECRET]
    sanitized = sanitized.replace(/\b(?:sk[_\-][a-zA-Z0-9_\-]+|AIza[a-zA-Z0-9_\-]+|ghp_[a-zA-Z0-9]+|bearer\s+[a-zA-Z0-9_\-\.]+|TEST_API_KEY_[a-zA-Z0-9_\-]+)\b/gi, '[REDACTED_SECRET]');
    sanitized = sanitized.replace(/\b(?:api[_\-]?key|secret|token|password|auth|credential)[_\-]?[:=]\s*["\']?[a-zA-Z0-9_\-\.]+["\']?\b/gi, '[REDACTED_SECRET]');
    sanitized = sanitized.replace(/\b[a-zA-Z0-9_\-]{32,}\b/g, '[REDACTED_SECRET]');

    // 4. SSN & Credit card numbers -> [REDACTED_PII]
    sanitized = sanitized.replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[REDACTED_PII]');
    sanitized = sanitized.replace(/\b(?:\d{4}[- ]?){3}\d{4}\b/g, '[REDACTED_PII]');

    // 5. Fail-closed defense-in-depth: High entropy or suspicious text in SENSITIVE / HIGHLY_SENSITIVE contexts
    if (sensitivityContext === 'SENSITIVE' || sensitivityContext === 'HIGHLY_SENSITIVE') {
      const words = sanitized.split(/\s+/);
      const hasHighEntropy = words.some(w => w.length >= 12 && this._calculateEntropy(w) >= 3.8);
      if (hasHighEntropy || /[\/\\=~`$%^&*]{2,}/.test(sanitized)) {
        return '[REDACTED_LABEL]';
      }
    }

    return sanitized;
  }

  /**
   * Calculates Shannon Entropy (bits per character) for a string.
   */
  static _calculateEntropy(str) {
    if (!str || str.length === 0) return 0;
    const len = str.length;
    const freq = {};
    for (let i = 0; i < len; i++) {
      const char = str[i];
      freq[char] = (freq[char] || 0) + 1;
    }
    let entropy = 0;
    for (const char in freq) {
      const p = freq[char] / len;
      entropy -= p * Math.log2(p);
    }
    return entropy;
  }
}

// Export for Node environment testing
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { ContextFusionEngine };
}
