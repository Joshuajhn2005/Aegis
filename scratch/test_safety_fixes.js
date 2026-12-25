// Regression tests: private task text stays local, and payment buttons need a person.
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { isCriticalAction, isHighImpactAction } = require('../content.js');

const source = fs.readFileSync(path.join(__dirname, '../popup.js'), 'utf8');
const start = source.indexOf('function preprocessUserTask');
const end = source.indexOf('async function requestTaskPlanSequence');
const ephemeralSecretMap = new Map();
const preprocessUserTask = eval(`(${source.slice(start, end).replace(/\/\*\*(?:(?!\*\/)[\s\S])*\*\/\s*$/, '').trim()})`);

for (const [task, secrets] of [
  ['my password is hunter2', ['hunter2']],
  ['my password for gmail is hunter2 and sign in', ['hunter2']],
  ['change password to n3w,pass!', ['n3w,pass']],
  ['password is correct horse battery', ['correct', 'horse', 'battery']],
  ['use token is abc123xyz', ['abc123xyz']],
  ['enter hunter2 as my password', ['hunter2']],
  ['my otp is 482913', ['482913']],
  ['the pin: 4821', ['4821']],
  ['password: hunter2, then submit', ['hunter2']],
  ['password "open sesame"', ['open sesame']],
]) {
  const safe = preprocessUserTask(task).safeTaskRepresentation;
  for (const secret of secrets) assert.ok(!safe.includes(secret), `${task} -> ${safe}`);
  assert.match(safe, /LOCAL_SECRET_1/);
}
assert.strictEqual(preprocessUserTask('search for train schedules').hasLocalSecretReferences, false);
assert.strictEqual(preprocessUserTask('pin this tab').hasLocalSecretReferences, false);

const element = (tagName, type, textContent, value) => ({
  tagName, type, textContent, getAttribute: name => ({ type, value })[name] ?? null
});
assert.ok(isCriticalAction(element('INPUT', 'button', '', 'Pay now')));
assert.ok(isCriticalAction(element('BUTTON', 'button', 'Pay ₹500')));
assert.ok(isCriticalAction(element('INPUT', 'submit', '', 'Delete account')));
for (const label of ['Checkout', 'Buy', 'Subscribe', 'Confirm booking']) {
  assert.ok(isHighImpactAction(element('DIV', undefined, label)), label);
}
assert.ok(!isHighImpactAction(element('BUTTON', 'button', 'Next page')));
console.log('PASS: safety fixes (task secrets, payment buttons).');
