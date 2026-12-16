const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('app.js', 'utf8');
const start = source.indexOf('function versionParts(');
const end = source.indexOf('async function checkForUpdates(', start);
function element() {
  return { textContent: '', hidden: false, disabled: false, href: '', dataset: {},
    classList: { add() {}, remove() {} } };
}
const ids = Object.fromEntries(['update-status','update-open','update-modal','update-modal-copy','update-modal-now','update-modal-skip'].map(id => [id, element()]));
const context = vm.createContext({
  document: { getElementById: id => ids[id], querySelector: () => element() },
  localStorage: { getItem: () => null },
  APP_VERSION: '1.0.23', TEST_BUILD: false, SKIP_UPDATE_KEY: 'skip', UPDATE_PAGE: 'https://github.com/ImJrid/jrids-controller-hub/releases/latest',
});
vm.runInContext(source.slice(start, end), context);
context.setUpdateUi({ latest: '1.0.24', newer: true, prompt: true });
assert.equal(ids['update-modal'].hidden, false);
context.setUpdateUi({ latest: '1.0.24', installing: true });
assert.equal(ids['update-modal-now'].disabled, true);
context.setUpdateUi({ error: 'The update could not be installed.' });
assert.equal(ids['update-status'].textContent, 'The update could not be installed.');
assert.equal(ids['update-modal'].hidden, true, 'failed update must not leave a busy modal blocking retry');
context.setUpdateUi({ latest: '1.0.24', newer: true, prompt: true });
assert.equal(ids['update-modal-now'].disabled, false, 'retry must re-enable Update');
context.setUpdateUi({ manual: true });
assert.match(ids['update-status'].textContent, /Portable copy/);
assert.equal(ids['update-open'].hidden, false);
context.setUpdateUi({ latest: '1.0.23', newer: false });
assert.equal(ids['update-open'].hidden, true);
assert.equal(ids['update-modal'].hidden, true);
console.log('Update error recovery, retry, portable guidance and current-version UI tests passed.');
