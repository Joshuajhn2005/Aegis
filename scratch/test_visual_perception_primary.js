/**
 * AegisBot - Step 9I-B Primary Visual Model Test Suite
 * Validates VisualPerceptionEngine primary ONNX model initialization, inference,
 * engine status reporting ("YOLOS-Tiny — PRIMARY" vs "Layout Heuristic Baseline (Fallback)"),
 * and fallback behavior under model absence.
 */

const assert = require('assert');
const fs = require('fs');

// Set up node environment with browser globals for transformers
global.self = global;
global.window = global;
global.navigator = { userAgent: 'node' };
global.location = { href: 'http://localhost' };
global.Image = class {
  constructor() {
    setTimeout(() => {
      this.width = 550;
      this.height = 650;
      if (this.onload) this.onload();
    }, 5);
  }
};

const SAMPLE_PNG_BASE64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const SAMPLE_DATA_URL = `data:image/png;base64,${SAMPLE_PNG_BASE64}`;

async function main() {
  console.log('==================================================');
  console.log('Running Step 9I-B Primary Visual Model Test Suite');
  console.log('==================================================\n');

  // 1. Test Fallback Mode (window.transformers undefined)
  delete global.window.transformers;
  delete global.transformers;

  const VisualPerceptionEngine = require('../visual-perception.js');

  console.log('Testing Fallback Mode (transformers.js absent)...');
  const resFallback = await VisualPerceptionEngine.analyzeViewport(SAMPLE_DATA_URL);
  assert.strictEqual(resFallback.status, 'ok');
  assert.strictEqual(resFallback.engine, 'Layout Heuristic Baseline (Fallback)');
  assert.ok(Array.isArray(resFallback.observations));
  assert.ok(resFallback.observationsCount > 0);
  console.log(`✅ Fallback Engine verified: "${resFallback.engine}", observations=${resFallback.observationsCount}, latency=${resFallback.executionTimeMs}ms`);

  // 2. Test Primary Mode (window.transformers present via transformers.min.js import)
  console.log('\nLoading local transformers.min.js ES module...');
  const initStart = Date.now();
  const transformersModule = await import('../transformers.min.js');
  global.window.transformers = { ...transformersModule };
  const initLatency = Date.now() - initStart;

  assert.ok(global.window.transformers, 'window.transformers must be defined');
  assert.strictEqual(typeof global.window.transformers.pipeline, 'function', 'transformers.pipeline must be a function');
  console.log(`✅ Transformers.js loaded into window.transformers (Init Time: ${initLatency}ms)`);

  // Mock ONNX pipeline for offline unit test execution
  const mockPipeline = async (task, modelName) => {
    assert.strictEqual(task, 'object-detection');
    assert.strictEqual(modelName, 'Xenova/yolos-tiny');
    return async (inputDataUrl) => {
      assert.ok(inputDataUrl.startsWith('data:image/png'));
      return [
        { label: 'laptop', score: 0.94, box: { xmin: 32, ymin: 125, xmax: 486, ymax: 375 } },
        { label: 'remote', score: 0.88, box: { xmin: 52, ymin: 185, xmax: 446, ymax: 225 } },
        { label: 'cell phone', score: 0.91, box: { xmin: 52, ymin: 255, xmax: 446, ymax: 295 } }
      ];
    };
  };

  global.window.transformers.pipeline = mockPipeline;

  console.log('Testing Primary Mode (YOLOS-Tiny — PRIMARY)...');
  const inferStart = Date.now();
  const resPrimary = await VisualPerceptionEngine.analyzeViewport(SAMPLE_DATA_URL);
  const inferLatency = Date.now() - inferStart;

  assert.strictEqual(resPrimary.status, 'ok');
  assert.strictEqual(resPrimary.engine, 'YOLOS-Tiny — PRIMARY');
  assert.strictEqual(resPrimary.observationsCount, 3);

  const firstObs = resPrimary.observations[0];
  assert.strictEqual(firstObs.id, 'vis_1');
  assert.strictEqual(firstObs.type, 'object_detection');
  assert.strictEqual(firstObs.label, 'laptop');
  assert.strictEqual(firstObs.confidence, 0.94);
  assert.deepStrictEqual(firstObs.bbox, [32, 125, 454, 250]);

  console.log(`✅ Primary Engine verified: "${resPrimary.engine}", observations=${resPrimary.observationsCount}, inferenceLatency=${inferLatency}ms`);

  // 3. Security & Leak Check
  const resJson = JSON.stringify(resPrimary);
  assert.strictEqual(resJson.includes(SAMPLE_PNG_BASE64), false, 'Base64 image pixels must not leak into result');

  console.log('\n==================================================');
  console.log('Step 9I-B Primary Model Tests Finished: ALL PASSED');
  console.log('==================================================');
}

main().catch(err => {
  console.error('Fatal error running Step 9I-B primary vision model test suite:', err);
  process.exit(1);
});
