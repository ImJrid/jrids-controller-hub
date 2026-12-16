// Run against the real HTML/CSS/JS in Edge. All USB frames below are test fixtures.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('https://**/*', route => route.abort());
  await page.addInitScript(() => {
    window.jridsBuild = { version: '1.0.24-design.1', test: true, design: true, title: 'Jrids Controller Hub Preview' };
    window.messages = [];
    window.bridgeHandlers = [];
    window.chrome = { webview: {
      postMessage: message => window.messages.push(message),
      addEventListener: (_, fn) => window.bridgeHandlers.push(fn)
    } };
    window.testPads = [];
    navigator.getGamepads = () => window.testPads;
  });
  await page.goto(pathToFileURL(path.resolve('index.html')).href);
  await page.locator('#welcome-start').click();
  const deliver = frame => page.evaluate(frame => window.bridgeHandlers.forEach(fn => fn({ data: frame })), frame);
  await deliver({ type: 'update-result', tag: '1.0.24-design.1', newer: false });
  await page.waitForFunction(() => document.getElementById('home-update-status').textContent.includes('latest test'));
  assert.equal(await page.locator('#home-version').textContent(), '1.0.24-design.1');
  assert.equal(await page.locator('.nav-btn').count(), 7);
  assert.equal(await page.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map(n => n.id);
    return ids.length === new Set(ids).size;
  }), true, 'IDs must remain unique');
  const screenshots = path.resolve('../design-preview-checks');
  fs.mkdirSync(screenshots, { recursive: true });
  await page.screenshot({ path: path.join(screenshots, 'home.png') });
  await page.evaluate(() => {
    window.testPads = [{ id: '<Marius test controller>', connected: true, index: 0, buttons: [], axes: [] }];
    window.dispatchEvent(new Event('gamepadconnected'));
  });
  assert.equal(await page.locator('#home-controller-name').textContent(), '<Marius test controller>');
  assert.match(await page.locator('#home-controller-transport').textContent(), /unverified/);
  await page.locator('.nav-btn[data-view="software"]').click();
  assert.equal(await page.locator('#view-software .tile').count(), 4);
  await page.locator('#view-software [data-config-title="Firebird"]').click();
  assert.equal(await page.locator('.nav-btn[data-view="software"]').getAttribute('class'), 'nav-btn active');
  assert.equal(await page.evaluate(() => window.messages.at(-1).type), 'open-config');
  await page.locator('.nav-btn[data-view="home"]').click();
  await page.locator('#view-home [data-view="livepoll"]').first().click();
  const run = await page.evaluate(() => window.messages.findLast(m => m.type === 'live-poll-start').id);
  const pad = { key: 'test-pad', endpointKey: 'test-input', label: 'Simulated USB controller', controller: true,
    verified: true, ready: true, available: true, hz: 8000, interval: .125, jitter: .001,
    samples: 40000, coverageMs: 5000, median: .125, p95: .127, maxGap: .14, lastReportAgeMs: 0 };
  for (let i = 0; i < 12; i++) {
    await deliver({ type: 'live-poll-data', id: run, streams: [pad], gamepadsDetected: 1 });
    await page.waitForTimeout(60);
  }
  assert.match(await page.locator('#live-poll-hz').textContent(), /8,?000 Hz/);
  assert.equal(await page.locator('#live-poll-badge').textContent(), 'Measuring');
  assert.equal(await page.locator('#live-poll-empty').isVisible(), false);
  assert.equal(await page.locator('#live-poll-axis text').first().textContent(), '10000');
  await page.screenshot({ path: path.join(screenshots, 'livepoll-simulated.png') });
  await deliver({ type: 'live-poll-data', id: run, streams: [pad], lostEvents: 7, gamepadsDetected: 1 });
  assert.match(await page.locator('#live-poll-quality').textContent(), /7 ETW events lost/);
  assert.equal(await page.locator('#live-poll-badge').getAttribute('data-state'), 'warning');
  await deliver({ type: 'live-poll-error', id: run, message: 'Administrator permission was declined. Click Reconnect and allow the Windows prompt.' });
  assert.equal(await page.locator('#live-poll-badge').textContent(), 'Needs attention');
  assert.equal(await page.locator('#live-poll-hz').textContent(), '—');
  assert.equal(await page.locator('#live-poll-empty').isVisible(), true);
  assert.match(await page.locator('#live-poll-status').textContent(), /permission was declined/);
  await page.locator('#live-poll-reconnect').click();
  await page.locator('.nav-btn[data-view="home"]').click();
  assert.equal(await page.evaluate(() => window.messages.some(m => m.type === 'live-poll-stop')), true);
  await page.evaluate(() => { window.testPads = []; window.dispatchEvent(new Event('gamepaddisconnected')); });
  assert.equal(await page.locator('#hub-connection-text').textContent(), 'No controller detected');
  for (const width of [1360, 980]) {
    await page.setViewportSize({ width, height: width === 980 ? 640 : 860 });
    for (const view of ['home', 'software', 'usbpoll', 'deeppoll', 'livepoll', 'jrids', 'settings', 'sellers', 'changelog']) {
      await page.evaluate(view => showView(view), view);
      assert.equal(await page.evaluate(() => document.querySelector('.content').scrollWidth <= document.querySelector('.content').clientWidth + 1), true, `${view} overflows at ${width}px`);
      assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth), true, `shell overflows at ${width}px`);
    }
    await page.evaluate(() => showView('home'));
    await page.screenshot({ path: path.join(screenshots, `home-${width}.png`) });
  }
  await page.evaluate(() => { applyBackground('#e8eaed'); applyTheme('#7c5cff'); });
  await page.screenshot({ path: path.join(screenshots, 'home-light.png') });
  await page.reload();
  assert.equal(await page.evaluate(() => localStorage.getItem('jrids-theme-color')), '#7c5cff');
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--text').trim()), '#16181c');
  assert.deepEqual(errors, []);
  await browser.close();
  console.log('Design UI passed: navigation, controller status, 8K frames, loss/admin errors, reconnect/stop, themes and 980–1360px layouts.');
})().catch(e => { console.error(e); process.exit(1); });
