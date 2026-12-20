// These illustrations describe the reported controller family, not its physical shell.
// IDs: https://chromium.googlesource.com/chromium/src/+/refs/heads/main/device/gamepad/gamepad_standard_mappings_linux.cc
// and device/gamepad/gamepad_id_list.cc (Microsoft XInput devices).
(() => {
  const sony = new Map([['05c4', 'ps4'], ['09cc', 'ps4'], ['0ba0', 'ps4'],
    ['0ce6', 'ps5'], ['0df2', 'ps5']]);
  const xbox = new Set(['028e', '0291', '02a0', '02a1', '02d1', '02dd', '02e0',
    '02e3', '02e6', '02ea', '02fd', '02ff', '0719', '0b00', '0b05', '0b06',
    '0b0a', '0b12', '0b13', '0b20', '0b21', '0b22']);

  function hardwareId(identity) {
    if (typeof identity !== 'string') return '';
    const value = identity.toLowerCase();
    const ids = value.match(/\bvid_([\da-f]{4})&pid_([\da-f]{4})(?![\da-f])/)
      || value.match(/\bvendor:\s*([\da-f]{4})\s+product:\s*([\da-f]{4})(?![\da-f])/)
      || value.match(/^([\da-f]{4})-([\da-f]{4})-/);
    return ids ? ids[1] + ':' + ids[2] : '';
  }

  function classify(identity) {
    if (typeof identity !== 'string') return 'generic';
    const value = identity.toLowerCase();
    const [vendor, product] = hardwareId(value).split(':');
    // Exact known IDs take precedence over potentially misleading friendly names.
    if (vendor === '054c') return sony.get(product) || 'generic';
    if (vendor === '045e' && xbox.has(product)) return 'xbox';
    const families = [
      /\b(?:dualsense|dual\s+sense|ps5|playstation\s*5)\b/.test(value) && 'ps5',
      /\b(?:dualshock\s*4|dual\s+shock\s*4|ps4|playstation\s*4)\b/.test(value) && 'ps4',
      /\b(?:xbox|xinput)\b/.test(value) && 'xbox'
    ].filter(Boolean);
    // A generic "Wireless Controller" or "standard" mapping says nothing about its shell.
    return families.length === 1 ? families[0] : 'generic';
  }

  const artwork = Object.freeze({
    generic: Object.freeze({ src: 'assets/overview-controller.png', label: 'CONTROLLER CONNECTED' }),
    ps5: Object.freeze({ src: 'assets/overview-ps5.png', label: 'PS5 STYLE' }),
    ps4: Object.freeze({ src: 'assets/overview-ps4.png', label: 'PS4 STYLE' }),
    xbox: Object.freeze({ src: 'assets/overview-xbox.png', label: 'XBOX / XINPUT STYLE' })
  });
  const api = Object.freeze({ classify, artwork, hardwareId });
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else globalThis.ControllerArt = api;
})();
