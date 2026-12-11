// Simulate the native LivePoll bridge without a Windows USB device.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('app.js', 'utf8');
const start = source.indexOf('let livePollRun = null;');
const end = source.indexOf('let configNavActive = false;', start);
assert.ok(start >= 0 && end > start);
function makeNode() {
  return { textContent: '', value: '', hidden: false, children: [], attrs: {},
    replaceChildren(...nodes) { this.children = nodes; },
    append(node) { this.children.push(node); },
    setAttribute(key, value) { this.attrs[key] = value; },
    addEventListener(type, fn) { this[type] = fn; } };
}
const nodes = new Map();
const document = {
  getElementById(id) { if (!nodes.has(id)) nodes.set(id, makeNode()); return nodes.get(id); },
  createElementNS() { return makeNode(); }
};
const sandbox = vm.createContext({ document, Option: function(text, value) { this.text = text; this.value = value; },
  performance: { now: () => 1000 }, crypto: { randomUUID: () => 'test-run' },
  window: { chrome: { webview: { postMessage() {} } } } });
vm.runInContext(source.slice(start, end), sandbox);
const el = name => document.getElementById('live-poll-' + name);
const frame = streams => sandbox.applyLivePoll({ type: 'live-poll-data', id: 'test-run', streams, gamepadsDetected: streams.length });
const pad = (key, hz = 1000, endpointKey = key + '-pipe') =>
  ({key, endpointKey, label: 'Gamepad ' + key, controller: true, hz, interval: 1000 / hz, jitter: 0.001, samples: hz});
const mouse = {...pad('mouse', 8000), label: 'Mouse', controller: false};
sandbox.startLivePoll();
assert.equal(el('device-picker').hidden, true);
frame([mouse]);
assert.equal(el('device-picker').hidden, true);
assert.equal(el('device').children.length, 0);
assert.equal(el('hz').textContent, '—');
frame([mouse, pad('pad1')]);
assert.equal(el('device-picker').hidden, true);
assert.equal(el('device').value, 'pad1');
assert.equal(el('device').children.length, 1);
assert.match(el('hz').textContent, /1,?000 Hz/);
assert.equal(el('detected-name').textContent, 'Gamepad pad1');
frame([mouse, pad('pad2', 8000), pad('pad1')]);
assert.equal(el('device-picker').hidden, false);
assert.deepEqual(el('device').children.map(x=>x.value), ['pad1','pad2']);
assert.equal(el('device').value, 'pad1');
el('device').change({ target: { value: 'pad2' } });
frame([mouse, pad('pad2', 8000), pad('pad1')]);
assert.equal(el('device').value, 'pad2');
assert.match(el('hz').textContent, /8,?000 Hz/);
el('device').change({ target: { value: 'mouse' } });
frame([mouse, pad('pad2', 8000), pad('pad1')]);
assert.equal(el('device').value, 'pad2');
frame([mouse, pad('pad1')]);
assert.equal(el('device').value, 'pad1');
assert.equal(el('device-picker').hidden, true);
frame([mouse]);
assert.equal(el('hz').textContent, '—');
assert.equal(el('device').children.length, 0);
frame([pad('pad2', 8000)]);
assert.equal(el('device').value, 'pad2');
assert.match(el('hz').textContent, /8,?000 Hz/);
frame([pad('pad2', 1000, 'new-pipe')]);
assert.match(el('hz').textContent, /1,?000 Hz/);
assert.match(el('range').textContent, /1,?000 \/ 1,?000 Hz/);
console.log('LivePoll controller-only selection tests passed.');
