// Dashboard status never infers USB transport or polling rate from the Gamepad API.
(() => {
  const text = (id, value) => {
    const node = document.getElementById(id);
    if (node && node.textContent !== value) node.textContent = value;
  };
  let boardDevices = [], boardsReadAt = -Infinity, overviewChoice = '', autoChoice = '';
  let activityId = '', activityAt = -Infinity;
  let recentHardware = '';
  let pendingScan = '', requestedAt = -Infinity, scanNumber = 0, scanFailed = false;
  const scanPrefix = crypto.randomUUID();
  const boardPicker = document.getElementById('home-controller-select');
  let linkedChoice = false;
  let pickerSignature = '', rescanTimer = 0;
  // Wait for actual inventory replies after a device event. A wall-clock
  // timeout could expire while a USB scan is still pending.
  let inventoryReady = !window.chrome?.webview, emptyScans = 0;
  const boardTiles = document.querySelectorAll('#view-software [data-board-tool]');
  function requestBoards() {
    const now = performance.now();
    if (!window.chrome?.webview || document.hidden || rescanTimer) return;
    // Device events handle swaps on every page. Keep the fallback light outside setup.
    const setupVisible = document.querySelector('#view-home.active, #view-software.active, #view-suiovoi.active, #view-marius.active');
    if (now - requestedAt < (pendingScan || !setupVisible ? 3000 : 1000)) return;
    requestedAt = now;
    pendingScan = `${scanPrefix}-${++scanNumber}`;
    window.chrome.webview.postMessage({ type: 'controller-boards', id: pendingScan });
  }
  function devicesChanged() {
    inventoryReady = !window.chrome?.webview;
    emptyScans = 0;
    // Ignore results collected before the swap. A single USB plug can announce
    // several interfaces, so fold those messages into one fresh read.
    pendingScan = '';
    activityId = '';
    recentHardware = '';
    boardDevices = [];
    refreshController();
    if (rescanTimer) return;
    rescanTimer = setTimeout(() => {
      rescanTimer = 0;
      requestedAt = -Infinity;
      requestBoards();
    }, 100);
  }
  function followHardware(hardware) {
    if (!hardware || overviewChoice || livePollRun) return;
    if (!boardDevices.length && (pendingScan || rescanTimer)) {
      // A first button press can be what makes the browser announce a new pad.
      recentHardware = hardware;
      return;
    }
    const matches = boardDevices.filter(device => ControllerArt.hardwareId(device.key) === hardware);
    if (matches.length === 1) autoChoice = matches[0].key;
  }
  // Pair the two selectors only with a one-to-one match. Two generic XInput
  // names or identical USB models must keep independent manual controls.
  function pairSelection(source) {
    activityId = '';
    const pads = availablePads();
    const selected = source === 'usb' ? overviewChoice : pads.find(pad => padKey(pad) === pinnedPad)?.id;
    const hardware = ControllerArt.hardwareId(selected);
    const inputs = pads.filter(pad => ControllerArt.hardwareId(pad.id) === hardware);
    const boards = boardDevices.filter(d => ControllerArt.hardwareId(d.key) === hardware);
    if (hardware && inputs.length === 1 && boards.length === 1) {
      overviewChoice = boards[0].key;
      setTesterChoice(padKey(inputs[0]));
      linkedChoice = true;
    } else if (linkedChoice) {
      if (source === 'usb') setTesterChoice('');
      else overviewChoice = '';
      linkedChoice = false;
    }
    if (overviewChoice) autoChoice = overviewChoice;
    refreshController();
  }
  const testerChanged = () => pairSelection('tester');
  function followInput(event) {
    activityId = '';
    recentHardware = '';
    activityAt = performance.now();
    if (!overviewChoice && !livePollRun && (boardDevices.length > 1 || pendingScan || rescanTimer)) {
      const hardware = ControllerArt.hardwareId(event.detail);
      if (hardware) {
        if (availablePads().filter(pad => ControllerArt.hardwareId(pad.id) === hardware).length === 1)
          followHardware(hardware);
      } else if (/\b(?:xbox|xinput)\b/i.test(event.detail)) {
        // XInput often hides the USB IDs. Ask Windows for a single active wired pad.
        activityId = crypto.randomUUID();
        window.chrome?.webview?.postMessage({ type: 'controller-activity', id: activityId });
      }
    }
    refreshController();
  }
  const receiveBoards = event => {
    const message = event.data;
    if (message?.type === 'devices-changed') return devicesChanged();
    if (message?.type === 'controller-activity' && activityId && message.id === activityId) {
      activityId = '';
      if (performance.now() - activityAt < 500) followHardware(message.hardware);
      refreshController();
      return;
    }
    if (message?.type !== 'controller-boards' || !pendingScan || message.id !== pendingScan) return;
    pendingScan = '';
    scanFailed = Boolean(message.error) || !Array.isArray(message.devices);
    boardDevices = scanFailed ? [] : message.devices.slice(0, 32).filter(d => d &&
      typeof d.key === 'string' && /^USB\\VID_[0-9a-f]{4}&PID_[0-9a-f]{4}\\/i.test(d.key) &&
      typeof d.product === 'string' && typeof d.board === 'string');
    boardsReadAt = performance.now();
    inventoryReady = true;
    emptyScans = boardDevices.length || scanFailed ? 0 : emptyScans + 1;
    if (!scanFailed && overviewChoice && !boardDevices.some(d => d.key === overviewChoice)) {
      overviewChoice = '';
      if (linkedChoice) setTesterChoice('');
      linkedChoice = false;
    }
    if (recentHardware && boardsReadAt - activityAt < 500) followHardware(recentHardware);
    recentHardware = '';
    refreshController();
  };
  window.chrome?.webview?.addEventListener('message', receiveBoards);
  boardPicker.addEventListener('change', () => {
    overviewChoice = boardPicker.value;
    pairSelection('usb');
  });
  function boardName(device) {
    return device?.label || ({suiovoi:'Suiovoi', hyperstrike:'HyperStrike', marius:'Marius'})[device?.board] || '';
  }
  function refreshController() {
    const pads = availablePads();
    const pad = selectedPad(pads);
    const verified = livePollRun && livePollAvailable.find(s => s.key === livePollChoice && s.verified);
    // Native USB metadata names its own controller. Do not attach a board to an
    // unrelated browser/XInput index, Bluetooth pad or virtual controller.
    const devices = performance.now() - boardsReadAt <= 5000 ? boardDevices : [];
    const candidate = verified ? devices.find(d => d.key.toLowerCase() === verified.key.toLowerCase())
      : devices.find(d => d.key === (overviewChoice || autoChoice)) || devices[0];
    const ambiguous = !verified && !overviewChoice && candidate && devices.some(d =>
      d !== candidate && ControllerArt.hardwareId(d.key) === ControllerArt.hardwareId(candidate.key));
    const native = ambiguous ? null : candidate;
    if (native && !verified && !overviewChoice) autoChoice = native.key;
    const connected = Boolean(verified || native || pads.length || ambiguous);
    const identifying = !inventoryReady && !verified && !!pad;
    const name = identifying ? 'Identifying controller…' : ambiguous ? 'Choose a controller' : boardName(native) || verified?.label ||
      (native && (native.product || 'USB controller')) || pad?.id;
    const signature = JSON.stringify(devices.map(d => [d.key, d.product, d.label]));
    if (signature !== pickerSignature) {
      pickerSignature = signature;
      boardPicker.replaceChildren(new Option('Auto · follow input', ''),
        ...devices.map((d, i) => new Option(`${boardName(d) || d.product || 'USB controller'} (${i + 1})`, d.key)));
    }
    document.getElementById('home-controller-picker').hidden = Boolean(verified) || devices.length < 2;
    if (boardPicker.value !== overviewChoice) boardPicker.value = overviewChoice;
    const board = native && ['marius', 'suiovoi', 'hyperstrike'].includes(native.board) ? native.board : '';
    const boardTitle = board ? TOOLS[board].title : '';
    const displayBoard = boardName(native);
    text('home-controller-board', displayBoard ? `Board: ${displayBoard}` : ambiguous ? 'Board: Choose below' :
      connected && !identifying ? 'Board: Unknown' : 'Board: —');
    document.getElementById('home-controller-board').title = boardTitle
      ? 'Identified from the connected USB controller’s reported product name and USB IDs. Other firmware modes may report different details.'
      : scanFailed ? 'Board details could not be read. The Hub retries automatically.'
      : 'A board is identified only when the connected USB controller reports a tested combination of product name and USB IDs.';
    const setup = document.getElementById('home-board-setup');
    setup.hidden = !board;
    for (const tile of boardTiles) {
      tile.classList.toggle('detected', tile.dataset.boardTool === board);
      tile.querySelector('.detected-label').hidden = tile.dataset.boardTool !== board;
    }
    if (board === 'suiovoi') setup.dataset.view = board;
    else delete setup.dataset.view;
    if (board && !setup.dataset.view) setup.dataset.configUrl = TOOLS[board].url;
    else delete setup.dataset.configUrl;
    if (board) {
      setup.dataset.configTitle = boardTitle;
      text('home-board-setup', board === 'suiovoi' ? 'Choose Suiovoi driver' : `Open ${boardTitle} setup`);
    } else {
      delete setup.dataset.configTitle;
    }
    // Use the same controller as the name above. Never borrow a recognisable
    // family from another pad when the selected USB controller is unknown.
    const family = connected ? ControllerArt.automatic(native, verified ? verified.key.split('\\')[1] : pad?.id) : 'ps4';
    // A browser Xbox wrapper may arrive before a USB board appears. A real
    // wireless Xbox pad remains available once two USB reads confirm no board.
    const xboxPending = !native && !verified && family === 'xbox' && emptyScans < 2 && window.chrome?.webview;
    if (!inventoryReady || xboxPending || ambiguous) ShellColor.suspend();
    else ShellColor.select(native, family, connected, displayBoard || name || '');
    document.getElementById('hub-connection').dataset.state = connected ? 'connected' : 'waiting';
    const connection = verified ? 'USB controller verified' : native
      ? devices.length > 1 ? `${devices.length} USB controllers connected` : 'USB connected' : pads.length > 1
      ? `${pads.length} controllers connected` : connected ? 'Controller connected' : 'No controller detected';
    const identity = displayBoard || name?.split(' (')[0];
    const testing = document.getElementById('view-jrids').classList.contains('active') && pad;
    // A tester slot can be wireless or virtual even while USB boards are connected.
    const status = testing ? `${pad.id.split(' (')[0]} · Input ${pad.index + 1}`
      : identity ? `${identity} · ${connection}` : connection;
    text('hub-connection-text', status);
    text('home-controller-name', name || "Let's get connected.");
    text('home-controller-detail', ambiguous ? 'These controllers report the same model. Select one below or connect only the one you want to customize.'
      : native && devices.length > 1 && !verified
      ? overviewChoice ? 'Board selection locked. Choose Auto to follow input again.'
        : 'Press a button to switch boards. If they look identical to Windows, choose one below.' : connected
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
  const shellPreview = window.jridsBuild?.design && APP_VERSION.includes('-shell.');
  document.querySelectorAll('[data-design-preview]').forEach(node => {
    node.hidden = !window.jridsBuild?.design && !window.jridsBuild?.boards;
    if (window.jridsBuild?.boards) node.textContent = 'Board preview';
    if (shellPreview) node.textContent = 'Shell preview';
  });
  if (window.jridsBuild?.design || window.jridsBuild?.boards) {
    const edition = shellPreview ? 'Shell preview' : window.jridsBuild.boards ? 'Board preview' : 'Design preview';
    document.querySelector('.update-hint').textContent = `${edition} with its own settings. This build does not install production updates. Keep your normal Hub for everyday use. Remove this preview in Windows Settings → Apps.`;
    // The existing welcome/licensing notice remains available on the first launch.
  }
  refreshController();
  window.addEventListener('controller-input', followInput);
  window.addEventListener('tester-selection', testerChanged);
  window.addEventListener('gamepadconnected', devicesChanged);
  window.addEventListener('gamepaddisconnected', devicesChanged);
  document.addEventListener('visibilitychange', devicesChanged);
  requestBoards();
  const homeObserver = new MutationObserver(requestBoards);
  homeObserver.observe(document.getElementById('view-home'), { attributes: true, attributeFilter: ['class'] });
  const refreshTimer = setInterval(() => { refreshController(); requestBoards(); }, 500);
  window.addEventListener('pagehide', () => {
    clearInterval(refreshTimer);
    clearTimeout(rescanTimer);
    window.removeEventListener('controller-input', followInput);
    window.removeEventListener('tester-selection', testerChanged);
    window.removeEventListener('gamepadconnected', devicesChanged);
    window.removeEventListener('gamepaddisconnected', devicesChanged);
    document.removeEventListener('visibilitychange', devicesChanged);
    homeObserver.disconnect();
    pendingScan = '';
    boardDevices = [];
    window.chrome?.webview?.removeEventListener?.('message', receiveBoards);
  }, { once: true });
})();
