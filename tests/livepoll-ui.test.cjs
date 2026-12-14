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
  ({key, endpointKey, label: 'Gamepad ' + key, controller: true, verified: true, ready: true, coverageMs: 5000, hz, interval: 1000 / hz, jitter: 0.001, samples: hz});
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

frame([{...pad('pad2'), verified: false}]);
assert.equal(el('hz').textContent, '—');
frame([{...pad('pad2'), ready: false, available: false, samples: 0, coverageMs: 0}]);
assert.equal(el('hz').textContent, '—');
assert.match(el('status').textContent, /first timed controller reports/);
frame([{...pad('pad2'), ready: false, available: true, samples: 1, coverageMs: 1}]);
assert.equal(el('hz').textContent, '—', 'one report is not a timing estimate');
frame([{...pad('pad2', 8000), ready: false, available: true, samples: 2, coverageMs: .125}]);
assert.match(el('hz').textContent, /8,?000 Hz/);
assert.match(el('status').textContent, /settling as more reports arrive/);
assert.match(el('window').textContent, /settling/);
assert.doesNotMatch(el('status').textContent, /Warming|5\.0 seconds|countdown/);
const earlyPath = el('line').attrs.d;
assert.ok(earlyPath.includes('M'), 'early estimate is graphed');
frame([{...pad('pad2', 8000), ready: true, available: true}]);
assert.match(el('hz').textContent, /8,?000 Hz/);
assert.match(el('window').textContent, /5 seconds/);
assert.ok(el('line').attrs.d.startsWith(earlyPath) && el('line').attrs.d.includes('L'), 'full window continues the existing graph');
frame([{...pad('pad2'), hz: 0, interval: 0, samples: 0, lastReportAgeMs: 5000}]);
assert.equal(el('hz').textContent, '0 Hz');
assert.match(el('status').textContent, /No recent/);
sandbox.applyLivePoll({type: 'live-poll-data', id: 'test-run', streams: [pad('pad2')], lostEvents: 42, failedTransfers: 2});
assert.match(el('quality').textContent, /42 ETW events lost/);
assert.match(el('quality').textContent, /2 failed controller transfers/);
frame([{...pad('pad2'), overflows: 1}]);
assert.equal(el('hz').textContent, '—');
assert.match(el('status').textContent, /overflowed/);
sandbox.applyLivePoll({type: 'live-poll-data', id: 'old-run', streams: [pad('pad2')]});
assert.equal(el('hz').textContent, '—');
sandbox.applyLivePoll({type: 'live-poll-error', id: 'test-run', message: 'Administrator permission was declined. Click Reconnect.'});
assert.match(el('status').textContent, /permission was declined/);
frame([pad('pad2')]);
assert.equal(el('hz').textContent, '—');
sandbox.startLivePoll();
frame([pad('pad2')]);
sandbox.applyLivePoll({type: 'live-poll-status', id: 'test-run', stopped: true, message: 'Capture ended.'});
assert.equal(el('hz').textContent, '—');
sandbox.startLivePoll();
frame([pad('pad2')]);
sandbox.stopLivePoll();
frame([pad('pad2', 8000)]);
assert.match(el('hz').textContent, /1,?000 Hz/);
console.log('LivePoll immediate readings, settling, loss, stale run, stopped capture and admin-error tests passed.');

sandbox.startLivePoll();
sandbox.applyLivePoll({type: 'live-poll-data', id: 'test-run', streams: [], gamepadsDetected: 1});
assert.equal(el('detected-name').textContent, 'Controller detected · checking USB timing');
assert.equal(el('hz').textContent, '—');
assert.equal(el('device-picker').hidden, true);
console.log('Detected-controller metadata-wait heading regression passed.');

assert.equal(el('axis').children[0].textContent, 10000);
frame([pad('8k', 8000)]);
assert.equal(el('axis').children[0].textContent, 10000);
assert.match(el('hz').textContent, /8,?000 Hz/);
assert.match(el('status').textContent, /50 ms refresh target/);
const unchangedAxisLabel = el('axis').children[0];
frame([pad('8k', 7999)]);
assert.equal(el('axis').children[0], unchangedAxisLabel, 'unchanged axis reuses its labels');
frame([pad('8k', 14000)]);
assert.equal(el('axis').children[0].textContent, 14000);
assert.notEqual(el('axis').children[0], unchangedAxisLabel, 'expanded scale updates labels');
console.log('8K graph baseline and automatic expansion tests passed.');

// A controller may expose several independently verified inputs. Never sum them,
// choose by traffic, expose other USB devices, or mix their graph histories.
sandbox.startLivePoll();
const slowInput = {...pad('multi', 1000, 'multi-81'), inputLabel: 'Interface 0 · Input 0x81'};
const fastInput = {...pad('multi', 8000, 'multi-82'), inputLabel: 'Interface 1 · Input 0x82'};
frame([slowInput]); // Metadata can arrive in separate frames.
assert.match(el('hz').textContent, /1,?000 Hz/);
frame([mouse, slowInput, fastInput]);
assert.equal(el('device-picker').hidden, true);
assert.equal(el('device').children.length, 1);
assert.equal(el('input-picker').hidden, false);
assert.equal(el('input').children.length, 3);
assert.equal(el('hz').textContent, '—');
assert.match(el('status').textContent, /Choose a controller input/);
el('input').change({target:{value:'multi-81'}});
frame([fastInput, slowInput]);
assert.match(el('hz').textContent, /1,?000 Hz/);
assert.equal(el('input').value, 'multi-81');
frame([{...fastInput,hz:12000}, slowInput]);
assert.match(el('hz').textContent, /1,?000 Hz/);
el('input').change({target:{value:'mouse-pipe'}});
frame([mouse, fastInput, slowInput]);
assert.equal(el('input').value, 'multi-81');
el('input').change({target:{value:'multi-82'}});
frame([fastInput, slowInput]);
assert.match(el('range').textContent, /8,?000 \/ 8,?000 Hz/);
assert.equal(el('input').value, 'multi-82');
frame([slowInput, {...fastInput, endpointKey:'multi-82-reconnected'}]);
assert.equal(el('hz').textContent, '—');
assert.equal(el('input').value, '');
frame([slowInput]);
assert.equal(el('input-picker').hidden, true);
assert.match(el('hz').textContent, /1,?000 Hz/);
frame([slowInput, fastInput, pad('second')]);
assert.equal(el('device').children.length, 2);
el('device').change({target:{value:'second'}});
frame([slowInput, fastInput, pad('second')]);
assert.equal(el('input-picker').hidden, true);
el('device').change({target:{value:'multi'}});
frame([slowInput, fastInput, pad('second')]);
assert.equal(el('hz').textContent, '—');
el('input').change({target:{value:'multi-81'}});
frame([{...slowInput,ready:false,samples:0}, fastInput]);
assert.match(el('status').textContent, /Waiting for reports/);
frame([{...slowInput,hz:0,interval:0,samples:0,lastReportAgeMs:6000}, fastInput]);
assert.equal(el('hz').textContent, '0 Hz');
assert.equal(el('input').value, 'multi-81');
console.log('Multiple verified inputs, selection persistence, isolation and reconnect tests passed.');

sandbox.startLivePoll();
sandbox.applyLivePoll({type:'live-poll-data',id:'test-run',streams:[],gamepadsDetected:1,ambiguous:1,
  conflictDetails:'Input 0x81: 2 registrations, 1 device objects, 2 endpoint objects',inventoryPasses:3});
assert.equal(el('hz').textContent,'—');
assert.match(el('status').textContent,/Input 0x81: 2 registrations/);
assert.match(el('status').textContent,/Completed refreshes: 3/);
frame([pad('recovered',8000)]);
assert.match(el('hz').textContent,/8,?000 Hz/);
assert.doesNotMatch(el('status').textContent,/duplicate registrations/);
console.log('Duplicate registration diagnostics and recovery display tests passed.');
