/**
 * AegisBot - Transformers.js Module Loader
 * Loads local transformers.min.js ES module and binds exports to window.transformers
 * for browser extension popup execution under Manifest V3 CSP.
 */

import * as transformers from './transformers.min.js';

if (typeof window !== 'undefined') {
  window.transformers = transformers;
  console.log('[LOCAL-VISION] Transformers.js module loaded successfully into window.transformers');
}
