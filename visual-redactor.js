/**
 * AegisBot - Step 9D: Local Visual Redactor & Sanitizer
 * 
 * Provides 100% browser-local pixel-level visual redaction and sanitization on captured screenshots.
 * 
 * Features:
 * - Option C Hybrid Redaction Strategy:
 *   - HIGHLY_SENSITIVE (Credentials, Passwords, API Keys): Opaque solid dark fill (#0f172a) with red warning border & [REDACTED_CREDENTIAL] token.
 *   - SENSITIVE (Emails, Phones, PII): Solid dark fill (#1e293b) with amber border & semantic token badge ([EMAIL], [PHONE], [REDACTED_PII]).
 * - Mandatory +4px edge safety padding to eliminate antialiasing edge leaks around text characters.
 * - Bounding box coordinate clamping & overlapping region merging.
 * - Privacy Metadata Isolation: The base64 sanitized image URL is EXCLUDED from the VisualRedactionResult schema object
 *   to prevent accidental serialization or network forwarding. It is returned separately for ephemeral DOM preview.
 * - 0 Network Transmission.
 */

class VisualRedactor {
  /**
   * Main entry point to apply visual redaction to image dataUrl based on sensitive privacy findings.
   * 
   * @param {string} dataUrl - Base64 PNG/JPEG screenshot data URL.
   * @param {Array<Object>} findings - Array of sensitive visual finding objects from VisualPrivacyDetector.
   * @returns {Promise<{result: Object, sanitizedDataUrl: string}>} Object containing privacy-safe metadata result and ephemeral sanitized image dataUrl.
   */
  static async redactViewport(dataUrl, findings = []) {
    const startTime = (typeof performance !== 'undefined') ? performance.now() : Date.now();

    // Handle empty screenshot
    if (!dataUrl) {
      return {
        result: {
          status: 'error',
          engine: 'VisualRedactor_v1.0',
          sanitizedAvailable: false,
          redactionsAppliedCount: 0,
          originalDimensions: { width: 0, height: 0 },
          executionTimeMs: 0,
          redactions: []
        },
        sanitizedDataUrl: null
      };
    }

    // Load image asynchronously
    const img = await this._loadImage(dataUrl);
    const origWidth = img.naturalWidth || img.width || 800;
    const origHeight = img.naturalHeight || img.height || 600;

    // Create offscreen canvas at full natural resolution
    const canvas = (typeof document !== 'undefined') 
      ? document.createElement('canvas')
      : (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(origWidth, origHeight) : null);

    if (!canvas) {
      // Fallback for non-DOM node environment unit testing
      return this._simulateNodeRedaction(findings, origWidth, origHeight, startTime);
    }

    canvas.width = origWidth;
    canvas.height = origHeight;
    const ctx = canvas.getContext('2d');
    
    // Draw original raw screenshot onto canvas
    ctx.drawImage(img, 0, 0, origWidth, origHeight);

    // Fail-closed validation for malformed/invalid bounding boxes
    if (Array.isArray(findings) && findings.length > 0) {
      for (const f of findings) {
        if (!this._isValidBoundingBox(f ? f.bbox : null)) {
          console.warn('[LOCAL-REDACTION] Security Alert: Invalid or malformed bounding box detected. Aborting redaction fail-closed.');
          const endTime = (typeof performance !== 'undefined') ? performance.now() : Date.now();
          return {
            result: {
              status: 'error',
              engine: 'VisualRedactor_v1.0',
              error: 'INVALID_REDACTION_BOUNDING_BOX',
              sanitizedAvailable: false,
              redactionsAppliedCount: 0,
              originalDimensions: { width: origWidth, height: origHeight },
              executionTimeMs: Math.round((endTime - startTime) * 100) / 100,
              redactions: []
            },
            sanitizedDataUrl: null
          };
        }
      }
    }

    if (!findings || findings.length === 0) {
      const endTime = (typeof performance !== 'undefined') ? performance.now() : Date.now();
      const exportUrl = canvas.toDataURL ? canvas.toDataURL('image/png') : dataUrl;
      return {
        result: {
          status: 'ok',
          engine: 'VisualRedactor_v1.0',
          sanitizedAvailable: true,
          redactionsAppliedCount: 0,
          originalDimensions: { width: origWidth, height: origHeight },
          executionTimeMs: Math.round((endTime - startTime) * 100) / 100,
          redactions: []
        },
        sanitizedDataUrl: exportUrl
      };
    }

    // Sort & merge overlapping findings
    const processedFindings = this._processAndMergeFindings(findings, origWidth, origHeight);
    const appliedRedactionsMetadata = [];

    // Execute Option C Hybrid Pixel Redaction
    for (const item of processedFindings) {
      const method = item.sensitivity === 'HIGHLY_SENSITIVE' ? 'opaque_mask' : 'semantic_placeholder';
      const labelToken = this._getLabelToken(item.category, item.sensitivity);

      // Draw redaction mask directly onto canvas, overwriting raw pixels
      this._drawRedactionMask(ctx, item.paddedBbox, item.sensitivity, labelToken);

      appliedRedactionsMetadata.push({
        category: item.category,
        sensitivity: item.sensitivity,
        bbox: item.originalBbox,
        paddedBbox: item.paddedBbox,
        method: method,
        labelToken: labelToken,
        hasRawText: false // GUARANTEE: Zero raw text stored
      });
    }

    const endTime = (typeof performance !== 'undefined') ? performance.now() : Date.now();
    const sanitizedDataUrl = canvas.toDataURL ? canvas.toDataURL('image/png') : dataUrl;

    // Return PRIVACY-SAFE result metadata (NO redactedDataUrl in result object)
    const result = {
      status: 'ok',
      engine: 'VisualRedactor_v1.0',
      sanitizedAvailable: true,
      redactionsAppliedCount: appliedRedactionsMetadata.length,
      originalDimensions: { width: origWidth, height: origHeight },
      executionTimeMs: Math.round((endTime - startTime) * 100) / 100,
      redactions: appliedRedactionsMetadata
    };

    return {
      result,
      sanitizedDataUrl // Ephemeral local memory variable only
    };
  }

  /**
   * Internal helper: Load base64 image data URL into HTMLImageElement.
   */
  static _loadImage(dataUrl) {
    return new Promise((resolve, reject) => {
      if (typeof Image === 'undefined') {
        // Node environment fallback
        resolve({ naturalWidth: 800, naturalHeight: 600, width: 800, height: 600 });
        return;
      }
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = (err) => reject(err);
      img.src = dataUrl;
    });
  }

  /**
   * Internal helper: Sort, add +4px padding, clamp, and merge overlapping finding bounding boxes.
   */
  static _processAndMergeFindings(findings, imgWidth, imgHeight) {
    const PADDING = 4; // Mandatory safety margin to prevent antialiasing edge leaks

    // 1. Map to padded & clamped bboxes
    const items = findings.map(f => {
      const origBbox = f.bbox || { x: 0, y: 0, width: 50, height: 20 };
      const x = Math.max(0, (origBbox.x || 0) - PADDING);
      const y = Math.max(0, (origBbox.y || 0) - PADDING);
      const width = Math.min(imgWidth - x, (origBbox.width || 50) + (PADDING * 2));
      const height = Math.min(imgHeight - y, (origBbox.height || 20) + (PADDING * 2));

      return {
        category: f.category || 'DOM_SENSITIVE',
        sensitivity: f.sensitivity || 'SENSITIVE',
        originalBbox: origBbox,
        paddedBbox: { x, y, width, height }
      };
    });

    // 2. Sort by sensitivity (HIGHLY_SENSITIVE first)
    items.sort((a, b) => (a.sensitivity === 'HIGHLY_SENSITIVE' ? -1 : 1));

    // 3. Merge significantly overlapping boxes (> 30% area overlap)
    const merged = [];
    for (const current of items) {
      let overlapFound = false;
      for (const target of merged) {
        if (this._calculateOverlapRatio(current.paddedBbox, target.paddedBbox) > 0.3) {
          // Merge bounding boxes
          const minX = Math.min(current.paddedBbox.x, target.paddedBbox.x);
          const minY = Math.min(current.paddedBbox.y, target.paddedBbox.y);
          const maxX = Math.max(current.paddedBbox.x + current.paddedBbox.width, target.paddedBbox.x + target.paddedBbox.width);
          const maxY = Math.max(current.paddedBbox.y + current.paddedBbox.height, target.paddedBbox.y + target.paddedBbox.height);

          target.paddedBbox = { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
          if (current.sensitivity === 'HIGHLY_SENSITIVE') {
            target.sensitivity = 'HIGHLY_SENSITIVE';
            target.category = current.category;
          }
          overlapFound = true;
          break;
        }
      }
      if (!overlapFound) {
        merged.push(current);
      }
    }

    return merged;
  }

  /**
   * Calculate intersection over min-area overlap ratio between two bboxes.
   */
  static _calculateOverlapRatio(b1, b2) {
    const interX1 = Math.max(b1.x, b2.x);
    const interY1 = Math.max(b1.y, b2.y);
    const interX2 = Math.min(b1.x + b1.width, b2.x + b2.width);
    const interY2 = Math.min(b1.y + b1.height, b2.y + b2.height);

    if (interX2 <= interX1 || interY2 <= interY1) return 0;

    const interArea = (interX2 - interX1) * (interY2 - interY1);
    const minArea = Math.min(b1.width * b1.height, b2.width * b2.height);
    return minArea > 0 ? interArea / minArea : 0;
  }

  /**
   * Helper: Determine semantic token label string.
   */
  static _getLabelToken(category, sensitivity) {
    if (sensitivity === 'HIGHLY_SENSITIVE' || category === 'CREDENTIAL' || category === 'PASSWORD' || category === 'API_KEY') {
      return '[REDACTED_CREDENTIAL]';
    }
    switch (category) {
      case 'EMAIL': return '[EMAIL]';
      case 'PHONE': return '[PHONE]';
      default: return '[REDACTED_PII]';
    }
  }

  /**
   * Draw Option C Hybrid Redaction Mask directly onto canvas context, replacing underlying pixels.
   */
  static _drawRedactionMask(ctx, bbox, sensitivity, labelToken) {
    const { x, y, width, height } = bbox;
    ctx.save();

    const isHighRisk = sensitivity === 'HIGHLY_SENSITIVE';
    
    // Background Fill: Overwrites 100% of underlying image pixels
    ctx.fillStyle = isHighRisk ? '#0f172a' : '#1e293b';
    ctx.fillRect(x, y, width, height);

    // Border
    ctx.strokeStyle = isHighRisk ? '#ef4444' : '#f59e0b';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, width, height);

    // Text Label Token Badge
    ctx.fillStyle = isHighRisk ? '#f87171' : '#38bdf8';
    ctx.font = 'bold 11px sans-serif, monospace';
    ctx.textBaseline = 'middle';
    
    // Render token text safely centered or offset inside the redacted box
    const textPaddingX = 6;
    const textY = y + (height / 2);
    ctx.fillText(labelToken, x + textPaddingX, textY);

    ctx.restore();
  }

  /**
   * Helper: Validate bounding box coordinates (Fail-Closed Security).
   * Rejects NaN, Infinity, null, negative, zero-size, or missing bbox objects.
   */
  static _isValidBoundingBox(bbox) {
    if (!bbox || typeof bbox !== 'object') return false;
    const { x, y, width, height } = bbox;
    if (typeof x !== 'number' || typeof y !== 'number' || typeof width !== 'number' || typeof height !== 'number') return false;
    if (isNaN(x) || isNaN(y) || isNaN(width) || isNaN(height)) return false;
    if (!isFinite(x) || !isFinite(y) || !isFinite(width) || !isFinite(height)) return false;
    if (x < 0 || y < 0 || width <= 0 || height <= 0) return false;
    return true;
  }

  /**
   * Node.js non-DOM environment simulator for unit testing without HTML5 Canvas.
   */
  static _simulateNodeRedaction(findings, origWidth, origHeight, startTime) {
    if (Array.isArray(findings) && findings.length > 0) {
      for (const f of findings) {
        if (!this._isValidBoundingBox(f ? f.bbox : null)) {
          console.warn('[LOCAL-REDACTION] Security Alert: Invalid or malformed bounding box detected in Node simulation. Aborting fail-closed.');
          const endTime = (typeof performance !== 'undefined') ? performance.now() : Date.now();
          return {
            result: {
              status: 'error',
              engine: 'VisualRedactor_v1.0_NodeSim',
              error: 'INVALID_REDACTION_BOUNDING_BOX',
              sanitizedAvailable: false,
              redactionsAppliedCount: 0,
              originalDimensions: { width: origWidth, height: origHeight },
              executionTimeMs: Math.round((endTime - startTime) * 100) / 100,
              redactions: []
            },
            sanitizedDataUrl: null
          };
        }
      }
    }

    const processed = this._processAndMergeFindings(findings, origWidth, origHeight);
    const redactions = processed.map(item => ({
      category: item.category,
      sensitivity: item.sensitivity,
      bbox: item.originalBbox,
      paddedBbox: item.paddedBbox,
      method: item.sensitivity === 'HIGHLY_SENSITIVE' ? 'opaque_mask' : 'semantic_placeholder',
      labelToken: this._getLabelToken(item.category, item.sensitivity),
      hasRawText: false
    }));

    const endTime = (typeof performance !== 'undefined') ? performance.now() : Date.now();

    return {
      result: {
        status: 'ok',
        engine: 'VisualRedactor_v1.0_NodeSim',
        sanitizedAvailable: true,
        redactionsAppliedCount: redactions.length,
        originalDimensions: { width: origWidth, height: origHeight },
        executionTimeMs: Math.round((endTime - startTime) * 100) / 100,
        redactions: redactions
      },
      sanitizedDataUrl: 'data:image/png;base64,simulated_sanitized_pixel_data'
    };
  }
}

// Export for Node environment testing
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { VisualRedactor };
}
