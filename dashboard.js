// Dashboard status never infers USB transport or polling rate from the Gamepad API.
(() => {
  const text = (id, value) => {
    const node = document.getElementById(id);
    if (node && node.textContent !== value) node.textContent = value;
  };
  function refreshController() {
    const pads = [...(navigator.getGamepads?.() || [])].filter(p => p && p.connected !== false);
    const verified = livePollRun && livePollAvailable.find(s => s.key === livePollChoice && s.verified);
    const connected = Boolean(verified || pads.length);
    const name = verified?.label || pads[0]?.id;
    document.getElementById('hub-connection').dataset.state = connected ? 'connected' : 'waiting';
    text('hub-connection-text', verified ? 'USB controller verified' : pads.length > 1
      ? `${pads.length} controllers connected` : connected ? 'Controller connected' : 'No controller detected');
    text('home-controller-name', name || "Let's get connected.");
    text('home-controller-detail', connected
      ? 'Your controller is available. Choose a tool below to check your setup.'
      : 'Plug in your controller and press a button to get started.');
    text('home-controller-transport', verified ? 'Connection: verified USB input'
      : connected ? 'Connection type unverified · Open LivePoll to check wired USB timing.'
      : 'USB timing is verified when you open LivePoll.');
  }
  const updateStatus = document.getElementById('update-status');
  const copyUpdate = () => text('home-update-status', updateStatus.textContent || 'Checking for updates…');
  new MutationObserver(copyUpdate).observe(updateStatus, { childList: true, characterData: true, subtree: true });
  copyUpdate();
  text('home-version', APP_VERSION);
  if (window.jridsBuild?.design) {
    document.querySelector('.update-hint').textContent = 'Design preview with its own settings. This build does not install production updates. Keep your normal Hub for everyday use. Remove this preview in Windows Settings → Apps.';
    // The existing welcome/licensing notice remains available on the first launch.
  }
  refreshController();
  window.addEventListener('gamepadconnected', refreshController);
  window.addEventListener('gamepaddisconnected', refreshController);
  setInterval(refreshController, 500);
})();
