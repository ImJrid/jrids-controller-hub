// Overview only. No controller handles, firmware commands or polling settings.
const ShellColor = (() => {
  const el = id => document.getElementById(id);
  const image = el('home-controller-image'), tint = el('shell-tint'), caption = el('home-controller-style');
  const hero = image.closest('.hero-controller'), dialog = el('shell-dialog'), preview = el('shell-preview');
  const status = el('shell-status'), slider = el('shell-transparency'), amount = el('shell-amount');
  const layouts = [...dialog.querySelectorAll('[data-shell-layout]')];
  const choices = el('shell-choices');
  const styles = [...dialog.querySelectorAll('[data-shell-style]')];
  const palette = [
    ['Original', ''], ['Carbon', '#222731'], ['Pearl', '#F7F8FA'], ['Blush', '#FFB4CE'],
    ['Crimson', '#ED2446'], ['Tangerine', '#FF732D'], ['Honey', '#F9C343'], ['Mint', '#41D5A0'],
    ['Glacier', '#52D8EE'], ['Cobalt', '#386BFF'], ['Violet', '#975EFF'], ['Orchid', '#DB52BC']
  ];
  const defaults = Object.freeze({ layout: 'auto', color: '', style: 'solid', transparency: 60, stickColor: '#000000' });
  const valid = color => /^#[0-9a-f]{6}$/i.test(color);
  let current = null, finish = defaults, rendering = 0, painted = '';
  let problem = '', request = 0, saving = false, loading = false;
  let pendingPort = null;
  // Model detection and the per-unit assignment are independent of the selected mode.
  // A generic XInput description has no physical layout of its own.
  function family() {
    if (pendingPort) return '';
    if (finish.layout !== 'auto') return finish.layout;
    return current.family || finish.physicalLayout || '';
  }

  function colorField(prefix, field, colors) {
    const picker = el(prefix + '-picker'), hex = el(prefix + '-hex');
    const buttons = colors.map(([name, value]) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.title = name;
      button.setAttribute('aria-label', name);
      button.setAttribute('data-' + prefix + '-color', value);
      if (value) button.style.backgroundColor = value;
      button.addEventListener('click', () => change({ [field]: value }));
      el(prefix + '-swatches').append(button);
      return button;
    });
    picker.addEventListener('change', () => change({ [field]: picker.value.toUpperCase() }));
    hex.addEventListener('input', () => {
      const candidate = hex.value.trim().replace(/^#?/, '#').toUpperCase();
      if (valid(candidate)) change({ [field]: candidate });
      else {
        hex.setAttribute('aria-invalid', 'true');
        status.textContent = 'Enter six HEX digits, for example #FFB4CE.';
      }
    });
    hex.addEventListener('focus', () => hex.select());
    hex.addEventListener('keydown', e => {
      if (e.key === 'Enter' && valid(hex.value)) dialog.close();
    });
    return () => {
      const fixed = field === 'color' && finish.style === 'blossom';
      const color = fixed ? ShellPaint.blossomBase : finish[field];
      picker.disabled = hex.disabled = fixed;
      buttons.forEach((button, i) => {
        button.disabled = fixed;
        button.setAttribute('aria-pressed', String(colors[i][1] === color));
      });
      hex.value = color;
      hex.removeAttribute('aria-invalid');
      picker.value = color || (family() === 'ps5' ? '#E3E4EC' : '#282A2F');
    };
  }
  const shellControls = colorField('shell', 'color', palette);
  const stickControls = colorField('stick', 'stickColor', [['Black', '#000000'], ...palette.slice(1)]);
  function showAmount() {
    amount.value = slider.value + '%';
    slider.setAttribute('aria-valuetext', amount.value);
  }
  function showStatus() {
    const original = Object.keys(defaults).every(k => defaults[k] === finish[k]);
    status.textContent = problem || (pendingPort ? 'Windows identifies this USB port. Confirm the saved appearance belongs to this controller.'
      : !family() ? 'The board does not report a physical shell. Choose PS4, PS5 or Xbox.'
      : !current.id ? 'Preview only. Connect a USB controller to save changes.'
      : current.portBound ? 'Saved for this USB port. Confirm the controller when reconnecting.'
      : saving ? 'Saving…' : original ? 'Changes save automatically for this controller.'
      : 'Saved on this PC for this controller.');
    status.classList.toggle('error', !!problem);
  }
  function controls() {
    ShellEffects.swatch(el('blossom-swatch'), ShellPaint.blossomBase);
    el('shell-confirm').hidden = !pendingPort;
    for (const group of dialog.querySelectorAll('.shell-options > :not(:first-child)')) group.inert = !!pendingPort;
    slider.disabled = el('shell-depth').hidden = finish.style !== 'translucent';
    slider.value = finish.transparency;
    showAmount();
    for (const button of layouts)
      button.setAttribute('aria-pressed', String(button.dataset.shellLayout === finish.layout));
    for (const button of styles)
      button.setAttribute('aria-pressed', String(button.dataset.shellStyle === finish.style));
    shellControls();
    stickControls();
    el('shell-board').textContent = current.name || 'Overview';
    showStatus();
  }

  function drawPreview() {
    if (!dialog.open || !current || !family() || !image.complete || !image.naturalWidth) return;
    if (!preview.width) { preview.width = 960; preview.height = 640; }
    const ctx = preview.getContext('2d');
    ctx.clearRect(0, 0, preview.width, preview.height);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(tint.hidden ? image : tint, 0, 0, preview.width, preview.height);
  }

  function showChoices() {
    const row = el('shell-choices-row');
    if (row.childElementCount) return;
    for (const kind of ['ps4', 'ps5', 'xbox']) {
      const button = document.createElement('button'), thumbnail = new Image();
      button.type = 'button';
      button.dataset.chooseShell = kind;
      thumbnail.alt = '';
      thumbnail.draggable = false;
      thumbnail.src = ControllerArt.artwork[kind].src;
      button.append(thumbnail, kind === 'xbox' ? 'Xbox' : kind.toUpperCase());
      button.addEventListener('click', () => {
        if (choices.hidden || !current?.id || loading || family()) return;
        // Keep Auto selected. A future verified model still takes priority.
        change({ physicalLayout: kind });
        el('shell-edit').focus({ preventScroll: true });
      });
      row.append(button);
    }
  }

  function render() {
    if (!current || loading) return;
    const kind = family(), art = ControllerArt.artwork[kind];
    hero.toggleAttribute('data-unassigned', !art);
    const askOnce = !art && !pendingPort && current.canAssign;
    choices.hidden = !askOnce;
    if (askOnce) showChoices();
    el('shell-assign').hidden = !!art || askOnce;
    el('shell-prompt').hidden = !!art;
    preview.hidden = !art;
    if (!art) {
      image.hidden = tint.hidden = true;
      image.dataset.family = '';
      painted = '';
      if (tint.width) tint.width = tint.height = 0;
      ShellPaint.release();
      caption.textContent = pendingPort ? 'CONFIRM CONTROLLER' :
        askOnce ? 'CHOOSE ONCE PER PC' : 'PHYSICAL LAYOUT UNKNOWN';
      caption.title = '';
      el('shell-assign').textContent = pendingPort ? 'Confirm controller' : 'Choose layout';
      el('shell-prompt').textContent = pendingPort
        ? 'Use the saved appearance for this USB port or choose a new physical layout.'
        : 'Choose the physical layout of your controller to preview it here.';
      delete hero.dataset.loading;
      return;
    }
    if (image.getAttribute('src') !== art.src) {
      hero.dataset.loading = '';
      preview.width = 0;
      image.src = art.src;
    }
    if (!image.complete || !image.naturalWidth) return;
    const customized = finish.color || finish.style !== 'solid' || finish.stickColor !== defaults.stickColor;
    const key = kind + JSON.stringify(finish);
    if (customized && painted !== key) {
      painted = ShellPaint.paint(tint, image, kind, finish, dialog.open) ? key : '';
    } else if (!customized) {
      painted = '';
      ShellPaint.release();
      if (tint.width) tint.width = tint.height = 0;
    }
    // Reveal the final image, caption and finish in one frame.
    image.hidden = !!painted;
    tint.hidden = !painted;
    image.dataset.family = kind;
    caption.textContent = current.connected || finish.layout !== 'auto' ? art.label : 'READY WHEN YOU ARE';
    caption.title = finish.layout !== 'auto' ? 'Physical layout selected in Shell appearance.'
      : !current.connected ? '' : current.family ? 'Auto uses the board or controller model. Use the pencil to change the layout.'
      : 'Auto uses the physical layout saved for this controller.';
    delete hero.dataset.loading;
    drawPreview();
  }
  image.addEventListener('load', render);
  function schedule() {
    if (!rendering) rendering = requestAnimationFrame(() => { rendering = 0; render(); });
  }

  function change(values) {
    if (!current || loading) return;
    if (finish.style === 'blossom' && 'color' in values && !values.style) return;
    pendingPort = null;
    finish = { ...finish, ...values };
    rememberLayout();
    problem = '';
    if (current.id) {
      saving = true;
      window.chrome.webview.postMessage({ type: 'shell-color', id: current.id, request: ++request, ...finish });
    }
    controls();
    schedule();
  }

  // Keep the last physical assignment when switching back to Auto or resetting
  // the finish. Never use a port or a different unit of the same model.
  function rememberLayout() {
    if (finish.layout !== 'auto' && current.id && !current.portBound && !current.family)
      finish = { ...finish, physicalLayout: finish.layout };
  }

  window.chrome?.webview?.addEventListener('message', ({ data }) => {
    // Ignore stale reads and writes, including a fast A -> B -> A reconnect.
    if (data?.type !== 'shell-color' || !current?.id || data.id !== current.id || data.request !== request) return;
    saving = false;
    if (data.error) problem = 'Couldn’t access the saved appearance. Reconnect the controller to retry.';
    else if (loading) {
      finish = { layout: layouts.some(b => b.dataset.shellLayout === data.layout) ? data.layout : 'auto',
        physicalLayout: !current.portBound && Object.hasOwn(ControllerArt.artwork, data.physicalLayout)
          ? data.physicalLayout : '',
        style: styles.some(b => b.dataset.shellStyle === data.style) ? data.style : 'solid',
        color: valid(data.color) ? data.color.toUpperCase() : '',
        stickColor: valid(data.stickColor) ? data.stickColor.toUpperCase() : defaults.stickColor,
        transparency: Number.isInteger(data.transparency) && data.transparency >= 0 && data.transparency <= 100
          ? data.transparency : defaults.transparency };
      rememberLayout(); // Also pick up manual layouts saved by earlier previews.
      if (current.portBound && Object.keys(defaults).some(k => defaults[k] !== finish[k])) {
        pendingPort = finish;
        finish = defaults;
      }
    }
    if (loading) {
      loading = false;
      render();
    }
    if (dialog.open) showStatus();
  });

  function suspend() {
    if (dialog.open) dialog.close();
    current = null;
    hero.dataset.loading = '';
    ShellPaint.release();
  }
  function select(device, detected, connected, name) {
    const id = /^[0-9A-F]{64}$/.test(device?.shellId) ? device.shellId : '';
    const canAssign = !!id && !device.portBound && ['suiovoi','hyperstrike'].includes(device.board);
    if (current && current.id === id && current.canAssign === canAssign &&
        current.portBound === !!device?.portBound && current.family === detected &&
        current.connected === connected && current.name === name) return;
    suspend();
    current = { id, family: detected, connected, name, canAssign, portBound: !!device?.portBound };
    pendingPort = null;
    finish = defaults;
    problem = '';
    saving = false;
    loading = !!id;
    if (id) window.chrome.webview.postMessage({ type: 'shell-color', id, request: ++request });
    else render();
  }

  el('shell-assign').addEventListener('click', () => el('shell-edit').click());
  el('shell-confirm').addEventListener('click', () => {
    if (!pendingPort) return;
    finish = pendingPort;
    pendingPort = null;
    controls();
    render();
  });
  el('shell-edit').addEventListener('click', () => {
    if (!current || loading) return;
    controls();
    dialog.showModal();
    drawPreview();
  });
  dialog.addEventListener('close', () => {
    ShellPaint.release();
    preview.width = preview.height = 0;
    if (current && !current.connected) {
      finish = defaults;
      render();
    }
  });
  for (const button of layouts)
    button.addEventListener('click', () => change({ layout: button.dataset.shellLayout }));
  for (const button of styles)
    button.addEventListener('click', () => change({ style: button.dataset.shellStyle }));
  slider.addEventListener('input', () => {
    finish = { ...finish, transparency: slider.valueAsNumber };
    showAmount();
    schedule();
  });
  slider.addEventListener('change', () => change({ transparency: slider.valueAsNumber }));
  el('shell-reset').addEventListener('click', () => change(defaults));
  el('shell-done').addEventListener('click', () => dialog.close());
  el('shell-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', e => {
    const rect = dialog.getBoundingClientRect();
    if (e.target === dialog && (e.clientX < rect.left || e.clientX > rect.right ||
      e.clientY < rect.top || e.clientY > rect.bottom)) dialog.close();
  });
  return { select, suspend };
})();
