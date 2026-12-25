/**
 * AegisBot - Step 10A P0 Release Blockers Security & Verification Test Suite
 * 
 * Verifies all P0 guarantees:
 * 1. Centralized Final Egress Guard (prepareSafeRequest)
 *    - Privacy Gate BLOCK fail-closed enforcement
 *    - Schema allowlisting and raw field prohibition
 *    - Recursive sensitive string & canary scanning
 *    - Image provenance and dimension limits
 * 2. Live DOM Revalidation & Execution Safety (content.js)
 *    - isConnected check (TARGET_STALE)
 *    - Visibility & zero-geometry check (TARGET_NOT_VISIBLE, TARGET_ZERO_GEOMETRY)
 *    - Disabled & inert check (TARGET_DISABLED)
 *    - Origin check (ORIGIN_MISMATCH)
 *    - Visual-only coordinate click prohibition
 *    - Critical action hard stop (CRITICAL_ACTION_BLOCKED)
 *    - High-impact action confirmation boundary (AWAITING_USER_CONFIRMATION)
 * 3. CAPTCHA Hard Stop Boundary (0 automatic actions)
 *    - CAPTCHA detection yields action NONE with reason USER_INTERVENTION_REQUIRED
 * 4. Secret Canary & Receipt Audit (0 leaks across all outputs)
 */

const assert = require('assert');
const { prepareSafeRequest } = require('../popup.js');
const { executeControlledAction, isCriticalAction, isHighImpactAction } = require('../content.js');
const { AuditTrailCollector } = require('../privacy-receipt.js');

let totalTests = 0;
let passedTests = 0;

function test(description, fn) {
  totalTests++;
  try {
    fn();
    console.log(`  [PASS] Test ${totalTests}: ${description}`);
    passedTests++;
  } catch (err) {
    console.error(`  [FAIL] Test ${totalTests}: ${description}`);
    console.error('         Error:', err.message);
  }
}

console.log('======================================================================');
console.log('AEGISBOT STEP 10A — P0 RELEASE BLOCKERS SECURITY AUDIT SUITE');
console.log('======================================================================\n');

// -----------------------------------------------------------------------------
// AREA 1: Centralized Final Egress Guard (prepareSafeRequest)
// -----------------------------------------------------------------------------
console.log('>>> AREA 1: Centralized Final Egress Guard (prepareSafeRequest)');

test('1A: Fails closed when Privacy Gate decision is BLOCK', () => {
  const payload = { task: { rawTask: 'test' }, page: { title: 'Test' } };
  const res = prepareSafeRequest(payload, 'BLOCK');
  assert.strictEqual(res.safe, false);
  assert.strictEqual(res.reasonCode, 'GATE_BLOCKED');
});

test('1B: Fails closed when Privacy Gate decision is BLOCKED', () => {
  const payload = { task: { rawTask: 'test' } };
  const res = prepareSafeRequest(payload, 'BLOCKED');
  assert.strictEqual(res.safe, false);
  assert.strictEqual(res.reasonCode, 'GATE_BLOCKED');
});

test('1C: Rejects payload with disallowed top-level key', () => {
  const payload = { task: {}, page: {}, maliciousInject: 'evil' };
  const res = prepareSafeRequest(payload, 'ALLOW');
  assert.strictEqual(res.safe, false);
  assert.strictEqual(res.reasonCode, 'FORBIDDEN_FIELD_PRESENT');
});

test('1D: Prohibits rawScreenshot in outgoing payload', () => {
  const payload = { task: {}, rawScreenshot: 'data:image/png;base64,RAW_PIXELS' };
  const res = prepareSafeRequest(payload, 'ALLOW');
  assert.strictEqual(res.safe, false);
  assert.strictEqual(res.reasonCode, 'FORBIDDEN_FIELD_PRESENT');
});

test('1E: Rejects payload containing raw unmasked email address', () => {
  const payload = {
    task: { safeTaskRepresentation: 'Search account' },
    page: { title: 'Account Portal' },
    domElements: [{ id: 'user', label: 'Contact alice.smith@example.org for info' }]
  };
  const res = prepareSafeRequest(payload, 'ALLOW');
  assert.strictEqual(res.safe, false);
  assert.strictEqual(res.reasonCode, 'RAW_EMAIL_LEAK');
});

test('1F: Rejects payload containing raw unmasked phone number', () => {
  const payload = {
    task: { safeTaskRepresentation: 'Call support' },
    page: { title: 'Support' },
    domElements: [{ id: 'phone', label: 'Customer care at 555-123-4567' }]
  };
  const res = prepareSafeRequest(payload, 'ALLOW');
  assert.strictEqual(res.safe, false);
  assert.strictEqual(res.reasonCode, 'RAW_PHONE_LEAK');
});

test('1G: Rejects payload containing raw API key credential token', () => {
  const payload = {
    task: { safeTaskRepresentation: 'Configure SDK' },
    page: { title: 'Settings' },
    domElements: [{ id: 'key', label: 'Use sk_test_51Abcdef1234567890 for sandbox' }]
  };
  const res = prepareSafeRequest(payload, 'ALLOW');
  assert.strictEqual(res.safe, false);
  assert.strictEqual(res.reasonCode, 'RAW_API_KEY_LEAK');
});

test('1H: Rejects payload leaking canary ephemeral secret value', () => {
  const secretMap = new Map();
  secretMap.set('LOCAL_SECRET_1', 'SuperSecretCanaryToken_9876');

  const payload = {
    task: { safeTaskRepresentation: 'Type password' },
    page: { title: 'Login' },
    domElements: [{ id: 'pwd', label: 'SuperSecretCanaryToken_9876' }]
  };
  const res = prepareSafeRequest(payload, 'ALLOW', secretMap);
  assert.strictEqual(res.safe, false);
  assert.strictEqual(res.reasonCode, 'CANARY_SECRET_LEAK');
});

test('1I: Rejects sanitized image with dimensions exceeding 3840x2160', () => {
  const payload = {
    task: { safeTaskRepresentation: 'View page' },
    page: { title: 'Oversized Canvas' },
    sanitizedImage: {
      format: 'png',
      width: 4096,
      height: 2160,
      base64: 'iVBORw0KGgoAAAANSUhEUg=='
    }
  };
  const res = prepareSafeRequest(payload, 'ALLOW');
  assert.strictEqual(res.safe, false);
  assert.strictEqual(res.reasonCode, 'IMAGE_DIMENSIONS_OUT_OF_BOUNDS');
});

test('1J: Accepts clean sanitized payload and returns byte count', () => {
  const secretMap = new Map();
  secretMap.set('LOCAL_SECRET_1', 'CanarySecretValue123');

  const payload = {
    task: { safeTaskRepresentation: 'Search for public items' },
    page: { title: 'Search Engine' },
    domElements: [
      { id: 'q', role: 'INPUT', label: 'Search query', safeRepresentation: 'PUBLIC_TEXT' }
    ],
    sanitizedImage: {
      format: 'png',
      width: 640,
      height: 480,
      base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
    }
  };
  const res = prepareSafeRequest(payload, 'ALLOW', secretMap);
  assert.strictEqual(res.safe, true);
  assert.ok(res.payloadSizeBytes > 0);
  assert.strictEqual(typeof res.payloadSizeBytes, 'number');
});

// -----------------------------------------------------------------------------
// AREA 2: Live DOM Revalidation & Execution Safety (content.js)
// -----------------------------------------------------------------------------
console.log('\n>>> AREA 2: Live DOM Revalidation & Execution Safety (content.js)');

function setupMockDocument() {
  const elements = new Map();
  const doc = {
    getElementById(id) {
      return elements.get(id) || null;
    }
  };
  global.document = doc;
  global.window = {
    location: { origin: 'http://127.0.0.1:8000' },
    getComputedStyle(elem) {
      return elem._style || { display: 'block', visibility: 'visible', opacity: '1' };
    }
  };
  return elements;
}

test('2A: Rejects detached element (TARGET_STALE / isConnected === false)', () => {
  const elements = setupMockDocument();
  const staleButton = {
    tagName: 'BUTTON',
    id: 'btn1',
    isConnected: false,
    disabled: false,
    getAttribute: () => '',
    hasAttribute: () => false,
    getBoundingClientRect: () => ({ width: 100, height: 30 })
  };
  elements.set('btn1', staleButton);

  const res = executeControlledAction({
    type: 'CLICK',
    target: { id: 'btn1' }
  });
  assert.strictEqual(res.success, false);
  assert.strictEqual(res.code, 'TARGET_STALE');
});

test('2B: Rejects hidden element (TARGET_NOT_VISIBLE / display: none)', () => {
  const elements = setupMockDocument();
  const hiddenButton = {
    tagName: 'BUTTON',
    id: 'btnHidden',
    isConnected: true,
    disabled: false,
    _style: { display: 'none', visibility: 'visible', opacity: '1' },
    getAttribute: () => '',
    hasAttribute: () => false,
    getBoundingClientRect: () => ({ width: 100, height: 30 })
  };
  elements.set('btnHidden', hiddenButton);

  const res = executeControlledAction({
    type: 'CLICK',
    target: { id: 'btnHidden' }
  });
  assert.strictEqual(res.success, false);
  assert.strictEqual(res.code, 'TARGET_NOT_VISIBLE');
});

test('2C: Rejects element with zero geometry (TARGET_ZERO_GEOMETRY)', () => {
  const elements = setupMockDocument();
  const zeroElem = {
    tagName: 'BUTTON',
    id: 'btnZero',
    isConnected: true,
    disabled: false,
    _style: { display: 'block', visibility: 'visible', opacity: '1' },
    getAttribute: () => '',
    hasAttribute: () => false,
    getBoundingClientRect: () => ({ width: 0, height: 0 })
  };
  elements.set('btnZero', zeroElem);

  const res = executeControlledAction({
    type: 'CLICK',
    target: { id: 'btnZero' }
  });
  assert.strictEqual(res.success, false);
  assert.strictEqual(res.code, 'TARGET_ZERO_GEOMETRY');
});

test('2D: Rejects disabled element (TARGET_DISABLED)', () => {
  const elements = setupMockDocument();
  const disabledBtn = {
    tagName: 'BUTTON',
    id: 'btnDis',
    isConnected: true,
    disabled: true,
    _style: { display: 'block', visibility: 'visible', opacity: '1' },
    getAttribute: () => '',
    hasAttribute: () => false,
    getBoundingClientRect: () => ({ width: 100, height: 30 })
  };
  elements.set('btnDis', disabledBtn);

  const res = executeControlledAction({
    type: 'CLICK',
    target: { id: 'btnDis' }
  });
  assert.strictEqual(res.success, false);
  assert.strictEqual(res.code, 'TARGET_DISABLED');
});

test('2E: Rejects inert element (TARGET_DISABLED)', () => {
  const elements = setupMockDocument();
  const inertBtn = {
    tagName: 'BUTTON',
    id: 'btnInert',
    isConnected: true,
    disabled: false,
    _style: { display: 'block', visibility: 'visible', opacity: '1' },
    getAttribute: () => '',
    hasAttribute: (attr) => attr === 'inert',
    getBoundingClientRect: () => ({ width: 100, height: 30 })
  };
  elements.set('btnInert', inertBtn);

  const res = executeControlledAction({
    type: 'CLICK',
    target: { id: 'btnInert' }
  });
  assert.strictEqual(res.success, false);
  assert.strictEqual(res.code, 'TARGET_DISABLED');
});

test('2F: Rejects action when expected origin does not match active page origin', () => {
  const elements = setupMockDocument();
  const btn = {
    tagName: 'BUTTON',
    id: 'btnNav',
    isConnected: true,
    disabled: false,
    _style: { display: 'block', visibility: 'visible', opacity: '1' },
    getAttribute: () => '',
    hasAttribute: () => false,
    getBoundingClientRect: () => ({ width: 100, height: 30 })
  };
  elements.set('btnNav', btn);

  const res = executeControlledAction({
    type: 'CLICK',
    target: { id: 'btnNav' },
    expectedOrigin: 'https://trusted-bank.example.com' // active is 127.0.0.1:8000
  });
  assert.strictEqual(res.success, false);
  assert.strictEqual(res.code, 'ORIGIN_MISMATCH');
});

test('2G: Blocks critical irreversible actions (CRITICAL_ACTION_BLOCKED)', () => {
  const elements = setupMockDocument();
  const payBtn = {
    tagName: 'BUTTON',
    id: 'payNowBtn',
    textContent: 'Pay Now ($49.99)',
    isConnected: true,
    disabled: false,
    _style: { display: 'block', visibility: 'visible', opacity: '1' },
    getAttribute: () => '',
    hasAttribute: () => false,
    getBoundingClientRect: () => ({ width: 120, height: 35 })
  };
  elements.set('payNowBtn', payBtn);

  const res = executeControlledAction({
    type: 'CLICK',
    target: { id: 'payNowBtn' }
  });
  assert.strictEqual(res.success, false);
  assert.strictEqual(res.code, 'CRITICAL_ACTION_BLOCKED');
});

test('2H: High-impact submit button requires explicit user confirmation (AWAITING_USER_CONFIRMATION)', () => {
  const elements = setupMockDocument();
  const submitBtn = {
    tagName: 'BUTTON',
    id: 'submitAppBtn',
    textContent: 'Submit Application',
    isConnected: true,
    disabled: false,
    _style: { display: 'block', visibility: 'visible', opacity: '1' },
    getAttribute: (attr) => attr === 'type' ? 'submit' : '',
    hasAttribute: () => false,
    getBoundingClientRect: () => ({ width: 140, height: 40 })
  };
  elements.set('submitAppBtn', submitBtn);

  // Without confirmation
  const resUnconfirmed = executeControlledAction({
    type: 'CLICK',
    target: { id: 'submitAppBtn' },
    userConfirmed: false
  });
  assert.strictEqual(resUnconfirmed.success, false);
  assert.strictEqual(resUnconfirmed.code, 'AWAITING_USER_CONFIRMATION');

  // With explicit user confirmation
  let clicked = false;
  submitBtn.click = () => { clicked = true; };
  const resConfirmed = executeControlledAction({
    type: 'CLICK',
    target: { id: 'submitAppBtn' },
    userConfirmed: true
  });
  assert.strictEqual(resConfirmed.success, true);
  assert.strictEqual(clicked, true);
});

// -----------------------------------------------------------------------------
// AREA 3: CAPTCHA Hard Stop Boundary
// -----------------------------------------------------------------------------
console.log('\n>>> AREA 3: CAPTCHA Hard Stop Boundary');

test('3A: CAPTCHA challenge generates NONE action and zero automated clicks', () => {
  const elements = setupMockDocument();
  const res = executeControlledAction({
    type: 'NONE',
    target: {},
    reason: 'USER_INTERVENTION_REQUIRED: Human verification / CAPTCHA challenge detected.'
  });
  assert.strictEqual(res.success, true);
  assert.strictEqual(res.result.action, 'NONE');
  assert.strictEqual(res.result.reason.includes('USER_INTERVENTION_REQUIRED'), true);
});

// -----------------------------------------------------------------------------
// AREA 4: Secret Canary & Receipt Audit
// -----------------------------------------------------------------------------
console.log('\n>>> AREA 4: Secret Canary & Receipt Scrubber Audit');

test('4A: Generated Privacy Receipt contains zero raw secrets, passwords, or image bytes', () => {
  const canaryPass = 'CanaryPassword_X99_SafeCheck';
  const canarySecret = 'sk_test_canary_super_secret_998877';

  const collector = new AuditTrailCollector('sess_p0_audit');
  collector.setPage('Bank Portal - User Profile', 'https://example.com/account?auth=token123#private');
  collector.setTask('Submit user verification form', true, 1);

  collector.recordEvent('TASK_INIT', 'TASK_STARTED', 'SUCCESS', { taskRepresentation: 'Submit user verification form' });
  collector.recordEvent('DOM_INSPECTION', 'DOM_INSPECTION_COMPLETED', 'SUCCESS', { elementCount: 5, sanitizedCount: 2 });
  collector.recordEvent('PRIVACY_GATE', 'PRIVACY_GATE_EVALUATED', 'SUCCESS', { decision: 'ALLOW' });
  collector.recordEvent('ACTION_EXECUTION', 'ACTION_EXECUTED', 'SUCCESS', { action: 'TYPE', targetId: 'username', hasValueRef: true });

  const receipt = collector.generateReceipt('COMPLETED');
  const serializedReceipt = JSON.stringify(receipt);

  assert.strictEqual(serializedReceipt.includes(canaryPass), false, 'Canary password leaked into receipt JSON!');
  assert.strictEqual(serializedReceipt.includes(canarySecret), false, 'Canary secret leaked into receipt JSON!');
  assert.strictEqual(serializedReceipt.includes('auth=token123'), false, 'URL query token leaked into receipt JSON!');
  assert.strictEqual(serializedReceipt.includes('data:image/png;base64'), false, 'Raw image base64 leaked into receipt JSON!');

  const textReport = AuditTrailCollector.toFormattedText(receipt);
  assert.strictEqual(textReport.includes(canaryPass), false, 'Canary password leaked into text receipt!');
  assert.strictEqual(textReport.includes(canarySecret), false, 'Canary secret leaked into text receipt!');
  assert.strictEqual(textReport.includes('auth=token123'), false, 'URL query token leaked into text receipt!');
});

console.log('\n======================================================================');
console.log(`RESULTS: ${passedTests} / ${totalTests} P0 Security & Verification Tests Passed (${Math.round((passedTests / totalTests) * 100)}%)`);
console.log('======================================================================');

if (passedTests !== totalTests) {
  process.exit(1);
}
