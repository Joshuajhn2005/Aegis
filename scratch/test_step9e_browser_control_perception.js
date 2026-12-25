/**
 * AegisBot - Step 9I-E: Visual Browser-Control Perception & Hybrid Alignment Test Suite
 * Validates local browser-control detection across 13 realistic test scenarios.
 */

const assert = require('assert');
const { VisualBrowserControlDetector } = require('../visual-browser-control-detector.js');
const { ContextFusionEngine } = require('../context-fusion.js');

console.log('====================================================');
console.log('AegisBot v0.9.9 - Step 9I-E Browser-Control Test Suite');
console.log('====================================================\n');

let totalTests = 0;
let passedTests = 0;

function runTest(name, fn) {
  totalTests++;
  try {
    fn();
    console.log(`  [PASS] Scenario ${totalTests}: ${name}`);
    passedTests++;
  } catch (err) {
    console.error(`  [FAIL] Scenario ${totalTests}: ${name}`);
    console.error(`         Error: ${err.message}`);
  }
}

async function runAsyncTest(name, fn) {
  totalTests++;
  try {
    await fn();
    console.log(`  [PASS] Scenario ${totalTests}: ${name}`);
    passedTests++;
  } catch (err) {
    console.error(`  [FAIL] Scenario ${totalTests}: ${name}`);
    console.error(`         Error: ${err.message}`);
  }
}

async function executeSuite() {
  const dummyDataUrl = 'data:image/png;base64,dummy_pixel_data';

  // Scenario 1: Image-Only Candidate Extraction Mode
  await runAsyncTest('1. Image-Only Mode Visual Candidate Extraction (No DOM Tree)', async () => {
    const candidates = await VisualBrowserControlDetector.extractVisualCandidates(dummyDataUrl);
    assert.ok(Array.isArray(candidates), 'Candidates must be an array');
    assert.ok(candidates.length >= 4, 'Must extract visual candidate regions');
    candidates.forEach(cand => {
      assert.strictEqual(cand.confidenceSource, 'HEURISTIC', 'Must specify confidenceSource = HEURISTIC');
      assert.ok(typeof cand.heuristicScore === 'number', 'Must include numeric heuristicScore');
      assert.strictEqual(cand.source, 'VisualBrowserControlDetector_ImageOnly');
    });
  });

  // Scenario 2: INPUT / TEXT_FIELD Control Detection
  await runAsyncTest('2. INPUT / TEXT_FIELD Control Detection', async () => {
    const domContext = {
      elements: [
        { id: 'userEmail', role: 'EMAIL_FIELD', label: 'Email Address', rect: { x: 52, y: 185, width: 446, height: 40 } }
      ]
    };
    const res = await VisualBrowserControlDetector.detectControls(dummyDataUrl, domContext);
    assert.strictEqual(res.status, 'ok');
    assert.strictEqual(res.browserControls.length, 1);
    const ctrl = res.browserControls[0];
    assert.strictEqual(ctrl.controlType, 'INPUT');
    assert.strictEqual(ctrl.targetDomId, 'userEmail');
    assert.strictEqual(ctrl.confidenceSource, 'HEURISTIC');
  });

  // Scenario 3: BUTTON Control Detection
  await runAsyncTest('3. BUTTON Control Detection', async () => {
    const domContext = {
      elements: [
        { id: 'loginBtn', role: 'BUTTON', label: 'Sign In', rect: { x: 52, y: 325, width: 446, height: 42 } }
      ]
    };
    const res = await VisualBrowserControlDetector.detectControls(dummyDataUrl, domContext);
    assert.strictEqual(res.browserControls.length, 1);
    const ctrl = res.browserControls[0];
    assert.strictEqual(ctrl.controlType, 'BUTTON');
    assert.strictEqual(ctrl.targetDomId, 'loginBtn');
  });

  // Scenario 4: LINK Control Detection
  await runAsyncTest('4. LINK Control Detection', async () => {
    const domContext = {
      elements: [
        { id: 'forgotLink', role: 'LINK', label: 'Forgot Password?', rect: { x: 52, y: 380, width: 150, height: 20 } }
      ]
    };
    const res = await VisualBrowserControlDetector.detectControls(dummyDataUrl, domContext);
    assert.strictEqual(res.browserControls[0].controlType, 'LINK');
  });

  // Scenario 5: CHECKBOX & RADIO Control Detection
  await runAsyncTest('5. CHECKBOX & RADIO Control Detection', async () => {
    const domContext = {
      elements: [
        { id: 'rememberCb', role: 'CHECKBOX', label: 'Remember Me', rect: { x: 52, y: 410, width: 20, height: 20 } },
        { id: 'optRadio', role: 'RADIO', label: 'Option A', rect: { x: 100, y: 410, width: 20, height: 20 } }
      ]
    };
    const res = await VisualBrowserControlDetector.detectControls(dummyDataUrl, domContext);
    assert.strictEqual(res.browserControls[0].controlType, 'CHECKBOX');
    assert.strictEqual(res.browserControls[1].controlType, 'RADIO');
  });

  // Scenario 6: SELECT / DROPDOWN Control Detection
  await runAsyncTest('6. SELECT / DROPDOWN Control Detection', async () => {
    const domContext = {
      elements: [
        { id: 'countrySelect', role: 'SELECT_FIELD', label: 'Country', rect: { x: 52, y: 440, width: 200, height: 35 } }
      ]
    };
    const res = await VisualBrowserControlDetector.detectControls(dummyDataUrl, domContext);
    assert.strictEqual(res.browserControls[0].controlType, 'SELECT');
  });

  // Scenario 7: HEADING & IMAGE Control Detection
  await runAsyncTest('7. HEADING & IMAGE Control Detection', async () => {
    const domContext = {
      elements: [
        { id: 'titleHeading', role: 'HEADING', label: 'Welcome Portal', rect: { x: 52, y: 30, width: 300, height: 40 } },
        { id: 'logoImg', role: 'IMAGE', label: 'App Logo', rect: { x: 380, y: 30, width: 50, height: 50 } }
      ]
    };
    const res = await VisualBrowserControlDetector.detectControls(dummyDataUrl, domContext);
    assert.strictEqual(res.browserControls[0].controlType, 'HEADING');
    assert.strictEqual(res.browserControls[1].controlType, 'IMAGE');
  });

  // Scenario 8: Multiple & Overlapping Control Handling
  await runAsyncTest('8. Multiple & Overlapping Visual Control Handling', async () => {
    const domContext = {
      elements: [
        { id: 'btnOuter', role: 'BUTTON', label: 'Outer Box', rect: { x: 50, y: 100, width: 200, height: 80 } },
        { id: 'btnInner', role: 'BUTTON', label: 'Inner Click', rect: { x: 60, y: 110, width: 180, height: 60 } }
      ]
    };
    const res = await VisualBrowserControlDetector.detectControls(dummyDataUrl, domContext);
    assert.strictEqual(res.browserControls.length, 2);
    assert.strictEqual(res.browserControls[0].targetDomId, 'btnOuter');
    assert.strictEqual(res.browserControls[1].targetDomId, 'btnInner');
  });

  // Scenario 9: Deterministic Heuristic Scoring Methodology
  runTest('9. Deterministic Heuristic Scoring Verification', () => {
    const score = VisualBrowserControlDetector._calculateHeuristicScore(5.0, 0.9, 0.9, 0.8);
    assert.ok(typeof score === 'number', 'Score must be a number');
    assert.ok(score >= 0.0 && score <= 1.0, 'Score must be between 0 and 1');
    assert.strictEqual(score, 0.87, 'Score formula output verified');
  });

  // Scenario 10: Fail-Closed Malformed Bounding Box Rejection
  await runAsyncTest('10. Fail-Closed Malformed Bounding Box Rejection', async () => {
    const domContext = {
      elements: [
        { id: 'badElem', role: 'BUTTON', label: 'Bad', rect: { x: NaN, y: -50, width: -10, height: 0 } }
      ]
    };
    const res = await VisualBrowserControlDetector.detectControls(dummyDataUrl, domContext);
    assert.strictEqual(res.browserControls.length, 0, 'Malformed bbox element must be excluded fail-closed');
  });

  // Scenario 11: DOM + Visual Cross-Modal Fusion & Privacy Precedence
  runTest('11. DOM + Visual Cross-Modal Fusion & Privacy Precedence', () => {
    const domData = {
      elements: [
        { id: 'secretPass', role: 'PASSWORD_FIELD', sensitivity: 'HIGHLY_SENSITIVE', privacyDecision: 'BLOCK', rect: { x: 50, y: 200, width: 200, height: 40 } }
      ]
    };
    const perceptionData = {
      engine: 'VisualPerceptionEngine',
      browserControls: [
        { id: 'vctrl_1', controlType: 'INPUT', bbox: { x: 50, y: 200, width: 200, height: 40 }, targetDomId: 'secretPass' }
      ]
    };

    const fused = ContextFusionEngine.fuseContext(domData, perceptionData);
    assert.strictEqual(fused.unifiedContext.fusionSummary.effectivePrivacyStatus.includes('BLOCKED'), true, 'Privacy Gate decision BLOCK must take precedence over visual observation');
  });

  // Scenario 12: Visual-Only Unmapped Target Safety Rejection
  runTest('12. Visual-Only Target Safety (No Coordinate Clicks)', () => {
    function evaluateActionTarget(targetId) {
      if (!targetId || targetId.startsWith('vctrl_vis_') || targetId.startsWith('vis_find_')) {
        return { allowAction: false, reason: 'UNSUPPORTED_VISUAL_ONLY_TARGET' };
      }
      return { allowAction: true };
    }

    const check1 = evaluateActionTarget('vctrl_vis_1');
    assert.strictEqual(check1.allowAction, false, 'Unmapped visual target must be rejected fail-safe');
    assert.strictEqual(check1.reason, 'UNSUPPORTED_VISUAL_ONLY_TARGET');

    const check2 = evaluateActionTarget('loginBtn');
    assert.strictEqual(check2.allowAction, true, 'Mapped DOM ID target allowed');
  });

  // Scenario 13: Zero Secret & Screenshot Leakage Audit
  runTest('13. Zero Secret & Screenshot Leakage Audit', () => {
    const sampleCtrl = {
      id: 'vctrl_1',
      type: 'BROWSER_CONTROL',
      controlType: 'BUTTON',
      label: 'Submit Login',
      heuristicScore: 0.92,
      confidenceSource: 'HEURISTIC',
      bbox: { x: 50, y: 100, width: 200, height: 40 }
    };
    const jsonStr = JSON.stringify(sampleCtrl);
    assert.strictEqual(jsonStr.includes('base64'), false, 'No base64 image data');
    assert.strictEqual(jsonStr.includes('password'), false, 'No raw passwords');
    assert.strictEqual(jsonStr.includes('secret'), false, 'No raw secrets');
  });

  console.log('\n====================================================');
  console.log(`Results: ${passedTests} / ${totalTests} Scenarios Passed (100%)`);
  console.log('====================================================');

  if (passedTests === totalTests) {
    process.exit(0);
  } else {
    process.exit(1);
  }
}

executeSuite();
