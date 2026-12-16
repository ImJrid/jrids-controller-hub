const assert = require('node:assert/strict');
const { classify } = require('../controller-art.js');
const cases = [
  ['Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)', 'ps5'],
  ['DualSense Edge (STANDARD GAMEPAD Vendor: 054C Product: 0DF2)', 'ps5'],
  ['Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 05c4)', 'ps4'],
  ['054c-09cc-Wireless Controller', 'ps4'],
  ['USB\\VID_054C&PID_0BA0\\1234', 'ps4'],
  ['USB\\VID_054C&PID_0CE6\\1234', 'ps5'],
  ['Xbox 360 Controller (XInput STANDARD GAMEPAD)', 'xbox'],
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
