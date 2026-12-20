// Simulated USB replies; the separate .NET tests exercise real file persistence.
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(process.env.HUB_UI_ROOT || '.');
const production = process.argv.includes('--production');
const build = production
  ? { version: fs.readFileSync(path.join(__dirname,'../JridsControllerHub.csproj'),'utf8').match(/<Version>([^<]+)<\/Version>/)[1],
      design:false, test:false, title:'Jrids Controller Hub' }
  : { version:'1.0.30-shell.1', design:true, test:true, title:'Jrids Controller Hub Shell Preview' };
const out = path.resolve(production ? '../shell-production-checks' : '../shell-finish-checks');
fs.mkdirSync(out, { recursive: true });
const devices = require('./board-observations.json').map((o, index) => ({
  key: 'USB\\VID_' + o.vendorId + '&PID_' + o.productId + '\\TEST' + index,
  product: o.usbProduct, board: o.board, label: ['Suiovoi','HyperStrike','Marius MH5'][index], model: index===2 ? 'MH5' : '', shellId: String(index + 1).repeat(64)
}));
const [sui, hyper, marius] = devices;
const twin = { ...hyper, key: hyper.key + 'B', shellId: 'A'.repeat(64) };
(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1360, height: 860 } });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'https://jrids.hub') return route.abort();
      return route.fulfill({ path: path.join(root, url.pathname) });
    });
    await page.addInitScript(({device,build}) => {
      window.jridsBuild = build;
      const listeners = [];
      window.usb = [device];
      window.messages = [];
      window.sendHub = data => listeners.forEach(fn => fn({ data }));
      window.chrome = { webview: {
        addEventListener: (_, fn) => listeners.push(fn),
        postMessage: m => {
          window.messages.push(m);
          queueMicrotask(() => {
            if (m.type === 'controller-boards') sendHub({ ...m, devices: window.usb });
            if (m.type === 'check-update') sendHub({ type: 'update-result', newer: false, tag: window.jridsBuild.version });
            if (m.type !== 'shell-color') return;
            if ('color' in m) sessionStorage.setItem(m.id, JSON.stringify(m));
            const reply = { ...JSON.parse(sessionStorage.getItem(m.id)), ...m };
            if (window.holdRead && !('color' in m)) window.deferred = reply;
            else sendHub(reply);
          });
        }
      } };
      navigator.getGamepads = () => [];
    }, {device:hyper,build});
    await page.goto('https://jrids.hub/index.html');
    await page.click('#welcome-start');
    assert.equal(await page.textContent('#home-version'), build.version);
    assert.equal(await page.locator('[data-design-preview]:visible').count(), production ? 0 : 2);
    const shot = name => page.screenshot({ path: path.join(out, name + '.png') });
    const click = selector => page.locator(selector).click();
    const swap = async list => {
      const count = await page.evaluate(devices => {
        window.usb = devices;
        sendHub({ type: 'devices-changed' });
        return messages.filter(m => m.type === 'controller-boards').length;
      }, list);
      await page.waitForFunction(n => messages.filter(m => m.type === 'controller-boards').length > n, count);
    };
    const waitForArt = (name, colored) => page.waitForFunction(({name, colored}) => {
      const img = document.getElementById('home-controller-image');
      return !document.querySelector('.hero-controller').hasAttribute('data-loading') && img.dataset.family === name && img.complete && img.naturalWidth === 1536 &&
        document.getElementById('shell-tint').hidden !== colored && img.hidden === colored;
    }, {name, colored}, { timeout: 5000 });
    const layout = name => click('[data-shell-layout="' + name + '"]');
    const settled = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const setDepth = async value => {
      await page.locator('#shell-transparency').evaluate((node, value) => {
        node.value = value;
        node.dispatchEvent(new Event('input'));
        node.dispatchEvent(new Event('change'));
      }, value);
      await settled();
    };
    const sample = () => page.evaluate(() => {
      const pixels = document.getElementById('shell-tint').getContext('2d').getImageData(0,0,1536,1024).data;
      let hash = 0;
      for (let i=0; i<pixels.length; i+=68) hash = (hash*31 + pixels[i])|0;
      return hash;
    });
    const style = name => click('[data-shell-style="' + name + '"]');
    const choose = async () => page.waitForSelector('#shell-choices:visible',{ timeout: 4500 });
    const display = () => page.textContent('#home-controller-name');
    await choose();
    assert.equal(await display(),'HyperStrike');
    assert.deepEqual(await page.locator('#shell-choices-row img').evaluateAll(nodes => nodes.map(n => n.getAttribute('src'))),
      ['assets/overview-ps4.png','assets/overview-ps5.png','assets/overview-xbox.png']);
    await page.waitForFunction(() => [...document.querySelectorAll('#shell-choices-row img')].every(img => img.naturalWidth));
    await shot('needs-layout');
    await page.setViewportSize({width:980,height:640});
    await shot('needs-layout-compact');
    for (const button of await page.locator('[data-choose-shell]').all())
      assert.ok(await button.evaluate(b=>b.clientWidth>=40 && b.scrollWidth<=b.clientWidth));
    await page.setViewportSize({width:1360,height:860});
    // Fresh install, no saved finish, identical USB names but distinct board replies.
    for (const boardLayout of ['ps4','ps5']) {
      await swap([{ ...sui, boardLayout }]);
      await waitForArt(boardLayout,false);
      assert.equal(await display(),'Suiovoi');
      assert.equal(await page.getAttribute('#home-controller-image','src'),'assets/overview-'+boardLayout+'.png');
      assert.equal(await page.isVisible('#shell-assign'),false);
      await click('#shell-edit');
      assert.equal(await page.getAttribute('[data-shell-layout="auto"]','aria-pressed'),'true');
      await click('#shell-done');
      assert.equal(await page.evaluate(id=>sessionStorage.getItem(id),sui.shellId),null);
      await swap([]);
    }
    console.log('PASS: first connection, automatic Suiovoi artwork without any saved settings.');
    // This Suiovoi reports only XInput. A confirmed physical layout must
    // survive Auto, a full disconnect, an unrelated MH5 and a fresh WebView.
    await swap([sui]);
    await choose();
    await click('#shell-edit');
    await layout('ps4');
    await waitForArt('ps4',false);
    const ps4Src = await page.getAttribute('#home-controller-image','src');
    await layout('auto');
    await page.fill('#shell-hex','494D55');
    await waitForArt('ps4',true);
    await click('#shell-done');
    const savedSui = await sample();
    const checkSui = async () => {
      await waitForArt('ps4',true);
      assert.equal(await display(),'Suiovoi');
      assert.equal(await page.getAttribute('#home-controller-image','src'),ps4Src);
      await click('#shell-edit');
      assert.equal(await page.getAttribute('[data-shell-layout="auto"]','aria-pressed'),'true');
      assert.equal(await page.inputValue('#shell-hex'),'#494D55');
      await click('#shell-done');
      assert.equal(await page.isVisible('#shell-assign'),false);
      assert.equal(await sample(),savedSui);
    };
    await checkSui();
    await swap([]);
    await waitForArt('ps4',false);
    await swap([marius]);
    await waitForArt('ps5',false);
    assert.equal(await display(),'Marius MH5');
    await swap([]);
    await waitForArt('ps4',false);
    await swap([sui]);
    await checkSui();
    await shot('auto-sui');
    await swap([{ ...sui, boardLayout:'ps5' }]);
    await waitForArt('ps5',true);
    await click('#shell-edit');
    await layout('ps4');
    await waitForArt('ps4',true);
    await layout('auto');
    await waitForArt('ps5',true);
    await click('#shell-done');
    const otherSui = { ...sui, key: sui.key + 'B', shellId: 'B'.repeat(64) };
    await swap([otherSui]);
    await choose();
    await click('[data-choose-shell="ps5"]');
    await waitForArt('ps5',false);
    await swap([sui]);
    await checkSui();
    await swap([otherSui]);
    await waitForArt('ps5',false);
    await swap([{ ...sui, label:'Suiovoi DS5', model:'Suiovoi DS5' }]);
    await waitForArt('ps5',true);
    await swap([{ ...otherSui, key:'USB\\VID_054C&PID_09CC\\EMU', label:'Suiovoi DS4',
      product:'SuiOvOi DS4', shellId:'D'.repeat(64) }]);
    await choose();
    await click('#shell-edit');
    await layout('ps5');
    await layout('auto');
    await waitForArt('ps5',false);
    await swap([{ key:'USB\\VID_054C&PID_0DF2\\EDGE', product:'DualSense Edge Wireless Controller',
      board:'', label:'', model:'', shellId:'E'.repeat(64) }]);
    await waitForArt('ps5',false);
    assert.equal(await display(),'DualSense Edge Wireless Controller');
    await page.reload();
    await choose();
    await swap([sui]);
    await checkSui();
    // A reply for the previous connection (even the same id) must be ignored.
    await page.evaluate(() => { window.holdRead = true; });
    await swap([sui]);
    await page.waitForFunction(() => window.deferred);
    await page.evaluate(() => { window.holdRead = false; });
    await swap([marius]);
    await waitForArt('ps5',false);
    await swap([sui]);
    await page.evaluate(() => {
      sendHub({ ...deferred, layout:'xbox', physicalLayout:'xbox', color:'' });
      delete window.deferred;
    });
    await settled();
    await checkSui();
    await swap([hyper]);
    await choose();
    console.log('PASS: Suiovoi PS4 Auto → unplug → MH5 PS5 → unplug → Suiovoi PS4, same-model isolation, reload and stale replies.');
    await click('[data-choose-shell="ps4"]');
    await waitForArt('ps4',false);
    assert.equal(await page.isVisible('#shell-dialog'),false);
    await page.reload();
    await waitForArt('ps4',false);
    assert.equal(await page.isVisible('#shell-choices'),false);
    await click('#shell-edit');
    assert.equal(await page.getAttribute('[data-shell-layout="auto"]','aria-pressed'),'true');
    console.log('PASS: one-click assignment on HyperStrike survives restart with Auto selected.');
    assert.equal(await page.locator('#shell-transparency').isVisible(), false);
    for (const family of ['ps4','xbox','ps5']) {
      await layout(family);
      await click('[data-shell-color="#F7F8FA"]');
      await waitForArt(family,true);
      await settled();
      await shot('white-'+family);
      const measure = async () => page.evaluate(family => {
        const canvas = document.querySelector('#shell-tint');
        const pixels = canvas.getContext('2d').getImageData(0,0,1536,1024).data;
        const sticks = { ps4:[[528,548,90,110,137],[1012,548,90,110,137]],
          ps5:[[542,527,88,109,117],[994,527,88,109,117]],
          xbox:[[400,315,82,105,109],[954,540,83,106,109]] }[family];
        return sticks.map(([cx,cy,r,inner,outer]) => {
          let sum=0,count=0,capSum=0,capCount=0;
          for (let dy=-outer;dy<=outer;dy++) for(let dx=-outer;dx<=outer;dx++) {
            const d=dx*dx+dy*dy, i=((cy+dy)*1536+cx+dx)*4;
            if (d>inner*inner && d<outer*outer) { sum+=pixels[i+1]; count++; }
            if (d<r*r) { capSum+=pixels[i+1]; capCount++; }
          }
          return [Math.round(sum/count),Math.round(capSum/capCount)];
        });
      },family);
      const white = await measure();
      console.log(family,'white ring and black cap averages',white);
      assert.ok(white.every(([ring,stick])=>ring>135 && stick<85));
      await page.fill('#shell-hex','4068A6');
      await settled();
      const plain = await sample();
      await style('blossom');
      await settled();
      const flowers = await sample();
      assert.equal(await page.inputValue('#shell-hex'),'#FFFFFF');
      assert.ok(await page.isDisabled('#shell-hex') && await page.isDisabled('#shell-picker'));
      assert.equal(await page.locator('#shell-swatches > button').count(),12);
      assert.equal(await page.locator('#shell-swatches canvas').count(),0);
      assert.equal(await page.locator('[data-shell-color]:enabled').count(),0);
      assert.deepEqual(await page.locator('#shell-styles button').evaluateAll(buttons => buttons.map(b => b.dataset.shellStyle)),
        ['solid','blossom','translucent']);
      assert.equal(await page.locator('#shell-styles [data-shell-style="blossom"] #blossom-swatch').count(),1);
      assert.equal(await page.getAttribute('[data-shell-style="blossom"]','aria-pressed'),'true');
      assert.equal(await page.locator('[data-stick-color]:enabled').count(),12);
      assert.ok(await page.locator('#blossom-swatch').evaluate(c =>
        c.width > 0 && c.clientWidth === c.clientHeight && getComputedStyle(c).borderRadius === '50%'));
      await shot('blossom-'+family);
      await style('solid');
      await settled();
      assert.equal(await sample(),plain,'Solid restores the prior base color');
      await style('blossom');
      await style('translucent');
      assert.equal(await page.inputValue('#shell-hex'),'#4068A6');
      assert.equal(await page.locator('[data-shell-color]:enabled').count(),12);
      assert.ok(await page.isVisible('#shell-transparency'));
      await setDepth(0);
      assert.equal(await sample(),plain);
      await setDepth(100);
      const clear = await sample();
      await setDepth(73);
      const partial = await sample();
      assert.equal(new Set([plain,flowers,clear,partial]).size,4);
      assert.equal(await page.locator('[data-shell-style][aria-pressed=true]').count(),1);
      await shot('translucent-'+family);
      const measurement = await page.evaluate(family => {
        const painted = document.getElementById('shell-tint');
        const source = document.createElement('canvas');
        source.width = 1536; source.height = 1024;
        const ctx = source.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(document.getElementById('home-controller-image'), 0, 0);
        const base = ctx.getImageData(0, 0, 1536, 1024).data;
        const result = painted.getContext('2d').getImageData(0, 0, 1536, 1024).data;
        let changed = 0, alpha = 0, protectedChanges = 0, maxControlError = 0;
        const controls = {
          generic: [[563,535,98],[974,535,98],[768,239,125],[768,532,38],[1188,252,49],[352,267,36],[487,209,18],[1047,209,18]],
          ps4: [[528,548,92],[1012,548,92],[770,231,130],[770,561,44],[1243,218,48],[301,242,37],[468,181,21],[1074,181,21]],
          ps5: [[542,526,92],[995,526,92],[770,207,140],[769,517,44],[1224,218,49],[313,226,37],[425,157,18],[1111,157,18]],
          xbox: [[400,315,86],[954,540,87],[579,554,116],[769,173,56],[1140,219,49],[768,396,24],[871,310,32],[667,310,32]]
        }[family];
        for (let i = 0; i < base.length; i += 4) {
          alpha += +(base[i+3] !== result[i+3]);
          if (base[i] === result[i] && base[i+1] === result[i+1] && base[i+2] === result[i+2]) continue;
          changed++;
          const x = (i / 4) % 1536, y = Math.floor(i / 6144);
          if (controls.some(([a,b,r]) => (a-x)**2 + (b-y)**2 < r*r)) {
            protectedChanges++;
            for (let c = i; c < i+3; c++) maxControlError = Math.max(maxControlError, Math.abs(base[c] - result[c]));
          }
        }
        window.beforeSticks = result;
        return { changed, alpha, protectedChanges, maxControlError, png: painted.toDataURL().split(',')[1] };
      }, family);
      fs.writeFileSync(path.join(out, 'mask-' + family + '.png'), Buffer.from(measurement.png, 'base64'));
      console.log(family, measurement.changed, 'shell pixels changed;', measurement.alpha, 'alpha changes;', measurement.protectedChanges, 'changed control pixels.', measurement.maxControlError);
      assert.ok(measurement.changed > 300000);
      assert.equal(measurement.alpha, 0);
      if (measurement.protectedChanges) errors.push(family + ' controls changed');
      await page.fill('#stick-hex','#FFB4CE');
      await settled();
      await shot('editor-'+family);
      const delta=await page.evaluate(family=>{
        const a=window.beforeSticks, canvas=document.getElementById('shell-tint');
        const b=canvas.getContext('2d').getImageData(0,0,1536,1024).data;
        const [left,right,r]={ps4:[[528,548],[1012,548],95],ps5:[[542,527],[994,527],94],xbox:[[400,315],[954,540],89]}[family];
        let l=0,rr=0,leak=0;
        for(let i=0;i<b.length;i+=4){
          if(a[i+3]!==b[i+3])leak++;
          if(a[i]===b[i]&&a[i+1]===b[i+1]&&a[i+2]===b[i+2])continue;
          const x=i/4%1536,y=Math.floor(i/6144);
          if((x-left[0])**2+(y-left[1])**2<r*r)l++;
          else if((x-right[0])**2+(y-right[1])**2<r*r)rr++;
          else leak++;
        }
        return {l,rr,leak};
      },family);
      assert.ok(delta.l>19000 && delta.rr>19000,JSON.stringify(delta));
      assert.equal(delta.leak,0,'stick color must not reach the shell or rings');
      await style('blossom');
      await settled();
      await shot('blossom-sticks-'+family);
      await style('solid');
      await page.fill('#shell-hex','000000');
      await click('[data-stick-color="#000000"]');
      await click('#blossom-swatch');
      await settled();
      assert.equal(await sample(),flowers,'Cherry Blossom always renders white, even after black');
      await style('solid');
      assert.equal(await page.inputValue('#shell-hex'),'#000000');
      await page.fill('#shell-hex','4068A6');
      await click('[data-stick-color="#000000"]');
      await settled();
      assert.equal(await sample(),plain);
      assert.equal(await display(),'HyperStrike');
      if (process.env.HUB_ALL_COLORS) {
        const combinations = await page.evaluate(family => {
          const canvas = document.createElement('canvas');
          const img = document.getElementById('home-controller-image');
          const ctx = canvas.getContext('2d', { willReadFrequently:true });
          const colors = [...document.querySelectorAll('[data-shell-color]')].map(b => b.dataset.shellColor);
          let count = 0;
          for (const style of ['solid','blossom','translucent']) {
            const samples = new Set();
            for (const color of colors) {
              const finish = { color, style, transparency:64, stickColor:'#000000' };
              if (!ShellPaint.paint(canvas, img, family, finish, false)) throw Error('Missing artwork');
              const p = ctx.getImageData(184,600,64,50).data;
              let hash = 0;
              for (let i=0;i<p.length;i++) hash = (hash*31+p[i])|0;
              samples.add(hash);
              count++;
            }
            if (samples.size !== (style === 'blossom' ? 1 : colors.length)) throw Error(family+' '+style+' base color mismatch');
          }
          return count;
        }, family);
        assert.equal(combinations,36);
        console.log(family,'36 palette and style combinations passed');
      }
    }
    await layout('ps4');
    await style('blossom');
    await click('[data-stick-color="#FFB4CE"]');
    await settled();
    await click('#shell-done');
    await shot('overview');
    // A legacy manual PS4 choice has no separate physicalLayout field.
    await page.evaluate(id => {
      const old = JSON.parse(sessionStorage.getItem(id));
      delete old.physicalLayout;
      sessionStorage.setItem(id,JSON.stringify(old));
    },hyper.shellId);
    await swap([hyper]);
    await waitForArt('ps4',true);
    const hyperPattern = await sample();
    await click('#shell-edit');
    await layout('auto');
    await click('#shell-done');
    await waitForArt('ps4',true);
    await shot('auto-hyper');
    const hyper5 = { ...hyper, key: hyper.key + '5', shellId: 'F'.repeat(64) };
    await swap([hyper5]);
    await choose();
    await click('#shell-edit');
    await layout('ps5');
    await layout('auto');
    await waitForArt('ps5',false);
    await swap([]);
    await waitForArt('ps4',false);
    await swap([sui]);
    await checkSui();
    await swap([hyper5]);
    await waitForArt('ps5',false);
    await swap([hyper]);
    await waitForArt('ps4',true);
    assert.equal(await sample(),hyperPattern);
    assert.equal(await display(),'HyperStrike');
    await click('#shell-edit');
    await layout('ps4');
    await click('#shell-done');
    console.log('PASS: HyperStrike legacy assignment, PS4 and PS5 with identical model strings, DualSense Edge, emulated Suiovoi DS4 mode.');
    await swap([twin]);
    await choose();
    await click('#shell-edit');
    await layout('xbox');
    await click('[data-shell-color="#386BFF"]');
    await style('translucent');
    await setDepth(42);
    await waitForArt('xbox',true);
    await swap([marius]);
    await waitForArt('ps5',false);
    assert.equal(await display(),'Marius MH5');
    for (const [model,name,family] of [['MH4','Marius MH4','ps4'], ['MH5','Marius MH5','ps5'],
      ['MHX','Marius MHX','xbox'],['HS-DS4','HyperStrike HS-DS4','ps4'],['Suiovoi DS4','Suiovoi DS4','ps4'],
      ['Suiovoi DS5','Suiovoi DS5','ps5']]) {
      await swap([{...marius, model, label:name, product:'USB Gamepad'}]);
      await waitForArt(family,false);
      assert.equal(await display(),name);
      if (model === 'MH5') await shot('auto-mh5');
      const src=await page.getAttribute('#home-controller-image','src');
      assert.equal(src,'assets/overview-'+family+'.png');
      await click('#shell-edit');
      await layout(family);
      await settled();
      assert.equal(await page.getAttribute('#home-controller-image','src'),src);
      await layout(family==='ps4'?'xbox':'ps4');
      await settled();
      assert.equal(await display(),name);
      await layout('auto');
      await waitForArt(family,false);
      await click('#shell-done');
    }
    await page.evaluate(() => {
      window.holdRead = true;
      window.loadedArt = [];
      const img = document.querySelector('#home-controller-image');
      window.artObserver = new MutationObserver(() => loadedArt.push(img.getAttribute('src')));
      window.artObserver.observe(img, { attributes:true, attributeFilter:['src'] });
      navigator.getGamepads = () => [{id:'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b12)',index:0,connected:true,buttons:[],axes:[]}];
      window.dispatchEvent(new Event('gamepadconnected'));
    });
    await swap([{...hyper, key:'USB\\VID_045E&PID_0B12\\TEST',model:'MHX'}]);
    await page.waitForFunction(() => window.deferred);
    await page.waitForTimeout(2150);
    assert.equal(await page.locator('.hero-controller').isVisible(),false);
    await page.evaluate(() => {
      holdRead=false;
      sendHub(deferred);
      navigator.getGamepads = () => [];
    });
    await waitForArt('ps4',true);
    assert.equal(await page.evaluate(() => loadedArt.some(src => src.includes('xbox'))),false);
    await page.evaluate(() => artObserver.disconnect());
    await swap([hyper,twin]);
    await page.waitForFunction(()=>document.getElementById('home-controller-name').textContent==='Choose a controller');
    await shot('multiple');
    await page.selectOption('#home-controller-select', hyper.key);
    await waitForArt('ps4',true);
    await page.reload();
    await waitForArt('ps4',true);
    await click('#shell-edit');
    assert.equal(await page.inputValue('#shell-hex'),'#FFFFFF');
    assert.equal(await page.inputValue('#stick-hex'),'#FFB4CE');
    assert.equal(await page.getAttribute('[data-shell-style="blossom"]','aria-pressed'),'true');
    await style('translucent');
    assert.equal(await page.inputValue('#shell-hex'),'#4068A6');
    assert.equal(await page.inputValue('#shell-transparency'),'73');
    await page.setViewportSize({ width:980,height:640 });
    await page.evaluate(()=>{ applyBackground('#e8eaed');applyTheme('#7c5cff'); });
    await shot('editor-light');
    assert.ok(await page.locator('#shell-dialog').evaluate(d=>d.scrollWidth<=d.clientWidth && d.scrollHeight<=d.clientHeight));
    await click('#shell-reset');
    await settled();
    assert.equal(await page.inputValue('#stick-hex'),'#000000');
    await page.keyboard.press('Escape');
    await waitForArt('ps4',false);
    await swap([{...twin,portBound:true}]);
    await page.waitForSelector('#shell-assign:visible',{ timeout:4500 });
    await click('#shell-assign');
    await click('#shell-confirm');
    await waitForArt('xbox',true);
    assert.equal(await page.inputValue('#shell-hex'),'#386BFF');
    assert.equal(await page.inputValue('#shell-transparency'),'42');
    assert.equal(await page.inputValue('#stick-hex'),'#000000');
    await swap([]);
    await waitForArt('ps4',false);
    await click('#shell-edit');
    const sent=await page.evaluate(()=>messages.filter(m=>m.type==='shell-color').length);
    await layout('ps5');
    await click('[data-shell-color="#975EFF"]');
    await waitForArt('ps5',true);
    assert.equal(await page.evaluate(()=>messages.filter(m=>m.type==='shell-color').length),sent);
    await click('#shell-done');
    await waitForArt('ps4',false);
    await swap([hyper]);
    await waitForArt('ps4',false);
    assert.equal(await display(),'HyperStrike');
    assert.deepEqual(errors,[]);
    console.log('PASS: Auto and manual parity, independent board names, same-model isolation, ambiguous port confirmation, delayed Xbox, middle floral style and base color restoration, rings, thumbsticks, slider, reload, reset and themes.');
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exit(1); });
