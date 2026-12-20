const THEME_KEY = "jrids-theme-color";
const BG_KEY = "jrids-bg-color";
const BG_PHOTO_KEY = "jrids-bg-photo";
const SKIP_UPDATE_KEY = "jrids-skip-update";
const WELCOME_SEEN_KEY = "jrids-welcome-seen";
const APP_VERSION = window.jridsBuild?.version || "1.0.28";
const TEST_BUILD = window.jridsBuild?.test === true;
const UPDATE_API = "https://api.github.com/repos/ImJrid/jrids-controller-hub/releases/latest";
const UPDATE_PAGE = "https://github.com/ImJrid/jrids-controller-hub/releases/latest";
const THEME_PRESETS = ["#e10600", "#ff9c00", "#ff7a18", "#3aa0ff", "#7c5cff", "#2ecc71"];
const BG_PRESETS = ["#0b0c0e", "#121826", "#1a1220", "#101610", "#1a1410", "#e8eaed"];
let pendingUpdatePrompt = false;

const TOOLS = {
  hyperstrike: {
    title: "Hyperstrike",
    kicker: "Setup",
    blurb:
      "Open Hyperstrike configuration directly inside Jrids Controller Hub.",
    url: "https://hs2.evua.cc/connect",
    logo: "assets/hyperstrike-logo.png",
    logoClass: "logo-lift",
  },
  firebird: {
    title: "Firebird",
    kicker: "Setup",
    blurb: "Open Firebird configuration directly inside Jrids Controller Hub.",
    url: "https://bzl-web.com/tool/firebird/",
    logo: "assets/firebird-logo.png",
    logoClass: "",
  },
  suiovoi: {
    title: "Suiovoi",
    kicker: "Setup",
    blurb: "Use Stable for everyday play. Test lets you try new features that may still have bugs.",
    url: "https://sy2.suiovoi.cc/",
    testUrl: "https://test.suiovoi.cc/",
    logo: "assets/suiovoi-logo.png",
    logoClass: "",
    helper: {
      title: "USB Cache Cleaner",
      blurb: "Only run this if the driver can’t connect to your controller.",
      tool: "usb-cache-cleaner",
      button: "Run USB Cache Cleaner",
    },
  },
  marius: {
    title: "Marius",
    kicker: "Setup",
    blurb: "Choose what you want to launch. Setup and seiðr both open inside Jrids Controller Hub.",
    url: "https://setup.mariusheier.com/",
    updateUrl: "https://update.mariusheier.com/",
    logo: "",
    logoClass: "",
  },
};

function hexToRgb(hex) {
  const value = hex.replace("#", "");
  const full = value.length === 3 ? value.split("").map((c) => c + c).join("") : value;
  const n = Number.parseInt(full, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex([r, g, b]) {
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, "0")).join("")}`;
}

function clampByte(n) {
  return Math.max(0, Math.min(255, Math.round(n)));
}

function shade(rgb, delta) {
  return rgb.map((c) => clampByte(c + delta));
}

function luminance(rgb) {
  const lin = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2];
}

function applyTheme(hex) {
  const color = hex.startsWith("#") ? hex : `#${hex}`;
  const [r, g, b] = hexToRgb(color);
  const root = document.documentElement;
  root.style.setProperty("--accent", color);
  root.style.setProperty("--on-accent", luminance([r, g, b]) > .35 ? "#111419" : "#fff");
  root.style.setProperty("--accent-rgb", `${r}, ${g}, ${b}`);
  root.style.setProperty("--glow", `rgba(${r}, ${g}, ${b}, 0.28)`);
  localStorage.setItem(THEME_KEY, color);
  document.querySelectorAll("#theme-color, #theme-color-settings").forEach((input) => {
    input.value = color;
  });
  document.querySelectorAll("[data-accent]").forEach((swatch) => {
    swatch.classList.toggle("active", swatch.dataset.accent?.toLowerCase() === color.toLowerCase());
  });
}

function applyBackground(hex, { keepPhoto = false } = {}) {
  const color = hex.startsWith("#") ? hex : `#${hex}`;
  const rgb = hexToRgb(color);
  const light = luminance(rgb) > 0.45;
  const chrome = rgbToHex(shade(rgb, light ? -18 : -6));
  const panel = rgbToHex(shade(rgb, light ? -10 : 12));
  const line = rgbToHex(shade(rgb, light ? -40 : 28));
  const root = document.documentElement;
  root.style.setProperty("--bg", color);
  root.style.setProperty("--chrome", chrome);
  root.style.setProperty("--panel", panel);
  root.style.setProperty("--line", line);
  root.style.setProperty("--text", light ? "#16181c" : "#e8eaed");
  root.dataset.theme = light ? "light" : "dark";
  root.style.setProperty("--muted", light ? "#5b616a" : "#8b919a");
  localStorage.setItem(BG_KEY, color);
  document.querySelectorAll("#bg-color, #bg-color-settings").forEach((input) => {
    input.value = color;
  });
  document.querySelectorAll("[data-bg]").forEach((swatch) => {
    swatch.classList.toggle("active", swatch.dataset.bg?.toLowerCase() === color.toLowerCase());
  });
  if (!keepPhoto) {
    applyBackgroundPhoto("");
  }
}

function applyBackgroundPhoto(dataUrl) {
  const photo = dataUrl || "";
  const root = document.documentElement;
  const app = document.querySelector(".app");
  if (photo) {
    root.style.setProperty("--bg-photo", `url("${photo}")`);
    app?.classList.add("has-photo");
    try {
      localStorage.setItem(BG_PHOTO_KEY, photo);
    } catch {
      applyBackgroundPhoto("");
      const status = document.getElementById("bg-photo-status");
      if (status) status.textContent = "That photo is too large. Try a smaller image.";
      return;
    }
  } else {
    root.style.setProperty("--bg-photo", "none");
    app?.classList.remove("has-photo");
    localStorage.removeItem(BG_PHOTO_KEY);
  }
  const status = document.getElementById("bg-photo-status");
  if (status) status.textContent = photo ? "Using a photo background." : "";
}

function compressBackgroundPhoto(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const blobUrl = URL.createObjectURL(file);
    img.onload = () => {
      const max = 1600;
      let width = img.width;
      let height = img.height;
      if (width > max) {
        height = Math.round((height * max) / width);
        width = max;
      }
      if (height > max) {
        width = Math.round((width * max) / height);
        height = max;
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      canvas.getContext("2d").drawImage(img, 0, 0, width, height);
      URL.revokeObjectURL(blobUrl);
      resolve(canvas.toDataURL("image/jpeg", 0.78));
    };
    img.onerror = () => {
      URL.revokeObjectURL(blobUrl);
      reject(new Error("Could not read that image."));
    };
    img.src = blobUrl;
  });
}

async function onBackgroundPhotoPicked(file) {
  if (!file || !file.type.startsWith("image/")) return;
  const status = document.getElementById("bg-photo-status");
  if (status) status.textContent = "Loading photo...";
  try {
    const dataUrl = await compressBackgroundPhoto(file);
    applyBackgroundPhoto(dataUrl);
  } catch {
    if (status) status.textContent = "Could not use that file. Pick a JPG or PNG.";
  }
}

function desktopMessage(type) {
  if (window.chrome?.webview) {
    window.chrome.webview.postMessage({ type });
  }
}

document.querySelector(".titlebar")?.addEventListener("mousedown", (event) => {
  if (event.button !== 0 || event.target.closest(".win-btn, .theme-dock, .titlebar-tools, input, label")) return;
  desktopMessage("drag");
});

document.querySelector(".titlebar")?.addEventListener("dblclick", (event) => {
  if (event.target.closest(".win-btn, .theme-dock, .titlebar-tools")) return;
  desktopMessage("max");
});

document.querySelector(".titlebar-actions")?.addEventListener("click", (event) => {
  const button = event.target.closest("[data-win]");
  if (button) desktopMessage(button.dataset.win);
});

const views = document.querySelectorAll(".view");

function renderLaunchView(id) {
  const tool = TOOLS[id];
  const el = document.getElementById(`view-${id}`);
  const art = tool.logo
    ? `<img class="${tool.logoClass}" src="${tool.logo}" alt=""/>`
    : '<span class="marius-mark">M</span>';
  el.innerHTML = `
    <div class="page-head">
      <div><p class="kicker">Software / ${tool.kicker}</p><h1>${tool.title}</h1></div>
      <button class="launch-btn alt" data-view="software" type="button">← Software</button>
    </div>
    <div class="launch-card">
      <div class="launch-copy">
        <h2>${tool.testUrl ? "Choose a driver" : "Controller setup"}</h2>
        <p>${tool.blurb}</p>
        <div class="launch-actions">
          <button class="launch-btn" type="button" data-config-url="${tool.url}" data-config-title="${tool.title}${tool.testUrl ? " Stable" : ""}">${tool.testUrl ? "Stable Driver" : id === "marius" ? "Launch Setup" : "Open config"}</button>
          ${tool.testUrl ? `<button class="launch-btn alt" type="button" data-config-url="${tool.testUrl}" data-config-title="${tool.title} Test">Test Driver</button>` : ""}
          ${tool.updateUrl && id !== "marius" ? `<button class="launch-btn alt" type="button" data-config-url="${tool.updateUrl}" data-config-title="${tool.title} Update">Open update</button>` : ""}
          ${id === "marius" ? '<button class="launch-btn" type="button" data-config-url="https://devsetup.mariusboard.com/" data-config-title="seiðr">Launch seiðr</button>' : ""}
        </div>
        ${tool.helper ? `
        <div class="launch-helper">
          <h3>${tool.helper.title}</h3>
          <p>${tool.helper.blurb}</p>
          <div class="launch-actions">
            <button class="launch-btn alt" type="button" data-tool="${tool.helper.tool}">${tool.helper.button}</button>
          </div>
        </div>` : ""}
      </div>
      <div class="launch-art">${art}</div>
    </div>
  `;
}

Object.keys(TOOLS).forEach(renderLaunchView);

// Derive filter choices from the board names already shown on each shop.
const shopFilters = document.querySelector(".shop-filters");
const shops = [...document.querySelectorAll(".seller-card")].map(card => ({
  card,
  boards: [...card.querySelectorAll(".board-tag")].map(tag => tag.textContent.trim())
}));
for (const board of new Set(shops.flatMap(shop => shop.boards))) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = board;
  button.dataset.board = board;
  button.setAttribute("aria-pressed", "false");
  shopFilters.append(button);
}
function filterShops(choice) {
  const board = choice.dataset.board;
  for (const button of shopFilters.children) button.setAttribute("aria-pressed", String(button === choice));
  for (const shop of shops) shop.card.hidden = Boolean(board && !shop.boards.includes(board));
  const count = shops.filter(shop => !shop.card.hidden).length;
  document.querySelector(".shop-count").textContent = `${count} ${count === 1 ? "shop" : "shops"}`;
}
shopFilters.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (button) filterShops(button);
});
filterShops(shopFilters.firstElementChild);

const settingsSwatches = document.getElementById("settings-swatches");
if (settingsSwatches) {
  settingsSwatches.innerHTML = THEME_PRESETS.map(
    (color) => `<button class="swatch" type="button" data-accent="${color}" aria-label="${color}"></button>`
  ).join("");
}
const settingsBg = document.getElementById("settings-bg-swatches");
if (settingsBg) {
  settingsBg.innerHTML = BG_PRESETS.map(
    (color) => `<button class="swatch bg" type="button" data-bg="${color}" aria-label="${color}"></button>`
  ).join("");
}

function showView(id) {
  if (id !== "livepoll") stopLivePoll();
  views.forEach((view) => view.classList.toggle("active", view.id === `view-${id}`));
  const navId = id === "livepoll" || id === "deeppoll" ? "usbpoll" : TOOLS[id] ? "software" : id;
  document.querySelector(".content").scrollTop = 0;
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === navId);
  });
  if (id === "livepoll" && !livePollRun) startLivePoll();
}


let livePollRun = null;
let livePollChoice = "";
let livePollEndpoint = "";
let livePollAvailable = [];
let livePollHistory = [];
let livePollCount = 0, livePollSum = 0, livePollMin = Infinity, livePollMax = 0;
let livePollStartTime = 0;
let livePollOptionsSignature = "";
let livePollInputSignature = "";
let livePollInputChosen = false;
let livePollLastTimestamp = null;
let livePollAxisCeiling = null;
const livePollEl = (id) => document.getElementById("live-poll-" + id);
const livePollText = (id, text) => { livePollEl(id).textContent = text; };
function livePollBadge(label, state = "waiting", hasReading = false) {
  livePollText("badge", label);
  livePollEl("badge").setAttribute("data-state", state);
  livePollEl("empty").hidden = hasReading;
}
const formatLiveHz = (v) => Number(v).toLocaleString(undefined, { maximumFractionDigits: 1 }) + " Hz";

function resetLivePollStats() {
  livePollBadge("Waiting");
  livePollHistory = [];
  livePollText("window", "USB completion rate");
  livePollText("timing", "");
  livePollCount = 0; livePollSum = 0; livePollMin = Infinity; livePollMax = 0;
  livePollStartTime = performance.now();
  livePollLastTimestamp = null;
  for (const id of ["hz", "avg", "range", "interval", "jitter", "samples"]) livePollText(id, "—");
  livePollEl("line").setAttribute("d", "");
  drawLivePollGraph();
}

function startLivePoll() {
  stopLivePoll();
  livePollChoice = "";
  livePollEndpoint = "";
  livePollAvailable = [];
  livePollOptionsSignature = "";
  livePollInputSignature = "";
  livePollInputChosen = false;
  resetLivePollStats();
  renderLivePollDevices([]);
  livePollText("quality", "");
  livePollEl("quality").setAttribute("data-state", "normal");
  livePollText("timing", "");
  livePollBadge("Allow Windows prompt", "waiting");
  livePollText("status", "Administrator permission required. Allow the Windows prompt to start continuous USB capture…");
  if (!window.chrome?.webview) {
    livePollBadge("Desktop app required");
    livePollText("status", "LivePoll is available in the Windows desktop app.");
    return;
  }
  livePollRun = crypto.randomUUID();
  window.chrome.webview.postMessage({ type: "live-poll-start", id: livePollRun });
}

function stopLivePoll() {
  if (!livePollRun) return;
  livePollRun = null;
  window.chrome?.webview?.postMessage({ type: "live-poll-stop" });
}

function drawLivePollGraph() {
  const now = performance.now();
  livePollHistory = livePollHistory.filter(p => p.t >= now - 30000);
  const highest = Math.max(10000, ...livePollHistory.map(p => p.hz ?? 0));
  const ceiling = Math.ceil(highest / (highest > 4000 ? 2000 : highest > 1000 ? 500 : 250)) *
    (highest > 4000 ? 2000 : highest > 1000 ? 500 : 250);
  const axis = livePollEl("axis");
  if (ceiling !== livePollAxisCeiling) {
    livePollAxisCeiling = ceiling;
    axis.replaceChildren();
    for (let i = 0; i <= 4; i++) {
      const label = document.createElementNS("http://www.w3.org/2000/svg", "text");
      label.setAttribute("x", "54");
      label.setAttribute("y", String(14 + 40 * i));
      label.setAttribute("text-anchor", "end");
      label.textContent = Math.round(ceiling * (1 - i / 4));
      axis.append(label);
    }
  }
  let path = "", pen = false;
  for (const p of livePollHistory) {
    if (p.hz == null) { pen = false; continue; }
    const x = 750 - (now - p.t) / 30000 * 690;
    const y = 170 - Math.min(1, p.hz / ceiling) * 160;
    path += (pen ? " L" : " M") + x.toFixed(1) + " " + y.toFixed(1);
    pen = true;
  }
  livePollEl("line").setAttribute("d", path);
}

// Fail closed: never expose unrelated or unidentified USB devices, even
// if a future native capture sends them. Preserve the current controller while connected.
function livePollControllers(data) {
  const streams = Array.isArray(data.streams) ? data.streams : [];
  return streams
    .filter(s => s && s.controller === true && typeof s.key === "string" && s.key.length > 0
      && s.verified === true && Number.isFinite(s.hz) && s.hz >= 0 && Number.isFinite(s.samples) && s.samples >= 0
      && Number.isFinite(s.interval) && s.interval >= 0 && Number.isFinite(s.jitter))
    .sort((a, b) => a.key.localeCompare(b.key));
}

function renderLivePollDevices(streams) {
  livePollAvailable = streams;
  const controllers = [...new Map(streams.map(s => [s.key, s])).values()];
  const select = livePollEl("device");
  livePollEl("device-picker").hidden = controllers.length < 2;
  livePollEl("detected").hidden = controllers.length > 1;
  const signature = JSON.stringify(controllers.map(s => [s.key, s.label]));
  if (signature !== livePollOptionsSignature) {
    livePollOptionsSignature = signature;
    select.replaceChildren(...controllers.map((s, i) => new Option(
      (controllers.length > 1 ? "Controller " + (i + 1) + " · " : "") + s.label, s.key)));
  }
  select.value = livePollChoice;
  const selected = streams.find(s => s.key === livePollChoice);
  livePollText("detected-name", selected ? selected.label : "Waiting for a wired controller");
  const inputs = streams.filter(s => s.key === livePollChoice);
  const input = livePollEl("input");
  livePollEl("input-picker").hidden = inputs.length < 2;
  const inputSignature = JSON.stringify(inputs.map(s => [s.endpointKey || s.key, s.inputLabel]));
  if (inputSignature !== livePollInputSignature) {
    livePollInputSignature = inputSignature;
    input.replaceChildren(new Option("Choose a controller input", ""),
      ...inputs.map((s, i) => new Option(s.inputLabel || "Input " + (i + 1), s.endpointKey || s.key)));
  }
  input.value = livePollEndpoint;
}

function applyLivePoll(data) {
  if (!livePollRun || data.id !== livePollRun) return;
  if (data.type === "live-poll-error" || data.type === "live-poll-status") {
    livePollText("status", data.message || "Capture stopped.");
    if (data.type === "live-poll-error" || data.stopped === true) {
      livePollRun = null;
      livePollChoice = "";
      livePollEndpoint = "";
      renderLivePollDevices([]);
      resetLivePollStats();
    }
    livePollBadge(data.type === "live-poll-error" ? "Needs attention" : data.stopped ? "Capture stopped" : "Connecting", data.type === "live-poll-error" ? "warning" : "waiting");
    return;
  }
  if (data.type !== "live-poll-data") return;
  const warnings = [];
  if (data.lostEvents > 0) warnings.push(`${data.lostEvents} ETW events lost this capture; affected samples were discarded and collection restarted`);
  if (data.failedTransfers > 0) warnings.push(`${data.failedTransfers} failed controller transfers`);
  if (data.missingStatus > 0) warnings.push(`${data.missingStatus} completions excluded because status/direction was unavailable`);
  livePollText("quality", warnings.length ? warnings.join(" • ") : "No ETW event loss reported. Hardware accuracy has not been independently verified.");
  livePollEl("quality").setAttribute("data-state", warnings.length ? "warning" : "normal");
  const streams = livePollControllers(data);
  const next = streams.find(s => s.key === livePollChoice) || streams[0];
  const nextChoice = next?.key || "";
  const inputs = streams.filter(s => s.key === nextChoice);
  const previous = nextChoice === livePollChoice
    ? inputs.find(s => (s.endpointKey || s.key) === livePollEndpoint) : null;
  const selectedInput = inputs.length === 1 ? inputs[0] : (livePollInputChosen ? previous : null);
  if (!selectedInput || inputs.length < 2) livePollInputChosen = false;
  const nextEndpoint = selectedInput ? (selectedInput.endpointKey || selectedInput.key) : "";
  if (nextChoice !== livePollChoice || nextEndpoint !== livePollEndpoint) {
    livePollChoice = nextChoice;
    livePollEndpoint = nextEndpoint;
    resetLivePollStats();
  }
  renderLivePollDevices(streams);
  const stream = selectedInput;
  if (!stream && inputs.length > 1) {
    livePollBadge("Choose an input", "warning");
    livePollText("status", "This controller has multiple verified inputs. Choose a controller input above to see its live rate. Each input is measured separately.");
    return;
  }
  if (!stream) {
    livePollBadge(data.gamepadsDetected > 0 ? "Checking USB" : "Connect a controller");
    if (data.gamepadsDetected > 0) livePollText("detected-name", data.gamepadsDetected === 1
      ? "Controller detected · checking USB timing"
      : `${data.gamepadsDetected} controllers detected · checking USB timing`);
    livePollText("status", data.ambiguous > 0
      ? `Windows reports duplicate registrations for one controller input. LivePoll refreshes USB metadata every five seconds. ${data.conflictDetails || ""} Completed refreshes: ${data.inventoryPasses || 0}. If this remains, share this status with support.`
      : data.gamepadsDetected > 0
      ? "Gamepad detected. Waiting for a verified USB device, HID/XInput interface and interrupt-IN endpoint. Replug the controller over USB; unsupported or missing metadata cannot produce a verified reading."
      : "Connect a wired gamepad. Other USB devices are automatically ignored.");
    return;
  }
  const hasReading = stream.ready || (stream.available === true && stream.samples >= 2 &&
    stream.coverageMs > 0 && stream.interval > 0);
  if (!hasReading || stream.overflows > 0) {
    livePollBadge(stream.overflows > 0 ? "Needs attention" : "Waiting for reports", stream.overflows > 0 ? "warning" : "waiting");
    for (const id of ["hz", "avg", "range", "interval", "jitter", "samples"]) livePollText(id, "—");
    livePollText("timing", "");
    livePollText("window", "USB completion rate");
    livePollText("status", stream.overflows > 0
      ? "Capture sample buffer overflowed. Reading unavailable; close other tracing tools and click Reconnect."
      : inputs.length > 1
        ? "Waiting for reports on this controller input. You can choose another input above."
        : "Waiting for the first timed controller reports. Readings will appear as soon as they arrive.");
    livePollHistory.push({ t: performance.now(), hz: null });
    drawLivePollGraph();
    return;
  }
  livePollBadge(stream.lastReportAgeMs > 500 ? "Reports paused" : "Measuring", stream.lastReportAgeMs > 500 || warnings.length ? "warning" : "live", true);
  livePollText("window", stream.ready ? "Rolling USB completion rate · 5 seconds" : "USB completion rate · settling");
  livePollText("status", stream.lastReportAgeMs > 500
    ? "No recent controller completions. The measured rate includes this pause; check the USB connection."
    : stream.ready
    ? "Verified controller interrupt-IN endpoint • rolling five-second completion rate • 50 ms refresh target • 500 ms delivery allowance"
    : "Live reading · settling as more reports arrive • verified controller interrupt-IN endpoint • 50 ms refresh target");
  livePollText("timing", `Median ${Number(stream.median || 0).toFixed(4)} ms • P95 ${Number(stream.p95 || 0).toFixed(4)} ms • Longest interval ${Number(stream.maxGap || 0).toFixed(4)} ms • Current silence ${Number(stream.lastReportAgeMs || 0).toFixed(0)} ms • Timestamp ties ${stream.ties || 0}`);
  livePollText("hz", formatLiveHz(stream.hz));
  livePollText("interval", Number(stream.interval).toFixed(4) + " ms");
  livePollText("jitter", Number(stream.jitter).toFixed(4) + " ms");
  livePollText("samples", Number(stream.samples).toLocaleString());
  const now = performance.now();
  if (livePollLastTimestamp !== null && now - livePollLastTimestamp > 700) {
    livePollHistory.push({ t: now - 1, hz: null });
  }
  livePollLastTimestamp = now;
  livePollHistory.push({ t: now, hz: stream.hz });
  livePollCount++;
  livePollSum += stream.hz;
  livePollMin = Math.min(livePollMin, stream.hz);
  livePollMax = Math.max(livePollMax, stream.hz);
  livePollText("avg", formatLiveHz(livePollSum / livePollCount));
  livePollText("range", Math.round(livePollMin).toLocaleString() + " / " +
    Math.round(livePollMax).toLocaleString() + " Hz");
  drawLivePollGraph();
}

livePollEl("device").addEventListener("change", event => {
  const selected = livePollAvailable.find(s => s.key === event.target.value);
  if (!selected) return;
  if (livePollChoice !== selected.key) {
    livePollChoice = selected.key;
    livePollInputChosen = false;
    const inputs = livePollAvailable.filter(s => s.key === selected.key);
    livePollEndpoint = inputs.length === 1 ? (selected.endpointKey || selected.key) : "";
    resetLivePollStats();
    renderLivePollDevices(livePollAvailable);
  }
});
livePollEl("input").addEventListener("change", event => {
  const selected = livePollAvailable.find(s => s.key === livePollChoice &&
    (s.endpointKey || s.key) === event.target.value);
  if (!selected) return;
  livePollEndpoint = selected.endpointKey || selected.key;
  livePollInputChosen = true;
  resetLivePollStats();
  renderLivePollDevices(livePollAvailable);
});
livePollEl("reconnect").addEventListener("click", startLivePoll);

let configNavActive = false;
let returnViewAfterConfig = "home";

function markConfigNav(url) {
  const matchingNav = document.querySelector('.nav-btn[data-view="software"]');
  if (!matchingNav) {
    configNavActive = false;
    return;
  }

  const activeView = document.querySelector(".view.active")?.id?.replace("view-", "");
  returnViewAfterConfig = activeView || "home";
  configNavActive = true;
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn === matchingNav);
  });
}

document.body.addEventListener("click", (event) => {
  const accent = event.target.closest("[data-accent]");
  if (accent) {
    applyTheme(accent.dataset.accent);
    return;
  }
  const bg = event.target.closest("[data-bg]");
  if (bg) {
    applyBackground(bg.dataset.bg);
    return;
  }
  const config = event.target.closest("[data-config-url]");
  if (config?.dataset.configUrl) {
    markConfigNav(config.dataset.configUrl);
    window.chrome?.webview?.postMessage({
      type: "open-config",
      url: config.dataset.configUrl,
      title: config.dataset.configTitle || "Configuration",
    });
    return;
  }
  const nav = event.target.closest("[data-view]");
  if (nav?.dataset.view) {
    configNavActive = false;
    window.chrome?.webview?.postMessage({ type: "close-config" });
    showView(nav.dataset.view);
    return;
  }
  const launch = event.target.closest(".launch-btn");
  if (launch?.dataset.configUrl) {
    window.chrome?.webview?.postMessage({
      type: "open-config",
      url: launch.dataset.configUrl,
      title: launch.dataset.configTitle || "Configuration",
    });
    return;
  }
  if (launch?.dataset.tool) {
    window.chrome?.webview?.postMessage({ type: "launch-tool", id: launch.dataset.tool });
    return;
  }
  if (launch?.dataset.url) {
    window.open(launch.dataset.url, "_blank", "noopener,noreferrer");
  }
});

window.chrome?.webview?.addEventListener("message", (event) => {
  if (event.data?.type === "config-closed" && configNavActive) {
    configNavActive = false;
    showView(returnViewAfterConfig);
  }
});

document.querySelectorAll("#theme-color, #theme-color-settings").forEach((input) => {
  input.addEventListener("input", () => applyTheme(input.value));
});
document.querySelectorAll("#bg-color, #bg-color-settings").forEach((input) => {
  input.addEventListener("input", () => applyBackground(input.value));
});

applyTheme(localStorage.getItem(THEME_KEY) || "#e10600");
applyBackground(localStorage.getItem(BG_KEY) || "#0b0c0e", { keepPhoto: true });
applyBackgroundPhoto(localStorage.getItem(BG_PHOTO_KEY) || "");

document.querySelectorAll("#bg-photo-settings").forEach((input) => {
  input.addEventListener("change", () => {
    onBackgroundPhotoPicked(input.files?.[0]);
    input.value = "";
  });
});
document.getElementById("bg-photo-clear")?.addEventListener("click", () => applyBackgroundPhoto(""));

function versionParts(value) {
  return String(value || "")
    .replace(/^v/i, "")
    .split(/[^\d]+/)
    .filter(Boolean)
    .map((part) => Number(part) || 0);
}

function versionNewer(latest, current) {
  const left = versionParts(latest);
  const right = versionParts(current);
  const count = Math.max(left.length, right.length);
  for (let i = 0; i < count; i += 1) {
    if ((left[i] || 0) > (right[i] || 0)) return true;
    if ((left[i] || 0) < (right[i] || 0)) return false;
  }
  return false;
}

function setUpdateUi({ latest, url, error, checking, installing, prompt, newer, manual } = {}) {
  const status = document.getElementById("update-status");
  const link = document.getElementById("update-open");
  const settingsNav = document.querySelector(".nav-settings");
  if (!status || !link) return;
  status.classList.remove("ok", "warn");
  if (manual) {
    status.textContent = "Portable copy: download the latest version to update, or run Setup to enable in-app updates.";
    link.hidden = false;
    link.href = url || UPDATE_PAGE;
    hideUpdateModal();
    return;
  }
  if (checking) {
    status.textContent = "Checking for updates...";
    return;
  }
  if (installing) {
    status.textContent = `Updating to ${String(latest || "").replace(/^v/i, "")}. The app will restart.`;
    status.classList.add("warn");
    link.hidden = true;
    settingsNav?.classList.add("has-update");
    const modal = document.getElementById("update-modal");
    if (modal && !modal.hidden) {
      setUpdateModal({
        visible: true,
        copy: `Updating to ${String(latest || "").replace(/^v/i, "")}. The app will restart.`,
        busy: true,
      });
    }
    return;
  }
  if (error) {
    status.textContent = typeof error === "string" ? error : "Couldn't check right now. You can still open GitHub.";
    link.hidden = TEST_BUILD;
    link.href = UPDATE_PAGE;
    hideUpdateModal();
    return;
  }
  const updateAvailable = typeof newer === "boolean" ? newer : versionNewer(latest, APP_VERSION);
  if (updateAvailable) {
    const tag = String(latest);
    status.textContent = `Version ${tag.replace(/^v/i, "")} is available.`;
    status.classList.add("warn");
    link.hidden = TEST_BUILD;
    link.href = url || UPDATE_PAGE;
    settingsNav?.classList.add("has-update");
    const skipped = localStorage.getItem(SKIP_UPDATE_KEY) === tag;
    if (prompt && !skipped) {
      setUpdateModal({
        visible: true,
        latest: tag,
        copy: `Version ${tag.replace(/^v/i, "")} is available. Update now, or skip and keep using ${APP_VERSION}.`,
      });
    }
    return;
  }
  status.textContent = TEST_BUILD ? "You're on the latest test version." : "You're on the latest version.";
  status.classList.add("ok");
  link.hidden = true;
  settingsNav?.classList.remove("has-update");
  hideUpdateModal();
}

function hideUpdateModal() {
  const modal = document.getElementById("update-modal");
  if (modal) modal.hidden = true;
}

function setUpdateModal({ visible, latest, copy, busy } = {}) {
  const modal = document.getElementById("update-modal");
  const text = document.getElementById("update-modal-copy");
  const now = document.getElementById("update-modal-now");
  const skip = document.getElementById("update-modal-skip");
  if (!modal) return;
  modal.hidden = !visible;
  if (text && copy) text.textContent = copy;
  if (latest) modal.dataset.latest = latest;
  if (now) now.disabled = !!busy;
  if (skip) skip.disabled = !!busy;
}

async function checkForUpdates({ prompt = false } = {}) {
  pendingUpdatePrompt = !!prompt;
  setUpdateUi({ checking: true });
  if (window.chrome?.webview) {
    window.chrome.webview.postMessage({ type: "check-update" });
    return;
  }
  if (TEST_BUILD) {
    setUpdateUi({ error: "Open the installed test app to check for test updates.", prompt });
    return;
  }
  try {
    const response = await fetch(UPDATE_API, { headers: { Accept: "application/vnd.github+json" } });
    if (!response.ok) throw new Error("update check failed");
    const data = await response.json();
    setUpdateUi({ latest: data.tag_name, url: data.html_url, prompt });
  } catch {
    setUpdateUi({ error: true, prompt });
  }
}

window.chrome?.webview?.addEventListener("message", (event) => {
  const data = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
  if (data?.type === "update-result") {
    const prompt = pendingUpdatePrompt;
    pendingUpdatePrompt = false;
    if (data.error) setUpdateUi({ error: data.error, prompt });
    else setUpdateUi({ latest: data.tag, url: data.html, newer: data.newer, installing: data.installing, manual: data.manual, prompt });
    return;
  }
  if (data?.type === "usb-poll-progress" || data?.type === "usb-poll-result") {
    applyUsbPoll(data);
  }
  if (data?.type?.startsWith("live-poll-")) applyLivePoll(data);
});

document.getElementById("update-check")?.addEventListener("click", () => {
  pendingUpdatePrompt = false;
  setUpdateUi({ checking: true });
  if (window.chrome?.webview) {
    window.chrome.webview.postMessage({ type: "install-update" });
    return;
  }
  checkForUpdates();
});
document.getElementById("update-modal-now")?.addEventListener("click", () => {
  setUpdateUi({ checking: true });
  if (window.chrome?.webview) {
    window.chrome.webview.postMessage({ type: "install-update" });
    return;
  }
  window.open(UPDATE_PAGE, "_blank", "noopener,noreferrer");
});
document.getElementById("update-modal-skip")?.addEventListener("click", () => {
  const latest = document.getElementById("update-modal")?.dataset.latest;
  if (latest) localStorage.setItem(SKIP_UPDATE_KEY, latest);
  hideUpdateModal();
});

const welcomeModal = document.getElementById("welcome-modal");
if (welcomeModal && !localStorage.getItem(WELCOME_SEEN_KEY)) {
  welcomeModal.hidden = false;
}
document.getElementById("welcome-start")?.addEventListener("click", () => {
  localStorage.setItem(WELCOME_SEEN_KEY, "true");
  if (welcomeModal) welcomeModal.hidden = true;
});
checkForUpdates({ prompt: true });
document.getElementById("usb-poll-measure")?.addEventListener("click", () => {
  const btn = document.getElementById("usb-poll-measure");
  if (btn) btn.disabled = true;
  window.chrome?.webview?.postMessage({ type: "usb-poll" });
});
const versionLabel = document.getElementById("app-version");
if (versionLabel) versionLabel.textContent = `Version ${APP_VERSION}`;
if (TEST_BUILD) {
  document.title = window.jridsBuild?.title || "Jrids Controller Hub Test";
  document.querySelector(".titlebar-brand span").textContent = document.title;
  document.querySelector(".update-hint").textContent = "Private test edition with separate settings. Remove it using Windows Settings → Apps.";
}

function updateClock() {
  document.getElementById("clock").textContent = new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}
updateClock();
setInterval(updateClock, 1000);

const statusDot = document.getElementById("pad-status-dot");
const statusText = document.getElementById("pad-status-text");
const htBody = document.getElementById("ht-body");

let uiKey = "";
let testCircularity = false;
const traces = { left: {}, right: {} };

const ANGLE_STEP = Math.PI / 16;
function detectFamily(pad) {
  const id = (pad?.id || "").toLowerCase();
  if (/playstation|dualsense|dualshock|054c/.test(id)) return "ps";
  if (/xbox|xinput|045e|microsoft/.test(id)) return "xbox";
  if (id.includes("wireless controller")) return "ps";
  return "xbox";
}

function btnVal(pad, i) {
  return pad?.buttons?.[i]?.value || 0;
}

function testerDark() {
  return document.documentElement.dataset.theme !== "light";
}

function ink(v) {
  const a = Math.max(0, Math.min(1, v));
  return `rgba(var(--accent-rgb), ${a})`;
}

function controllerSvg() {
  const outline =
    "M220.5 92.0001C200.5 92.0001 154 92.0001 128 92.0001C95.5 92.0001 66.5 109.5 55 137.5C43.5 165.5 4 271.1 4 317.5C4 363.9 17.5 378.5 49.5 378.5C81.5 378.5 105 294.5 150 294.5C195 294.5 220.5 294.5 220.5 294.5C220.5 294.5 245.5 294.5 290.5 294.5C335.5 294.5 359 378.5 391 378.5C423 378.5 436.5 363.9 436.5 317.5C436.5 271.1 397 165.5 385.5 137.5C374 109.5 345 92.0001 312.5 92.0001C286.5 92.0001 240 92.0001 220.5 92.0001Z";
  const petal = {
    up: "M177.669 222.335C180.793 219.21 180.816 213.997 176.868 212.014C176.327 211.743 175.776 211.491 175.215 211.258C172.182 210.002 168.931 209.355 165.648 209.355C162.365 209.355 159.114 210.002 156.081 211.258C155.521 211.491 154.969 211.743 154.429 212.014C150.48 213.997 150.503 219.21 153.627 222.335L159.991 228.698C163.116 231.823 168.181 231.823 171.305 228.698L177.669 222.335Z",
    right: "M181.447 249.669C184.571 252.793 189.785 252.816 191.768 248.868C192.039 248.327 192.291 247.776 192.523 247.215C193.78 244.182 194.426 240.931 194.426 237.648C194.426 234.365 193.78 231.114 192.523 228.081C192.291 227.521 192.039 226.969 191.768 226.429C189.785 222.48 184.571 222.503 181.447 225.627L175.083 231.991C171.959 235.116 171.959 240.181 175.083 243.305L181.447 249.669Z",
    down: "M154.113 253.447C150.989 256.571 150.966 261.785 154.914 263.767C155.455 264.039 156.006 264.291 156.566 264.523C159.6 265.78 162.85 266.426 166.134 266.426C169.417 266.426 172.667 265.78 175.701 264.523C176.261 264.291 176.812 264.039 177.353 263.767C181.301 261.785 181.279 256.571 178.154 253.447L171.79 247.083C168.666 243.959 163.601 243.959 160.477 247.083L154.113 253.447Z",
    left: "M150.335 226.113C147.21 222.989 141.997 222.966 140.014 226.914C139.743 227.455 139.491 228.006 139.258 228.566C138.002 231.6 137.355 234.85 137.355 238.134C137.355 241.417 138.002 244.667 139.258 247.701C139.491 248.261 139.743 248.812 140.014 249.353C141.997 253.301 147.21 253.279 150.335 250.154L156.698 243.79C159.823 240.666 159.823 235.601 156.698 232.477L150.335 226.113Z",
    y: "M340.669 144.335C343.793 141.21 343.816 135.997 339.868 134.014C339.327 133.743 338.776 133.491 338.215 133.258C335.182 132.002 331.931 131.355 328.648 131.355C325.365 131.355 322.114 132.002 319.081 133.258C318.521 133.491 317.969 133.743 317.429 134.014C313.48 135.997 313.503 141.21 316.627 144.335L322.991 150.698C326.116 153.823 331.181 153.823 334.305 150.698L340.669 144.335Z",
    b: "M344.447 171.669C347.571 174.793 352.785 174.816 354.768 170.868C355.039 170.327 355.291 169.776 355.523 169.215C356.78 166.182 357.426 162.931 357.426 159.648C357.426 156.365 356.78 153.114 355.523 150.081C355.291 149.521 355.039 148.969 354.768 148.429C352.785 144.48 347.571 144.503 344.447 147.627L338.083 153.991C334.959 157.116 334.959 162.181 338.083 165.305L344.447 171.669Z",
    a: "M317.113 175.447C313.989 178.571 313.966 183.785 317.914 185.767C318.455 186.039 319.006 186.291 319.566 186.523C322.6 187.78 325.85 188.426 329.134 188.426C332.417 188.426 335.667 187.78 338.701 186.523C339.261 186.291 339.812 186.039 340.353 185.767C344.301 183.785 344.279 178.571 341.154 175.447L334.79 169.083C331.666 165.959 326.601 165.959 323.477 169.083L317.113 175.447Z",
    x: "M313.335 148.113C310.21 144.989 304.997 144.966 303.014 148.914C302.743 149.455 302.491 150.006 302.258 150.566C301.002 153.6 300.355 156.851 300.355 160.134C300.355 163.417 301.002 166.668 302.258 169.701C302.491 170.261 302.743 170.812 303.014 171.353C304.997 175.301 310.21 175.279 313.335 172.154L319.698 165.79C322.823 162.666 322.823 157.601 319.698 154.477L313.335 148.113Z",
  };
  return `<svg class="controller-svg" viewBox="0 0 441 403" fill="none" xmlns="http://www.w3.org/2000/svg">
    <path class="pad-glow" d="${outline}"/>
    <path class="pad-body" d="${outline}"/>
    <circle class="pad-ring" cx="166" cy="238" r="37.5"/>
    <circle class="pad-ring" cx="329" cy="160" r="37.5"/>
    <g id="lstick-well">
      <circle class="pad-ring" cx="113" cy="160" r="37.5"/>
      <circle id="lstick" class="pad-ctrl" cx="113" cy="160" r="28" fill="none"/>
      <circle id="lstick-dot" cx="113" cy="160" r="7"/>
    </g>
    <g id="rstick-well">
      <circle class="pad-ring" cx="278" cy="238" r="37.5"/>
      <circle id="rstick" class="pad-ctrl" cx="278" cy="238" r="28" fill="none"/>
      <circle id="rstick-dot" cx="278" cy="238" r="7"/>
    </g>
    <g id="dpad">
      <path class="pad-ctrl" data-btn="12" d="${petal.up}"/>
      <path class="pad-ctrl" data-btn="15" d="${petal.right}"/>
      <path class="pad-ctrl" data-btn="13" d="${petal.down}"/>
      <path class="pad-ctrl" data-btn="14" d="${petal.left}"/>
    </g>
    <path class="pad-ctrl" data-btn="3" d="${petal.y}"/>
    <path class="pad-ctrl" data-btn="1" d="${petal.b}"/>
    <path class="pad-ctrl" data-btn="0" d="${petal.a}"/>
    <path class="pad-ctrl" data-btn="2" d="${petal.x}"/>
    <circle class="pad-ctrl" data-btn="8" cx="185" cy="162" r="10"/>
    <circle class="pad-ctrl" data-btn="9" cx="259" cy="162" r="10"/>
    <circle class="pad-ctrl" data-btn="16" cx="222" cy="162" r="8"/>
    <rect class="pad-ctrl" data-btn="4" x="111.5" y="61.5" width="41" height="13" rx="6.5"/>
    <rect class="pad-ctrl" data-btn="5" x="289.5" y="61.5" width="41" height="13" rx="6.5"/>
    <path class="pad-ctrl" data-btn="6" d="M152.5 37C152.5 41.1421 149.142 44.5 145 44.5H132C127.858 44.5 124.5 41.1421 124.5 37V16.5C124.5 8.76801 130.768 2.5 138.5 2.5C146.232 2.5 152.5 8.76801 152.5 16.5V37Z"/>
    <path class="pad-ctrl" data-btn="7" d="M317.5 37C317.5 41.1421 314.142 44.5 310 44.5H297C292.858 44.5 289.5 41.1421 289.5 37V16.5C289.5 8.76801 295.768 2.5 303.5 2.5C311.232 2.5 317.5 8.76801 317.5 16.5V37Z"/>
    <line class="pad-seam" x1="30" y1="210" x2="130" y2="300"/>
    <line class="pad-seam" x1="411" y1="210" x2="311" y2="300"/>
  </svg>`;
}

function paintController(pad) {
  const svg = document.querySelector(".controller-svg");
  if (!svg) return;
  const ps = detectFamily(pad) === "ps";
  svg.querySelector("#dpad")?.setAttribute("transform", ps ? "translate(-53,-78)" : "");
  svg.querySelector("#lstick-well")?.setAttribute("transform", ps ? "translate(53,78)" : "");
  const lx = pad.axes[0] || 0;
  const ly = pad.axes[1] || 0;
  const rx = pad.axes[2] || 0;
  const ry = pad.axes[3] || 0;
  const ld = svg.querySelector("#lstick-dot");
  const rd = svg.querySelector("#rstick-dot");
  if (ld) {
    ld.setAttribute("cx", 113 + lx * 16);
    ld.setAttribute("cy", 160 + ly * 16);
  }
  if (rd) {
    rd.setAttribute("cx", 278 + rx * 16);
    rd.setAttribute("cy", 238 + ry * 16);
  }
  const ls = svg.querySelector("#lstick");
  const rs = svg.querySelector("#rstick");
  if (ls) ls.setAttribute("fill", btnVal(pad, 10) > 0.12 ? ink(btnVal(pad, 10)) : "none");
  if (rs) rs.setAttribute("fill", btnVal(pad, 11) > 0.12 ? ink(btnVal(pad, 11)) : "none");
  svg.querySelectorAll("[data-btn]").forEach((node) => {
    node.setAttribute("fill", ink(btnVal(pad, Number(node.dataset.btn))));
  });
}

const inputPicker = document.getElementById("tester-select");
const padKey = pad => `${pad.index}:${pad.id}`;
const availablePads = () => [...(navigator.getGamepads?.() || [])].filter(pad => pad && pad.connected !== false);
let activePad = "", pinnedPad = "", padKeys = [];
const previousInput = new Map();

function selectedPad(pads) {
  return pads.find(pad => padKey(pad) === (pinnedPad || activePad)) || pads[0] || null;
}

function setTesterChoice(value) {
  pinnedPad = inputPicker.value = value;
}

inputPicker.addEventListener("change", () => {
  setTesterChoice(inputPicker.value);
  window.dispatchEvent(new Event("tester-selection"));
});

function newInput(pad) {
  // The browser may mutate a Gamepad object in place. Store the control states,
  // not its timestamp (which can advance on every idle report).
  const key = padKey(pad);
  const last = previousInput.get(key) || { buttons: [], sticks: false };
  let changed = false;
  for (let i = 0; i < pad.buttons.length; i++) {
    const down = pad.buttons[i].pressed || pad.buttons[i].value > .5;
    if (down && !last.buttons[i]) changed = true;
    last.buttons[i] = down;
  }
  let deflection = 0;
  for (let i = 0; i < Math.min(pad.axes.length, 4); i++)
    deflection = Math.max(deflection, Math.abs(pad.axes[i]));
  if (deflection > .55 && !last.sticks) {
    changed = true;
    last.sticks = true;
  } else if (deflection < .25) last.sticks = false;
  previousInput.set(key, last);
  return changed;
}

function connectedPad() {
  const pads = availablePads();
  if (pads.length !== padKeys.length || pads.some((pad, i) => padKey(pad) !== padKeys[i])) {
    padKeys = pads.map(padKey);
    for (const key of previousInput.keys()) if (!padKeys.includes(key)) previousInput.delete(key);
    if (!padKeys.includes(pinnedPad)) pinnedPad = "";
    if (!padKeys.includes(activePad)) activePad = padKeys[0] || "";
    inputPicker.replaceChildren(new Option("Auto · follow input", ""),
      ...pads.map(pad => new Option(`${pad.index + 1} · ${padTitle(pad.id).big}`, padKey(pad))));
    inputPicker.value = pinnedPad;
    document.getElementById("tester-picker").hidden = pads.length < 2;
  }
  const moved = pads.filter(newInput);
  if (moved.length === 1) {
    activePad = padKey(moved[0]);
    window.dispatchEvent(new CustomEvent("controller-input", { detail: moved[0].id }));
  }
  return selectedPad(pads);
}

function hypot(x, y) {
  return Math.sqrt(x * x + y * y);
}

function snapAngle(x, y) {
  let a = Math.round(Math.atan2(y, x) / ANGLE_STEP) * ANGLE_STEP;
  if (a === -Math.PI) a = Math.PI;
  return a;
}

function avgError(map) {
  const vals = Object.values(map);
  if (vals.length < 8) return null;
  const rms = Math.sqrt(vals.reduce((sum, r) => sum + (1 - r) ** 2, 0) / vals.length);
  return rms * 100;
}

function padTitle(id) {
  const match = /([^(]+)(?:\s*\(([^)]+)\))?/.exec(id || "");
  return { big: (match ? match[1] : id).trim(), small: match?.[2]?.trim() || "" };
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function applyUsbPoll(data) {
  const graph = document.getElementById("usb-poll-graph");
  const btn = document.getElementById("usb-poll-measure");
  if (!graph) return;
  if (data.type === "usb-poll-progress") {
    graph.innerHTML =
      `<div class="deep-empty"><span class="capture-badge" data-state="live">Capturing</span><p class="poll-empty">Measuring USB timing</p><p class="poll-status">Allow the administrator prompt if asked. Keep your controller connected.</p></div>`;
    if (btn) btn.disabled = true;
    return;
  }
  if (btn) btn.disabled = false;
  if (data.error) {
    graph.innerHTML = `<div class="deep-empty"><p class="poll-empty">Capture failed</p><p class="poll-status">${escapeHtml(data.error)}</p></div>`;
    return;
  }
  const buckets = data.buckets || [];
  const maxBar = Math.max(...buckets.map((bucket) => Number(bucket.bar) || 0), 1);
  const rows = buckets
    .map((bucket) => {
      const pct = Number(bucket.pct || 0);
      const width = Math.max(0, Math.round((100 * (Number(bucket.bar) || 0)) / maxBar));
      return `<div class="poll-row">
        <span class="poll-label">${escapeHtml(bucket.label)}</span>
        <div class="poll-track"><div class="poll-fill" style="width:${width}%"></div></div>
        <span class="poll-pct">${pct.toFixed(1)}%</span>
      </div>`;
    })
    .join("");
  const hz = Math.round(data.hz || 0).toLocaleString();
  const samples = Number(data.samples || 0).toLocaleString();
  graph.innerHTML = `
    <div class="poll-stats">
      <div class="poll-stat"><span>Poll rate</span><strong>${hz} Hz</strong></div>
      <div class="poll-stat"><span>Samples</span><strong>${samples}</strong></div>
    </div>
    <p class="poll-title">Timing distribution</p>
    <div class="poll-rows">${rows}</div>`;
}

function ensureConnectedUi(pad) {
  const family = detectFamily(pad);
  const key = `${pad.index}:${pad.id}:${family}:${pad.axes.length}:${pad.buttons.length}`;
  if (uiKey === key) return;
  uiKey = key;
  traces.left = {};
  traces.right = {};
  const vibrate = pad.vibrationActuator?.playEffect ? "Yes" : "n/a";
  const name = padTitle(pad.id);
  htBody.innerHTML = `
    <div class="ht-connected">
      <section class="ht-overview">
        <div>
          <p class="eyebrow">Active controller</p>
          <h2 class="ht-name">${escapeHtml(name.big)}</h2>
          ${name.small ? `<p class="ht-sub">${escapeHtml(name.small)}</p>` : ""}
        </div>
        <div class="ht-stats">
          <span>Index<b id="ht-index">${pad.index}</b></span>
          <span>Mapping<b id="ht-map"></b></span>
          <span>Timestamp<b id="ht-time"></b></span>
          <span>Vibration<b>${vibrate}</b></span>
        </div>
      </section>
      <div class="input-grid">
        <div class="ht-main">
          <div class="input-title"><h3>Input monitor</h3>
            <button id="rumble-btn" class="launch-btn alt" type="button" ${vibrate === "Yes" ? "" : "disabled"}>Vibrate · 1 s</button>
          </div>
          ${controllerSvg()}
        </div>
        <div class="stick-lab">
          <div class="input-title"><h3>Analog sticks</h3>
            <button class="launch-btn alt" id="circ-toggle" aria-pressed="${testCircularity}" type="button">${testCircularity ? "Stop test" : "Test circularity"}</button>
          </div>
          <div class="circ-panel">
          <div class="circ-col">
            <div class="circ-meta">
              <h4>Left stick</h4>
              <div class="circ-axes">
                <div>AXIS 0: <span id="l-ax0">0.00000</span></div>
                <div>AXIS 1: <span id="l-ax1">0.00000</span></div>
              </div>
            </div>
            <div class="circ-plot">
              <canvas id="stick-canvas-l" width="160" height="160"></canvas>
              <div class="avg-error" id="l-error" hidden><span>Avg error</span><b></b></div>
            </div>
          </div>
          <div class="circ-col">
            <div class="circ-meta">
              <h4>Right stick</h4>
              <div class="circ-axes">
                <div>AXIS 2: <span id="r-ax0">0.00000</span></div>
                <div>AXIS 3: <span id="r-ax1">0.00000</span></div>
              </div>
            </div>
            <div class="circ-plot">
              <canvas id="stick-canvas-r" width="160" height="160"></canvas>
              <div class="avg-error" id="r-error" hidden><span>Avg error</span><b></b></div>
            </div>
          </div>
        </div>
        <p class="circ-help">Rotate each stick slowly around the outer edge during the test.</p>
          <div class="ht-axes" id="ht-axes"></div>
        </div>
      </div>
      <div class="button-monitor">
        <h3>Button pressure</h3>
        <div class="ht-buttons" id="ht-buttons"></div>
      </div>
    </div>`;

  document.getElementById("circ-toggle").addEventListener("click", () => {
    testCircularity = !testCircularity;
    const toggle = document.getElementById("circ-toggle");
    toggle.setAttribute("aria-pressed", String(testCircularity));
    toggle.textContent = testCircularity ? "Stop test" : "Test circularity";
    traces.left = {};
    traces.right = {};
  });
  document.getElementById("rumble-btn").addEventListener("click", async () => {
    const current = connectedPad();
    const actuator = current?.vibrationActuator;
    if (!actuator?.playEffect) return;
    await actuator.playEffect("dual-rumble", {
      startDelay: 0,
      duration: 1000,
      strongMagnitude: 1,
      weakMagnitude: 1,
    });
  });

  document.getElementById("ht-axes").innerHTML = pad.axes
    .map((_, i) => `<div class="ht-axis"><span>Axis [${i}]</span><div class="track"><div class="mid"></div><div class="fill" id="axis-fill-${i}"></div></div><span id="axis-val-${i}">0.00</span></div>`)
    .join("");
  document.getElementById("ht-buttons").innerHTML = pad.buttons
    .map((_, i) => `<div class="ht-btn" id="ht-b-${i}"><div class="fill"></div><span>B${i}</span><small id="ht-bv-${i}">0.00</small></div>`)
    .join("");
}

function mixRgb(a, b, t) {
  return a.map((v, i) => Math.round(v + (b[i] - v) * t));
}

function drawCircularity(canvas, map, x, y, errorEl) {
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  const cx = w / 2;
  const cy = h / 2;
  const scale = Math.min(w, h) * 0.47;
  ctx.clearRect(0, 0, w, h);

  ctx.strokeStyle = testerDark() ? "rgba(255,255,255,0.28)" : "hsla(210,90%,20%,0.25)";
  ctx.beginPath();
  ctx.arc(cx, cy, scale, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(cx, cy - scale);
  ctx.lineTo(cx, cy + scale);
  ctx.moveTo(cx - scale, cy);
  ctx.lineTo(cx + scale, cy);
  ctx.stroke();

  const blue = [0, 38, 255];
  const green = [13, 230, 13];
  const red = [255, 13, 13];
  Object.entries(map).forEach(([ang, radius]) => {
    const a = Number(ang);
    const f = Math.max(-1, Math.min(1, (radius - 1) * 5));
    const rgb = f < 0 ? mixRgb(blue, green, -f) : mixRgb(blue, red, f);
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a - ANGLE_STEP / 2) * radius * scale, cy + Math.sin(a - ANGLE_STEP / 2) * radius * scale);
    ctx.lineTo(cx + Math.cos(a + ANGLE_STEP / 2) * radius * scale, cy + Math.sin(a + ANGLE_STEP / 2) * radius * scale);
    ctx.closePath();
    ctx.fillStyle = `rgba(${rgb[0]},${rgb[1]},${rgb[2]},0.5)`;
    ctx.fill();
  });

  ctx.fillStyle = testerDark() ? "#f2f4f7" : "hsl(210,90%,20%)";
  ctx.beginPath();
  ctx.arc(cx + x * scale, cy + y * scale, 4, 0, Math.PI * 2);
  ctx.fill();

  if (!errorEl) return;
  const err = avgError(map);
  const value = err == null ? "" : `${err.toFixed(1)}%`;
  const number = errorEl.querySelector("b");
  if (number.textContent !== value) {
    number.textContent = value;
    errorEl.hidden = !value;
  }
}

function renderTester() {
  const pad = connectedPad();

  if (!pad) {
    statusDot.classList.remove("live");
    if (uiKey !== "empty") {
      statusText.textContent = "Waiting for input";
      uiKey = "empty";
      htBody.replaceChildren(document.getElementById("tester-waiting").content.cloneNode(true));
    }
    return;
  }

  statusDot.classList.add("live");
  if (statusText.textContent !== "Input active") statusText.textContent = "Input active";
  ensureConnectedUi(pad);

  document.getElementById("ht-map").textContent = pad.mapping || "none";
  document.getElementById("ht-time").textContent = Number.isFinite(pad.timestamp) ? `${pad.timestamp.toFixed(5)} ms` : "—";

  pad.axes.forEach((axis, i) => {
    const fill = document.getElementById(`axis-fill-${i}`);
    const val = document.getElementById(`axis-val-${i}`);
    if (!fill || !val) return;
    const pct = Math.abs(axis) * 50;
    fill.style.width = `${pct}%`;
    fill.style.left = axis < 0 ? `${50 - pct}%` : "50%";
    val.textContent = axis.toFixed(5);
  });

  pad.buttons.forEach((button, i) => {
    const el = document.getElementById(`ht-b-${i}`);
    if (!el) return;
    el.classList.toggle("on", button.pressed);
    el.querySelector(".fill").style.height = `${Math.round(button.value * 100)}%`;
    const small = document.getElementById(`ht-bv-${i}`);
    if (small) small.textContent = button.value.toFixed(2);
  });

  paintController(pad);

  const lx = pad.axes[0] || 0;
  const ly = pad.axes[1] || 0;
  const rx = pad.axes[2] || 0;
  const ry = pad.axes[3] || 0;
  if (testCircularity) {
    const lr = hypot(lx, ly);
    const rr = hypot(rx, ry);
    if (lr > 0.2) {
      const a = snapAngle(lx, ly);
      traces.left[a] = Math.max(traces.left[a] || 0, lr);
    }
    if (rr > 0.2) {
      const a = snapAngle(rx, ry);
      traces.right[a] = Math.max(traces.right[a] || 0, rr);
    }
  }
  drawCircularity(document.getElementById("stick-canvas-l"), traces.left, lx, ly, document.getElementById("l-error"));
  drawCircularity(document.getElementById("stick-canvas-r"), traces.right, rx, ry, document.getElementById("r-error"));
  const l0 = document.getElementById("l-ax0");
  const l1 = document.getElementById("l-ax1");
  const r0 = document.getElementById("r-ax0");
  const r1 = document.getElementById("r-ax1");
  if (l0) l0.textContent = lx.toFixed(5);
  if (l1) l1.textContent = ly.toFixed(5);
  if (r0) r0.textContent = rx.toFixed(5);
  if (r1) r1.textContent = ry.toFixed(5);
}

window.addEventListener("gamepaddisconnected", event => {
  if (!event.gamepad) return;
  const key = padKey(event.gamepad);
  previousInput.delete(key);
  if (key === (pinnedPad || activePad)) uiKey = "";
  if (key === pinnedPad) pinnedPad = inputPicker.value = "";
  if (key === activePad) activePad = "";
});

requestAnimationFrame(function loop() {
  renderTester();
  requestAnimationFrame(loop);
});
