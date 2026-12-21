// Run against the real HTML/CSS/JS in Edge. All USB frames below are test fixtures.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const production = process.argv.includes('--production');
const productionVersion = fs.readFileSync(path.join(__dirname, '../JridsControllerHub.csproj'), 'utf8').match(/<Version>([^<]+)<\/Version>/)[1];
const buildInfo = production
  ? { version: productionVersion, test: false, design: false, title: 'Jrids Controller Hub' }
  : { version: '1.0.26-design.2', test: true, design: true, title: 'Jrids Controller Hub Preview' };
(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route('https://**/*', route => route.abort());
  await page.addInitScript(buildInfo => {
    window.jridsBuild = buildInfo;
    window.messages = [];
    window.bridgeHandlers = [];
    window.chrome = { webview: {
      postMessage: message => {
        window.messages.push(message);
        if (message.type === 'controller-boards') queueMicrotask(() =>
          window.bridgeHandlers.forEach(fn => fn({ data: { ...message, devices: [] } })));
      },
      addEventListener: (_, fn) => window.bridgeHandlers.push(fn)
    } };
    window.testPads = [];
    navigator.getGamepads = () => window.testPads;
  }, buildInfo);
  await page.goto(pathToFileURL(path.resolve(process.env.HUB_UI_ROOT || '.', 'index.html')).href);
  const screenshots = path.resolve(production ? '../production-ui-checks' : '../design-preview-checks');
  fs.mkdirSync(screenshots, { recursive: true });
  const shot = name => page.screenshot({path: path.join(screenshots, name + '.png')});
  await shot('welcome');
  await page.locator('#welcome-start').click();
  const deliver = frame => page.evaluate(frame => window.bridgeHandlers.forEach(fn => fn({ data: frame })), frame);
  await deliver({ type: 'update-result', tag: buildInfo.version, newer: false });
  const currentStatus = production ? "You're on the latest version." : "You're on the latest test version.";
  await page.waitForFunction(status => document.getElementById('home-update-status').textContent === status, currentStatus);
  assert.equal(await page.locator('#home-version').textContent(), buildInfo.version);
  assert.equal(await page.locator('#app-version').textContent(), 'Version ' + buildInfo.version);
  assert.deepEqual(await page.locator('.changelog-version:has(span)').allTextContents(), [productionVersion + ' Latest']);
  assert.equal(await page.locator('.titlebar-brand span').textContent(), buildInfo.title);
  assert.equal(await page.locator('[data-design-preview]:visible').count(), production ? 0 : 2);
  assert.equal((await page.locator('.update-hint').textContent()).includes('Design preview'), !production);
  assert.equal(await page.locator('.nav-btn').count(), 7);
  assert.equal(await page.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map(n => n.id);
    return ids.length === new Set(ids).size;
  }), true, 'IDs must remain unique');
  await page.screenshot({ path: path.join(screenshots, 'home.png') });
  await page.evaluate(() => {
    window.testPads = [{ id: '<Marius test controller>', connected: true, index: 0, buttons: [], axes: [] }];
    window.dispatchEvent(new Event('gamepadconnected'));
  });
  await page.waitForFunction(() => document.getElementById('home-controller-name').textContent === '<Marius test controller>');
  assert.match(await page.locator('#home-controller-transport').textContent(), /unverified/);
  const setPads = ids => page.evaluate(ids => {
    window.testPads = ids.map((id, index) => id === null ? null : ({ id, index, connected: true, buttons: [], axes: [] }));
    window.dispatchEvent(new Event('gamepadconnected'));
  }, ids);
  const checkArt = async family => {
    await page.waitForFunction(family => {
      const img = document.getElementById('home-controller-image');
      return img.dataset.family === family && img.complete && img.naturalWidth > 0;
    }, family);
    const asset = family;
    assert.equal(await page.locator('#home-controller-image').getAttribute('src'), `assets/overview-${asset}.png`);
  };
  for (const [family, name] of [
    ['ps5', 'Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)'],
    ['ps4', 'Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 09cc)'],
    ['xbox', 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b12)']
  ]) {
    await setPads([name]);
    await checkArt(family);
    assert.equal(await page.locator('#home-controller-name').textContent(), name);
    await page.screenshot({ path: path.join(screenshots, `home-${family}.png`) });
  }
  // Unknown selected pad must not borrow a second pad's known family.
  await setPads(['Marius (Vendor: 1209 Product: 4b14)', 'DualSense Wireless Controller']);
  await page.waitForSelector('#shell-assign:visible');
  assert.match(await page.locator('#hub-connection-text').textContent(), /2 controllers connected$/);
  await setPads([null, 'DualShock 4']);
  await checkArt('ps4');
  // Polling refresh also catches an identity change without a connect event.
  await page.evaluate(() => { window.testPads[1].id = 'DualSense'; });
  await checkArt('ps5');
  await page.evaluate(() => { window.testPads[1].connected = false; });
  await checkArt('ps4');
  assert.equal(await page.locator('#home-controller-style').textContent(), 'READY WHEN YOU ARE');
  await setPads(['DualSense']);
  const checkConfigurator = async (view, title, url) => {
    const button = page.locator(`#view-${view} [data-config-title="${title}"]`);
    const countOpens = () => page.evaluate(() => window.messages.filter(m => m.type === 'open-config').length);
    const before = await countOpens();
    await button.click();
    assert.equal(await countOpens(), before + 1);
    assert.equal(await button.locator('img').evaluate(i => i.complete && i.naturalWidth > 0), true);
    assert.deepEqual(await page.evaluate(() => window.messages.findLast(m => m.type === 'open-config')), {
      type: 'open-config', title, url
    });
    assert.equal(await page.locator('.nav-btn.active').getAttribute('data-view'), 'software');
    await deliver({ type: 'config-closed' });
    assert.equal(await page.locator('.view.active').getAttribute('id'), 'view-' + view);
    assert.equal(await page.locator('.nav-btn.active').getAttribute('data-view'), view);
  };
  const checkCluckHub = view => checkConfigurator(view, 'Cluck Hub', 'https://gs.evua.cc/#/connect');
  await checkCluckHub('home');
  const checkSuiDrivers = async view => {
    const before = await page.evaluate(() => window.messages.filter(m => m.type === 'open-config').length);
    await page.locator(`#view-${view} [data-view="suiovoi"]`).click();
    assert.ok(await page.locator('#view-suiovoi').isVisible());
    assert.equal(await page.evaluate(() => window.messages.filter(m => m.type === 'open-config').length), before);
    for (const [name, url] of [['Stable','https://sy2.suiovoi.cc/'], ['Test','https://test.suiovoi.cc/']]) {
      await page.getByRole('button', { name: name + ' Driver', exact: true }).click();
      assert.deepEqual(await page.evaluate(() => window.messages.findLast(m => m.type === 'open-config')),
        { type: 'open-config', title: 'Suiovoi ' + name, url });
      await deliver({ type: 'config-closed' });
      assert.ok(await page.locator('#view-suiovoi').isVisible());
    }
    assert.equal(await page.evaluate(() => window.messages.filter(m => m.type === 'open-config').length), before + 2);
    assert.ok(await page.locator('#view-suiovoi [data-tool="usb-cache-cleaner"]').isVisible());
    await page.locator('#view-suiovoi [data-view="software"]').click();
  };
  await checkSuiDrivers('home');
  await page.locator('.nav-btn[data-view="software"]').click();
  assert.equal(await page.locator('#view-software .tile').count(), 6);
  const proshock = page.locator('#view-software .software-grid .tile[data-config-title="ProShock 8K"]');
  assert.equal(await page.locator('[data-config-url="https://dash.proshock.pro/"]').count(), 1);
  assert.equal(await page.locator('#view-home [data-config-title="ProShock 8K"]').count(), 0);
  assert.equal(await proshock.getAttribute('data-board-tool'), null);
  assert.equal(await proshock.locator('.tile-copy strong').textContent(), 'ProShock 8K');
  assert.equal(await proshock.locator('.tile-copy span').textContent(), 'Open the ProShock 8K configurator.');
  await checkConfigurator('software', 'ProShock 8K', 'https://dash.proshock.pro/');
  await checkCluckHub('software');
  await checkSuiDrivers('software');
  await page.locator('#view-software [data-view="marius"]').click();
  await page.locator('#view-marius [data-config-title="seiðr"]').click();
  assert.equal(await page.evaluate(() => window.messages.findLast(m => m.type === 'open-config').url), 'https://devsetup.mariusboard.com/');
  await deliver({ type: 'config-closed' });
  await page.locator('#view-marius [data-view="software"]').click();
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
  // Verified selected USB identity wins even with a different known browser pad.
  await page.waitForFunction(() => document.querySelector('.hero-controller').hasAttribute('data-unassigned'));
  assert.equal(await page.locator('#home-controller-name').textContent(), 'Simulated USB controller');
  await deliver({ type: 'live-poll-data', id: run, streams: [{ ...pad, key: 'USB\\VID_054C&PID_09CC\\TEST' }], gamepadsDetected: 1 });
  await checkArt('ps4');
  await deliver({ type: 'live-poll-data', id: run, streams: [pad], gamepadsDetected: 1 });
  await page.waitForFunction(() => document.querySelector('.hero-controller').hasAttribute('data-unassigned'));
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
  await checkArt('ps4');
  await page.locator('.nav-btn[data-view="sellers"]').click();
  const battleBeaver = page.locator('.seller-card').filter({ has: page.getByRole('heading', { name: 'Battle Beaver', exact: true }) });
  await page.getByRole('button', { name: 'Marius', exact: true }).click();
  assert.deepEqual(await page.locator('.seller-card:visible h2').allTextContents(),
    ['Zero Customs', 'DemonWorkshop', 'Scrimms Controllers', 'Battle Beaver']);
  assert.equal(await page.locator('.shop-count').textContent(), '4 shops');
  assert.deepEqual(await battleBeaver.locator('.board-tag').allTextContents(), ['Marius']);
  const battleBeaverX = battleBeaver.getByRole('link', { name: /^X\b/ });
  assert.ok(await battleBeaverX.isVisible());
  assert.equal(await battleBeaverX.getAttribute('href'), 'https://x.com/BattleBeaver');
  assert.equal(await battleBeaverX.getAttribute('target'), '_blank');
  assert.equal(await battleBeaverX.getAttribute('rel'), 'noopener noreferrer');
  assert.equal(await battleBeaver.getByRole('link', { name: 'Website' }).getAttribute('href'),
    'https://battlebeavercustoms.com/pages/marius-quick-picks');
  assert.equal(await battleBeaver.locator('.seller-offer').innerText(), 'Enter code PARA at checkout for a discount.');
  assert.equal(await page.locator('#view-sellers .seller-offer').count(), 1);
  assert.ok(await battleBeaver.locator('img').evaluate(img => img.complete && img.naturalWidth > 0));
  await shot('sellers-marius');
  for (const name of ['Firebird', 'Suiovoi']) {
    await page.getByRole('button', { name, exact: true }).click();
    assert.equal(await battleBeaver.isVisible(), false);
  }
  assert.doesNotMatch(await page.locator('#view-sellers').textContent(), /hyperstrike/i);
  const helium = page.getByRole('button', { name: 'HeliumStrike 2', exact: true });
  await helium.click();
  assert.equal(await helium.getAttribute('aria-pressed'), 'true');
  assert.deepEqual(await page.locator('.seller-card:visible h2').allTextContents(),
    ['L1mit Controllers', 'Headglytch', 'Zero Customs', 'DemonWorkshop', 'Scrimms Controllers']);
  assert.equal(await page.locator('.shop-count').textContent(), '5 shops');
  await shot('sellers-helium');
  await page.getByRole('button', { name: 'All shops' }).click();
  assert.equal(await page.locator('.seller-card:visible').count(), 6);
  assert.equal(await page.locator('.shop-count').textContent(), '6 shops');
  assert.equal(await battleBeaver.isVisible(), true);
  await page.locator('.nav-btn[data-view="usbpoll"]').click();
  await page.locator('#view-usbpoll [data-view="deeppoll"]').click();
  await page.locator('#usb-poll-measure').click();
  assert.equal(await page.evaluate(() => window.messages.some(m => m.type === 'usb-poll')), true);
  await deliver({ type: 'usb-poll-progress' });
  assert.ok(await page.locator('#usb-poll-measure').isDisabled());
  await deliver({ type: 'usb-poll-result', error: 'Test capture declined' });
  assert.ok(await page.locator('#usb-poll-measure').isEnabled());
  await deliver({ type: 'usb-poll-result', hz: 1000, samples: 8000, buckets: [{ label: '1 ms', pct: 99.6, bar: 99.6 }] });
  assert.equal(await page.locator('.poll-pct').textContent(), '99.6%');
  await shot('deeppoll-simulated');
  await page.reload();
  await deliver({ type: 'update-result', tag: buildInfo.version, newer: false });
  await page.mouse.move(0, 0);
  for (const width of [1360, 980]) {
    await page.setViewportSize({ width, height: width === 980 ? 640 : 860 });
    for (const view of ['home', 'software', 'suiovoi', 'marius', 'usbpoll', 'deeppoll', 'livepoll', 'jrids', 'settings', 'sellers', 'changelog']) {
      await page.evaluate(view => showView(view), view);
      await shot(view + '-' + width);
      if (view === 'software') {
        assert.ok(await proshock.evaluate(el => {
          const r = el.getBoundingClientRect();
          return r.bottom <= el.closest('.content').getBoundingClientRect().bottom &&
            [...el.querySelectorAll('.tile-copy, .go-arrow, img')].every(item =>
              item.scrollWidth <= item.clientWidth + 1 && item.getBoundingClientRect().right <= r.right);
        }), 'ProShock name, logo and description must fit the board grid');
        const card = page.locator('#view-software .cluck-hub');
        assert.equal(await card.locator('.supported-models > span').count(), 3);
        assert.ok(await card.evaluate(el => el.getBoundingClientRect().bottom <= el.closest('.content').getBoundingClientRect().bottom),
          'The Cluck Hub list must be visible without scrolling');
        assert.ok(await card.evaluate(el => {
          const bounds = el.getBoundingClientRect();
          return [...el.querySelectorAll('.tile-copy, .supported-models span, img, .open-action')].every(item => {
            const r = item.getBoundingClientRect();
            return r.left >= bounds.left && r.right <= bounds.right && r.top >= bounds.top && r.bottom <= bounds.bottom;
          });
        }), 'All controller names and controls must fit the tile');
      }
      if (view === 'home') {
        assert.ok(await page.locator('.software-shortcuts button').evaluateAll(items =>
          items.every(el => el.scrollWidth <= el.clientWidth + 1)), 'Overview shortcuts must fit');
      }
      assert.equal(await page.evaluate(() => document.querySelector('.content').scrollWidth <= document.querySelector('.content').clientWidth + 1), true, `${view} overflows at ${width}px`);
      assert.equal(await page.evaluate(() => document.body.scrollWidth <= innerWidth), true, `shell overflows at ${width}px`);
    }
    await page.evaluate(() => {
      showView('jrids');
      window.testPads = [{id: 'Test pad <em>simulated</em> (Standard layout)', index: 0, connected: true, axes: [.35,-.17,.15,.52],
        buttons: Array.from({length: 17}, (_, i) => ({value: i === 6 ? .55 : +(i === 1), pressed: i === 1})),
        timestamp: 4582, mapping: 'standard'}];
      window.dispatchEvent(new Event('gamepadconnected'));
    });
    await page.locator('#ht-b-1.on').waitFor();
    assert.equal(await page.locator('.ht-name em').count(), 0);
    assert.equal(await page.locator('#ht-bv-6').textContent(), '0.55');
    assert.equal(await page.locator('#l-ax0').textContent(), '0.35000');
    assert.ok(await page.locator('#rumble-btn').isDisabled());
    await page.locator('#circ-toggle').click();
    assert.equal(await page.locator('#circ-toggle').getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.avg-error:visible').count(), 0);
    // Rotate both simulated sticks through a full turn at two different radii.
    await page.evaluate(() => {
      for (let i = 0; i < 32; i++) {
        const angle = i * Math.PI / 16;
        const x = Math.cos(angle), y = Math.sin(angle);
        window.testPads[0].axes = [.957 * x, .957 * y, .88 * x, .88 * y];
        renderTester();
      }
    });
    assert.deepEqual(await page.locator('.avg-error:visible b').allTextContents(), ['4.3%', '12.0%']);
    for (const side of ['l', 'r']) {
      const plot = await page.locator('#stick-canvas-' + side).boundingBox();
      const number = await page.locator('#' + side + '-error b').boundingBox();
      assert.ok(Math.abs(number.x + number.width / 2 - plot.x - plot.width / 2) < 1);
      assert.ok(Math.abs(number.y + number.height / 2 - plot.y - plot.height / 2) < 1);
      assert.ok(number.height >= 17 && number.width < plot.width);
    }
    assert.ok(await page.evaluate(() => document.querySelector('.content').scrollWidth <= document.querySelector('.content').clientWidth + 1));
    await shot('tester-simulated-' + width);
    if (width === 980) {
      await page.evaluate(() => applyBackground('#e8eaed'));
      await shot('tester-circularity-light');
    }
    await page.locator('#circ-toggle').click();
    await page.waitForFunction(() => document.querySelectorAll('.avg-error:not([hidden])').length === 0);
    await setPads([]);
    await page.locator('.tester-start').waitFor();
    await page.evaluate(() => showView('home'));
  }
  await page.evaluate(() => { applyBackground('#e8eaed'); applyTheme('#7c5cff'); });
  await page.screenshot({ path: path.join(screenshots, 'home-light.png') });
  for (const view of ['software','suiovoi','usbpoll','sellers','settings','jrids']) {
    await page.evaluate(view => showView(view), view);
    await shot(view + '-light');
    if (view === 'sellers') {
      await battleBeaver.scrollIntoViewIfNeeded();
      await shot('sellers-offer-light');
    }
  }
  await page.reload();
  assert.equal(await page.evaluate(() => localStorage.getItem('jrids-theme-color')), '#7c5cff');
  assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--text').trim()), '#16181c');
  assert.deepEqual(errors, []);
  await browser.close();
  console.log('Design UI passed: controller artwork swaps/selection/disconnect, navigation, 8K frames, loss/admin errors, reconnect/stop, themes and 980–1360px layouts.');
})().catch(e => { console.error(e); process.exit(1); });
