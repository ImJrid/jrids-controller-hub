// Browser fixtures exercise selection and lifecycle, not physical USB accuracy.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const production = process.argv.includes('--production');
const productionVersion = fs.readFileSync(path.join(__dirname, '../JridsControllerHub.csproj'), 'utf8').match(/<Version>([^<]+)<\/Version>/)[1];
const buildInfo = production
  ? { version: productionVersion, boards: false, test: false, title: 'Jrids Controller Hub' }
  : { version: '1.0.29-board.1', boards: true, test: true, title: 'Jrids Controller Hub Board Preview' };
const observations = require('./board-observations.json');
const devices = observations.map(o => ({ key: `USB\\VID_${o.vendorId}&PID_${o.productId}\\TEST`,
  product: o.usbProduct, board: o.board, ...(o.board === 'marius' ? {model:'MH5', label:'Marius MH5'} : {}) }));
(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('https://**/*', route => route.abort());
    await page.addInitScript(buildInfo => {
      window.jridsBuild = buildInfo;
      window.messages = [];
      window.bridgeHandlers = [];
      window.chrome = { webview: {
        postMessage: m => window.messages.push(m),
        addEventListener: (_, fn) => window.bridgeHandlers.push(fn),
        removeEventListener: (_, fn) => { window.bridgeHandlers = window.bridgeHandlers.filter(f => f !== fn); }
      } };
      window.testPads = [{ id: 'DualSense', connected: true, index: 0, buttons: [], axes: [] }];
      navigator.getGamepads = () => window.testPads;
    }, buildInfo);
    await page.goto(pathToFileURL(path.resolve(process.env.HUB_UI_ROOT || '.', 'index.html')).href);
    await page.locator('#welcome-start').click();
    assert.equal(await page.locator('[data-design-preview]:visible').count(), production ? 0 : 2);
    assert.equal((await page.locator('.update-hint').textContent()).startsWith('Board preview'), !production);
    assert.equal(await page.locator('#home-version').textContent(), buildInfo.version);
    const deliver = data => page.evaluate(data => window.bridgeHandlers.forEach(fn => fn({ data })), data);
    let lastReply = '';
    const reply = async (devices, error = false) => {
      await page.waitForFunction(id => window.messages.some(m => m.type === 'controller-boards' && m.id !== id && m === window.messages.findLast(x => x.type === 'controller-boards')), lastReply);
      lastReply = await page.evaluate(() => window.messages.findLast(m => m.type === 'controller-boards').id);
      await deliver({ type: 'controller-boards', id: lastReply, devices, error });
      return lastReply;
    };
    const boardText = () => page.locator('#home-controller-board').textContent();
    // Native target must own its name, board and art even with an unrelated browser pad.
    for (const d of devices) {
      await reply([d]);
      const label = { suiovoi: 'Suiovoi', hyperstrike: 'Hyperstrike', marius: 'Marius' }[d.board];
      const shown = d.label || (d.board === 'hyperstrike' ? 'HyperStrike' : label);
      assert.equal(await boardText(), `Board: ${shown}`);
      assert.equal(await page.locator('#home-controller-name').textContent(), shown);
      await page.waitForFunction(family => document.getElementById('home-controller-image').dataset.family === family,
        d.board === 'marius' ? 'ps5' : '');
      assert.match(await page.locator('#home-controller-transport').textContent(), /^Connection: USB/);
      assert.equal(await page.locator('#home-board-setup').getAttribute('data-config-title'), label);
    }
    const shots = path.resolve(production ? '../board-production-checks' : '../board-preview-checks');
    fs.mkdirSync(shots, { recursive: true });
    await page.screenshot({ path: path.join(shots, 'marius.png') });
    await page.locator('#home-board-setup').click();
    assert.equal(await page.evaluate(() => window.messages.findLast(m => m.type === 'open-config').url), 'https://setup.mariusheier.com/');
    await page.evaluate(() => showView('home'));
    // Stable multi-controller choice, explicit switch and reordered enumeration.
    await reply([devices[0], devices[2]]);
    assert.equal(await boardText(), 'Board: Marius MH5');
    assert.equal(await page.locator('#home-controller-picker').isVisible(), true);
    assert.equal(await page.inputValue('#home-controller-select'), '');
    const setInput = async (index, axis, button = false) => page.evaluate(({index, axis, button}) => {
      window.testPads[index].axes[0] = axis;
      window.testPads[index].buttons[0] = { pressed: button, value: +button };
      renderTester();
    }, { index, axis, button });
    await page.evaluate(() => {
      window.testPads = ['MH5 (Vendor: 39ae Product: 500a)', 'Sui (Vendor: 1209 Product: 4b14)']
        .map((id, index) => ({ id, index, connected: true, buttons: [{ value: 0, pressed: false }], axes: [0,0,0,0] }));
      renderTester();
    });
    await setInput(1, .12);
    assert.equal(await boardText(), 'Board: Marius MH5', 'Small stick drift cannot change boards');
    await setInput(1, -.8);
    assert.equal(await boardText(), 'Board: Suiovoi');
    assert.equal(await page.locator('#ht-index').textContent(), '1');
    assert.equal(await page.locator('#home-board-setup').getAttribute('data-config-url'), null);
    await page.locator('#home-board-setup').click();
    assert.ok(await page.locator('#view-suiovoi').isVisible());
    await page.locator('#view-suiovoi [data-view="software"]').click();
    assert.equal(await page.locator('.tile.detected').getAttribute('data-board-tool'), 'suiovoi');
    await setInput(0, 0, true);
    assert.equal(await boardText(), 'Board: Marius MH5');
    assert.equal(await page.locator('.tile.detected').getAttribute('data-board-tool'), 'marius');
    assert.equal(await page.locator('#home-board-setup').getAttribute('data-view'), null);
    await setInput(1, -.78);
    assert.equal(await boardText(), 'Board: Marius MH5', 'A held stick must not switch back');
    await page.locator('.nav-btn[data-view="home"]').click();
    await page.selectOption('#home-controller-select', devices[0].key);
    assert.equal(await boardText(), 'Board: Suiovoi');
    await setInput(0, 0);
    await setInput(0, 0, true);
    assert.equal(await boardText(), 'Board: Suiovoi', 'Manual USB selection takes priority');
    assert.equal(await page.locator('#ht-index').textContent(), '1', 'A unique USB lock also selects the matching tester input');
    await reply([devices[2], devices[0]]);
    assert.equal(await boardText(), 'Board: Suiovoi');
    for (const width of [980, 1360]) {
      await page.setViewportSize({ width, height: 720 });
      assert.equal(await page.evaluate(() => document.querySelector('.content').scrollWidth <= document.querySelector('.content').clientWidth + 1), true);
    }
    await page.screenshot({ path: path.join(shots, 'multiple-controllers.png') });
    await page.selectOption('#home-controller-select', '');
    assert.equal(await page.inputValue('#tester-select'), '');
    await page.evaluate(() => showView('jrids'));
    await page.selectOption('#tester-select', { index: 1 });
    assert.equal(await boardText(), 'Board: Marius MH5', 'A tester lock selects a uniquely matching board');
    await page.selectOption('#tester-select', '');
    assert.equal(await page.inputValue('#home-controller-select'), '');
    await page.evaluate(() => showView('home'));
    await page.evaluate(() => {
      for (const p of window.testPads) {
        p.id = 'Xbox 360 Controller (XInput STANDARD GAMEPAD)';
        p.axes[0] = 0;
        p.buttons[0] = { pressed:false, value:0 };
      }
      renderTester();
    });
    const lastActivity = () => page.evaluate(() => window.messages.findLast(m => m.type === 'controller-activity').id);
    await setInput(0, 0, true);
    const oldId = await lastActivity();
    await setInput(0, 0);
    await setInput(1, 0, true);
    await deliver({ type: 'controller-activity', id: await lastActivity(), hardware: '1209:4b14' });
    assert.equal(await boardText(), 'Board: Suiovoi');
    await deliver({ type: 'controller-activity', id: oldId, hardware: '39ae:500a' });
    assert.equal(await boardText(), 'Board: Suiovoi', 'Late XInput activity must be discarded');
    await page.evaluate(() => showView('jrids'));
    await page.selectOption('#tester-select', { index: 1 });
    await setInput(1, 0);
    await setInput(1, .8);
    assert.equal(await page.locator('#ht-index').textContent(), '0', 'Tester lock must keep its own index');
    await page.selectOption('#tester-select', '');
    await page.waitForFunction(() => document.getElementById('ht-index').textContent === '1');
    await page.evaluate(() => showView('software'));
    await deliver({ type: 'devices-changed' });
    assert.equal(await page.locator('.tile.detected').count(), 0);
    await reply([devices[1]]);
    assert.equal(await page.locator('.tile.detected').getAttribute('data-board-tool'), 'hyperstrike');
    assert.match(await page.locator('#hub-connection-text').textContent(), /HyperStrike/);
    assert.ok(await page.locator('#view-software').isVisible(), 'Swapping cannot launch or change pages');
    await page.screenshot({ path: path.join(shots, 'software-auto.png') });
    await page.evaluate(() => {
      window.testPads = [{ id: 'DualSense', connected: true, index: 0, buttons: [], axes: [] }];
      showView('home');
    });
    // Name is literal text; generic/new firmware does not inherit the old board.
    await reply([{ ...devices[0], product: '<img src=x onerror=alert(1)>', board: '' }]);
    assert.equal(await boardText(), 'Board: Unknown');
    assert.equal(await page.locator('#home-controller-name img').count(), 0);
    assert.equal(await page.locator('#home-board-setup').isVisible(), false);
    assert.equal(await page.locator('#home-board-setup').getAttribute('data-config-url'), null);
    await reply([devices[0]]);
    const staleId = lastReply;
    await reply([]);
    assert.equal(await boardText(), 'Board: Unknown');
    assert.equal(await page.locator('#home-controller-name').textContent(), 'DualSense');
    await deliver({ type: 'controller-boards', id: staleId, devices: [devices[0]] });
    assert.equal(await boardText(), 'Board: Unknown', 'Late responses cannot restore a disconnected board');
    await reply([devices[0]]);
    await reply([], true);
    assert.equal(await boardText(), 'Board: Unknown', 'Failed scans clear the old label');
    // Stalled scan must expire, recover and keep request traffic bounded.
    await reply([devices[0]]);
    const beforeStall = await page.evaluate(() => window.messages.length);
    await page.waitForFunction(() => document.getElementById('home-controller-board').textContent === 'Board: Unknown', null, { timeout: 7000 });
    assert.ok((await page.evaluate(() => window.messages.length)) - beforeStall <= 3);
    await reply([devices[0]]);
    assert.equal(await boardText(), 'Board: Suiovoi');
    // A verified LivePoll target must never borrow another USB board's metadata.
    await page.evaluate(() => {
      livePollRun = 'board-test'; livePollChoice = 'USB\\VID_054C&PID_09CC\\DIFFERENT';
      livePollAvailable = [{ key: livePollChoice, label: 'Other verified USB pad', verified: true }];
      window.dispatchEvent(new Event('gamepadconnected'));
    });
    assert.equal(await boardText(), 'Board: Unknown');
    assert.equal(await page.locator('#home-controller-name').textContent(), 'Other verified USB pad');
    await reply([devices[0]]);
    await page.waitForFunction(() => document.getElementById('home-controller-image').dataset.family === 'ps4');
    await page.evaluate(() => { livePollRun = null; window.testPads = []; });
    await reply([]);
    assert.equal(await boardText(), 'Board: —');
    assert.equal(await page.locator('#hub-connection-text').textContent(), 'No controller detected');
    // Windows notifications still work outside Overview, without a fast scan loop.
    await page.evaluate(() => showView('settings'));
    const count = await page.evaluate(() => window.messages.length);
    await page.waitForTimeout(1500);
    assert.equal(await page.evaluate(() => window.messages.length), count);
    await deliver({ type: 'devices-changed' });
    await reply([devices[0]]);
    assert.equal(await boardText(), 'Board: Suiovoi');
    await page.evaluate(() => {
      showView('home');
      window.dispatchEvent(new Event('gamepaddisconnected'));
      window.dispatchEvent(new Event('pagehide'));
    });
    const closedCount = await page.evaluate(() => window.messages.length);
    await page.waitForTimeout(1500);
    assert.equal(await page.evaluate(() => window.messages.length), closedCount);
    assert.deepEqual(errors, []);
    console.log('Board UI passed: driver chooser, active pad, drift, manual locks, XInput, hot swaps, USB identity, stale/error expiry, layout and shutdown.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
