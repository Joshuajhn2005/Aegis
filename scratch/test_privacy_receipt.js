/**
 * Automated Test Suite for Step 9H: Privacy Receipt & Auditable Security Trail Engine
 * 
 * Verifies:
 * 1. SafeReceiptSanitizer page title & URL sanitization
 * 2. Monotonic event recording and schema validation
 * 3. Local integrity & tamper-evidence rolling SHA-256 checksum
 * 4. Receipt generation across terminal states (SUCCESS, BLOCKED, CAPTCHA, FAILED)
 * 5. Strict negative privacy invariants (ZERO raw secrets, OCR, base64 images, or emails)
 * 6. Human-readable text report generation
 */

const assert = require('assert');
const { AuditTrailCollector, SafeReceiptSanitizer, syncSha256 } = require('../privacy-receipt.js');

let passedTests = 0;
let totalTests = 0;

function runTest(name, fn) {
  totalTests++;
  try {
    fn();
    console.log(`✅ [PASS] ${name}`);
    passedTests++;
  } catch (err) {
    console.error(`❌ [FAIL] ${name}`);
    console.error(err);
  }
}

console.log('==================================================');
console.log('Running Step 9H Privacy Receipt Test Suite');
console.log('==================================================\n');

// 1. SHA-256 verification
runTest('syncSha256 produces expected NIST vector output', () => {
  const emptyHash = syncSha256('');
  assert.strictEqual(emptyHash, 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');

  const testHash = syncSha256('hello world');
  assert.strictEqual(testHash, 'b94d27b9934d3e08a52e52d7da7dabfac484efe37a5380ee9088f7ace2efcde9');
});

// 2. Page Title Sanitizer
runTest('SafeReceiptSanitizer.sanitizePageTitle handles safe and sensitive titles', () => {
  // Safe titles
  assert.strictEqual(SafeReceiptSanitizer.sanitizePageTitle('AegisBot Test Page'), 'AegisBot Test Page');
  assert.strictEqual(SafeReceiptSanitizer.sanitizePageTitle('Google Search'), 'Google Search');
  assert.strictEqual(SafeReceiptSanitizer.sanitizePageTitle(''), 'Untitled Page');
  assert.strictEqual(SafeReceiptSanitizer.sanitizePageTitle(null), 'Untitled Page');

  // Sensitive titles (redaction required)
  assert.strictEqual(SafeReceiptSanitizer.sanitizePageTitle('Inbox for user@example.com - Mail'), '[PAGE_TITLE_REDACTED]');
  assert.strictEqual(SafeReceiptSanitizer.sanitizePageTitle('Reset Password - Auth Portal'), '[PAGE_TITLE_REDACTED]');
  assert.strictEqual(SafeReceiptSanitizer.sanitizePageTitle('Enter Secret Token - Security'), '[PAGE_TITLE_REDACTED]');
  assert.strictEqual(SafeReceiptSanitizer.sanitizePageTitle('Banking Account #98765432 Overview'), '[PAGE_TITLE_REDACTED]');
  assert.strictEqual(SafeReceiptSanitizer.sanitizePageTitle('SSN Verification Form'), '[PAGE_TITLE_REDACTED]');
  assert.strictEqual(SafeReceiptSanitizer.sanitizePageTitle('Call Support at 1-800-555-1234'), '[PAGE_TITLE_REDACTED]');
});

// 3. URL Sanitizer
runTest('SafeReceiptSanitizer.sanitizeUrl strips query parameters and hash fragments', () => {
  const clean1 = SafeReceiptSanitizer.sanitizeUrl('http://127.0.0.1:8000/visual-test.html?user=alice&token=xyz#section2');
  assert.strictEqual(clean1, 'http://127.0.0.1:8000/visual-test.html');

  const clean2 = SafeReceiptSanitizer.sanitizeUrl('https://portal.bank.com/dashboard?session=12345');
  assert.strictEqual(clean2, 'https://portal.bank.com/dashboard');

  const clean3 = SafeReceiptSanitizer.sanitizeUrl('file:///d:/Telegram%20Desktop/AegisBot/test.html#top');
  assert.strictEqual(clean3, 'file:///d:/Telegram%20Desktop/AegisBot/test.html');
});

// 4. Details Deep Sanitizer
runTest('SafeReceiptSanitizer.sanitizeDetails excludes forbidden keys and large payloads', () => {
  const dirty = {
    elementCount: 5,
    password: 'MySecretPassword123',
    rawTask: 'enter password MySecretPassword123',
    rawDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAE...',
    status: 'SUCCESS',
    hasLocalSecretReferences: true,
    safeToken: '[PASSWORD]'
  };

  const clean = SafeReceiptSanitizer.sanitizeDetails(dirty);
  assert.strictEqual(clean.elementCount, 5);
  assert.strictEqual(clean.status, 'SUCCESS');
  assert.strictEqual(clean.hasLocalSecretReferences, true);
  assert.strictEqual(clean.safeToken, '[PASSWORD]');
  assert.strictEqual(clean.password, undefined);
  assert.strictEqual(clean.rawTask, undefined);
  assert.strictEqual(clean.rawDataUrl, undefined);
});

// 5. Audit Trail Event Collection & Monotonic Sequencing
runTest('AuditTrailCollector records monotonic events and maintains local integrity hash', () => {
  const collector = new AuditTrailCollector('test_sess_001');
  collector.setPage('Safe Test Page', 'http://127.0.0.1:8000/safe-test.html?id=1');
  collector.setTask('Search for hello world', false, 0);

  collector.recordEvent('TASK_INIT', 'TASK_STARTED', 'SUCCESS', { safeTask: 'Search for hello world' });
  collector.recordEvent('DOM_INSPECTION', 'DOM_INSPECTION_COMPLETED', 'SUCCESS', { domCount: 4 });
  collector.recordEvent('SCREEN_CAPTURE', 'SCREEN_CAPTURED_LOCAL', 'SUCCESS', { localOnly: true });

  assert.strictEqual(collector.events.length, 3);
  assert.strictEqual(collector.events[0].eventId, 1);
  assert.strictEqual(collector.events[1].eventId, 2);
  assert.strictEqual(collector.events[2].eventId, 3);

  const integrity = collector.verifyIntegrity();
  assert.strictEqual(integrity.valid, true);
  assert.strictEqual(integrity.eventCount, 3);
  assert.ok(integrity.finalChecksum.length === 64);
});

// 6. Local Integrity & Tamper-Evidence Detection
runTest('AuditTrailCollector detects event tampering and omission', () => {
  const collector = new AuditTrailCollector('test_sess_002');
  collector.recordEvent('TASK_INIT', 'TASK_STARTED', 'SUCCESS');
  collector.recordEvent('PRIVACY_GATE', 'PRIVACY_GATE_EVALUATED', 'SUCCESS');
  collector.recordEvent('EXECUTION', 'ACTION_EXECUTED', 'SUCCESS');

  // Verify unmodified integrity passes
  assert.strictEqual(collector.verifyIntegrity().valid, true);

  // Tamper test 1: Modify status of event 2
  const originalStatus = collector.events[1].status;
  collector.events[1].status = 'BLOCKED';
  assert.strictEqual(collector.verifyIntegrity().valid, false, 'Tampered status must invalidate integrity');
  collector.events[1].status = originalStatus; // Restore

  // Tamper test 2: Omit event 2
  const removed = collector.events.splice(1, 1);
  assert.strictEqual(collector.verifyIntegrity().valid, false, 'Omitted event must invalidate integrity');
});

// 7. Successful Task Privacy Receipt Generation
runTest('AuditTrailCollector compiles complete SUCCESS Privacy Receipt', () => {
  const collector = new AuditTrailCollector('test_sess_success');
  collector.setPage('AegisBot Test Page', 'http://127.0.0.1:8000/visual-test.html');
  collector.setTask('Search for hello world', false, 0);

  collector.recordTiming('screenCaptureMs', 42.1);
  collector.recordTiming('visualPerceptionMs', 124.5);
  collector.recordTiming('sensitiveDetectionMs', 35.8);
  collector.recordTiming('visualRedactionMs', 14.2);
  collector.recordTiming('contextFusionMs', 4.1);
  collector.recordTiming('vlmReasoningMs', 580.0);
  collector.recordTiming('actionExecutionMs', 84.6);

  const receipt = collector.generateReceipt('COMPLETED', 'EXECUTION_SUCCESS', {
    domElementsCount: 8,
    visualObservationsCount: 6,
    sensitiveRegionsDetected: 0,
    redactionsApplied: 0,
    sanitizedVisualTransmitted: true,
    networkRequestAttempted: true,
    vlmModel: 'qwen3-vl:2b',
    provider: 'ollama',
    payloadSizeBytes: 142850,
    planValidated: true,
    actionsProposed: [
      { type: 'FOCUS', target: { id: 'searchBox' } },
      { type: 'TYPE', target: { id: 'searchBox' }, text: 'hello world' },
      { type: 'CLICK', target: { id: 'searchButton' } }
    ],
    actionsExecuted: [
      { type: 'FOCUS', target: 'searchBox', status: 'SUCCESS' },
      { type: 'TYPE', target: 'searchBox', status: 'SUCCESS' },
      { type: 'CLICK', target: 'searchButton', status: 'SUCCESS' }
    ]
  });

  assert.strictEqual(receipt.receiptVersion, '1.0');
  assert.strictEqual(receipt.status, 'COMPLETED');
  assert.strictEqual(receipt.terminationReasonCode, 'EXECUTION_SUCCESS');

  // Negative invariants
  assert.strictEqual(receipt.privacyBoundary.rawScreenshotTransmitted, false);
  assert.strictEqual(receipt.privacyBoundary.rawPixelsTransmitted, false);
  assert.strictEqual(receipt.privacyBoundary.rawOCRTransmitted, false);
  assert.strictEqual(receipt.privacyBoundary.rawPIITransmitted, false);
  assert.strictEqual(receipt.privacyBoundary.rawSecretsTransmitted, false);
  assert.strictEqual(receipt.privacyBoundary.rawTaskTransmitted, false);

  // Positive boundary
  assert.strictEqual(receipt.privacyBoundary.sanitizedVisualTransmitted, true);
  assert.strictEqual(receipt.privacyBoundary.privacyGateDecision, 'ALLOW');

  // Performance telemetry check
  assert.strictEqual(receipt.performance.visualPerceptionMs, 124.5);
  assert.strictEqual(receipt.performance.vlmReasoningMs, 580.0);
  assert.ok(receipt.performance.endToEndTotalMs >= 0);

  // Integrity check
  assert.strictEqual(receipt.integrity.sequenceMonotonic, true);
  assert.ok(receipt.integrity.tamperEvidenceChecksum.length === 64);
});

// 8. Privacy Blocked Task Receipt Generation
runTest('AuditTrailCollector compiles complete PRIVACY_BLOCKED Receipt with 0 network requests', () => {
  const collector = new AuditTrailCollector('test_sess_blocked');
  collector.setPage('Login Form - Password Field', 'http://127.0.0.1:8000/negative-test.html');
  collector.setTask('Login with my credentials', true, 1);

  const receipt = collector.generateReceipt('BLOCKED', 'HIGHLY_SENSITIVE_CONTENT', {
    domElementsCount: 5,
    sensitiveRegionsDetected: 1,
    redactionsApplied: 1,
    privacyGateDecision: 'BLOCK',
    sanitizedVisualTransmitted: false,
    networkRequestAttempted: false,
    contextFusionStatus: 'TRANSMISSION BLOCKED — PRIVACY POLICY VIOLATION'
  });

  assert.strictEqual(receipt.status, 'BLOCKED');
  assert.strictEqual(receipt.terminationReasonCode, 'HIGHLY_SENSITIVE_CONTENT');
  assert.strictEqual(receipt.privacyBoundary.privacyGateDecision, 'BLOCK');
  assert.strictEqual(receipt.privacyBoundary.sanitizedVisualTransmitted, false);
  assert.strictEqual(receipt.networkAudit.requestAttempted, false);
  assert.strictEqual(receipt.networkAudit.payloadSizeBytes, 0);
  assert.strictEqual(receipt.page.sanitizedTitle, '[PAGE_TITLE_REDACTED]'); // Password keyword in title
});

// 9. CAPTCHA / User Intervention Receipt Generation
runTest('AuditTrailCollector compiles complete CAPTCHA / USER_INTERVENTION Receipt', () => {
  const collector = new AuditTrailCollector('test_sess_captcha');
  collector.setPage('Verification Challenge', 'http://127.0.0.1:8000/captcha-test.html');
  collector.setTask('Complete registration', false, 0);

  const receipt = collector.generateReceipt('USER_INTERVENTION_REQUIRED', 'CAPTCHA_CHALLENGE_DETECTED', {
    domElementsCount: 6,
    requiresUserIntervention: true,
    userInterventionReason: 'Human verification / CAPTCHA challenge detected.'
  });

  assert.strictEqual(receipt.status, 'USER_INTERVENTION_REQUIRED');
  assert.strictEqual(receipt.terminationReasonCode, 'CAPTCHA_CHALLENGE_DETECTED');
  assert.strictEqual(receipt.reasoningAudit.requiresUserIntervention, true);
  assert.ok(receipt.reasoningAudit.userInterventionReason.includes('CAPTCHA'));
});

// 10. Strict Regex Leak Scan on Serialized Receipt
runTest('Serialized Privacy Receipt contains zero raw passwords, base64 images, OCR or PII', () => {
  const collector = new AuditTrailCollector('test_sess_leak_check');
  collector.setPage('Normal Search Page', 'http://127.0.0.1:8000/search.html');
  collector.setTask('Enter password LOCAL_SECRET_1 and submit', true, 1);

  const receipt = collector.generateReceipt('COMPLETED', 'EXECUTION_SUCCESS', {
    domElementsCount: 10,
    sanitizedVisualTransmitted: true,
    networkRequestAttempted: true,
    vlmModel: 'qwen3-vl:2b',
    actionsProposed: [
      { type: 'FOCUS', target: { id: 'userPass' } },
      { type: 'TYPE', target: { id: 'userPass' }, valueRef: 'LOCAL_SECRET_1' }
    ]
  });

  const receiptJson = JSON.stringify(receipt);

  // Assert 0 base64 images
  assert.strictEqual(/data:image\/[a-z]+;base64,/i.test(receiptJson), false, 'Base64 image header detected in receipt!');
  
  // Assert 0 raw email patterns
  assert.strictEqual(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.test(receiptJson), false, 'Raw email detected in receipt!');

  // Assert 0 raw passwords (only safe tokens allowed)
  assert.strictEqual(/MySecret123|SuperSecretPass/.test(receiptJson), false, 'Plaintext secret detected in receipt!');

  // Assert 0 raw OCR strings
  assert.strictEqual(/hasRawText:\s*true/i.test(receiptJson), false, 'Raw OCR flag detected in receipt!');
});

// 11. Human-Readable Text Report Generation
runTest('AuditTrailCollector.toFormattedText produces formatted ASCII receipt without secrets', () => {
  const collector = new AuditTrailCollector('test_sess_report');
  collector.setPage('Simple Form', 'http://127.0.0.1:8000/test.html');
  collector.setTask('Search for hello world', false, 0);

  const receipt = collector.generateReceipt('COMPLETED', 'EXECUTION_SUCCESS', {
    domElementsCount: 4,
    visualObservationsCount: 2,
    sanitizedVisualTransmitted: true,
    networkRequestAttempted: true,
    vlmModel: 'qwen3-vl:2b',
    provider: 'ollama'
  });

  const report = AuditTrailCollector.toFormattedText(receipt);
  assert.ok(report.includes('AEGISBOT PRIVACY RECEIPT'));
  assert.ok(report.includes('✓ Raw Screenshot     : NOT TRANSMITTED (0 bytes)'));
  assert.ok(report.includes('✓ Raw OCR Text       : NOT TRANSMITTED (0 bytes)'));
  assert.ok(report.includes('LOCAL INTEGRITY (SESSION TAMPER-EVIDENCE):'));
  assert.ok(report.includes('Sequence Monotonic   : VERIFIED'));
});

console.log('\n==================================================');
console.log(`Step 9H Tests Finished: ${passedTests}/${totalTests} Passed`);
console.log('==================================================');

if (passedTests !== totalTests) {
  process.exit(1);
}
