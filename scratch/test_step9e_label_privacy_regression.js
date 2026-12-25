/**
 * AegisBot - Step 9I-E Audit 4 Fix Verification
 * Regression Test Suite: Label Privacy Leakage Prevention
 * 
 * Verifies that raw sensitive text (email addresses, phone numbers, secret tokens)
 * inside element labels, placeholders, or aria-labels are sanitized into safe tokens
 * ([EMAIL], [PHONE], [REDACTED_SECRET]) across:
 * 1. VisualBrowserControlDetector.sanitizeLabel
 * 2. VisualBrowserControlDetector.detectControls
 * 3. ContextFusionEngine.sanitizeLabel & fuseContext (defense-in-depth)
 * 4. Useful ordinary semantic labels ("Enter your name", "Submit request") remain preserved
 */

const assert = require('assert');
const { VisualBrowserControlDetector } = require('../visual-browser-control-detector.js');
const { ContextFusionEngine } = require('../context-fusion.js');

async function runLabelPrivacyTests() {
  console.log('===========================================================');
  console.log('AEGISBOT STEP 9I-E — AUDIT 4 LABEL PRIVACY REGRESSION TESTS');
  console.log('===========================================================');

  let passed = 0;
  let total = 0;

  function test(name, fn) {
    total++;
    try {
      fn();
      console.log(`  [PASS] Test ${total}: ${name}`);
      passed++;
    } catch (err) {
      console.error(`  [FAIL] Test ${total}: ${name}`);
      console.error(`         ${err.message}`);
    }
  }

  async function asyncTest(name, fn) {
    total++;
    try {
      await fn();
      console.log(`  [PASS] Test ${total}: ${name}`);
      passed++;
    } catch (err) {
      console.error(`  [FAIL] Test ${total}: ${name}`);
      console.error(`         ${err.message}`);
    }
  }

  // TEST 1: Direct VisualBrowserControlDetector.sanitizeLabel tests
  test('VisualBrowserControlDetector.sanitizeLabel replaces raw email addresses', () => {
    const rawLabel = 'Contact john@example.com for help';
    const sanitized = VisualBrowserControlDetector.sanitizeLabel(rawLabel);
    assert.strictEqual(sanitized, 'Contact [EMAIL] for help');
    assert.strictEqual(sanitized.includes('john@example.com'), false);
  });

  test('VisualBrowserControlDetector.sanitizeLabel replaces phone numbers', () => {
    const rawLabel1 = 'Call +1 555 123 4567 for support';
    const sanitized1 = VisualBrowserControlDetector.sanitizeLabel(rawLabel1);
    assert.strictEqual(sanitized1, 'Call [PHONE] for support');

    const rawLabel2 = '555-123-4567';
    const sanitized2 = VisualBrowserControlDetector.sanitizeLabel(rawLabel2);
    assert.strictEqual(sanitized2, '[PHONE]');
  });

  test('VisualBrowserControlDetector.sanitizeLabel replaces API keys and secret tokens', () => {
    const rawLabel1 = 'Enter key sk_live_1234567890abcdef';
    const sanitized1 = VisualBrowserControlDetector.sanitizeLabel(rawLabel1);
    assert.strictEqual(sanitized1, 'Enter key [REDACTED_SECRET]');

    const rawLabel2 = 'Key: TEST_API_KEY_AEGIS_01';
    const sanitized2 = VisualBrowserControlDetector.sanitizeLabel(rawLabel2);
    assert.strictEqual(sanitized2, 'Key: [REDACTED_SECRET]');

    const rawLabel3 = 'sk-proj-9876543210fedcba';
    const sanitized3 = VisualBrowserControlDetector.sanitizeLabel(rawLabel3);
    assert.strictEqual(sanitized3, '[REDACTED_SECRET]');
  });

  test('VisualBrowserControlDetector.sanitizeLabel preserves ordinary non-sensitive semantic labels', () => {
    const label1 = 'Enter your email';
    const label2 = 'Submit Order';
    const label3 = 'Select Country';
    assert.strictEqual(VisualBrowserControlDetector.sanitizeLabel(label1), 'Enter your email');
    assert.strictEqual(VisualBrowserControlDetector.sanitizeLabel(label2), 'Submit Order');
    assert.strictEqual(VisualBrowserControlDetector.sanitizeLabel(label3), 'Select Country');
  });

  // TEST 2: Hybrid detectControls label sanitization
  await asyncTest('VisualBrowserControlDetector.detectControls sanitizes sensitive DOM element labels', async () => {
    const mockDomContext = {
      elements: [
        { id: 'input_email', role: 'INPUT', label: 'john@example.com' },
        { id: 'input_phone', role: 'INPUT', label: '+1 555 123 4567' },
        { id: 'input_apikey', role: 'INPUT', label: 'TEST_API_KEY_AEGIS_01' },
        { id: 'btn_submit', role: 'BUTTON', label: 'Submit Form' }
      ]
    };

    const res = await VisualBrowserControlDetector.detectControls('data:image/png;base64,mock', mockDomContext);
    const controls = res.browserControls;
    assert.strictEqual(controls.length, 4);

    const emailCtrl = controls.find(c => c.targetDomId === 'input_email');
    assert.strictEqual(emailCtrl.label, '[EMAIL]');

    const phoneCtrl = controls.find(c => c.targetDomId === 'input_phone');
    assert.strictEqual(phoneCtrl.label, '[PHONE]');

    const apiCtrl = controls.find(c => c.targetDomId === 'input_apikey');
    assert.strictEqual(apiCtrl.label, '[REDACTED_SECRET]');

    const btnCtrl = controls.find(c => c.targetDomId === 'btn_submit');
    assert.strictEqual(btnCtrl.label, 'Submit Form');
  });

  // TEST 3: ContextFusionEngine Defense-in-Depth
  test('ContextFusionEngine.fuseContext applies defense-in-depth label sanitization', () => {
    const domData = {
      url: 'http://127.0.0.1:8000/test',
      pageTitle: 'Test Page',
      elements: [
        { id: 'elem_1', role: 'INPUT', label: 'Unsanitized john@example.com', sensitivity: 'SENSITIVE' }
      ]
    };

    const perceptionData = {
      engine: 'VisualBrowserControlDetector',
      browserControls: [
        { id: 'vctrl_1', controlType: 'INPUT', label: 'Raw Key sk_live_99999', targetDomId: 'elem_1' }
      ]
    };

    const result = ContextFusionEngine.fuseContext(domData, perceptionData, [], null, 'Fill form');

    const fusedDomElem = result.unifiedContext.domElements[0];
    assert.strictEqual(fusedDomElem.label, 'Unsanitized [EMAIL]');

    const fusedBrowserCtrl = result.unifiedContext.visualContext.browserControls[0];
    assert.strictEqual(fusedBrowserCtrl.label, 'Raw Key [REDACTED_SECRET]');
  });

  // TEST 4: Full End-to-End Audit 4 Vulnerability Leak Path Test
  await asyncTest('Full E2E Audit 4 Leak Path: Placeholder -> Detection -> Fusion -> Server Payload -> Receipt', async () => {
    const rawEmail = 'john@example.com';
    const rawPhone = '+1 555 123 4567';
    const rawSecret = 'TEST_API_KEY_AEGIS_01';

    // 1. Raw DOM Placeholder Collection (content.js simulation)
    const domData = {
      url: 'http://127.0.0.1:8000/audit4-test.html',
      pageTitle: 'Audit 4 Vulnerability Test',
      elements: [
        { id: 'input_email', role: 'INPUT', label: rawEmail, sensitivity: 'SENSITIVE', safeRepresentation: '[EMAIL]' },
        { id: 'input_phone', role: 'INPUT', label: rawPhone, sensitivity: 'SENSITIVE', safeRepresentation: '[PHONE]' },
        { id: 'input_secret', role: 'INPUT', label: rawSecret, sensitivity: 'HIGHLY_SENSITIVE', safeRepresentation: '[REDACTED_CREDENTIAL]' }
      ]
    };

    // 2. Control Detection (visual-browser-control-detector.js)
    const perceptionResult = await VisualBrowserControlDetector.detectControls('data:image/png;base64,mock', domData);
    assert.strictEqual(perceptionResult.browserControls.length, 3);

    // Verify sanitization before browserControls[].label
    perceptionResult.browserControls.forEach(ctrl => {
      assert.strictEqual(ctrl.label.includes(rawEmail), false, `Raw email leaked in control ${ctrl.id}`);
      assert.strictEqual(ctrl.label.includes(rawPhone), false, `Raw phone leaked in control ${ctrl.id}`);
      assert.strictEqual(ctrl.label.includes(rawSecret), false, `Raw secret leaked in control ${ctrl.id}`);
    });

    // 3. Context Fusion (context-fusion.js)
    const fusionResult = ContextFusionEngine.fuseContext(domData, perceptionResult, [], null, 'Submit audit test form');
    const unifiedContext = fusionResult.unifiedContext;

    // 4. Server Payload Construction (POST /plan payload)
    const payloadStr = JSON.stringify(unifiedContext);
    assert.strictEqual(payloadStr.includes(rawEmail), false, 'Raw email found in final serialized /plan payload!');
    assert.strictEqual(payloadStr.includes(rawPhone), false, 'Raw phone found in final serialized /plan payload!');
    assert.strictEqual(payloadStr.includes(rawSecret), false, 'Raw secret found in final serialized /plan payload!');

    // 5. Server Payload Validation (Fail-closed check via Python server/main.py validate_sanitized_payload)
    const { execSync } = require('child_process');
    const fs = require('fs');
    const path = require('path');
    const venvPy = path.resolve(__dirname, '../server/venv/Scripts/python.exe');
    const pythonBin = process.env.PYTHON_BIN || (fs.existsSync(venvPy) ? `"${venvPy}"` : 'python');
    const projectRoot = path.resolve(__dirname, '..').replace(/\\/g, '/');
    const pyCmd = `${pythonBin} -c "import json, sys; sys.path.insert(0, '${projectRoot}'); from server.main import validate_sanitized_payload; raw = sys.stdin.read(); payload = json.loads(raw); err = validate_sanitized_payload(raw, payload); print('REJECTED:' + err if err else 'ACCEPTED')"`;

    const cleanResult = execSync(pyCmd, { input: payloadStr, encoding: 'utf-8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } }).trim();
    assert.strictEqual(cleanResult, 'ACCEPTED', `Expected clean payload to be ACCEPTED by server validation, got: ${cleanResult}`);

    // 6. Tamper Re-injection Test: Intentionally inject raw email into browserControls label and verify server rejection
    const tamperedPayload = JSON.parse(payloadStr);
    tamperedPayload.visualContext.browserControls[0].label = `Leaked ${rawEmail}`;
    const tamperedStr = JSON.stringify(tamperedPayload);

    const tamperedResult = execSync(pyCmd, { input: tamperedStr, encoding: 'utf-8' }).trim();
    assert.strictEqual(tamperedResult.startsWith('REJECTED'), true, `Expected server rejection for tampered raw email, got: ${tamperedResult}`);
    assert.strictEqual(tamperedResult.includes('Raw email'), true, 'Server did not specify raw email in rejection detail!');

    // 7. Privacy Receipt Verification (privacy-receipt.js)
    const { AuditTrailCollector } = require('../privacy-receipt.js');
    const collector = new AuditTrailCollector('session_test_audit4');
    collector.setTask(unifiedContext.task.safeTaskRepresentation);
    collector.setPage(unifiedContext.page.title, unifiedContext.page.url);
    collector.recordEvent('TASK_INIT', 'TASK_STARTED', 'SUCCESS', { taskRepresentation: unifiedContext.task.safeTaskRepresentation });
    collector.recordEvent('VISUAL_PERCEPTION', 'PERCEPTION_COMPLETED', 'SUCCESS', { browserControlsCount: unifiedContext.visualContext.browserControls.length });
    const receipt = collector.generateReceipt('COMPLETED');
    const receiptStr = JSON.stringify(receipt);

    assert.strictEqual(receiptStr.includes(rawEmail), false, 'Raw email found in privacy receipt!');
    assert.strictEqual(receiptStr.includes(rawPhone), false, 'Raw phone found in privacy receipt!');
    assert.strictEqual(receiptStr.includes(rawSecret), false, 'Raw secret found in privacy receipt!');
  });

  console.log('-----------------------------------------------------------');
  console.log(`RESULTS: ${passed}/${total} label privacy tests PASSED.`);
  console.log('-----------------------------------------------------------');

  if (passed !== total) {
    process.exit(1);
  }
}

runLabelPrivacyTests().catch(err => {
  console.error('Test suite runner error:', err);
  process.exit(1);
});
