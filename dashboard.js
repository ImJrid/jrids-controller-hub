// Dashboard status never infers USB transport or polling rate from the Gamepad API.
(() => {
  const text = (id, value) => {
    const node = document.getElementById(id);
    if (node && node.textContent !== value) node.textContent = value;
  };
  let boardDevices = [], boardsReadAt = -Infinity, overviewChoice = '';
  let pendingScan = '', requestedAt = -Infinity, scanNumber = 0, scanFailed = false;
  const scanPrefix = crypto.randomUUID();
  const boardPicker = document.getElementById('home-controller-select');
  let pickerSignature = '';
  function requestBoards() {
    const now = performance.now();
    if (!window.chrome?.webview || document.hidden || !document.getElementById('view-home').classList.contains('active')) return;
    if (now - requestedAt < (pendingScan ? 3000 : 1000)) return;
    requestedAt = now;
    pendingScan = `${scanPrefix}-${++scanNumber}`;
    window.chrome.webview.postMessage({ type: 'controller-boards', id: pendingScan });
  }
  const receiveBoards = event => {
    const message = event.data;
    if (message?.type !== 'controller-boards' || !pendingScan || message.id !== pendingScan) return;
    pendingScan = '';
    scanFailed = Boolean(message.error) || !Array.isArray(message.devices);
    boardDevices = scanFailed ? [] : message.devices.slice(0, 32).filter(d => d &&
      typeof d.key === 'string' && /^USB\\VID_[0-9a-f]{4}&PID_[0-9a-f]{4}\\/i.test(d.key) &&
      typeof d.product === 'string' && typeof d.board === 'string');
    boardsReadAt = performance.now();
    refreshController();
  };
  window.chrome?.webview?.addEventListener('message', receiveBoards);
  boardPicker.addEventListener('change', () => {
    overviewChoice = boardPicker.value;
    refreshController();
  });
  function refreshController() {
    const pads = [...(navigator.getGamepads?.() || [])].filter(p => p && p.connected !== false);
    const verified = livePollRun && livePollAvailable.find(s => s.key === livePollChoice && s.verified);
    // Native USB metadata names its own controller. Do not attach a board to an
    // unrelated browser/XInput index, Bluetooth pad or virtual controller.
    const devices = performance.now() - boardsReadAt <= 5000 ? boardDevices : [];
    const native = verified ? devices.find(d => d.key.toLowerCase() === verified.key.toLowerCase())
      : devices.find(d => d.key === overviewChoice) || devices[0];
    if (native && !verified) overviewChoice = native.key;
    const connected = Boolean(verified || native || pads.length);
    const name = verified?.label || (native && (native.product || 'USB controller')) || pads[0]?.id;
    const signature = JSON.stringify(devices.map(d => [d.key, d.product]));
    if (signature !== pickerSignature) {
      pickerSignature = signature;
      boardPicker.replaceChildren(...devices.map((d, i) => new Option(`${d.product || 'USB controller'} (${i + 1})`, d.key)));
    }
    document.getElementById('home-controller-picker').hidden = Boolean(verified) || devices.length < 2;
    if (native) boardPicker.value = native.key;
    const board = native && ['marius', 'suiovoi', 'hyperstrike'].includes(native.board) ? native.board : '';
    const boardTitle = board ? TOOLS[board].title : '';
    text('home-controller-board', boardTitle ? `Board: ${boardTitle}` : connected ? 'Board: Unknown' : 'Board: —');
    document.getElementById('home-controller-board').title = boardTitle
      ? 'Identified from the connected USB controller’s reported product name and USB IDs. Other firmware modes may report different details.'
      : scanFailed ? 'Board details could not be read. The Hub retries automatically.'
      : 'A board is identified only when the connected USB controller reports a tested combination of product name and USB IDs.';
    const setup = document.getElementById('home-board-setup');
    setup.hidden = !board;
    if (board) {
      setup.dataset.configUrl = TOOLS[board].url;
      setup.dataset.configTitle = boardTitle;
      setup.textContent = `Open ${boardTitle} setup`;
    } else {
      delete setup.dataset.configUrl;
      delete setup.dataset.configTitle;
    }
    // Use the same controller as the name above. Never borrow a recognisable
    // family from another pad when the selected USB controller is unknown.
    const family = ControllerArt.classify(verified ? verified.key : native ? native.key : pads[0]?.id);
    const art = ControllerArt.artwork[family];
    const illustration = document.getElementById('home-controller-image');
    if (illustration.getAttribute('src') !== art.src) illustration.src = art.src;
    illustration.dataset.family = family;
    text('home-controller-style', connected ? art.label : 'READY WHEN YOU ARE');
    document.getElementById('home-controller-style').title = !connected ? '' : family === 'generic'
      ? 'The controller does not report a recognised shell type. A generic illustration is shown.'
      : 'Illustration follows the reported controller type. Custom shells and emulated controllers may look different.';
    document.getElementById('hub-connection').dataset.state = connected ? 'connected' : 'waiting';
    text('hub-connection-text', verified ? 'USB controller verified' : native
      ? devices.length > 1 ? `${devices.length} USB controllers connected` : 'USB controller connected' : pads.length > 1
      ? `${pads.length} controllers connected` : connected ? 'Controller connected' : 'No controller detected');
    text('home-controller-name', name || "Let's get connected.");
    text('home-controller-detail', native && devices.length > 1 && !verified
      ? 'Choose the USB controller to show here. LivePoll selects its input separately.' : connected
      ? 'Your controller is available. Choose a tool below to check your setup.'
      : 'Plug in your controller and press a button to get started.');
    text('home-controller-transport', verified ? 'Connection: verified USB input'
      : native ? 'Connection: USB · Open LivePoll to measure timing.'
      : connected ? 'Connection type unverified · Open LivePoll to check wired USB timing.'
      : 'USB timing is verified when you open LivePoll.');
  }
  const updateStatus = document.getElementById('update-status');
  const copyUpdate = () => text('home-update-status', updateStatus.textContent || 'Checking for updates…');
  new MutationObserver(copyUpdate).observe(updateStatus, { childList: true, characterData: true, subtree: true });
  copyUpdate();
  text('home-version', APP_VERSION);
  document.querySelectorAll('[data-design-preview]').forEach(node => {
    node.hidden = !window.jridsBuild?.design && !window.jridsBuild?.boards;
    if (window.jridsBuild?.boards) node.textContent = 'Board preview';
  });
  if (window.jridsBuild?.design || window.jridsBuild?.boards) {
    const edition = window.jridsBuild.boards ? 'Board preview' : 'Design preview';
    document.querySelector('.update-hint').textContent = `${edition} with its own settings. This build does not install production updates. Keep your normal Hub for everyday use. Remove this preview in Windows Settings → Apps.`;
    // The existing welcome/licensing notice remains available on the first launch.
  }
  refreshController();
  window.addEventListener('gamepadconnected', refreshController);
  window.addEventListener('gamepaddisconnected', refreshController);
  requestBoards();
  const homeObserver = new MutationObserver(requestBoards);
  homeObserver.observe(document.getElementById('view-home'), { attributes: true, attributeFilter: ['class'] });
  const refreshTimer = setInterval(() => { refreshController(); requestBoards(); }, 500);
  window.addEventListener('pagehide', () => {
    clearInterval(refreshTimer);
    homeObserver.disconnect();
    pendingScan = '';
    boardDevices = [];
    window.chrome?.webview?.removeEventListener?.('message', receiveBoards);
  }, { once: true });
})();
