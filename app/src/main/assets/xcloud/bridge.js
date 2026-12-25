/* xCloud Native Codec v1.4.2 - Isolated World Bridge & Shadow DOM Quick Toggle UI */
(function () {
  'use strict';

  if (window.__XNC_BRIDGE_V142__) return;
  window.__XNC_BRIDGE_V142__ = true;

  const STORAGE_KEY = 'xncConfig';
  const MSG_SOURCE_BRIDGE = 'XNC_BRIDGE';
  const MSG_SOURCE_INJECT = 'XNC_INJECT';

  const DEFAULT_CONFIG = Object.freeze({
    enabled: true,
    codec: 'auto',
    codecProfile: 'high',
    maxBitrateMbps: 20,
    adaptiveBitrate: true,
    targetResolution: '1080p',
    lock1080p: true,
    targetFps: 60,
    jitterBufferMode: 'balanced',

    scalerEnabled: true,
    preferWebGL2: true,
    scalerMode: 'catmull_rom',
    singlePassMode: true,
    sharpness: 0.45,
    maxPixelsPreset: 'mobile_fhd',
    maxPixels: 2592000,
    anti1FpsWatchdog: true,

    videoFit: 'contain',
    colorProfile: 'auto',
    lockTouchGestures: false,
    keepAwake: false,

    performanceBoost: true,
    zenMode: false,
    showHud: true,
    compactHud: false,
    hudPosition: 'top-right',
    hudOpacity: 90,
    muteAudio: false,
    autoFullscreen: false,

    uaSpoof: 'tizen',
    experimentalSpoof: 'off',
    regionBypass: false,
    regionPreset: 'sg',
    customRegionIp: '',

    fabEnabled: true,
    fabPosition: { x: null, y: null }
  });

  const MAX_PIXELS_MAP = Object.freeze({
    '720p': 921600,
    '1080p': 2073600,
    'mobile_fhd': 2592000,
    'native': 0
  });

  const COLOR_LABELS = Object.freeze({
    auto: 'Auto',
    normal: 'Normal',
    clarity: 'Clarity',
    bright: 'Terang Malam',
    vivid: 'Vivid'
  });

  const FIT_LABELS = Object.freeze({
    contain: 'Contain',
    cover: 'Cover',
    fill: 'Fill'
  });

  let currentConfig = Object.assign({}, DEFAULT_CONFIG);
  let lastStats = {
    fps: 0,
    glFps: 0,
    width: 0,
    height: 0,
    codec: '-',
    codecShort: '-',
    decoderImpl: '',
    decoderTier: '?',
    bitrateMbps: 0,
    effectiveCapMbps: 0,
    rttMs: 0,
    jitterMs: 0,
    lossPct: 0,
    framesDropped: 0,
    nacksSent: 0,
    renderBackend: 'Native',
    glContext: 'None',
    gpuMaxTex: 0,
    scalerActive: 'off',
    singlePass: true,
    pipelineLabel: 'Native',
    watchdogState: 'ok',
    videoFit: 'contain',
    colorProfile: 'auto',
    videoActive: false,
    isFullscreen: false
  };

  let shadowHost = null;
  let shadowRoot = null;
  let fabEl = null;
  let drawerEl = null;
  let hudEl = null;
  let drawerOpen = false;
  let dragState = null;

  function isPlayRoute() {
    const host = (location.hostname || '').toLowerCase();
    const path = (location.pathname || '').toLowerCase();
    return host === 'play.xbox.com' || path.includes('/play');
  }

  function mergeConfig(stored) {
    const src = stored && typeof stored === 'object' ? stored : {};
    const merged = Object.assign({}, DEFAULT_CONFIG, src);
    if (!merged.fabPosition || typeof merged.fabPosition !== 'object') {
      merged.fabPosition = { x: null, y: null };
    }
    if (Object.prototype.hasOwnProperty.call(MAX_PIXELS_MAP, merged.maxPixelsPreset)) {
      merged.maxPixels = MAX_PIXELS_MAP[merged.maxPixelsPreset];
    }
    merged.hudOpacity = Math.min(100, Math.max(25, Math.round(Number(merged.hudOpacity) || 90)));
    return merged;
  }

  function postToInject(type, payload) {
    try {
      window.postMessage(
        Object.assign({ source: MSG_SOURCE_BRIDGE, type }, payload || {}),
        '*'
      );
    } catch (_) {}
  }

  async function savePatch(patch) {
    currentConfig = mergeConfig(Object.assign({}, currentConfig, patch));
    await chrome.storage.local.set({ [STORAGE_KEY]: currentConfig });
    postToInject('CONFIG_UPDATE', { config: currentConfig });
    syncUiState();
  }

  function toggleFullscreenWithGesture() {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => postToInject('TOGGLE_FULLSCREEN', {}));
    } else {
      const el = document.documentElement;
      if (el && typeof el.requestFullscreen === 'function') {
        el.requestFullscreen().catch(() => postToInject('TOGGLE_FULLSCREEN', {}));
      } else {
        postToInject('TOGGLE_FULLSCREEN', {});
      }
    }
  }

  function buildShadowStyles() {
    return `
      :host {
        all: initial;
      }
      * {
        box-sizing: border-box;
        font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
      }
      /* Zero-Blur solid surfaces */
      .xnc-fab {
        position: fixed;
        right: 14px;
        bottom: 72px;
        width: 44px;
        height: 44px;
        border-radius: 999px;
        border: 1px solid #35d07f;
        background: #0d1d15;
        color: #7df2b2;
        font-weight: 800;
        font-size: 13px;
        display: flex;
        align-items: center;
        justify-content: center;
        box-shadow: 0 3px 12px rgba(0, 0, 0, 0.55);
        cursor: pointer;
        user-select: none;
        touch-action: none;
        z-index: 2147483645;
        transition: opacity 0.16s ease, transform 0.12s ease;
      }
      .xnc-fab:active {
        transform: scale(0.94);
      }
      .xnc-fab.zen {
        opacity: 0.28;
      }
      .xnc-fab.zen:hover,
      .xnc-fab.zen.open {
        opacity: 1;
      }
      .xnc-fab.hidden {
        display: none;
      }

      /* Statistics HUD (full card + compact strip) */
      .xnc-hud {
        position: fixed;
        min-width: 196px;
        max-width: 268px;
        border-radius: 9px;
        border: 1px solid rgba(53, 208, 127, 0.5);
        background: #0b1610;
        color: #ecfdf5;
        font-variant-numeric: tabular-nums;
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.45);
        pointer-events: none;
        z-index: 2147483644;
        overflow: hidden;
      }
      .xnc-hud.pos-top-right { top: 10px; right: 10px; }
      .xnc-hud.pos-top-left { top: 10px; left: 10px; }
      .xnc-hud.pos-bottom-right { bottom: 10px; right: 10px; }
      .xnc-hud.pos-bottom-left { bottom: 10px; left: 10px; }
      .xnc-hud.hidden { display: none; }

      .xnc-hud-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        padding: 4px 7px;
        background: #112319;
        border-bottom: 1px solid #1f3c2b;
      }
      .xnc-hud-badges {
        display: flex;
        align-items: center;
        gap: 4px;
        font-size: 10px;
        font-weight: 800;
      }
      .xnc-pill-codec {
        background: #14532d;
        color: #86efac;
        padding: 1px 5px;
        border-radius: 4px;
        border: 1px solid #22c55e;
      }
      .xnc-pill-hw {
        background: #1e293b;
        color: #e2e8f0;
        padding: 1px 5px;
        border-radius: 4px;
        border: 1px solid #475569;
      }
      .xnc-pill-hw.hw {
        background: #0c4a6e;
        color: #7dd3fc;
        border-color: #38bdf8;
      }
      .xnc-pill-hw.sw {
        background: #451a03;
        color: #fcd34d;
        border-color: #f59e0b;
      }
      .xnc-hud-btns {
        display: flex;
        gap: 3px;
        pointer-events: auto;
      }
      .xnc-hud-mini-btn {
        width: 18px;
        height: 18px;
        border-radius: 4px;
        border: 1px solid #2c4c3a;
        background: #0f1d15;
        color: #bbf7d0;
        font-size: 12px;
        line-height: 1;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        padding: 0;
      }
      .xnc-hud-grid {
        padding: 5px 7px;
        display: grid;
        grid-template-columns: auto auto;
        gap: 2px 10px;
        font-size: 10.5px;
        line-height: 1.35;
      }
      .xnc-hud-k { color: #8cb69c; }
      .xnc-hud-v { color: #f0fdf4; font-weight: 700; text-align: right; }
      .xnc-hud-warn {
        padding: 3px 7px;
        background: #3f2104;
        color: #fde68a;
        font-size: 9.5px;
        font-weight: 700;
        border-top: 1px solid #78350f;
      }
      .xnc-hud-warn.hidden { display: none; }

      /* Compact 1-line mode */
      .xnc-hud.compact {
        min-width: 0;
        max-width: 94vw;
        display: flex;
        align-items: center;
        gap: 6px;
        padding: 4px 7px;
      }
      .xnc-hud.compact .xnc-hud-head,
      .xnc-hud.compact .xnc-hud-grid,
      .xnc-hud.compact .xnc-hud-warn {
        display: none;
      }
      .xnc-hud-strip {
        display: none;
        align-items: center;
        gap: 6px;
        font-size: 10.5px;
        font-weight: 700;
        white-space: nowrap;
        color: #ecfdf5;
      }
      .xnc-hud.compact .xnc-hud-strip {
        display: flex;
      }

      /* Quick Drawer */
      .xnc-drawer {
        position: fixed;
        right: 12px;
        bottom: 124px;
        width: min(326px, calc(100vw - 24px));
        max-height: min(76vh, 590px);
        background: #0d1612;
        border: 1px solid #2b4c3b;
        border-radius: 12px;
        color: #ecfdf5;
        box-shadow: 0 10px 28px rgba(0, 0, 0, 0.72);
        display: none;
        flex-direction: column;
        overflow: hidden;
        z-index: 2147483646;
      }
      .xnc-drawer.open {
        display: flex;
      }
      .xnc-d-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 9px 12px;
        background: #12211a;
        border-bottom: 1px solid #223b2e;
      }
      .xnc-d-title {
        font-size: 12.5px;
        font-weight: 800;
        color: #7df2b2;
        letter-spacing: 0.2px;
      }
      .xnc-d-close {
        background: #1b2e24;
        border: 1px solid #355945;
        color: #d1fae5;
        border-radius: 6px;
        padding: 3px 9px;
        font-size: 12px;
        font-weight: 700;
        cursor: pointer;
      }
      .xnc-d-body {
        padding: 10px 12px;
        overflow-y: auto;
        -webkit-overflow-scrolling: touch;
        touch-action: pan-y;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .xnc-sec {
        border: 1px solid #1e3529;
        border-radius: 8px;
        padding: 8px;
        background: #101c16;
      }
      .xnc-sec-title {
        font-size: 10px;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.06em;
        color: #86efac;
        margin-bottom: 6px;
      }
      .xnc-grid-2 {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 6px;
      }
      .xnc-grid-3 {
        display: grid;
        grid-template-columns: 1fr 1fr 1fr;
        gap: 5px;
      }
      .xnc-toggle-btn {
        border: 1px solid #2a4636;
        background: #15251d;
        color: #cde3d7;
        border-radius: 7px;
        padding: 6px 6px;
        font-size: 11px;
        font-weight: 700;
        cursor: pointer;
        text-align: center;
      }
      .xnc-toggle-btn.on {
        background: #14532d;
        border-color: #35d07f;
        color: #ecfdf5;
      }
      .xnc-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin-top: 6px;
        font-size: 11px;
        color: #d1e7dc;
      }
      .xnc-row:first-child { margin-top: 0; }
      .xnc-select {
        background: #0b1410;
        color: #ecfdf5;
        border: 1px solid #2f4f3e;
        border-radius: 6px;
        padding: 4px 6px;
        font-size: 11px;
        max-width: 158px;
      }
      .xnc-slider-wrap {
        margin-top: 6px;
        display: flex;
        flex-direction: column;
        gap: 3px;
      }
      .xnc-slider-lbl {
        display: flex;
        justify-content: space-between;
        font-size: 10.5px;
        color: #b7d8c6;
      }
      .xnc-range {
        width: 100%;
        accent-color: #35d07f;
      }
      .xnc-chips {
        display: flex;
        gap: 4px;
        margin-top: 4px;
        flex-wrap: wrap;
      }
      .xnc-chip {
        flex: 1 1 auto;
        border: 1px solid #2a4636;
        background: #14221b;
        color: #cce3d6;
        border-radius: 5px;
        padding: 3px 5px;
        font-size: 10px;
        font-weight: 700;
        cursor: pointer;
        text-align: center;
      }
      .xnc-chip.on {
        background: #15803d;
        border-color: #4ade80;
        color: #fff;
      }
      .xnc-stats-bar {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 3px 8px;
        font-size: 10px;
        color: #a7f3d0;
        font-variant-numeric: tabular-nums;
      }
      .xnc-warn {
        font-size: 10px;
        color: #fde68a;
        background: #3b2a08;
        border: 1px solid #78550f;
        padding: 4px 6px;
        border-radius: 6px;
        margin-top: 6px;
        display: none;
      }
      .xnc-warn.show { display: block; }
    `;
  }

  function ensureUiMounted() {
    if (shadowHost && shadowHost.isConnected) return;
    if (!document.documentElement) return;

    shadowHost = document.createElement('div');
    shadowHost.id = 'xnc-shadow-host';
    shadowRoot = shadowHost.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = buildShadowStyles();
    shadowRoot.appendChild(style);

    // Statistics HUD
    hudEl = document.createElement('div');
    hudEl.className = 'xnc-hud pos-top-right hidden';
    hudEl.innerHTML = `
      <div class="xnc-hud-head">
        <div class="xnc-hud-badges">
          <span class="xnc-pill-codec" id="hud-codec">-</span>
          <span class="xnc-pill-hw" id="hud-hw">?</span>
        </div>
        <div class="xnc-hud-btns">
          <button type="button" class="xnc-hud-mini-btn" id="hud-btn-min" title="Ringkas (Alt+C)">–</button>
          <button type="button" class="xnc-hud-mini-btn" id="hud-btn-close" title="Sembunyikan (Alt+S)">×</button>
        </div>
      </div>
      <div class="xnc-hud-grid">
        <span class="xnc-hud-k">Resolusi</span><span class="xnc-hud-v" id="hud-res">-</span>
        <span class="xnc-hud-k">FPS / GL</span><span class="xnc-hud-v" id="hud-fps">-</span>
        <span class="xnc-hud-k">Bitrate</span><span class="xnc-hud-v" id="hud-br">-</span>
        <span class="xnc-hud-k">RTT / Jitter</span><span class="xnc-hud-v" id="hud-net">-</span>
        <span class="xnc-hud-k">Loss / Drop</span><span class="xnc-hud-v" id="hud-loss">-</span>
        <span class="xnc-hud-k">Pipeline</span><span class="xnc-hud-v" id="hud-pipe">Native</span>
        <span class="xnc-hud-k">Fit / Warna</span><span class="xnc-hud-v" id="hud-fit">Contain · Auto</span>
      </div>
      <div class="xnc-hud-warn hidden" id="hud-warn"></div>

      <div class="xnc-hud-strip">
        <span id="hud-strip-text">-</span>
        <div class="xnc-hud-btns">
          <button type="button" class="xnc-hud-mini-btn" id="hud-btn-exp" title="Tampilkan lengkap">+</button>
          <button type="button" class="xnc-hud-mini-btn" id="hud-btn-close2" title="Sembunyikan">×</button>
        </div>
      </div>
    `;
    shadowRoot.appendChild(hudEl);

    // Floating Action Button
    fabEl = document.createElement('div');
    fabEl.className = 'xnc-fab';
    fabEl.title = 'xCloud Native Quick Menu (Alt+Q)';
    fabEl.textContent = 'xC';
    shadowRoot.appendChild(fabEl);

    // Quick Drawer
    drawerEl = document.createElement('div');
    drawerEl.className = 'xnc-drawer';
    drawerEl.innerHTML = `
      <div class="xnc-d-head">
        <span class="xnc-d-title">xCloud Quick Control v1.4.2</span>
        <button type="button" class="xnc-d-close" id="xnc-close">Tutup</button>
      </div>
      <div class="xnc-d-body">
        <div class="xnc-sec">
          <div class="xnc-sec-title">Quick Toggles</div>
          <div class="xnc-grid-2">
            <button type="button" class="xnc-toggle-btn" id="tg-enabled">Ekstensi: ON</button>
            <button type="button" class="xnc-toggle-btn" id="tg-perf">Zero-Blur: ON</button>
            <button type="button" class="xnc-toggle-btn" id="tg-zen">Zen Mode: OFF</button>
            <button type="button" class="xnc-toggle-btn" id="tg-hud">Stats HUD: ON</button>
            <button type="button" class="xnc-toggle-btn" id="tg-compact">HUD Ringkas: OFF</button>
            <button type="button" class="xnc-toggle-btn" id="tg-mute">Mute Audio: OFF</button>
            <button type="button" class="xnc-toggle-btn" id="tg-lock1080">Lock 1080p: ON</button>
            <button type="button" class="xnc-toggle-btn" id="tg-fs">Fullscreen</button>
            <button type="button" class="xnc-toggle-btn" id="tg-touch">Anti-Zoom: OFF</button>
            <button type="button" class="xnc-toggle-btn" id="tg-awake">Wake Lock: OFF</button>
          </div>
        </div>

        <div class="xnc-sec">
          <div class="xnc-sec-title">Layar &amp; Warna</div>
          <div class="xnc-grid-3" id="fit-btns">
            <button type="button" class="xnc-toggle-btn" data-fit="contain">Contain</button>
            <button type="button" class="xnc-toggle-btn" data-fit="cover">Cover</button>
            <button type="button" class="xnc-toggle-btn" data-fit="fill">Fill/Stretch</button>
          </div>
          <div class="xnc-chips" id="color-chips">
            <button type="button" class="xnc-chip" data-color="auto">Auto</button>
            <button type="button" class="xnc-chip" data-color="normal">Normal</button>
            <button type="button" class="xnc-chip" data-color="clarity">Clarity</button>
            <button type="button" class="xnc-chip" data-color="bright">Terang Malam</button>
            <button type="button" class="xnc-chip" data-color="vivid">Vivid</button>
          </div>
        </div>

        <div class="xnc-sec">
          <div class="xnc-sec-title">Stream (Codec &amp; Bitrate)</div>
          <div class="xnc-row">
            <span>Codec</span>
            <select class="xnc-select" id="sel-codec">
              <option value="auto">Auto</option>
              <option value="h264">H.264</option>
              <option value="hevc">HEVC / H.265</option>
              <option value="av1">AV1</option>
              <option value="vp9">VP9</option>
            </select>
          </div>
          <div class="xnc-row">
            <span>Resolusi</span>
            <select class="xnc-select" id="sel-res">
              <option value="auto">Auto</option>
              <option value="720p">720p</option>
              <option value="1080p">1080p</option>
              <option value="1440p">1440p</option>
            </select>
          </div>
          <div class="xnc-row">
            <span>FPS / Jitter</span>
            <div style="display:flex;gap:4px;">
              <select class="xnc-select" id="sel-fps" style="max-width:68px;">
                <option value="60">60</option>
                <option value="30">30</option>
              </select>
              <select class="xnc-select" id="sel-jitter" style="max-width:86px;">
                <option value="low_latency">Low Lat</option>
                <option value="balanced">Balanced</option>
                <option value="stable">Stable</option>
                <option value="auto">Auto</option>
              </select>
            </div>
          </div>
          <div class="xnc-slider-wrap">
            <div class="xnc-slider-lbl">
              <span>Max Bitrate</span>
              <strong id="lbl-br">20 Mbps</strong>
            </div>
            <input type="range" class="xnc-range" id="rng-br" min="0" max="50" step="1" value="20" />
            <div class="xnc-chips">
              <button type="button" class="xnc-chip" data-br="0">Auto</button>
              <button type="button" class="xnc-chip" data-br="10">10M</button>
              <button type="button" class="xnc-chip" data-br="15">15M</button>
              <button type="button" class="xnc-chip" data-br="20">20M</button>
              <button type="button" class="xnc-chip" data-br="30">30M</button>
              <button type="button" class="xnc-chip" data-br="50">50M</button>
            </div>
          </div>
          <div class="xnc-grid-2" style="margin-top:6px;">
            <button type="button" class="xnc-toggle-btn" id="tg-adaptive">Adaptive BR: ON</button>
            <button type="button" class="xnc-toggle-btn" id="tg-watchdog">Watchdog: ON</button>
          </div>
        </div>

        <div class="xnc-sec">
          <div class="xnc-sec-title">WebGL2 / Upscaler</div>
          <div class="xnc-grid-2" style="margin-bottom:6px;">
            <button type="button" class="xnc-toggle-btn" id="tg-scaler">Upscaler: ON</button>
            <button type="button" class="xnc-toggle-btn" id="tg-gl2">Prioritas GL2: ON</button>
            <button type="button" class="xnc-toggle-btn" id="tg-pass">1-Pass: ON</button>
            <button type="button" class="xnc-toggle-btn" id="btn-retry-gl">Retry WebGL</button>
          </div>
          <div class="xnc-row">
            <span>Mode Shader</span>
            <select class="xnc-select" id="sel-scaler">
              <option value="catmull_rom">Catmull-Rom</option>
              <option value="easu">EASU Lite</option>
              <option value="bilinear">Bilinear</option>
              <option value="off">Off (Native)</option>
            </select>
          </div>
          <div class="xnc-row">
            <span>Cap maxPixels</span>
            <select class="xnc-select" id="sel-maxpx">
              <option value="720p">720p (921.600)</option>
              <option value="1080p">1080p (2.07M)</option>
              <option value="mobile_fhd">FHD+ (2.59M)</option>
              <option value="native">Native (Max GPU)</option>
            </select>
          </div>
          <div class="xnc-slider-wrap">
            <div class="xnc-slider-lbl">
              <span>Sharpness (RCAS)</span>
              <strong id="lbl-sharp">45%</strong>
            </div>
            <input type="range" class="xnc-range" id="rng-sharp" min="0" max="100" step="1" value="45" />
          </div>
        </div>

        <div class="xnc-sec">
          <div class="xnc-sec-title">HUD Overlay</div>
          <div class="xnc-row">
            <span>Posisi</span>
            <select class="xnc-select" id="sel-hudpos">
              <option value="top-right">Kanan Atas</option>
              <option value="top-left">Kiri Atas</option>
              <option value="bottom-right">Kanan Bawah</option>
              <option value="bottom-left">Kiri Bawah</option>
            </select>
          </div>
          <div class="xnc-slider-wrap">
            <div class="xnc-slider-lbl">
              <span>Opasitas</span>
              <strong id="lbl-hudop">90%</strong>
            </div>
            <input type="range" class="xnc-range" id="rng-hudop" min="25" max="100" step="1" value="90" />
          </div>
        </div>

        <div class="xnc-sec">
          <div class="xnc-sec-title">Network / UA / Region</div>
          <div class="xnc-row">
            <span>UA Spoof</span>
            <select class="xnc-select" id="sel-ua">
              <option value="tizen">Samsung Tizen 8.0</option>
              <option value="tizen7">Samsung Tizen 7.0</option>
              <option value="edge_desktop">Edge Desktop</option>
              <option value="off">Off (Default)</option>
            </select>
          </div>
          <div class="xnc-row">
            <span>Bypass Region</span>
            <div style="display:flex;gap:5px;align-items:center;">
              <button type="button" class="xnc-toggle-btn" id="tg-region" style="padding:4px 8px;">OFF</button>
              <select class="xnc-select" id="sel-region" style="max-width:74px;">
                <option value="sg">SG</option>
                <option value="jp">JP</option>
                <option value="kr">KR</option>
                <option value="us">US</option>
                <option value="uk">UK</option>
                <option value="au">AU</option>
                <option value="br">BR</option>
              </select>
            </div>
          </div>
        </div>

        <div class="xnc-sec">
          <div class="xnc-sec-title">Experimental Spoof</div>
          <div class="xnc-row">
            <span>Mode</span>
            <select class="xnc-select" id="sel-exp">
              <option value="off">Off (Normal)</option>
              <option value="samsung_hub_2022">Samsung Hub (Tizen 8.0 / FW 2020)</option>
              <option value="xbox_one">Xbox One (Edge Console)</option>
            </select>
          </div>
        </div>

        <div class="xnc-sec">
          <div class="xnc-sec-title">Telemetri Live</div>
          <div class="xnc-stats-bar">
            <span id="st-stream">Stream: -</span>
            <span id="st-net">Net: -</span>
            <span id="st-gl">Render: Native</span>
            <span id="st-codec">Codec: -</span>
          </div>
          <div class="xnc-warn" id="st-warn"></div>
        </div>
      </div>
    `;
    shadowRoot.appendChild(drawerEl);

    document.documentElement.appendChild(shadowHost);
    bindShadowEvents();
    applyFabSavedPosition();
  }

  function applyFabSavedPosition() {
    if (!fabEl) return;
    const p = currentConfig.fabPosition;
    if (p && typeof p.x === 'number' && typeof p.y === 'number') {
      const maxX = Math.max(8, window.innerWidth - 52);
      const maxY = Math.max(8, window.innerHeight - 52);
      const x = Math.min(maxX, Math.max(8, p.x));
      const y = Math.min(maxY, Math.max(8, p.y));
      fabEl.style.left = x + 'px';
      fabEl.style.top = y + 'px';
      fabEl.style.right = 'auto';
      fabEl.style.bottom = 'auto';
    }
  }

  function bindShadowEvents() {
    const q = (sel) => shadowRoot.querySelector(sel);

    // Drag & tap FAB
    fabEl.addEventListener('pointerdown', (ev) => {
      if (ev.button !== 0 && ev.pointerType === 'mouse') return;
      const rect = fabEl.getBoundingClientRect();
      dragState = {
        pointerId: ev.pointerId,
        startX: ev.clientX,
        startY: ev.clientY,
        origLeft: rect.left,
        origTop: rect.top,
        moved: false
      };
      try { fabEl.setPointerCapture(ev.pointerId); } catch (_) {}
    });

    fabEl.addEventListener('pointermove', (ev) => {
      if (!dragState || ev.pointerId !== dragState.pointerId) return;
      const dx = ev.clientX - dragState.startX;
      const dy = ev.clientY - dragState.startY;
      if (Math.abs(dx) > 6 || Math.abs(dy) > 6) dragState.moved = true;
      if (!dragState.moved) return;

      const maxX = Math.max(8, window.innerWidth - 52);
      const maxY = Math.max(8, window.innerHeight - 52);
      const nx = Math.min(maxX, Math.max(8, dragState.origLeft + dx));
      const ny = Math.min(maxY, Math.max(8, dragState.origTop + dy));
      fabEl.style.left = nx + 'px';
      fabEl.style.top = ny + 'px';
      fabEl.style.right = 'auto';
      fabEl.style.bottom = 'auto';
    });

    fabEl.addEventListener('pointerup', (ev) => {
      if (!dragState || ev.pointerId !== dragState.pointerId) return;
      const wasMoved = dragState.moved;
      const rect = fabEl.getBoundingClientRect();
      dragState = null;
      if (wasMoved) {
        savePatch({ fabPosition: { x: Math.round(rect.left), y: Math.round(rect.top) } });
      } else {
        drawerOpen = !drawerOpen;
        syncUiState();
      }
    });

    // HUD buttons
    q('#hud-btn-min').addEventListener('click', () => savePatch({ compactHud: true }));
    q('#hud-btn-exp').addEventListener('click', () => savePatch({ compactHud: false }));
    q('#hud-btn-close').addEventListener('click', () => savePatch({ showHud: false }));
    q('#hud-btn-close2').addEventListener('click', () => savePatch({ showHud: false }));

    q('#xnc-close').addEventListener('click', () => {
      drawerOpen = false;
      syncUiState();
    });

    // Quick toggles
    q('#tg-enabled').addEventListener('click', () => savePatch({ enabled: !currentConfig.enabled }));
    q('#tg-perf').addEventListener('click', () => savePatch({ performanceBoost: !currentConfig.performanceBoost }));
    q('#tg-zen').addEventListener('click', () => savePatch({ zenMode: !currentConfig.zenMode }));
    q('#tg-hud').addEventListener('click', () => savePatch({ showHud: !currentConfig.showHud }));
    q('#tg-compact').addEventListener('click', () => savePatch({ showHud: true, compactHud: !currentConfig.compactHud }));
    q('#tg-mute').addEventListener('click', () => savePatch({ muteAudio: !currentConfig.muteAudio }));
    q('#tg-lock1080').addEventListener('click', () => savePatch({ lock1080p: !currentConfig.lock1080p }));
    q('#tg-fs').addEventListener('click', () => toggleFullscreenWithGesture());
    q('#tg-touch').addEventListener('click', () => savePatch({ lockTouchGestures: !currentConfig.lockTouchGestures }));
    q('#tg-awake').addEventListener('click', () => savePatch({ keepAwake: !currentConfig.keepAwake }));

    // Video fit & Color profile
    shadowRoot.querySelectorAll('[data-fit]').forEach((btn) => {
      btn.addEventListener('click', () => savePatch({ videoFit: btn.dataset.fit }));
    });
    shadowRoot.querySelectorAll('[data-color]').forEach((btn) => {
      btn.addEventListener('click', () => savePatch({ colorProfile: btn.dataset.color }));
    });

    // Stream
    q('#sel-codec').addEventListener('change', (ev) => savePatch({ codec: ev.target.value }));
    q('#sel-res').addEventListener('change', (ev) => savePatch({ targetResolution: ev.target.value }));
    q('#sel-fps').addEventListener('change', (ev) => savePatch({ targetFps: Number(ev.target.value) || 60 }));
    q('#sel-jitter').addEventListener('change', (ev) => savePatch({ jitterBufferMode: ev.target.value }));

    const rngBr = q('#rng-br');
    rngBr.addEventListener('input', () => {
      const v = Number(rngBr.value) || 0;
      q('#lbl-br').textContent = v === 0 ? 'Auto' : v + ' Mbps';
    });
    rngBr.addEventListener('change', () => savePatch({ maxBitrateMbps: Number(rngBr.value) || 0 }));
    shadowRoot.querySelectorAll('[data-br]').forEach((btn) => {
      btn.addEventListener('click', () => savePatch({ maxBitrateMbps: Number(btn.dataset.br) || 0 }));
    });

    q('#tg-adaptive').addEventListener('click', () => savePatch({ adaptiveBitrate: !currentConfig.adaptiveBitrate }));
    q('#tg-watchdog').addEventListener('click', () => savePatch({ anti1FpsWatchdog: !currentConfig.anti1FpsWatchdog }));

    // WebGL2
    q('#tg-scaler').addEventListener('click', () => savePatch({ scalerEnabled: !currentConfig.scalerEnabled }));
    q('#tg-gl2').addEventListener('click', () => savePatch({ preferWebGL2: !currentConfig.preferWebGL2 }));
    q('#tg-pass').addEventListener('click', () => savePatch({ singlePassMode: !currentConfig.singlePassMode }));
    q('#btn-retry-gl').addEventListener('click', () => postToInject('RETRY_WEBGL', {}));

    q('#sel-scaler').addEventListener('change', (ev) => {
      const v = ev.target.value;
      savePatch({ scalerMode: v, scalerEnabled: v !== 'off' });
    });
    q('#sel-maxpx').addEventListener('change', (ev) => {
      const preset = ev.target.value;
      savePatch({
        maxPixelsPreset: preset,
        maxPixels: Object.prototype.hasOwnProperty.call(MAX_PIXELS_MAP, preset) ? MAX_PIXELS_MAP[preset] : 2592000
      });
    });

    const rngSharp = q('#rng-sharp');
    rngSharp.addEventListener('input', () => {
      q('#lbl-sharp').textContent = rngSharp.value + '%';
    });
    rngSharp.addEventListener('change', () => {
      savePatch({ sharpness: Math.round(Number(rngSharp.value) || 0) / 100 });
    });

    // HUD
    q('#sel-hudpos').addEventListener('change', (ev) => savePatch({ hudPosition: ev.target.value }));
    const rngHudOp = q('#rng-hudop');
    rngHudOp.addEventListener('input', () => {
      q('#lbl-hudop').textContent = rngHudOp.value + '%';
    });
    rngHudOp.addEventListener('change', () => {
      savePatch({ hudOpacity: Math.min(100, Math.max(25, Number(rngHudOp.value) || 90)) });
    });

    // Network
    q('#sel-ua').addEventListener('change', (ev) => savePatch({ uaSpoof: ev.target.value }));
    q('#sel-exp').addEventListener('change', (ev) => savePatch({ experimentalSpoof: ev.target.value }));
    q('#tg-region').addEventListener('click', () => savePatch({ regionBypass: !currentConfig.regionBypass }));
    q('#sel-region').addEventListener('change', (ev) => savePatch({ regionPreset: ev.target.value }));
  }

  function setToggle(id, active, text) {
    const el = shadowRoot && shadowRoot.querySelector('#' + id);
    if (!el) return;
    el.classList.toggle('on', Boolean(active));
    el.textContent = text;
  }

  function syncUiState() {
    if (!isPlayRoute()) {
      if (shadowHost) shadowHost.style.display = 'none';
      return;
    }
    ensureUiMounted();
    if (!shadowRoot) return;
    shadowHost.style.display = 'block';

    fabEl.classList.toggle('hidden', !currentConfig.fabEnabled);
    fabEl.classList.toggle('zen', Boolean(currentConfig.enabled && currentConfig.zenMode));
    fabEl.classList.toggle('open', drawerOpen);
    drawerEl.classList.toggle('open', drawerOpen);

    // Statistics HUD (disembunyikan penuh saat Zen Mode atau nonaktif)
    const showHudNow = Boolean(
      currentConfig.enabled &&
      currentConfig.showHud &&
      !currentConfig.zenMode &&
      lastStats.videoActive
    );
    hudEl.classList.toggle('hidden', !showHudNow);
    hudEl.classList.remove('pos-top-right', 'pos-top-left', 'pos-bottom-right', 'pos-bottom-left');
    hudEl.classList.add('pos-' + (currentConfig.hudPosition || 'top-right'));
    hudEl.classList.toggle('compact', Boolean(currentConfig.compactHud));
    hudEl.style.opacity = String((Math.min(100, Math.max(25, Number(currentConfig.hudOpacity) || 90)) / 100).toFixed(2));

    const q = (sel) => shadowRoot.querySelector(sel);

    // Update HUD fields
    const codecLabel = lastStats.codecShort && lastStats.codecShort !== '-' ? lastStats.codecShort : lastStats.codec;
    q('#hud-codec').textContent = codecLabel || '-';
    const hwEl = q('#hud-hw');
    hwEl.textContent = lastStats.decoderTier || '?';
    hwEl.className = 'xnc-pill-hw' + (lastStats.decoderTier === 'HW' ? ' hw' : (lastStats.decoderTier === 'SW' ? ' sw' : ''));

    const resStr = lastStats.width && lastStats.height ? `${lastStats.width}×${lastStats.height}` : '-';
    q('#hud-res').textContent = resStr;
    q('#hud-fps').textContent = lastStats.renderBackend === 'Native'
      ? `${lastStats.fps} FPS`
      : `${lastStats.fps} / ${lastStats.glFps} GL`;
    const capTxt = lastStats.effectiveCapMbps > 0 ? ` (cap ${lastStats.effectiveCapMbps}M)` : '';
    q('#hud-br').textContent = `${lastStats.bitrateMbps.toFixed(1)} Mbps${capTxt}`;
    q('#hud-net').textContent = `${lastStats.rttMs}ms · ${lastStats.jitterMs}ms`;
    q('#hud-loss').textContent = `${lastStats.lossPct}% · ${lastStats.framesDropped}`;
    q('#hud-pipe').textContent = lastStats.pipelineLabel || lastStats.renderBackend;
    q('#hud-fit').textContent = `${FIT_LABELS[currentConfig.videoFit] || 'Contain'} · ${COLOR_LABELS[currentConfig.colorProfile] || 'Auto'}`;

    const stripParts = [
      codecLabel || 'VID',
      lastStats.height ? `${lastStats.height}p` : '-',
      `${lastStats.fps}fps`,
      `${lastStats.bitrateMbps.toFixed(1)}M`,
      `${lastStats.rttMs}ms`,
      lastStats.pipelineLabel || lastStats.renderBackend
    ];
    q('#hud-strip-text').textContent = stripParts.join(' · ');

    const hudWarn = q('#hud-warn');
    if (lastStats.watchdogState && lastStats.watchdogState !== 'ok') {
      const wMsg = lastStats.watchdogState === 'degraded_1p'
        ? 'Watchdog: turun ke Single-Pass'
        : (lastStats.watchdogState === 'degraded' ? 'Watchdog: Bilinear 720p 1-Pass' : 'Watchdog: bypassed → Native');
      hudWarn.textContent = wMsg;
      hudWarn.classList.remove('hidden');
    } else {
      hudWarn.classList.add('hidden');
    }

    // Drawer toggles
    setToggle('tg-enabled', currentConfig.enabled, 'Ekstensi: ' + (currentConfig.enabled ? 'ON' : 'OFF'));
    setToggle('tg-perf', currentConfig.performanceBoost, 'Zero-Blur: ' + (currentConfig.performanceBoost ? 'ON' : 'OFF'));
    setToggle('tg-zen', currentConfig.zenMode, 'Zen Mode: ' + (currentConfig.zenMode ? 'ON' : 'OFF'));
    setToggle('tg-hud', currentConfig.showHud, 'Stats HUD: ' + (currentConfig.showHud ? 'ON' : 'OFF'));
    setToggle('tg-compact', currentConfig.compactHud, 'HUD Ringkas: ' + (currentConfig.compactHud ? 'ON' : 'OFF'));
    setToggle('tg-mute', currentConfig.muteAudio, 'Mute Audio: ' + (currentConfig.muteAudio ? 'ON' : 'OFF'));
    setToggle('tg-lock1080', currentConfig.lock1080p, 'Lock 1080p: ' + (currentConfig.lock1080p ? 'ON' : 'OFF'));
    setToggle('tg-fs', Boolean(document.fullscreenElement), document.fullscreenElement ? 'Exit Fullscreen' : 'Fullscreen');
    setToggle('tg-touch', currentConfig.lockTouchGestures, 'Anti-Zoom: ' + (currentConfig.lockTouchGestures ? 'ON' : 'OFF'));
    setToggle('tg-awake', currentConfig.keepAwake, 'Wake Lock: ' + (currentConfig.keepAwake ? 'ON' : 'OFF'));

    shadowRoot.querySelectorAll('[data-fit]').forEach((btn) => {
      btn.classList.toggle('on', btn.dataset.fit === currentConfig.videoFit);
    });
    shadowRoot.querySelectorAll('[data-color]').forEach((btn) => {
      btn.classList.toggle('on', btn.dataset.color === currentConfig.colorProfile);
    });

    q('#sel-codec').value = currentConfig.codec;
    q('#sel-res').value = currentConfig.targetResolution;
    q('#sel-fps').value = String(currentConfig.targetFps || 60);
    q('#sel-jitter').value = currentConfig.jitterBufferMode;
    q('#rng-br').value = String(currentConfig.maxBitrateMbps);
    q('#lbl-br').textContent = currentConfig.maxBitrateMbps === 0 ? 'Auto' : currentConfig.maxBitrateMbps + ' Mbps';
    shadowRoot.querySelectorAll('[data-br]').forEach((btn) => {
      btn.classList.toggle('on', Number(btn.dataset.br) === Number(currentConfig.maxBitrateMbps));
    });

    setToggle('tg-adaptive', currentConfig.adaptiveBitrate, 'Adaptive BR: ' + (currentConfig.adaptiveBitrate ? 'ON' : 'OFF'));
    setToggle('tg-watchdog', currentConfig.anti1FpsWatchdog, 'Watchdog: ' + (currentConfig.anti1FpsWatchdog ? 'ON' : 'OFF'));

    setToggle('tg-scaler', currentConfig.scalerEnabled, 'Upscaler: ' + (currentConfig.scalerEnabled ? 'ON' : 'OFF'));
    setToggle('tg-gl2', currentConfig.preferWebGL2, 'Prioritas GL2: ' + (currentConfig.preferWebGL2 ? 'ON' : 'OFF'));
    setToggle('tg-pass', currentConfig.singlePassMode, currentConfig.singlePassMode ? '1-Pass: ON' : '2-Pass FBO');

    q('#sel-scaler').value = currentConfig.scalerMode;
    q('#sel-maxpx').value = currentConfig.maxPixelsPreset || 'mobile_fhd';
    const shPct = Math.round((Number(currentConfig.sharpness) || 0) * 100);
    q('#rng-sharp').value = String(shPct);
    q('#lbl-sharp').textContent = shPct + '%';

    q('#sel-hudpos').value = currentConfig.hudPosition || 'top-right';
    const opVal = Math.min(100, Math.max(25, Math.round(Number(currentConfig.hudOpacity) || 90)));
    q('#rng-hudop').value = String(opVal);
    q('#lbl-hudop').textContent = opVal + '%';

    q('#sel-ua').value = currentConfig.uaSpoof;
    q('#sel-exp').value = currentConfig.experimentalSpoof || 'off';
    setToggle('tg-region', currentConfig.regionBypass, currentConfig.regionBypass ? 'ON' : 'OFF');
    q('#sel-region').value = currentConfig.regionPreset;

    q('#st-stream').textContent = `Stream: ${lastStats.fps} FPS • ${lastStats.height || '?'}p • ${lastStats.bitrateMbps.toFixed(1)}M`;
    q('#st-net').textContent = `Net: ${lastStats.rttMs}ms • J${lastStats.jitterMs} • L${lastStats.lossPct}%`;
    q('#st-gl').textContent = `Render: ${lastStats.pipelineLabel || lastStats.renderBackend} (${lastStats.glFps} GL)`;
    q('#st-codec').textContent = `Codec: ${codecLabel || '-'} [${lastStats.decoderTier || '?'}]`;

    const warn = q('#st-warn');
    if (lastStats.watchdogState && lastStats.watchdogState !== 'ok') {
      warn.classList.add('show');
      warn.textContent =
        lastStats.watchdogState === 'degraded_1p'
          ? 'Watchdog aktif: diturunkan ke Single-Pass untuk menjaga kelancaran.'
          : (lastStats.watchdogState === 'degraded'
            ? 'Watchdog aktif: mode Bilinear 720p Single-Pass.'
            : 'Watchdog aktif: WebGL di-bypass ke Native.');
    } else {
      warn.classList.remove('show');
    }
  }

  // Pesan dari inject.js
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data || ev.data.source !== MSG_SOURCE_INJECT) return;
    const msg = ev.data;
    if (msg.type === 'INJECT_READY') {
      postToInject('CONFIG_UPDATE', { config: currentConfig });
    } else if (msg.type === 'STATS_UPDATE' && msg.stats) {
      lastStats = Object.assign({}, lastStats, msg.stats);
      if (isPlayRoute()) syncUiState();
    } else if (msg.type === 'PATCH_CONFIG' && msg.patch) {
      savePatch(msg.patch);
    } else if (msg.type === 'TOGGLE_DRAWER') {
      if (isPlayRoute()) {
        drawerOpen = !drawerOpen;
        syncUiState();
      }
    } else if (msg.type === 'CLOSE_DRAWER') {
      if (drawerOpen) {
        drawerOpen = false;
        syncUiState();
      }
    }
  });

  // Pesan dari popup.js
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || typeof msg !== 'object') return false;
    if (msg.type === 'GET_LIVE_STATS') {
      sendResponse({ ok: true, stats: lastStats, isPlay: isPlayRoute() });
      return false;
    }
    if (msg.type === 'TOGGLE_DRAWER') {
      if (isPlayRoute()) {
        drawerOpen = !drawerOpen;
        syncUiState();
        sendResponse({ ok: true, open: drawerOpen });
      } else {
        sendResponse({ ok: false, reason: 'not_play_route' });
      }
      return false;
    }
    return false;
  });

  // Sinkronisasi storage saat berubah dari popup atau tab lain
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName !== 'local' || !changes[STORAGE_KEY]) return;
    currentConfig = mergeConfig(changes[STORAGE_KEY].newValue);
    postToInject('CONFIG_UPDATE', { config: currentConfig });
    syncUiState();
  });

  window.addEventListener('resize', applyFabSavedPosition);
  document.addEventListener('fullscreenchange', syncUiState);

  // Deteksi navigasi SPA menuju/dari /play
  let lastHref = location.href;
  setInterval(() => {
    if (location.href !== lastHref) {
      lastHref = location.href;
      if (!isPlayRoute()) drawerOpen = false;
      postToInject('CONFIG_UPDATE', { config: currentConfig });
      syncUiState();
    }
  }, 1200);

  // Bootstrap awal
  chrome.storage.local.get(STORAGE_KEY).then((data) => {
    currentConfig = mergeConfig(data[STORAGE_KEY]);
    postToInject('CONFIG_UPDATE', { config: currentConfig });
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', syncUiState, { once: true });
    } else {
      syncUiState();
    }
  }).catch(() => undefined);
})();
