/**
 * AegisBot - Content Script (Step 8A: Real LLM-Based Task Planner & Local Browser Execution)
 * Handles DOM inspection, local sensitivity classification, local sanitization,
 * and a CONTROLLED LOCAL ACTION EXECUTOR for structured LLM actions (CLICK, FOCUS, SCROLL).
 * 
 * STRICT PRIVACY & SECURITY GUARANTEES:
 * - NO element values (elem.value) or user-typed text are read, stored, or transmitted.
 * - NO arbitrary JavaScript execution or eval() is used.
 * - Actions are strictly validated against an allowlist of action types and real DOM elements.
 * - Original webpage DOM remains unaltered during inspection.
 */

(() => {
  console.log('[AegisBot ContentScript] Step 8A LLM Action Executor initialized.');

  let activeSnapshot = null;
  const desktopDemoUrl = 'http://127.0.0.1:8000/demo/agent-test.html';

  // Listen for inspection & execution requests from the extension.
  if (typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message.action === 'AEGIS_INSPECT_PAGE') {
        try {
          console.log('[AegisBot ContentScript] Received AEGIS_INSPECT_PAGE request.');
          if (!['http:', 'https:'].includes(location.protocol)) {
            sendResponse({ success: false, error: 'AegisBot tasks are available on HTTP and HTTPS pages.' });
            return true;
          }
          if (message.expectedUrl && location.href !== message.expectedUrl) {
            sendResponse({ success: false, error: 'The approved demo page changed.' });
            return true;
          }
          activeSnapshot = { id: crypto.randomUUID(), url: location.href, targets: new Map() };
          if (message.expectedUrl === desktopDemoUrl) {
            const output = document.getElementById('result');
            activeSnapshot.demoOutput = output;
            activeSnapshot.demoSearchCount = Number(output?.dataset.searchCount);
          }
          const pageAnalysis = analyzePageStructureAndPrivacyGate(activeSnapshot);
          console.log('[LOCAL] Sanitized context generated');
          sendResponse({ success: true, data: pageAnalysis });
        } catch (err) {
          console.error('[AegisBot ContentScript] Error during Privacy Gate evaluation:', err);
          sendResponse({ success: false, error: err.toString() });
        }
        return true;
      }

      if (message.action === 'AEGIS_VERIFY_DEMO_SEARCH') {
        const output = activeSnapshot?.demoOutput;
        const verified = Boolean(
          location.href === desktopDemoUrl && activeSnapshot?.id === message.snapshotId &&
          output && output === document.getElementById('result') &&
          Number.isSafeInteger(activeSnapshot.demoSearchCount) &&
          Number(output.dataset.searchCount) === activeSnapshot.demoSearchCount + 1 &&
          typeof message.query === 'string' && output.textContent === `Search executed for: ${message.query}`
        );
        sendResponse({ verified });
        return true;
      }

      if (message.action === 'AEGIS_EXECUTE_ACTION') {
        try {
          if (!activeSnapshot || message.snapshotId !== activeSnapshot.id || location.href !== activeSnapshot.url) {
            sendResponse({ success: false, code: 'PAGE_CHANGED', reason: 'The page changed. Send a new task to inspect it again.' });
            return true;
          }
          if (hasHumanChallenge()) {
            sendResponse({ success: false, code: 'HUMAN_VERIFICATION', reason: 'Complete the verification on the website, then send your task again.' });
            return true;
          }
          const executionResult = executeControlledAction(message.payload, activeSnapshot.targets);
          if (executionResult.result?.navigationStarted) activeSnapshot = null;
          sendResponse(executionResult);
        } catch (err) {
          console.error('[AegisBot ContentScript] Error executing action:', err);
          sendResponse({ success: false, reason: err.toString() });
        }
        return true;
      }
    });
  }

  /**
   * Controlled Local Action Executor
   * Validates target locally before execution. Allowlist: CLICK, SCROLL, FOCUS.
   */
  function executeControlledAction(actionPayload, inspectedTargets = null) {
    if (!actionPayload || !actionPayload.type) {
      console.warn('[AegisBot Executor] Action rejected: Missing type or target specification.');
      return { success: false, reason: 'Invalid action payload structure' };
    }

    const { type, target } = actionPayload;
    const targetId = target?.id;

    // 1. Allowlist Action Type Check
    const allowedActionTypes = ['CLICK', 'SCROLL', 'FOCUS', 'TYPE', 'NONE'];
    if (!allowedActionTypes.includes(type)) {
      console.warn(`[AegisBot Executor] Action rejected: Action type '${type}' is not allowlisted.`);
      return { success: false, reason: `Action type '${type}' not allowed` };
    }

    if (type === 'NONE') {
      console.log(`[AegisBot Executor] ACTION NONE: ${actionPayload.reason || 'No operation requested.'}`);
      return {
        success: true,
        result: {
          status: 'executed',
          action: 'NONE',
          reason: actionPayload.reason || 'No action needed'
        }
      };
    }

    if (type === 'SCROLL' && !targetId) {
      const { direction, amount } = actionPayload;
      if (!['UP', 'DOWN'].includes(direction) || !Number.isInteger(amount) || amount < 50 || amount > 5000) {
        return { success: false, reason: 'Invalid scroll direction or distance.' };
      }
      window.scrollBy({ top: direction === 'UP' ? -amount : amount, behavior: 'instant' });
      return { success: true, result: { action: 'SCROLL' } };
    }

    // 2. Validate Target Element Existence by ID (No arbitrary CSS selectors)
    if (!targetId) {
      console.warn('[AegisBot Executor] Action rejected: Missing target ID.');
      return { success: false, reason: 'Target ID required' };
    }

    const inspected = inspectedTargets?.get(targetId);
    const targetElem = inspectedTargets ? inspected?.element : document.getElementById(targetId);
    if (!targetElem) {
      console.warn(`[AegisBot Executor] Action rejected: Element with ID '${targetId}' not found on page.`);
      return { success: false, code: 'TARGET_NOT_FOUND', reason: `Target element #${targetId} not found on page` };
    }
    if (inspected && inspected.signature !== targetSignature(targetElem)) {
      return { success: false, code: 'TARGET_CHANGED', reason: 'The control changed after inspection. Send a new task.' };
    }

    // 2a. Live DOM Revalidation: isConnected check (Target must not be stale / detached)
    if (typeof targetElem.isConnected === 'boolean' && !targetElem.isConnected) {
      console.warn(`[AegisBot Executor] Action rejected: Element #${targetId} is detached from document (TARGET_STALE).`);
      return { success: false, code: 'TARGET_STALE', reason: `Target element #${targetId} is detached from the active document (TARGET_STALE)` };
    }

    // 2b. Live DOM Revalidation: Visibility & Geometry check (Target must not be hidden)
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
      const compStyle = window.getComputedStyle(targetElem);
      if (compStyle.display === 'none' || compStyle.visibility === 'hidden' || parseFloat(compStyle.opacity) === 0) {
        console.warn(`[AegisBot Executor] Action rejected: Element #${targetId} is hidden.`);
        return { success: false, code: 'TARGET_NOT_VISIBLE', reason: `Target element #${targetId} is not visible (display:none, visibility:hidden, or zero opacity)` };
      }
    }
    if (typeof targetElem.getBoundingClientRect === 'function') {
      const rect = targetElem.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        console.warn(`[AegisBot Executor] Action rejected: Element #${targetId} has zero dimensions.`);
        return { success: false, code: 'TARGET_ZERO_GEOMETRY', reason: `Target element #${targetId} has zero dimensions in viewport` };
      }
    }

    // 2c. Live DOM Revalidation: Enabled / Inert check
    if (targetElem.disabled || targetElem.getAttribute('aria-disabled') === 'true' || targetElem.hasAttribute('inert')) {
      console.warn(`[AegisBot Executor] Action rejected: Element #${targetId} is disabled or inert.`);
      return { success: false, code: 'TARGET_DISABLED', reason: `Target element #${targetId} is disabled or inert` };
    }

    // 2d. Page Origin Validation
    if (actionPayload.expectedOrigin && typeof window !== 'undefined' && window.location) {
      if (window.location.origin !== actionPayload.expectedOrigin) {
        console.warn(`[AegisBot Executor] Origin mismatch: ${window.location.origin} !== ${actionPayload.expectedOrigin}`);
        return { success: false, code: 'ORIGIN_MISMATCH', reason: `Page origin '${window.location.origin}' does not match expected origin '${actionPayload.expectedOrigin}'` };
      }
    }

    // 2e. High-Impact Action Safety & Confirmation Boundary (Section 9.5)
    if (type === 'CLICK' && isCriticalAction(targetElem, actionPayload)) {
      console.warn(`[AegisBot Executor] CRITICAL action blocked from automation.`);
      return { success: false, code: 'CRITICAL_ACTION_BLOCKED', reason: 'Critical action (payment, credential change, financial transfer) cannot be automated. Human intervention required.' };
    }

    const navigates = type === 'CLICK' && targetElem.tagName.toLowerCase() === 'a';
    if (navigates) {
      const destination = new URL(targetElem.href, window.location.href);
      if (!['http:', 'https:'].includes(destination.protocol) || destination.username || destination.password ||
          targetElem.hasAttribute('download') || (targetElem.target && targetElem.target !== '_self') ||
          (document.querySelector('base[target]') && targetElem.target !== '_self')) {
        return { success: false, code: 'MANUAL_NAVIGATION', reason: 'Open this link manually in the browser.' };
      }
    }

    const sensitiveWrite = type === 'TYPE' && (actionPayload.valueRef ||
      classifySensitivity(determineSemanticRole(targetElem), targetElem, extractAssociatedLabel(targetElem)).sensitivity !== 'PUBLIC');
    if (sensitiveWrite && !actionPayload.valueRef) {
      return { success: false, code: 'MANUAL_INPUT', reason: 'Enter the private field directly on the website.' };
    }
    if (((type === 'CLICK' && isHighImpactAction(targetElem, actionPayload)) || sensitiveWrite) && !actionPayload.userConfirmed) {
      console.warn(`[AegisBot Executor] High-impact action requires explicit user confirmation.`);
      return { success: false, code: 'AWAITING_USER_CONFIRMATION', reason: 'This action needs your approval.' };
    }

    // 3. Validate Target Element Interactive Eligibility
    const tagName = targetElem.tagName.toLowerCase();
    const roleAttr = (targetElem.getAttribute('role') || '').toLowerCase();
    const typeAttr = (targetElem.getAttribute('type') || '').toLowerCase();

    const isInteractive = (
      tagName === 'button' ||
      tagName === 'input' ||
      tagName === 'a' ||
      tagName === 'select' ||
      tagName === 'textarea' ||
      roleAttr === 'button' ||
      ['button', 'submit', 'reset'].includes(typeAttr)
    );

    if (!isInteractive) {
      console.warn(`[AegisBot Executor] Action rejected: Element '${targetId}' is not an interactive element.`);
      return { success: false, reason: 'Target validation failed: Element is not an interactive target' };
    }

    // Special validation for TYPE: Target must be input or textarea
    if (type === 'TYPE') {
      if ((tagName !== 'input' && tagName !== 'textarea') || targetElem.readOnly ||
          (tagName === 'input' && !['', 'text', 'search', 'email', 'tel', 'url', 'number'].includes(typeAttr))) {
        console.warn(`[AegisBot Executor] TYPE action rejected: Element '${targetId}' is <${tagName}>, expected <input> or <textarea>.`);
        return { success: false, reason: `TYPE target must be <input> or <textarea>, got <${tagName}>` };
      }
    }

    console.log(`[AegisBot Executor] ACTION VALIDATED: '${type}' on target #${targetId}.`);

    // 4. Safely Perform Action
    if (type === 'CLICK') {
      targetElem.click();
      console.log(`[CLIENT] Action executed: CLICK on #${targetId}`);
      console.log(`[AegisBot Executor] ACTION EXECUTED: CLICK on #${targetId}`);
      return {
        success: true,
        result: {
          status: 'executed',
          action: 'CLICK',
          target: targetId,
          navigationStarted: navigates
        }
      };
    }

    if (type === 'FOCUS') {
      targetElem.focus();
      console.log(`[CLIENT] Action executed: FOCUS on #${targetId}`);
      console.log(`[AegisBot Executor] ACTION EXECUTED: FOCUS on #${targetId}`);
      return {
        success: true,
        result: {
          status: 'executed',
          action: 'FOCUS',
          target: targetId
        }
      };
    }

    if (type === 'TYPE') {
      const textToType = typeof actionPayload.text === 'string' ? actionPayload.text : '';
      const isSecretRef = Boolean(actionPayload.valueRef);
      targetElem.focus();
      targetElem.value = textToType;
      targetElem.dispatchEvent(new Event('input', { bubbles: true }));
      targetElem.dispatchEvent(new Event('change', { bubbles: true }));
      return {
        success: true,
        result: {
          status: 'executed',
          action: 'TYPE',
          target: targetId,
          hasValueRef: isSecretRef
        }
      };
    }

    if (type === 'SCROLL') {
      targetElem.scrollIntoView({ behavior: 'smooth', block: 'center' });
      console.log(`[CLIENT] Action executed: SCROLL to #${targetId}`);
      console.log(`[AegisBot Executor] ACTION EXECUTED: SCROLL to #${targetId}`);
      return {
        success: true,
        result: {
          status: 'executed',
          action: 'SCROLL',
          target: targetId
        }
      };
    }

    return { success: false, reason: 'Unknown execution error' };
  }

  /**
   * Main DOM analysis, sensitivity classification, local sanitization, and Privacy Gate pipeline.
   */
  function hasHumanChallenge() {
    const candidates = document.querySelectorAll('iframe, .g-recaptcha, .h-captcha, .cf-turnstile, .captcha-container, [data-sitekey]');
    return Array.from(candidates).some(element => {
      const marker = [element.className, element.getAttribute('src'), element.getAttribute('title')].join(' ');
      return (element.hasAttribute('data-sitekey') || /captcha|turnstile|human verification|challenges\.cloudflare\.com/i.test(marker)) &&
        isElementVisible(element) && element.getClientRects().length > 0;
    });
  }

  function targetSignature(element) {
    const form = element.form;
    return JSON.stringify([
      extractAssociatedLabel(element), element.getAttribute('type'), element.getAttribute('role'),
      element.href, element.target, element.getAttribute('title'), form?.action, form?.method, form?.target,
      element.getAttribute('formaction'), element.getAttribute('formmethod'), element.getAttribute('formtarget')
    ]);
  }

  function analyzePageStructureAndPrivacyGate(snapshot = null) {
    const url = snapshot ? window.location.origin : window.location.href || '';
    const pageTitle = snapshot ? window.location.hostname || 'Local file' : document.title || 'Untitled Page';
    const detectedElements = [];

    let sensitiveCount = 0;
    let highlySensitiveCount = 0;
    let rawFieldValuesCollected = 0; // STRICTLY ALWAYS 0

    let allowedCount = 0;
    let sanitizedCount = 0;
    let blockedCount = 0;

    const selector = 'input:not([type="hidden"]), textarea, select, button, a[href], [role="button"]';
    const rawElements = document.querySelectorAll(selector);

    rawElements.forEach((elem) => {
      const isVisible = isElementVisible(elem);
      const isDisabled = !!elem.disabled;
      const role = determineSemanticRole(elem);
      let labelText = extractAssociatedLabel(elem);

      // Untrusted data sanitization: Strip HTML tags and cap label string at 150 chars (do not delete text keywords)
      if (typeof labelText === 'string') {
        labelText = labelText.replace(/<[^>]*>/g, '').trim().substring(0, 150);
      }

      const classification = classifySensitivity(role, elem, labelText);
      const safeRep = generateSafeRepresentation(role, classification.sensitivity);
      const gatePolicy = evaluatePrivacyPolicy(classification.sensitivity);

      if (classification.sensitivity === 'SENSITIVE') {
        sensitiveCount++;
      } else if (classification.sensitivity === 'HIGHLY_SENSITIVE') {
        highlySensitiveCount++;
      }

      if (gatePolicy.privacyDecision === 'ALLOW') allowedCount++;
      else if (gatePolicy.privacyDecision === 'SANITIZE') sanitizedCount++;
      else if (gatePolicy.privacyDecision === 'BLOCK') blockedCount++;

      const rawLabel = labelText || (elem.placeholder ? elem.placeholder.substring(0, 150) : '') || (elem.ariaLabel ? elem.ariaLabel.substring(0, 150) : '') || role;
      const safeLabel = snapshot && classification.sensitivity !== 'PUBLIC'
        ? safeRep : sanitizeLabelText(rawLabel, classification.sensitivity);

      // Stable Element Identifier included for server-side planning (NO values)
      if (snapshot && (!isVisible || isDisabled || detectedElements.length >= 100)) return;
      const id = snapshot ? `control_${detectedElements.length + 1}` : elem.id || '';
      if (snapshot) snapshot.targets.set(id, { element: elem, signature: targetSignature(elem) });
      const rect = snapshot ? elem.getBoundingClientRect() : null;
      detectedElements.push({
        role: role,
        id,
        ...(snapshot ? { rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height } } : { name: elem.name || '' }),
        label: safeLabel,
        visible: isVisible,
        disabled: isDisabled,
        sensitivity: classification.sensitivity,
        sensitivityReason: classification.reason,
        safeRepresentation: safeRep,
        privacyDecision: gatePolicy.privacyDecision,
        privacyReason: gatePolicy.privacyReason
      });
    });

    const MAX_DOM_ELEMENTS = 100;
    const totalDetectedCount = detectedElements.length;
    let elementsToReturn = detectedElements;
    let domOverflowCount = 0;
    let hasTruncatedContext = false;

    if (totalDetectedCount > MAX_DOM_ELEMENTS) {
      elementsToReturn = detectedElements.slice(0, MAX_DOM_ELEMENTS);
      domOverflowCount = totalDetectedCount - MAX_DOM_ELEMENTS;
      hasTruncatedContext = true;
      console.warn(`[LOCAL] DOM element count (${totalDetectedCount}) exceeded max limit (${MAX_DOM_ELEMENTS}). Overflow metadata recorded: ${domOverflowCount} elements omitted.`);
    }

    return {
      pageTitle: pageTitle,
      url: url,
      ...(snapshot ? { snapshotId: snapshot.id, humanChallenge: hasHumanChallenge() } : {}),
      totalDetectedCount: totalDetectedCount,
      domOverflowCount: domOverflowCount,
      hasTruncatedContext: hasTruncatedContext,
      sensitiveCount: sensitiveCount,
      highlySensitiveCount: highlySensitiveCount,
      rawFieldValuesCollected: rawFieldValuesCollected, // 0
      allowedCount: allowedCount,
      sanitizedCount: sanitizedCount,
      blockedCount: blockedCount,
      transmissionStatus: blockedCount > 0 ? 'TRANSMISSION BLOCKED — PRIVACY POLICY VIOLATION' : 'READY FOR SAFE TRANSMISSION',
      elements: elementsToReturn
    };
  }

  function evaluatePrivacyPolicy(input) {
    const sensitivity = (typeof input === 'string' ? input : (input && input.sensitivity)) || 'UNKNOWN';

    switch (sensitivity) {
      case 'PUBLIC':
        return { privacyDecision: 'ALLOW', privacyReason: 'Non-sensitive structural element.' };
      case 'SENSITIVE':
        return { privacyDecision: 'SANITIZE', privacyReason: 'Sensitive PII data must be sanitized before transmission.' };
      case 'HIGHLY_SENSITIVE':
        return { privacyDecision: 'BLOCK', privacyReason: 'Highly sensitive credential must not be transmitted.' };
      default:
        return { privacyDecision: 'BLOCK', privacyReason: 'Uncertain sensitivity must be blocked by default.' };
    }
  }

  function determineSemanticRole(elem) {
    const tagName = elem.tagName.toLowerCase();
    const type = (elem.getAttribute('type') || '').toLowerCase();
    const roleAttr = (elem.getAttribute('role') || '').toLowerCase();

    if (tagName === 'button' || roleAttr === 'button' || ['button', 'submit', 'reset'].includes(type)) {
      return 'BUTTON';
    }

    if (tagName === 'select') {
      return 'SELECT_FIELD';
    }

    if (tagName === 'a') return 'LINK';

    if (tagName === 'textarea') {
      return 'TEXT_AREA';
    }

    if (tagName === 'input') {
      switch (type) {
        case 'email': return 'EMAIL_FIELD';
        case 'password': return 'PASSWORD_FIELD';
        case 'tel': return 'PHONE_FIELD';
        case 'number': return 'NUMBER_FIELD';
        case 'checkbox': return 'CHECKBOX';
        case 'radio': return 'RADIO';
        case 'text':
        case 'search':
        case '':
        default: {
          const identifier = (elem.id + ' ' + elem.name + ' ' + (elem.getAttribute('placeholder') || '')).toLowerCase();
          if (identifier.includes('email')) return 'EMAIL_FIELD';
          if (identifier.includes('pass') || identifier.includes('pwd')) return 'PASSWORD_FIELD';
          if (identifier.includes('phone') || identifier.includes('mobile') || identifier.includes('tel')) return 'PHONE_FIELD';
          return 'TEXT_FIELD';
        }
      }
    }

    return 'GENERIC_ELEMENT';
  }

  function classifySensitivity(role, elem, labelText) {
    if (role === 'PASSWORD_FIELD') {
      return { sensitivity: 'HIGHLY_SENSITIVE', reason: 'Password input' };
    }

    if (role === 'EMAIL_FIELD') {
      return { sensitivity: 'SENSITIVE', reason: 'Email input' };
    }

    if (role === 'PHONE_FIELD') {
      return { sensitivity: 'SENSITIVE', reason: 'Phone number input' };
    }

    if (!['TEXT_FIELD', 'TEXT_AREA', 'NUMBER_FIELD', 'SELECT_FIELD'].includes(role)) {
      return { sensitivity: 'PUBLIC', reason: 'Public control' };
    }

    const metadataStr = `${elem.id} ${elem.name} ${elem.getAttribute('autocomplete') || ''} ${elem.getAttribute('placeholder') || ''} ${labelText}`.toLowerCase();

    if (/social security|credit card|card.?number|cc-|one-time-code|current-password|new-password|api.?key|\b(?:ssn|cvv|pin|otp|password|passcode)\b/.test(metadataStr)) {
      return { sensitivity: 'HIGHLY_SENSITIVE', reason: 'Financial / Auth credential metadata' };
    }

    if (/address|birth|location|given-name|family-name|postal-code|(?:full|first|last|user)[ _-]?name|\b(?:dob|zip|name)\b/.test(metadataStr)) {
      return { sensitivity: 'SENSITIVE', reason: 'Personal identity metadata' };
    }

    return { sensitivity: 'PUBLIC', reason: 'Public form control' };
  }

  function generateSafeRepresentation(role, sensitivity) {
    if (role === 'EMAIL_FIELD') {
      return '[EMAIL]';
    }
    if (role === 'PHONE_FIELD') return '[PHONE]';
    if (role === 'PASSWORD_FIELD') return '[PASSWORD]';
    if (sensitivity === 'HIGHLY_SENSITIVE') return '[REDACTED_CREDENTIAL]';
    if (sensitivity === 'SENSITIVE') return '[REDACTED_PII]';

    switch (role) {
      case 'BUTTON': return 'BUTTON';
      case 'LINK': return 'LINK';
      case 'TEXT_AREA': return 'PUBLIC_TEXT_AREA';
      case 'NUMBER_FIELD': return 'PUBLIC_NUMBER_FIELD';
      case 'SELECT_FIELD': return 'PUBLIC_SELECT';
      case 'CHECKBOX':
      case 'RADIO': return 'PUBLIC_CHOICE';
      case 'TEXT_FIELD':
      default: return 'PUBLIC_TEXT_FIELD';
    }
  }

  function extractAssociatedLabel(elem) {
    if (elem.id) {
      const explicitLabel = document.querySelector(`label[for="${CSS.escape(elem.id)}"]`);
      if (explicitLabel) return cleanText(explicitLabel.textContent);
    }
    const parentLabel = elem.closest('label');
    if (parentLabel) {
      const clone = parentLabel.cloneNode(true);
      const childInput = clone.querySelector('input, select, textarea, button');
      if (childInput) childInput.remove();
      return cleanText(clone.textContent);
    }
    if (elem.ariaLabel) return cleanText(elem.ariaLabel);
    if (elem.placeholder) return cleanText(elem.placeholder);
    if (buttonCaption(elem)) return cleanText(buttonCaption(elem));
    if (['button', 'a'].includes(elem.tagName.toLowerCase())) return cleanText(elem.textContent);
    return '';
  }

  function cleanText(str) {
    if (!str) return '';
    return str.replace(/\s+/g, ' ').trim();
  }

  function sanitizeLabelText(text, sensitivityContext = 'PUBLIC') {
    if (!text || typeof text !== 'string') return '';
    let sanitized = text.trim();

    // Length bounding: Max 150 chars
    if (sanitized.length > 150) {
      sanitized = sanitized.substring(0, 150);
    }

    sanitized = sanitized.replace(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi, '[EMAIL]');
    sanitized = sanitized.replace(/(?:\+\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}\b/g, '[PHONE]');
    sanitized = sanitized.replace(/\+\d{10,15}\b/g, '[PHONE]');
    sanitized = sanitized.replace(/\b(?:sk[_\-][a-zA-Z0-9_\-]+|AIza[a-zA-Z0-9_\-]+|ghp_[a-zA-Z0-9]+|bearer\s+[a-zA-Z0-9_\-\.]+|TEST_API_KEY_[a-zA-Z0-9_\-]+)\b/gi, '[REDACTED_SECRET]');
    sanitized = sanitized.replace(/\b(?:api[_\-]?key|secret|token|password|auth|credential)[_\-]?[:=]\s*["\']?[a-zA-Z0-9_\-\.]+["\']?\b/gi, '[REDACTED_SECRET]');
    sanitized = sanitized.replace(/\b[a-zA-Z0-9_\-]{32,}\b/g, '[REDACTED_SECRET]');
    sanitized = sanitized.replace(/\b\d{3}-\d{2}-\d{4}\b/g, '[REDACTED_PII]');
    sanitized = sanitized.replace(/\b(?:\d{4}[- ]?){3}\d{4}\b/g, '[REDACTED_PII]');

    if (sensitivityContext === 'SENSITIVE' || sensitivityContext === 'HIGHLY_SENSITIVE') {
      const words = sanitized.split(/\s+/);
      const hasHighEntropy = words.some(w => w.length >= 12 && calculateEntropy(w) >= 3.8);
      if (hasHighEntropy || /[\/\\=~`$%^&*]{2,}/.test(sanitized)) {
        return '[REDACTED_LABEL]';
      }
    }

    return sanitized;
  }

  function calculateEntropy(str) {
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

  // An <input> button shows its value as the caption. No other input value is ever read.
  function buttonCaption(elem) {
    const type = (elem.getAttribute('type') || '').toLowerCase();
    return elem.tagName.toLowerCase() === 'input' && ['button', 'submit', 'reset', 'image'].includes(type)
      ? elem.getAttribute('value') || elem.getAttribute('alt') || '' : '';
  }

  function actionText(elem) {
    return [elem.textContent, elem.getAttribute('aria-label'), elem.getAttribute('title'), buttonCaption(elem)]
      .join(' ').replace(/\s+/g, ' ').toLowerCase();
  }

  function isCriticalAction(elem, action) {
    if (!elem) return false;
    const text = actionText(elem);
    const criticalKeywords = ['pay now', 'make payment', 'transfer money', 'purchase now', 'buy now', 'change password', 'reset password', 'delete account'];
    return criticalKeywords.some(kw => text.includes(kw)) ||
      /\b(?:confirm (?:and pay|payment)|complete (?:payment|purchase)|send money|transfer funds)\b/.test(text) ||
      /\bpay\b\s*(?:₹|\$|€|£|rs\.?|inr|usd|eur|gbp)?\s*\d/.test(text);
  }

  function isHighImpactAction(elem, action) {
    if (!elem) return false;
    const typeAttr = (elem.getAttribute('type') || '').toLowerCase();
    const text = actionText(elem);
    if (['submit', 'reset'].includes(elem.type || typeAttr)) return true;
    if (elem.tagName.toLowerCase() === 'a') return true;
    const highImpactKeywords = ['submit', 'place order', 'delete', 'remove', 'publish', 'send message', 'confirm order', 'save', 'apply', 'send'];
    return highImpactKeywords.some(kw => text.includes(kw)) ||
      /\b(?:pay|payment|buy|purchase|check ?out|order|subscribe|unsubscribe|book|transfer|donate|confirm)\b/.test(text);
  }

  function isElementVisible(elem) {
    if (!elem) return false;
    const style = window.getComputedStyle(elem);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      executeControlledAction,
      analyzePageStructureAndPrivacyGate,
      isCriticalAction,
      isHighImpactAction
    };
  }
})();
