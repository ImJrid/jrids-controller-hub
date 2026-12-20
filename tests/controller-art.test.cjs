const assert = require('node:assert/strict');
const { classify } = require('../controller-art.js');
const cases = [
  ['Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', 'ps5'],
  ['DualSense Edge (STANDARD GAMEPAD Vendor: 054C Product: 0DF2)', 'ps5'],
  ['Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 05c4)', 'ps4'],
  ['054c-09cc-Wireless Controller', 'ps4'],
  ['USB\\VID_054C&PID_0BA0\\1234', 'ps4'],
  ['USB\\VID_054C&PID_0CE6\\1234', 'ps5'],
  ['Xbox 360 Controller (XInput STANDARD GAMEPAD)', 'generic'],
  ['HyperStrike XINPUT', 'generic'],
  ['SuiOvOi Xinput', 'generic'],
  ['USB\\VID_045E&PID_0B12\\1234', 'xbox'],
  ['Controller (Vendor: 045e Product: 02fd)', 'xbox'],
  ['Xbox Wireless Controller', 'xbox'],
  ['DualSense Wireless Controller', 'ps5'],
  ['DUALSHOCK 4 Wireless Controller', 'ps4'],
  ['PS5 Controller', 'ps5'],
  ['PlayStation 4 Controller', 'ps4'],
  ['PS4 label (Vendor: 054c Product: 0ce6)', 'ps5'],
  ['PS5 label (Vendor: 054c Product: 09cc)', 'ps4'],
  ['PS5 label (Vendor: 045e Product: 0b12)', 'xbox'],
  ['USB\\VID_1209&PID_4B14\\Marius', 'generic'],
  ['Marius (STANDARD GAMEPAD Vendor: 1209 Product: 4b14)', 'generic'],
  ['Wireless Controller', 'generic'],
  ['STANDARD GAMEPAD', 'generic'],
  ['Generic 054c 0ce6 controller', 'generic'],
  ['Controller (Vendor: 054c Product: 0268)', 'generic'],
  ['Controller (Vendor: 054c Product: ffff)', 'generic'],
  ['Controller (Vendor: 045e Product: 0026)', 'generic'],
  ['Controller (Vendor: 054c Product: 0ce60)', 'generic'],
  ['Controller (Vendor: 0054c Product: 0ce6)', 'generic'],
  ['PS4 / PS5 compatible controller', 'generic'],
  ['Xbox / PS5 adapter', 'generic'],
  ['DualShock 3', 'generic'],
  ['<img src=x onerror=alert(1)>', 'generic'],
  ['', 'generic'], [null, 'generic'], [undefined, 'generic'], [{ id: 'PS5' }, 'generic']
];
for (const [input, expected] of cases) assert.equal(classify(input), expected, String(input));
console.log(`Controller artwork: ${cases.length} identification cases passed.`);
const { automatic, artwork } = require('../controller-art.js');
for (const [model, layout] of Object.entries({'MH4':'ps4','MH5':'ps5','MHX':'xbox',
  'HS-DS4':'ps4','HS2-P4':'ps4','Suiovoi DS4':'ps4','Suiovoi DS5':'ps5'})) {
  assert.equal(automatic({model}, 'Xbox Wireless Controller'), layout);
}
for (const board of ['marius','hyperstrike','suiovoi']) assert.equal(automatic({board}, 'Xbox Wireless Controller'), '');
for (const boardLayout of ['ps4','ps5'])
  assert.equal(automatic({board:'suiovoi',model:'',boardLayout},'Xbox Wireless Controller'), boardLayout);
assert.equal(automatic({board:'suiovoi',boardLayout:'xbox'},'Xbox Wireless Controller'),'');
assert.equal(automatic({board:'marius',model:'MH5',boardLayout:'ps4'}),'ps5');
assert.equal(automatic({key:'USB\\VID_1A86&PID_1235\\123',product:'Xbox Controller'}),'');
assert.deepEqual(Object.keys(artwork).sort(), ['ps4','ps5','xbox']);
assert.equal(automatic({key:'USB\\VID_045E&PID_0B12\\X',product:'Xbox Wireless Controller'}),'xbox');
assert.equal(automatic({key:'USB\\VID_054C&PID_0CE6\\X',product:'Wireless Controller'}),'ps5');
assert.equal(automatic({key:'USB\\VID_054C&PID_0DF2\\X',product:'DualSense Edge Wireless Controller'}),'ps5');
assert.equal(automatic({key:'USB\\VID_054C&PID_09CC\\X',board:'suiovoi',product:'SuiOvOi DS4'}),'');
assert.equal(automatic({key:'USB\\VID_054C&PID_09CC\\X',product:'Wireless Controller'}),'ps4');
assert.equal(automatic({key:'USB\\VID_1111&PID_2222\\Xbox',product:'XInput'}),'');
assert.equal(automatic(null,'Xbox Wireless Controller'),'xbox');
assert.equal(automatic(null,'DualSense Wireless Controller'),'ps5');
