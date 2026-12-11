const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const { chromium } = require('playwright');

const root = process.cwd();
const version = '1.0.14';
const output = path.join(root, 'docs/screenshots');
const mime = {'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.ico':'image/x-icon'};
const server = http.createServer((req,res) => {
  const url = new URL(req.url, 'http://localhost');
  const file = path.resolve(root, '.' + decodeURIComponent(url.pathname));
  if (!file.startsWith(root + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404); res.end(); return;
  }
  res.setHeader('Content-Type', mime[path.extname(file)] || 'application/octet-stream');
  fs.createReadStream(file).pipe(res);
});
const assets = [];
async function main() {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const browser = await chromium.launch({headless:true});
  try {
    const page = await browser.newPage({viewport:{width:1600,height:1000},deviceScaleFactor:1,colorScheme:'dark',locale:'en-US',timezoneId:'America/Los_Angeles'});
    const errors = [];
    page.on('pageerror', e=>errors.push(e.message));
    await page.addInitScript(({version}) => {
      localStorage.setItem('jrids-welcome-seen','true');
      localStorage.setItem('jrids-theme-color','#7c5cff');
      localStorage.setItem('jrids-bg-color','#0b0c0e');
      const listeners = new Set();
      const mock = {
        liveId:null, gamepad:null,
        emit(data) { for (const cb of listeners) cb({data}); }
      };
      window.__jridsScreenshotDemo = mock;
      Object.defineProperty(navigator,'getGamepads',{configurable:true,value:()=>mock.gamepad?[mock.gamepad,null,null,null]:[null,null,null,null]});
      const host = {
        addEventListener(type,cb) { if(type==='message') listeners.add(cb); },
        removeEventListener(type,cb) { if(type==='message') listeners.delete(cb); },
        postMessage(data) {
          if (data.type === 'check-update') setTimeout(()=>mock.emit({type:'update-result',tag:'v'+version,newer:false,html:'https://github.com/ImJrid/jrids-controller-hub/releases/tag/v'+version}),0);
          if (data.type === 'live-poll-start') mock.liveId = data.id;
          if (data.type === 'live-poll-stop') mock.liveId = null;
          if (data.type === 'usb-poll') {
            mock.emit({type:'usb-poll-progress'});
            setTimeout(()=>{
              const hz=7994, samples=63800, shares=[0.3,1.4,8.8,83.1,4.5,1.2,0.5,0.2];
              const labels=['>8749 Hz','8248-8749','8016-8248','7798-8016','7500-7798','7000-7500','5000-7000','<5000 Hz'];
              mock.emit({type:'usb-poll-result',hz,samples,buckets:labels.map((label,i)=>({label,pct:shares[i],count:Math.round(samples*shares[i]/100),bar:Math.round(56*shares[i]/83.1)}))});
            },50);
          }
        }
      };
      if (!window.chrome) window.chrome={};
      Object.defineProperty(window.chrome,'webview',{value:host,configurable:true});
    },{version});
    await page.goto('http://127.0.0.1:'+server.address().port+'/index.html',{waitUntil:'load'});
    await page.evaluate(()=>document.fonts.ready);
    await page.waitForFunction(()=>document.getElementById('app-version')?.textContent==='Version 1.0.14');
    await page.waitForFunction(()=>document.getElementById('update-status')?.textContent.length>0);
    async function nav(id) {
      await page.locator('.nav-btn[data-view="'+id+'"]').click();
      await page.locator('#view-'+id+'.active').waitFor({state:'visible'});
      await page.locator('.content').evaluate(el=>el.scrollTop=0);
    }
    async function capture(name) {
      await page.mouse.move(1550, 12);
      await page.evaluate(async()=>{
        const imgs=[...document.querySelectorAll('.view.active img,.sidebar img,.titlebar-brand img')];
        await Promise.all(imgs.map(img=>img.decode().catch(()=>{})));
        const missing=imgs.filter(img=>!img.naturalWidth).map(img=>img.getAttribute('src'));
        if(missing.length) throw Error('Missing images: '+missing.join(', '));
      });
      await page.waitForTimeout(150);
      const png=await page.screenshot({path:path.join(output,name+'.png'),animations:'disabled'});
      assert.ok(png.length>10000,'Unexpectedly small PNG: '+name);
      assets.push(name+'.png');
      console.log('Captured '+name+' ('+png.length+' bytes)');
    }
    await nav('home');
    assert.match(await page.locator('#view-home').innerText(),/Polling Rate Checker/i);
    await capture('home');

    await nav('marius');
    assert.match(await page.locator('#view-marius').innerText(),/seiðr/i);
    await capture('marius');

    await nav('jrids');
    await page.evaluate(()=>{
      const mock=window.__jridsScreenshotDemo;
      mock.gamepad={index:0,id:'Demo Wireless Controller (054C:05C4)',connected:true,mapping:'standard',timestamp:12345.6789,axes:[0.26,-0.42,-0.18,0.32],buttons:Array.from({length:17},(_,i)=>({pressed:[0,5].includes(i),value:[0,5].includes(i)?1:i===6?0.32:0,touched:[0,5].includes(i)})),vibrationActuator:{playEffect:async()=>{}}};
    });
    await page.locator('.ht-connected').waitFor({state:'visible'});
    await page.locator('#circ-toggle').click();
    await page.evaluate(async()=>{
      const p=window.__jridsScreenshotDemo.gamepad;
      for(let i=0;i<84;i++) {
        const a=i/84*Math.PI*2;
        const r=.96+.035*Math.sin(a*4), s=.95+.04*Math.cos(a*4);
        p.axes=[Math.cos(a)*r,Math.sin(a)*r,Math.cos(a+.6)*s,Math.sin(a+.6)*s];
        await new Promise(requestAnimationFrame);
      }
      p.axes=[.26,-.42,-.18,.32];
    });
    await capture('tester');

    await nav('usbpoll');
    await page.locator('#view-usbpoll [data-view="deeppoll"]').waitFor({state:'visible'});
    await capture('usbpoll');

    await page.locator('#view-usbpoll [data-view="deeppoll"]').click();
    await page.locator('#usb-poll-measure').click();
    await page.locator('#usb-poll-graph .poll-stats').waitFor({state:'visible'});
    await capture('deeppoll');

    await page.locator('#view-deeppoll [data-view="usbpoll"]').click();
    await page.locator('#view-usbpoll [data-view="livepoll"]').click();
    await page.waitForFunction(()=>Boolean(window.__jridsScreenshotDemo.liveId));
    await page.evaluate(()=>{
      const mock=window.__jridsScreenshotDemo;
      const original=performance.now.bind(performance);
      let t=original()-28800;
      Object.defineProperty(performance,'now',{configurable:true,value:()=>t});
      try {
        for(let i=0;i<=288;i++){
          t+=100;
          const dip=Math.exp(-Math.pow((i-75)/7,2))*190+Math.exp(-Math.pow((i-211)/8,2))*125;
          const hz=Number((7991+7*Math.sin(i*.19)+4*Math.cos(i*.67)-dip).toFixed(1));
          mock.emit({type:'live-poll-data',id:mock.liveId,gamepadsDetected:1,streams:[{key:'demo-gamepad',endpointKey:'demo-gamepad-1',label:'Gamepad 054C:05C4',controller:true,hz,interval:1000/hz,jitter:.0032+Math.abs(Math.sin(i*.2))*.001,samples:Math.round(hz)}]});
        }
      } finally { delete performance.now; }
    });
    assert.equal(await page.locator('#live-poll-device-picker').isHidden(),true);
    assert.match(await page.locator('#live-poll-status').innerText(),/Controller detected automatically/);
    assert.ok((await page.locator('#live-poll-line').getAttribute('d')).includes('L'));
    await capture('livepoll');

    await nav('sellers');
    assert.match(await page.locator('#view-sellers').innerText(),/Scrimms Controllers/);
    await capture('sellers');

    await nav('changelog');
    assert.match(await page.locator('#view-changelog').innerText(),/1.0.14/);
    await capture('changelog');

    await nav('settings');
    await page.locator('#app-version').waitFor({state:'visible'});
    await capture('settings');
    await page.locator('.content').evaluate(el=>el.scrollTop=el.scrollHeight);
    await capture('settings-legal');

    // A synthetic sample photo illustrates the actual existing background picker.
    await nav('settings');
    const wallpaper=await page.evaluate(()=>{
      const c=document.createElement('canvas'); c.width=1600;c.height=1000;
      const x=c.getContext('2d');
      const g=x.createLinearGradient(0,0,1600,1000);
      g.addColorStop(0,'#07111e');g.addColorStop(.46,'#20355b');g.addColorStop(1,'#321953');
      x.fillStyle=g;x.fillRect(0,0,c.width,c.height);
      for(let i=0;i<17;i++){
        x.beginPath();x.moveTo(-180,420+i*44);
        x.bezierCurveTo(360,90+i*54,1060,1080-i*20,1760,200+i*35);
        x.strokeStyle='rgba('+(95+i*4)+','+(125+i*3)+',255,'+(0.08+i*.011)+')';x.lineWidth=3+i*.75;x.stroke();
      }
      return c.toDataURL('image/png').split(',')[1];
    });
    await page.locator('#bg-photo-settings').setInputFiles({name:'example-background.png',mimeType:'image/png',buffer:Buffer.from(wallpaper,'base64')});
    await page.locator('.app.has-photo').waitFor({state:'visible'});
    await nav('home');
    await capture('home-custom-background');
    assert.deepEqual(errors,[],'Browser JavaScript errors');
  } finally {
    await browser.close();
    await new Promise(resolve=>server.close(resolve));
  }
  assert.equal(assets.length,11);
  const readme=path.join(root,'README.md');
  const old=fs.readFileSync(readme,'utf8');
  const from=old.indexOf('## Screenshots');
  const to=old.indexOf('## Install',from);
  assert.ok(from>=0&&to>from);
  const gallery = [
    '## Screenshots — v1.0.14',
    '',
    'Current app-owned pages captured from the released interface in a browser at 1600 × 1000. The controller tester, DeepPoll and LivePoll use simulated example data to illustrate the interface; these are not hardware benchmark results.',
    '',
    '**Home**','',
    '![Jrids Controller Hub home](docs/screenshots/home.png)','',
    '**Marius — Setup and seiðr**','',
    '![Marius launcher selection](docs/screenshots/marius.png)','',
    '**Gamepad Tester — simulated input**','',
    '![Jrids gamepad tester with example data](docs/screenshots/tester.png)','',
    '**Polling Rate Checker — choose DeepPoll or LivePoll**','',
    '![Polling Rate Checker selection](docs/screenshots/usbpoll.png)','',
    '**DeepPoll — simulated benchmark results**','',
    '![DeepPoll example timing distribution](docs/screenshots/deeppoll.png)','',
    '**LivePoll — automatic controller selection and simulated rolling measurements**','',
    '![LivePoll example rolling graph](docs/screenshots/livepoll.png)','',
    '**Controller Sellers**','',
    '![Jrids Controller Hub sellers](docs/screenshots/sellers.png)','',
    '**Changelog**','',
    '![Jrids Controller Hub changelog](docs/screenshots/changelog.png)','',
    '**Settings — accent, background and updates**','',
    '![Jrids Controller Hub settings](docs/screenshots/settings.png)','',
    '**Custom background image — example**','',
    '![Home with a sample user-uploaded background](docs/screenshots/home-custom-background.png)','',
    '**Legal notice**','',
    '![Jrids Controller Hub legal notice](docs/screenshots/settings-legal.png)','',
    '### Earlier native Windows captures',
    '',
    'The vendor configurators open in a separate native WebView2 surface. The original screenshots are kept here as references; they have not been recaptured for v1.0.14.',
    '',
    '- [Hyperstrike configurator](docs/screenshots/hyperstrike.png)',
    '- [Firebird configurator](docs/screenshots/firebird.png)',
    '- [Earlier Suiovoi setup page](docs/screenshots/suiovoi.png)',
    '',
    ''
  ].join('\n');
  fs.writeFileSync(readme,old.slice(0,from)+gallery+old.slice(to));
}
main().catch(e=>{console.error(e);server.close();process.exitCode=1;});
