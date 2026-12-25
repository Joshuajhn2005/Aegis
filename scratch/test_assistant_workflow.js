const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const source = name => fs.readFileSync(path.join(__dirname, '..', name), 'utf8');

function element(tagName = 'button', attributes = {}, textContent = '') {
  return {
    tagName, textContent, id: attributes.id || '', name: attributes.name || '',
    placeholder: attributes.placeholder, href: attributes.href,
    value: '', isConnected: true, children: [],
    getAttribute: key => attributes[key] ?? null,
    hasAttribute: key => Object.hasOwn(attributes, key),
    getBoundingClientRect: () => ({ x: 115.19999694824219, y: 5, width: 150, height: 22 }),
    getClientRects: () => [{}],
    closest: () => null,
    addEventListener(event, callback) { this[event] = callback; },
    classList: { add() {}, remove() {} },
    style: {},
    set className(value) {},
    set innerHTML(value) { this.children = []; },
    appendChild(child) { this.children.push(child); },
    append(...children) { this.children.push(...children); },
    querySelector() { return this.children.find(child => child.tagName === 'span' && child.textContent === 'Pending'); },
    focus() { this.focused = true; },
    click() { this.clicks = (this.clicks || 0) + 1; },
    dispatchEvent() {}
  };
}

function browser({ demo = false, switchOnClaim = false, updateDemoResult = true, bridgeHttpStatus } = {}) {
  const url = new URL(demo ? 'http://127.0.0.1:8000/demo/agent-test.html' : 'https://example.test/private/path?secret=example#private');
  const search = element('input', { placeholder: 'Search keyword' });
  const submit = element('button', { type: demo ? 'button' : 'submit' }, 'Search');
  const output = { textContent: 'Search executed for: train schedules', dataset: { searchCount: '0' } };
  const click = submit.click.bind(submit);
  submit.click = () => {
    click();
    if (demo && updateDemoResult) {
      output.textContent = `Search executed for: ${search.value}`;
      output.dataset.searchCount = String(Number(output.dataset.searchCount) + 1);
    }
  };
  const link = element('a', { href: 'https://example.test/next' }, 'Next page');
  const controls = [search, submit, link];
  const challenges = [];
  let activeTab = 1;
  let contentMessage;
  const window = {
    location: url,
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1' }),
    scrollBy({ top }) { this.scroll = top; }
  };
  const silent = { log() {}, warn() {}, error() {} };
  vm.runInNewContext(source('content.js'), {
    window, location: url, URL, crypto: webcrypto, CSS: { escape: value => value }, Event, console: silent,
    chrome: { runtime: { onMessage: { addListener(callback) { contentMessage = callback; } } } },
    document: {
      title: 'Private account title',
      getElementById: id => id === 'result' ? output : null,
      querySelector: () => null,
      querySelectorAll: selector => selector.startsWith('iframe') ? challenges : controls
    }
  });

  const nodes = new Map();
  const node = id => {
    if (!nodes.has(id)) nodes.set(id, element());
    return nodes.get(id);
  };
  node('approvalBox').hidden = true;
  const requests = [];
  const bridgeRequests = [];
  const plannerUrls = [];
  let plan = [
    { type: 'FOCUS', target: { id: 'control_1' } },
    { type: 'TYPE', target: { id: 'control_1' }, text: 'train schedules' },
    { type: 'CLICK', target: { id: 'control_2' } }
  ];
  let plannerFailure;
  let includeValidation = true;
  let ready;
  const panelContext = vm.createContext({
    URL, AbortSignal, performance, TextEncoder, console: silent, setTimeout,
    fetch: async (endpoint, options) => {
      if (endpoint.endsWith('/config')) return { json: async () => ({}) };
      if (endpoint.endsWith('/bridge')) {
        const body = JSON.parse(options.body);
        bridgeRequests.push(body);
        if (bridgeHttpStatus) return { ok: false, status: bridgeHttpStatus };
        if (body.op === 'claim' && switchOnClaim) activeTab = 2;
        return {
          ok: true, json: async () => body.op === 'claim'
            ? { job: { id: 'demo-job', query: 'train schedules' } } : { state: body.outcome }
        };
      }
      plannerUrls.push(endpoint);
      requests.push(JSON.parse(options.body));
      if (plannerFailure) return { ok: false, status: 503, json: async () => plannerFailure };
      return {
        ok: true,
        json: async () => ({
          status: 'ok', actions: plan,
          planValidation: includeValidation
            ? { stepsValidated: plan.length, sequenceCoherenceChecked: true } : undefined
        })
      };
    },
    document: {
      addEventListener(event, callback) { ready = callback; },
      createElement: element,
      getElementById(id) {
        if (id.startsWith('planStepItem_')) return node('planStepsList').children.find(child => child.id === id);
        return node(id);
      }
    },
    chrome: {
      storage: { local: { get(keys, callback) { callback({ aegisSessionToken: 'test-token' }); } } },
      runtime: {},
      tabs: {
        query: async () => [{ id: activeTab, url: url.href }],
        sendMessage(tab, message, options, callback) {
          let response;
          contentMessage(message, {}, value => { response = value; });
          if (callback) callback(response);
          else return Promise.resolve(response);
        }
      }
    }
  });
  for (const name of ['context-fusion.js', 'privacy-receipt.js', 'popup.js']) {
    vm.runInContext(source(name), panelContext);
  }
  ready();
  node('taskInput').value = 'Search for train schedules';
  return {
    url, node, controls, challenges, search, submit, link, window, requests, bridgeRequests, plannerUrls,
    switchTab: () => { activeTab = 2; },
    setPlan: actions => { plan = actions; },
    failPlanner: () => { plannerFailure = { code: 'OLLAMA_UNAVAILABLE' }; },
    omitValidation: () => { includeValidation = false; },
    run: () => node('runTaskBtn').click()
  };
}

async function waitForApproval(tab) {
  for (let turn = 0; turn < 20 && tab.node('approvalBox').hidden; turn++) {
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.equal(tab.node('approvalBox').hidden, false, tab.node('errorMsg').textContent || tab.node('taskStatus').textContent);
}

async function main() {
  const bridged = browser({ demo: true });
  await bridged.node('desktopBridgeBtn').click();
  assert.deepEqual(bridged.bridgeRequests, [
    { op: 'claim' }, { op: 'complete', id: 'demo-job', outcome: 'completed', verified: true }
  ]);
  assert.match(bridged.plannerUrls[0], /desktop_demo=1$/);
  assert.equal(bridged.search.value, 'train schedules');
  assert.equal(bridged.submit.clicks, 1);
  const changedDemo = browser({ demo: true, switchOnClaim: true });
  await changedDemo.node('desktopBridgeBtn').click();
  assert.deepEqual(changedDemo.bridgeRequests[1], { op: 'complete', id: 'demo-job', outcome: 'failed', verified: false });
  assert.equal(changedDemo.requests.length, 0);
  assert.equal(changedDemo.submit.clicks, undefined);

  const staleResult = browser({ demo: true, updateDemoResult: false });
  await staleResult.node('desktopBridgeBtn').click();
  assert.equal(staleResult.submit.clicks, 1);
  assert.deepEqual(staleResult.bridgeRequests[1], { op: 'complete', id: 'demo-job', outcome: 'failed', verified: false });

  const missingBridge = browser({ demo: true, bridgeHttpStatus: 404 });
  await missingBridge.node('desktopBridgeBtn').click();
  assert.match(missingBridge.node('desktopBridgeStatus').textContent, /FastAPI does not have the current desktop bridge/);
  assert.equal(missingBridge.submit.clicks, undefined);

  const nonDemo = browser();
  await nonDemo.node('desktopBridgeBtn').click();
  assert.match(nonDemo.node('desktopBridgeStatus').textContent, /Open the local search demo/);
  assert.equal(nonDemo.bridgeRequests.length, 0);

  const desktopTask = browser();
  desktopTask.node('taskInput').value = 'Open Notepad, write "A draft", and save it as draft.txt in my selected folder.';
  await desktopTask.run();
  assert.match(desktopTask.node('errorMsg').textContent, /Open AegisBot Desktop/);
  assert.equal(desktopTask.requests.length, 0);

  const approved = browser();
  const task = approved.run();
  await waitForApproval(approved);
  assert.equal(approved.search.value, 'train schedules');
  assert.equal(approved.submit.clicks, undefined);
  assert.equal(approved.requests[0].page.url, 'https://example.test/');
  assert.equal(approved.requests[0].page.title, 'example.test');
  assert.ok(!('viewport' in approved.requests[0].page));
  assert.ok(approved.requests[0].domElements.every(control => !('rect' in control)));
  assert.ok(!('sanitizedImage' in approved.requests[0]));
  approved.node('approveBtn').onclick();
  await task;
  assert.equal(approved.submit.clicks, 1);
  assert.match(approved.node('taskStatus').textContent, /Completed 3 browser actions/);

  const unavailable = browser();
  unavailable.failPlanner();
  await unavailable.run();
  assert.match(unavailable.node('errorMsg').textContent, /FastAPI is running, but it could not reach Ollama/);
  assert.equal(unavailable.search.value, '');
  assert.equal(unavailable.submit.clicks, undefined);
  assert.equal(unavailable.node('receiptStatusBadge').textContent, 'FAILED');

  const unvalidated = browser();
  unvalidated.omitValidation();
  await unvalidated.run();
  assert.match(unvalidated.node('errorMsg').textContent, /did not confirm that it validated the entire plan/);
  assert.equal(unvalidated.search.value, '');
  assert.equal(unvalidated.submit.clicks, undefined);

  for (const change of [tab => tab.switchTab(), tab => { tab.url.pathname = '/new'; },
    tab => { tab.submit.textContent = 'Changed control'; }]) {
    const stale = browser();
    const pending = stale.run();
    await waitForApproval(stale);
    change(stale);
    stale.node('approveBtn').onclick();
    await pending;
    assert.equal(stale.submit.clicks, undefined);
    assert.equal(stale.node('receiptStatusBadge').textContent, 'FAILED');
  }

  const cancelled = browser();
  const pending = cancelled.run();
  await waitForApproval(cancelled);
  cancelled.node('cancelBtn').onclick();
  await pending;
  assert.equal(cancelled.submit.clicks, undefined);
  assert.equal(cancelled.node('receiptStatusBadge').textContent, 'CANCELLED');

  const blocked = browser();
  for (let count = 0; count < 110; count++) blocked.controls.push(element());
  blocked.controls.push(element('input', { type: 'password' }));
  await blocked.run();
  assert.equal(blocked.requests.length, 0);
  assert.equal(blocked.node('receiptStatusBadge').textContent, 'BLOCKED');

  const captcha = browser();
  captcha.challenges.push(element('iframe', { title: 'reCAPTCHA' }));
  await captcha.run();
  assert.equal(captcha.requests.length, 0);
  assert.equal(captcha.node('receiptStatusBadge').textContent, 'USER_INTERVENTION_REQUIRED');

  const scroll = browser();
  scroll.node('taskInput').value = 'Scroll down. My email is person@example.test and phone is 9876543210.';
  scroll.setPlan([{ type: 'SCROLL', direction: 'DOWN', amount: 300 }]);
  await scroll.run();
  assert.equal(scroll.window.scroll, 300);
  const exported = JSON.stringify(scroll.requests[0]);
  assert.doesNotMatch(exported, /person@example\.test|9876543210/);
  assert.match(exported, /LOCAL_SECRET_1/);

  const navigation = browser();
  navigation.setPlan([
    { type: 'CLICK', target: { id: 'control_3' } },
    { type: 'SCROLL', direction: 'DOWN', amount: 300 }
  ]);
  const linkTask = navigation.run();
  await waitForApproval(navigation);
  navigation.node('approveBtn').onclick();
  await linkTask;
  assert.equal(navigation.link.clicks, 1);
  assert.equal(navigation.window.scroll, undefined);
  console.log('PASS: assistant workflow, approval, cancellation, stale targets, privacy, CAPTCHA, scrolling and navigation.');
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
