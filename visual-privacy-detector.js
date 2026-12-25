/**
 * AegisBot - Step 9C: Local Visual Sensitive-Data Detector
 * 
 * Provides 100% browser-local on-device detection of sensitive visual content (PII, credentials, API keys)
 * from browser screenshots.
 * 
 * Features:
 * - Ephemeral WASM OCR (Tesseract.js when present) for transient pattern matching in local memory only.
 * - Non-OCR DOM Visual Geometry Cross-Validation Engine as standard robust fallback.
 * - Enforces zero raw text retention (`hasRawText: false`). Raw OCR strings are immediately discarded.
 * - Bounding box schema suitable for UI overlay highlighting (Red for Highly Sensitive, Amber for Sensitive).
 */

class VisualPrivacyDetector {
  /**
   * Sensitive text pattern definitions for ephemeral regex evaluation.
   * Ordered from most specific (API keys, credentials) to general (email, phone).
   */
  static PATTERNS = [
    {
      category: 'API_KEY',
      sensitivity: 'HIGHLY_SENSITIVE',
      regex: /(?:sk_live_|sk_test_|pk_live_|pk_test_|AIzaSy|ghp_|glpat-)[0-9a-zA-Z_-]{10,}/g
    },
    {
      category: 'CREDENTIAL',
      sensitivity: 'HIGHLY_SENSITIVE',
      regex: /(?:password|passwd|pwd|secret|auth_token|token|ssn|social_security|credit_card)\s*[:=]\s*\S+/gi
    },
    {
      category: 'EMAIL',
      sensitivity: 'SENSITIVE',
      regex: /\b[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}\b/gi
    },
    {
      category: 'PHONE',
      sensitivity: 'SENSITIVE',
      regex: /\b(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g
    }
  ];

  /**
   * Main entry point to detect sensitive visual regions from image dataUrl and DOM context.
   * 
   * @param {string} dataUrl - Image data URL (base64 PNG/JPEG screenshot).
   * @param {Object} domContext - AegisBot DOM understanding context.
   * @returns {Promise<Array<Object>>} Array of safe visual privacy finding objects.
   */
  static async detectSensitiveRegions(dataUrl, domContext = null) {
    const findings = [];

    // 1. Try Ephemeral Tesseract WASM OCR if Tesseract library is loaded globally
    if (typeof Tesseract !== 'undefined' && Tesseract.recognize) {
      try {
        const ocrFindings = await this._runTesseractOcr(dataUrl);
        findings.push(...ocrFindings);
      } catch (err) {
        console.warn('[LOCAL-PRIVACY] Tesseract.js OCR unavailable or failed, utilizing fallback geometry engine:', err.message || err);
      }
    }

    // 2. Run Fallback Non-OCR DOM Visual Geometry Cross-Validation Engine
    const domFindings = this._runDomGeometryFallback(domContext);
    
    // Merge findings avoiding exact duplicate bounding boxes
    for (const df of domFindings) {
      const isDuplicate = findings.some(f => 
        Math.abs(f.bbox.x - df.bbox.x) < 15 && 
        Math.abs(f.bbox.y - df.bbox.y) < 15
      );
      if (!isDuplicate) {
        findings.push(df);
      }
    }

    // 3. Strict Privacy Validation: Ensure hasRawText is strictly false across all returned findings
    return findings.map(item => ({
      category: item.category,
      sensitivity: item.sensitivity,
      bbox: item.bbox,
      confidence: item.confidence,
      source: item.source,
      hasRawText: false // STRICT PRIVACY GUARANTEE: NEVER LEAK RAW TEXT
    }));
  }

  /**
   * Internal helper: Ephemeral Tesseract OCR scanning.
   * Processes OCR text line-by-line / word-by-word in ephemeral scope, evaluates regexes,
   * extracts bounding boxes, and discards all raw OCR strings.
   */
  static async _runTesseractOcr(dataUrl) {
    const findings = [];
    const result = await Tesseract.recognize(dataUrl, 'eng', {
      logger: () => {} // Silent logging
    });

    if (!result || !result.data || !result.data.words) {
      return findings;
    }

    for (const word of result.data.words) {
      // Ephemeral text string evaluation
      const ephemeralText = word.text;
      if (!ephemeralText || ephemeralText.trim().length < 3) continue;

      for (const pattern of this.PATTERNS) {
        pattern.regex.lastIndex = 0; // Reset regex state
        if (pattern.regex.test(ephemeralText)) {
          findings.push({
            category: pattern.category,
            sensitivity: pattern.sensitivity,
            bbox: {
              x: Math.round(word.bbox.x0),
              y: Math.round(word.bbox.y0),
              width: Math.round(word.bbox.x1 - word.bbox.x0),
              height: Math.round(word.bbox.y1 - word.bbox.y0)
            },
            confidence: Math.round((word.confidence || 90) / 100 * 100) / 100,
            source: 'Tesseract_WASM_OCR'
          });
          break; // Matched first applicable category for this word bbox
        }
      }
    }

    return findings;
  }

  /**
   * Internal helper: Non-OCR DOM Visual Geometry Cross-Validation Engine.
   * Maps visual bounding boxes of sensitive DOM elements (inputs, passwords, masked values)
   * into visual findings WITHOUT reading image text.
   */
  static _runDomGeometryFallback(domContext) {
    const findings = [];
    if (!domContext || !domContext.elements) return findings;

    for (const elem of domContext.elements) {
      const sensitivity = elem.sensitivity || elem.privacyClassification;
      if (sensitivity === 'HIGHLY_SENSITIVE' || sensitivity === 'SENSITIVE' || elem.isPassword || elem.isInput) {
        if (elem.rect && elem.rect.width > 0 && elem.rect.height > 0) {
          const category = elem.isPassword || sensitivity === 'HIGHLY_SENSITIVE' 
            ? 'CREDENTIAL' 
            : (elem.inputType === 'email' ? 'EMAIL' : 'DOM_SENSITIVE');

          findings.push({
            category: category,
            sensitivity: sensitivity === 'HIGHLY_SENSITIVE' || elem.isPassword ? 'HIGHLY_SENSITIVE' : 'SENSITIVE',
            bbox: {
              x: Math.round(elem.rect.x || elem.rect.left || 0),
              y: Math.round(elem.rect.y || elem.rect.top || 0),
              width: Math.round(elem.rect.width || 0),
              height: Math.round(elem.rect.height || 0)
            },
            confidence: 0.95,
            source: 'DOM_Geometry_CrossVal'
          });
        }
      }
    }

    return findings;
  }
}

// Export for Node environment testing if applicable
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { VisualPrivacyDetector };
}
