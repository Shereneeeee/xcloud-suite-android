/* xCloud Native Codec v1.4.2 - MAIN World Injection Engine */
(function () {
  'use strict';

  if (window.__XNC_INJECT_V142__) return;
  window.__XNC_INJECT_V142__ = true;

  const MSG_SOURCE_BRIDGE = 'XNC_BRIDGE';
  const MSG_SOURCE_INJECT = 'XNC_INJECT';
  const BOOT_CACHE_KEY = '__xnc_boot_cfg_v142__';

  const DEFAULT_CONFIG = {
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
  };

  // Muat preferensi boot ringan agar spoof UA/userAgentData langsung aktif di document_start
  let bootHint = {};
  try {
    const raw = window.localStorage && window.localStorage.getItem(BOOT_CACHE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') bootHint = parsed;
    }
  } catch (_) {}

  let config = Object.assign({}, DEFAULT_CONFIG, bootHint);

  const TIZEN_PROFILES = {
    tizen: {
      ua: 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 8.0) AppleWebKit/537.36 (KHTML, like Gecko) 108.0.5359.1/8.0 TV Safari/537.36',
      platform: 'Linux armv7l',
      vendor: 'Google Inc.',
      uaDataVer: '108',
      uaDataFull: '108.0.5359.1',
      osVer: '8.0',
      platformVersion: '8.0.0',
      model: 'SMART-TV',
      arch: 'arm',
      chPlatform: 'Linux',
      brands: [
        { brand: 'Chromium', version: '108' },
        { brand: 'Not-A.Brand', version: '99' }
      ],
      fullList: [{ brand: 'Chromium', version: '108.0.5359.1' }]
    },
    tizen7: {
      ua: 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 7.0) AppleWebKit/537.36 (KHTML, like Gecko) 94.0.4606.31/7.0 TV Safari/537.36',
      platform: 'Linux armv7l',
      vendor: 'Google Inc.',
      uaDataVer: '94',
      uaDataFull: '94.0.4606.31',
      osVer: '7.0',
      platformVersion: '7.0.0',
      model: 'SMART-TV',
      arch: 'arm',
      chPlatform: 'Linux',
      brands: [
        { brand: 'Chromium', version: '94' },
        { brand: 'Not-A.Brand', version: '99' }
      ],
      fullList: [{ brand: 'Chromium', version: '94.0.4606.31' }]
    },
    edge_desktop: {
      ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
      platform: 'Win32',
      vendor: 'Google Inc.',
      uaDataVer: '131',
      uaDataFull: '131.0.0.0',
      osVer: '10.0',
      platformVersion: '10.0.0',
      model: '',
      arch: 'x86',
      chPlatform: 'Windows',
      brands: [
        { brand: 'Microsoft Edge', version: '131' },
        { brand: 'Chromium', version: '131' },
        { brand: 'Not_A Brand', version: '24' }
      ],
      fullList: [
        { brand: 'Microsoft Edge', version: '131.0.0.0' },
        { brand: 'Chromium', version: '131.0.0.0' }
      ]
    },
    samsung_hub_2022: {
      ua: 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 8.0) AppleWebKit/537.36 (KHTML, like Gecko) 120.0.6099.5/8.0 TV Safari/537.36',
      platform: 'Linux armv7l',
      vendor: 'Google Inc.',
      uaDataVer: '120',
      uaDataFull: '120.0.6099.5',
      osVer: '8.0',
      platformVersion: '8.0.0',
      model: 'SMART-TV-2022',
      arch: 'arm',
      chPlatform: 'Linux',
      brands: [
        { brand: 'Chromium', version: '120' },
        { brand: 'Not-A.Brand', version: '99' }
      ],
      fullList: [{ brand: 'Chromium', version: '120.0.6099.5' }]
    },
    xbox_one: {
      ua: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; Xbox; Xbox One) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edge/44.18363.8131',
      platform: 'Win32',
      vendor: 'Microsoft Corporation',
      uaDataVer: '131',
      uaDataFull: '131.0.0.0',
      osVer: '10.0',
      platformVersion: '10.0.0',
      model: 'Xbox One',
      arch: 'x86',
      chPlatform: 'Windows',
      brands: [
        { brand: 'Microsoft Edge', version: '131' },
        { brand: 'Chromium', version: '131' },
        { brand: 'Not_A Brand', version: '24' }
      ],
      fullList: [
        { brand: 'Microsoft Edge', version: '131.0.0.0' },
        { brand: 'Chromium', version: '131.0.0.0' }
      ]
    }
  };

  const navProto = (typeof navigator !== 'undefined' && Object.getPrototypeOf(navigator)) || null;
  const origNavDescs = {};
  if (navProto) {
    ['userAgent', 'appVersion', 'platform', 'vendor', 'userAgentData'].forEach((prop) => {
      try {
        origNavDescs[prop] = Object.getOwnPropertyDescriptor(navProto, prop) || null;
      } catch (_) {
        origNavDescs[prop] = null;
      }
    });
  }

  function applyNavigatorSpoof() {
    if (!navProto) return;
    const key = config.enabled
      ? ((config.experimentalSpoof && config.experimentalSpoof !== 'off') ? config.experimentalSpoof : config.uaSpoof)
      : 'off';
    const profile = TIZEN_PROFILES[key];

    if (!profile) {
      // Pulihkan deskriptor asli bila spoof dimatikan
      Object.keys(origNavDescs).forEach((prop) => {
        try {
          if (origNavDescs[prop]) {
            Object.defineProperty(navProto, prop, origNavDescs[prop]);
          }
        } catch (_) {}
      });
      return;
    }

    const def = (prop, getter) => {
      try {
        Object.defineProperty(navProto, prop, {
          get: getter,
          configurable: true
        });
      } catch (_) {}
    };

    const appVer = profile.ua.replace(/^Mozilla\//, '');
    const fakeUaData = {
      brands: profile.brands,
      mobile: false,
      platform: profile.chPlatform,
      getHighEntropyValues: async (hints) => {
        const res = {
          brands: profile.brands,
          mobile: false,
          platform: profile.chPlatform
        };
        if (Array.isArray(hints)) {
          for (let i = 0; i < hints.length; i++) {
            const h = hints[i];
            if (h === 'architecture') res.architecture = profile.arch;
            else if (h === 'bitness') res.bitness = '64';
            else if (h === 'model') res.model = profile.model;
            else if (h === 'platformVersion') res.platformVersion = profile.platformVersion;
            else if (h === 'uaFullVersion') res.uaFullVersion = profile.uaDataFull;
            else if (h === 'fullVersionList') res.fullVersionList = profile.fullList;
          }
        }
        return res;
      },
      toJSON: () => ({
        brands: profile.brands,
        mobile: false,
        platform: profile.chPlatform
      })
    };

    def('userAgent', () => profile.ua);
    def('appVersion', () => appVer);
    def('platform', () => profile.platform);
    def('vendor', () => profile.vendor);
    def('userAgentData', () => fakeUaData);
  }

  applyNavigatorSpoof();

  const peerConnections = new Set();
  let activeVideo = null;
  let glCanvas = null;
  let rafId = 0;
  let vfcHandle = 0;
  let vfcVideo = null;
  let lastRenderTime = 0;
  let lastVideoTime = -1;
  let forceNextRedraw = true;
  let wakeLockSentinel = null;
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

  let prevBytes = 0;
  let prevStatsTs = 0;
  let prevLost = 0;
  let prevRecv = 0;
  let glFrameCount = 0;
  let glFpsWindowStart = performance.now();
  let adaptiveCapBps = 0;
  let autoFsAttempted = false;
  let lastTrackedVideo = null;

  const watchdog = {
    state: 'ok',          // 'ok' | 'degraded_1p' | 'degraded' | 'bypassed'
    stallStreak: 0,
    lastFrameTs: 0,
    lastCheckTs: 0,
    lastAutoSwitchTs: 0
  };

  const glState = {
    gl: null,
    isWebGL2: false,
    prog: null,
    vbo: null,
    videoTex: null,
    fbo: null,
    fboTex: null,
    fboW: 0,
    fboH: 0,
    texW: 0,
    texH: 0,
    maxTexSize: 4096,
    uniforms: {},
    attribs: {},
    contextLost: false,
    renderedFirstFrame: false,
    uvScaleX: 1.0,
    uvScaleY: 1.0
  };

  function postToBridge(type, payload) {
    try {
      window.postMessage(
        Object.assign({ source: MSG_SOURCE_INJECT, type }, payload || {}),
        '*'
      );
    } catch (_) {}
  }

  function isPlayRoute() {
    const host = (location.hostname || '').toLowerCase();
    const path = (location.pathname || '').toLowerCase();
    return host === 'play.xbox.com' || path.includes('/play');
  }

  function saveBootCache() {
    try {
      if (!window.localStorage) return;
      window.localStorage.setItem(
        BOOT_CACHE_KEY,
        JSON.stringify({
          enabled: Boolean(config.enabled),
          uaSpoof: config.uaSpoof || 'tizen',
          experimentalSpoof: config.experimentalSpoof || 'off',
          lock1080p: Boolean(config.lock1080p),
          targetResolution: config.targetResolution || '1080p'
        })
      );
    } catch (_) {}
  }

  function getColorModeInt() {
    const cp = config.colorProfile || 'auto';
    if (cp === 'normal') return 0;
    if (cp === 'clarity') return 1;
    if (cp === 'bright') return 2;
    if (cp === 'vivid') return 3;
    // 'auto' → subtle clarity boost saat stream aktif
    return 1;
  }

  function getDesiredDims() {
    if (config.targetResolution === '1440p') return { w: 2560, h: 1440 };
    if (config.targetResolution === '720p' && !config.lock1080p) return { w: 1280, h: 720 };
    return { w: 1920, h: 1080 };
  }

  /* =========================================================
   * 1. ZERO-BLUR, ZEN MODE, VIDEO FIT & TOUCH LOCK CSS
   * ========================================================= */
  const PERF_STYLE_ID = 'xnc-zero-blur-style';
  const ZEN_STYLE_ID = 'xnc-zen-mode-style';
  const FIT_STYLE_ID = 'xnc-video-fit-style';
  const TOUCH_STYLE_ID = 'xnc-touch-lock-style';

  function syncInjectedStyles() {
    const head = document.head || document.documentElement;
    if (!head) return;

    // Zero-Blur CSS override
    let perfEl = document.getElementById(PERF_STYLE_ID);
    const wantPerf = Boolean(config.enabled && config.performanceBoost && isPlayRoute());
    if (wantPerf && !perfEl) {
      perfEl = document.createElement('style');
      perfEl.id = PERF_STYLE_ID;
      perfEl.textContent = `
        html, body, body * {
          backdrop-filter: none !important;
          -webkit-backdrop-filter: none !important;
        }
        [class*="Header"], [class*="Footer"], [class*="Overlay"], [class*="Dialog"], [class*="Modal"] {
          box-shadow: none !important;
          text-shadow: none !important;
        }
      `;
      head.appendChild(perfEl);
    } else if (!wantPerf && perfEl) {
      perfEl.remove();
    }

    // Zen Mode CSS (menyembunyikan header/footer Xbox di /play + latar hitam bersih)
    let zenEl = document.getElementById(ZEN_STYLE_ID);
    const wantZen = Boolean(config.enabled && config.zenMode && isPlayRoute());
    if (wantZen && !zenEl) {
      zenEl = document.createElement('style');
      zenEl.id = ZEN_STYLE_ID;
      zenEl.textContent = `
        header[role="banner"],
        [data-testid="Header"],
        [class*="Header-module__header"],
        footer[role="contentinfo"],
        [class*="Footer-module__footer"] {
          display: none !important;
        }
        html, body {
          background: #000000 !important;
          overflow: hidden !important;
        }
      `;
      head.appendChild(zenEl);
    } else if (!wantZen && zenEl) {
      zenEl.remove();
    }

    // Video Fit & Native Color Filter Fallback
    let fitEl = document.getElementById(FIT_STYLE_ID);
    const wantFit = Boolean(config.enabled && isPlayRoute());
    if (wantFit && !fitEl) {
      fitEl = document.createElement('style');
      fitEl.id = FIT_STYLE_ID;
      fitEl.textContent = `
        video[data-xnc-fit="contain"] {
          object-fit: contain !important;
        }
        video[data-xnc-fit="cover"] {
          position: fixed !important;
          inset: 0 !important;
          width: 100vw !important;
          height: 100vh !important;
          max-width: none !important;
          max-height: none !important;
          margin: 0 !important;
          object-fit: cover !important;
        }
        video[data-xnc-fit="fill"] {
          position: fixed !important;
          inset: 0 !important;
          width: 100vw !important;
          height: 100vh !important;
          max-width: none !important;
          max-height: none !important;
          margin: 0 !important;
          object-fit: fill !important;
        }
        video[data-xnc-color="auto"] {
          filter: contrast(1.06) saturate(1.05) brightness(1.02) !important;
        }
        video[data-xnc-color="clarity"] {
          filter: contrast(1.09) saturate(1.09) brightness(1.03) !important;
        }
        video[data-xnc-color="bright"] {
          filter: brightness(1.18) contrast(1.07) saturate(1.06) !important;
        }
        video[data-xnc-color="vivid"] {
          filter: contrast(1.14) saturate(1.24) brightness(1.04) !important;
        }
      `;
      head.appendChild(fitEl);
    } else if (!wantFit && fitEl) {
      fitEl.remove();
    }

    // Touch Lock / Anti-Zoom
    let touchEl = document.getElementById(TOUCH_STYLE_ID);
    const wantTouch = Boolean(config.enabled && config.lockTouchGestures && isPlayRoute());
    if (wantTouch && !touchEl) {
      touchEl = document.createElement('style');
      touchEl.id = TOUCH_STYLE_ID;
      touchEl.textContent = `
        html, body, video, canvas.xnc-gl-canvas {
          touch-action: none !important;
          user-select: none !important;
          -webkit-user-select: none !important;
          -webkit-touch-callout: none !important;
        }
      `;
      head.appendChild(touchEl);
    } else if (!wantTouch && touchEl) {
      touchEl.remove();
    }
  }

  function applyVideoAttributes(video, glActive) {
    if (!video) return;
    if (!config.enabled || !isPlayRoute()) {
      video.removeAttribute('data-xnc-fit');
      video.removeAttribute('data-xnc-color');
      return;
    }
    video.setAttribute('data-xnc-fit', config.videoFit || 'contain');
    // Hindari double filter CSS saat shader WebGL sudah menangani profil warna
    if (glActive) {
      video.removeAttribute('data-xnc-color');
    } else {
      const cp = config.colorProfile || 'auto';
      if (cp === 'normal') {
        video.removeAttribute('data-xnc-color');
      } else {
        video.setAttribute('data-xnc-color', cp);
      }
    }
  }

  // Blok contextmenu & pinch-zoom saat Anti-Zoom aktif (kecuali di dalam UI Shadow DOM)
  function isInsideXncUi(target) {
    return Boolean(
      target &&
      target.closest &&
      (target.closest('#xnc-shadow-host') || (target.id === 'xnc-shadow-host'))
    );
  }

  document.addEventListener('contextmenu', (ev) => {
    if (!config.enabled || !config.lockTouchGestures || !isPlayRoute()) return;
    if (isInsideXncUi(ev.target)) return;
    if (ev.target && (ev.target.tagName === 'VIDEO' || ev.target.classList?.contains('xnc-gl-canvas'))) {
      ev.preventDefault();
    }
  }, { passive: false });

  document.addEventListener('touchmove', (ev) => {
    if (!config.enabled || !config.lockTouchGestures || !isPlayRoute()) return;
    if (isInsideXncUi(ev.target)) return;
    if (ev.touches && ev.touches.length > 1) {
      ev.preventDefault();
    }
  }, { passive: false });

  /* =========================================================
   * 2. SCREEN WAKE LOCK
   * ========================================================= */
  async function syncWakeLock() {
    const want = Boolean(
      config.enabled &&
      config.keepAwake &&
      isPlayRoute() &&
      document.visibilityState === 'visible' &&
      navigator.wakeLock &&
      typeof navigator.wakeLock.request === 'function'
    );
    if (want) {
      if (wakeLockSentinel && !wakeLockSentinel.released) return;
      try {
        const s = await navigator.wakeLock.request('screen');
        wakeLockSentinel = s;
        s.addEventListener('release', () => {
          if (wakeLockSentinel === s) wakeLockSentinel = null;
        });
      } catch (_) {}
    } else if (wakeLockSentinel) {
      const s = wakeLockSentinel;
      wakeLockSentinel = null;
      try { await s.release(); } catch (_) {}
    }
  }

  document.addEventListener('visibilitychange', () => {
    syncWakeLock().catch(() => undefined);
  });

  /* =========================================================
   * 3. MEDIACAPABILITIES & FETCH/XHR PATCH (x-ms-device-info)
   * ========================================================= */
  if (navigator.mediaCapabilities && typeof navigator.mediaCapabilities.decodingInfo === 'function') {
    const origDecodingInfo = navigator.mediaCapabilities.decodingInfo.bind(navigator.mediaCapabilities);
    navigator.mediaCapabilities.decodingInfo = async function (mcConfig) {
      const res = await origDecodingInfo(mcConfig);
      if (!config.enabled || !mcConfig || !mcConfig.video) return res;

      const ct = String(mcConfig.video.contentType || '').toLowerCase();
      const wanted = config.codec;
      const isWanted =
        (wanted === 'hevc' && (ct.includes('hvc1') || ct.includes('hev1') || ct.includes('hevc'))) ||
        (wanted === 'av1' && ct.includes('av01')) ||
        (wanted === 'vp9' && ct.includes('vp09')) ||
        (wanted === 'h264' && ct.includes('avc1'));

      if (isWanted || (config.lock1080p && (mcConfig.video.height >= 1080 || mcConfig.video.width >= 1920))) {
        return Object.assign({}, res, {
          supported: true,
          smooth: true,
          powerEfficient: true
        });
      }
      return res;
    };
  }

  function patchDeviceInfoJson(rawVal) {
    if (!config.enabled) return rawVal;
    const expKey = config.experimentalSpoof || 'off';
    const isHub2022 = expKey === 'samsung_hub_2022';
    const isXboxOne = expKey === 'xbox_one';
    const isTizen = !isXboxOne && (isHub2022 || config.uaSpoof === 'tizen' || config.uaSpoof === 'tizen7');
    if (!isTizen && !isXboxOne && !config.lock1080p) return rawVal;

    try {
      const obj = JSON.parse(rawVal);
      if (!obj || typeof obj !== 'object') return rawVal;
      if (!obj.dev || typeof obj.dev !== 'object') obj.dev = {};

      if (isHub2022) {
        obj.dev.hw = Object.assign({}, obj.dev.hw || {}, {
          make: 'Samsung',
          model: 'SMART-TV-2022',
          firmwareVersion: '2020'
        });
        obj.dev.os = Object.assign({}, obj.dev.os || {}, {
          name: 'tizen',
          platform: 'tizen',
          ver: '8.0',
          firmware: 'T-PTMDEUC-2020.0'
        });
      } else if (isXboxOne) {
        obj.dev.hw = Object.assign({}, obj.dev.hw || {}, {
          make: 'Microsoft',
          model: 'Xbox One'
        });
        obj.dev.os = Object.assign({}, obj.dev.os || {}, {
          name: 'xbox',
          platform: 'xboxone',
          ver: '10.0.19041'
        });
      } else if (isTizen) {
        const prof = TIZEN_PROFILES[config.uaSpoof] || TIZEN_PROFILES.tizen;
        obj.dev.hw = Object.assign({}, obj.dev.hw || {}, { make: 'Samsung', model: 'SMART-TV' });
        obj.dev.os = Object.assign({}, obj.dev.os || {}, { name: 'tizen', platform: 'tizen', ver: prof.osVer });
      }

      if (config.lock1080p) {
        const desired = getDesiredDims();
        const disp = obj.dev.displayInfo && typeof obj.dev.displayInfo === 'object' ? obj.dev.displayInfo : {};
        const dims = disp.dimensions && typeof disp.dimensions === 'object' ? disp.dimensions : {};
        const curW = Number(dims.widthInPixels) || 0;
        const curH = Number(dims.heightInPixels) || 0;
        obj.dev.displayInfo = Object.assign({}, disp, {
          dimensions: Object.assign({}, dims, {
            widthInPixels: Math.max(desired.w, curW),
            heightInPixels: Math.max(desired.h, curH)
          })
        });
      }

      return JSON.stringify(obj);
    } catch (_) {
      return rawVal;
    }
  }

  function isXboxGssvUrl(urlStr) {
    return /gssv-play-prod|xboxlive\.com|gamepass\.com/i.test(String(urlStr || ''));
  }

  if (typeof window.fetch === 'function') {
    const origFetch = window.fetch.bind(window);
    window.fetch = function (input, init) {
      if (!config.enabled) return origFetch(input, init);
      try {
        const urlStr = typeof input === 'string' ? input : (input && input.url ? input.url : '');
        let finalInput = input;
        let finalInit = init;

        // 1) Patch header x-ms-device-info (Tizen & 1080p/1440p)
        if (isXboxGssvUrl(urlStr) && (config.experimentalSpoof !== 'off' || config.uaSpoof === 'tizen' || config.uaSpoof === 'tizen7' || config.lock1080p)) {
          const baseHeaders = init && init.headers
            ? new Headers(init.headers)
            : (typeof Request !== 'undefined' && input instanceof Request ? new Headers(input.headers) : null);
          if (baseHeaders && baseHeaders.has('x-ms-device-info')) {
            baseHeaders.set('x-ms-device-info', patchDeviceInfoJson(baseHeaders.get('x-ms-device-info')));
            if (typeof Request !== 'undefined' && input instanceof Request) {
              finalInput = new Request(input, Object.assign({}, init || {}, { headers: baseHeaders }));
              finalInit = undefined;
            } else {
              finalInit = Object.assign({}, init || {}, { headers: baseHeaders });
            }
          }
        }

        // 2) Patch body osName pada /sessions/(cloud|home)/play bila Tizen aktif
        if (
          finalInit &&
          typeof finalInit.body === 'string' &&
          (config.experimentalSpoof === 'samsung_hub_2022' || config.experimentalSpoof === 'xbox_one' || config.uaSpoof === 'tizen' || config.uaSpoof === 'tizen7') &&
          /\/sessions\/(cloud|home)\/play/i.test(urlStr)
        ) {
          try {
            const payload = JSON.parse(finalInit.body);
            if (payload && payload.settings) {
              payload.settings.osName = config.experimentalSpoof === 'xbox_one' ? 'xbox' : 'tizen';
              if (config.experimentalSpoof === 'samsung_hub_2022') {
                payload.settings.deviceModel = 'SMART-TV-2022';
                payload.settings.firmwareVersion = '2020';
              } else if (config.experimentalSpoof === 'xbox_one') {
                payload.settings.deviceModel = 'Xbox One';
              }
              finalInit = Object.assign({}, finalInit, { body: JSON.stringify(payload) });
            }
          } catch (_) {}
        }

        return finalInit === undefined ? origFetch(finalInput) : origFetch(finalInput, finalInit);
      } catch (_) {}
      return origFetch(input, init);
    };
  }

  if (typeof XMLHttpRequest !== 'undefined' && XMLHttpRequest.prototype && XMLHttpRequest.prototype.setRequestHeader) {
    const origSetHeader = XMLHttpRequest.prototype.setRequestHeader;
    XMLHttpRequest.prototype.setRequestHeader = function (name, value) {
      if (config.enabled && String(name).toLowerCase() === 'x-ms-device-info') {
        return origSetHeader.call(this, name, patchDeviceInfoJson(String(value)));
      }
      return origSetHeader.call(this, name, value);
    };
  }

  /* =========================================================
   * 4. WEBRTC HOOK: CODEC, BITRATE, FPS & JITTER BUFFER
   * ========================================================= */
  function parseVideoSectionCodecs(lines, startIdx, endIdx) {
    const codecMap = new Map();
    const rtxMap = new Map();

    for (let i = startIdx; i < endIdx; i++) {
      const m = lines[i].match(/^a=rtpmap:(\d+)\s+([^/\s]+)\/(\d+)/i);
      if (m) {
        const pt = m[1];
        const name = m[2].toUpperCase();
        codecMap.set(pt, { pt, name, fmtp: '' });
      }
    }
    for (let i = startIdx; i < endIdx; i++) {
      const m = lines[i].match(/^a=fmtp:(\d+)\s+(.+)/i);
      if (m) {
        const pt = m[1];
        const params = m[2];
        if (codecMap.has(pt)) {
          const entry = codecMap.get(pt);
          entry.fmtp = params;
          if (entry.name === 'RTX') {
            const apt = params.match(/apt=(\d+)/i);
            if (apt) rtxMap.set(apt[1], pt);
          }
        }
      }
    }
    return { codecMap, rtxMap };
  }

  function matchesTargetCodec(entry, targetCodec, profile) {
    if (!entry) return false;
    if (targetCodec === 'hevc' || targetCodec === 'h265') {
      return entry.name === 'H265' || entry.name === 'HEVC';
    }
    if (targetCodec === 'av1') return entry.name === 'AV1' || entry.name === 'AV1X';
    if (targetCodec === 'vp9') return entry.name === 'VP9';
    if (targetCodec === 'h264') {
      if (entry.name !== 'H264') return false;
      if (profile === 'high') return /profile-level-id=6400/i.test(entry.fmtp);
      if (profile === 'main') return /profile-level-id=4d00/i.test(entry.fmtp);
      if (profile === 'baseline') return /profile-level-id=42e0/i.test(entry.fmtp);
      return true;
    }
    return false;
  }

  function rewriteVideoSdp(sdp) {
    if (!config.enabled || typeof sdp !== 'string' || !sdp.includes('m=video')) return sdp;

    const eol = sdp.includes('\r\n') ? '\r\n' : '\n';
    const lines = sdp.split(/\r?\n/);

    let mStart = -1;
    let mEnd = lines.length;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].startsWith('m=video ')) {
        mStart = i;
        for (let j = i + 1; j < lines.length; j++) {
          if (lines[j].startsWith('m=')) {
            mEnd = j;
            break;
          }
        }
        break;
      }
    }
    if (mStart < 0) return sdp;

    const headerParts = lines[mStart].trim().split(/\s+/);
    if (headerParts.length < 4) return sdp;
    const prefix = headerParts.slice(0, 3);
    const pts = headerParts.slice(3);

    const { codecMap, rtxMap } = parseVideoSectionCodecs(lines, mStart + 1, mEnd);

    // Reorder codec prioritas + RTX pasangan
    if (config.codec && config.codec !== 'auto') {
      const preferred = [];
      const preferredSet = new Set();

      for (let i = 0; i < pts.length; i++) {
        const pt = pts[i];
        const info = codecMap.get(pt);
        if (matchesTargetCodec(info, config.codec, config.codecProfile)) {
          preferred.push(pt);
          preferredSet.add(pt);
          const rtx = rtxMap.get(pt);
          if (rtx && pts.includes(rtx) && !preferredSet.has(rtx)) {
            preferred.push(rtx);
            preferredSet.add(rtx);
          }
        }
      }

      // Fallback H.264 bila profil spesifik tidak tersedia
      if (preferred.length === 0 && config.codec === 'h264' && config.codecProfile !== 'auto') {
        for (let i = 0; i < pts.length; i++) {
          const pt = pts[i];
          const info = codecMap.get(pt);
          if (matchesTargetCodec(info, 'h264', 'auto')) {
            preferred.push(pt);
            preferredSet.add(pt);
            const rtx = rtxMap.get(pt);
            if (rtx && pts.includes(rtx) && !preferredSet.has(rtx)) {
              preferred.push(rtx);
              preferredSet.add(rtx);
            }
          }
        }
      }

      if (preferred.length > 0) {
        const rest = pts.filter((p) => !preferredSet.has(p));
        lines[mStart] = prefix.concat(preferred, rest).join(' ');
      }
    }

    // Sisipkan/ganti batas bitrate b=AS & b=TIAS dan max-fr / x-google-* bitrate hints
    const targetMbps = Number(config.maxBitrateMbps) || 0;
    const minKbps = targetMbps > 0 ? Math.max(500, Math.round(targetMbps * 1000 * 0.5)) : 0;
    const maxKbps = targetMbps > 0 ? Math.round(targetMbps * 1000) : 0;

    const rebuilt = [];
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (i > mStart && i < mEnd && targetMbps > 0 && /^b=(AS|TIAS):/i.test(line)) {
        continue;
      }
      if (i > mStart && i < mEnd && targetMbps > 0 && /^a=fmtp:(\d+)\s+/i.test(line)) {
        const m = line.match(/^a=fmtp:(\d+)\s+(.+)/i);
        const pt = m[1];
        const entry = codecMap.get(pt);
        if (entry && entry.name !== 'RTX' && entry.name !== 'RED' && entry.name !== 'ULPFEC') {
          let params = m[2]
            .replace(/;?\s*x-google-(start|min|max)-bitrate=\d+/gi, '')
            .replace(/;?\s*max-fr=\d+/gi, '')
            .trim();
          const extras = [
            'x-google-max-bitrate=' + maxKbps,
            'x-google-min-bitrate=' + minKbps,
            'x-google-start-bitrate=' + Math.round(maxKbps * 0.75)
          ];
          if (config.targetFps === 30 || config.targetFps === 60) {
            extras.push('max-fr=' + config.targetFps);
          }
          rebuilt.push('a=fmtp:' + pt + ' ' + (params ? params + ';' : '') + extras.join(';'));
          continue;
        }
      }
      rebuilt.push(line);
      if (i === mStart && targetMbps > 0) {
        rebuilt.push('b=AS:' + maxKbps);
        rebuilt.push('b=TIAS:' + (maxKbps * 1000));
      }
    }

    return rebuilt.join(eol);
  }

  function getJitterTargetSeconds(mode) {
    if (mode === 'low_latency') return 0.01;
    if (mode === 'balanced') return 0.035;
    if (mode === 'stable') return 0.08;
    return null;
  }

  function applyReceiverJitterBuffer(pc) {
    if (!pc || typeof pc.getReceivers !== 'function') return;
    const target = config.enabled ? getJitterTargetSeconds(config.jitterBufferMode) : null;
    try {
      pc.getReceivers().forEach((rx) => {
        if (!rx || !rx.track || rx.track.kind !== 'video') return;
        if ('jitterBufferTarget' in rx) {
          rx.jitterBufferTarget = target === null ? null : Math.round(target * 1000);
        }
        if ('playoutDelayHint' in rx) {
          rx.playoutDelayHint = target;
        }
      });
    } catch (_) {}
  }

  function applySenderBitrate(pc) {
    if (!pc || typeof pc.getSenders !== 'function') return;
    const rawMbps = Number(config.maxBitrateMbps) || 0;
    const maxBps = adaptiveCapBps > 0 && rawMbps > 0
      ? Math.min(rawMbps * 1e6, adaptiveCapBps)
      : (rawMbps > 0 ? rawMbps * 1e6 : 0);

    pc.getSenders().forEach((tx) => {
      if (!tx || !tx.track || tx.track.kind !== 'video') return;
      if (typeof tx.getParameters !== 'function' || typeof tx.setParameters !== 'function') return;
      try {
        const params = tx.getParameters();
        if (!params || !Array.isArray(params.encodings) || !params.encodings.length) return;
        params.encodings.forEach((enc) => {
          if (config.enabled && maxBps > 0) enc.maxBitrate = Math.round(maxBps);
          else delete enc.maxBitrate;
          if (config.enabled && (config.targetFps === 30 || config.targetFps === 60)) {
            enc.maxFramerate = config.targetFps;
          }
        });
        tx.setParameters(params).catch(() => undefined);
      } catch (_) {}
    });
  }

  function patchRTCPeerConnection() {
    const OrigPC = window.RTCPeerConnection;
    if (!OrigPC || OrigPC.__xncPatched) return;

    function WrappedPC(pcConfig, constraints) {
      const pc = arguments.length >= 2
        ? new OrigPC(pcConfig, constraints)
        : new OrigPC(pcConfig);
      peerConnections.add(pc);

      pc.addEventListener('connectionstatechange', () => {
        if (pc.connectionState === 'closed' || pc.connectionState === 'failed') {
          peerConnections.delete(pc);
        }
        if (pc.connectionState === 'connected') {
          applyReceiverJitterBuffer(pc);
          applySenderBitrate(pc);
        }
      });

      pc.addEventListener('track', (ev) => {
        if (ev.track && ev.track.kind === 'video') {
          setTimeout(() => applyReceiverJitterBuffer(pc), 300);
        }
      });

      const origSetRemote = pc.setRemoteDescription.bind(pc);
      pc.setRemoteDescription = async function (desc) {
        if (config.enabled && desc && desc.sdp && desc.type === 'offer') {
          try {
            const patched = rewriteVideoSdp(desc.sdp);
            desc = new RTCSessionDescription({ type: desc.type, sdp: patched });
          } catch (_) {}
        }
        const out = await origSetRemote(desc);
        applyReceiverJitterBuffer(pc);
        return out;
      };

      const origSetLocal = pc.setLocalDescription.bind(pc);
      pc.setLocalDescription = async function (desc) {
        if (config.enabled && desc && desc.sdp && (desc.type === 'offer' || desc.type === 'answer')) {
          try {
            const patched = rewriteVideoSdp(desc.sdp);
            desc = new RTCSessionDescription({ type: desc.type, sdp: patched });
          } catch (_) {}
        }
        const out = await origSetLocal(desc);
        applyReceiverJitterBuffer(pc);
        applySenderBitrate(pc);
        return out;
      };

      return pc;
    }

    WrappedPC.prototype = OrigPC.prototype;
    Object.setPrototypeOf(WrappedPC, OrigPC);
    WrappedPC.__xncPatched = true;
    window.RTCPeerConnection = WrappedPC;
  }

  patchRTCPeerConnection();

  /* =========================================================
   * 5. WEBGL2-FIRST (TRUE FALLBACK -> WEBGL1) SHADER PIPELINE
   * ========================================================= */
  const VERT_300 = `#version 300 es
precision highp float;
in vec2 a_pos;
uniform float u_flipY;
uniform vec2 u_uvScale;
out vec2 v_uv;
void main() {
  float uy = mix(0.5 + a_pos.y * 0.5, 0.5 - a_pos.y * 0.5, u_flipY);
  v_uv = vec2(
    0.5 + (a_pos.x * 0.5) * u_uvScale.x,
    0.5 + (uy - 0.5) * u_uvScale.y
  );
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

  const FRAG_300 = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_texSize;
uniform vec2 u_texelSize;
uniform int u_mode;
uniform float u_sharpness;
uniform int u_doUpscale;
uniform int u_doSharpen;
uniform int u_colorMode;
out vec4 outColor;

vec3 sampleCatmullRom(vec2 uv) {
  vec2 pos = uv * u_texSize - 0.5;
  vec2 f = fract(pos);
  vec2 base = floor(pos);
  vec2 f2 = f * f;
  vec2 f3 = f2 * f;

  vec2 w0 = f2 - 0.5 * (f3 + f);
  vec2 w1 = 1.5 * f3 - 2.5 * f2 + 1.0;
  vec2 w3 = 0.5 * (f3 - f2);
  vec2 w2 = 1.0 - w0 - w1 - w3;

  vec2 w12 = w1 + w2;
  vec2 t0 = (base - 0.5) * u_texelSize;
  vec2 t3 = (base + 2.5) * u_texelSize;
  vec2 t12 = (base + 0.5 + w2 / max(w12, vec2(0.0001))) * u_texelSize;

  vec3 res = vec3(0.0);
  res += texture(u_tex, vec2(t12.x, t0.y)).rgb * (w12.x * w0.y);
  res += texture(u_tex, vec2(t0.x, t12.y)).rgb * (w0.x * w12.y);
  res += texture(u_tex, vec2(t12.x, t12.y)).rgb * (w12.x * w12.y);
  res += texture(u_tex, vec2(t3.x, t12.y)).rgb * (w3.x * w12.y);
  res += texture(u_tex, vec2(t12.x, t3.y)).rgb * (w12.x * w3.y);

  float wSum = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  return clamp(res / max(wSum, 0.0001), 0.0, 1.0);
}

vec3 sampleEasuLite(vec2 uv) {
  vec2 tx = vec2(u_texelSize.x, 0.0);
  vec2 ty = vec2(0.0, u_texelSize.y);
  vec3 c = texture(u_tex, uv).rgb;
  vec3 n = texture(u_tex, uv - ty).rgb;
  vec3 s = texture(u_tex, uv + ty).rgb;
  vec3 w = texture(u_tex, uv - tx).rgb;
  vec3 e = texture(u_tex, uv + tx).rgb;

  vec3 lumaW = vec3(0.299, 0.587, 0.114);
  float lN = dot(n, lumaW);
  float lS = dot(s, lumaW);
  float lW = dot(w, lumaW);
  float lE = dot(e, lumaW);

  float gradH = abs(lE - lW);
  float gradV = abs(lS - lN);
  float weightH = 1.0 / (0.04 + gradH);
  float weightV = 1.0 / (0.04 + gradV);
  vec3 dirSample = ((w + e) * 0.5 * weightH + (n + s) * 0.5 * weightV) / (weightH + weightV);

  vec3 cr = sampleCatmullRom(uv);
  vec3 mn = min(c, min(min(n, s), min(w, e)));
  vec3 mx = max(c, max(max(n, s), max(w, e)));
  return clamp(mix(cr, dirSample, 0.25), mn, mx);
}

vec3 applyRcas(vec2 uv, vec3 baseColor, float strength) {
  if (strength <= 0.001) return baseColor;
  vec2 tx = vec2(u_texelSize.x, 0.0);
  vec2 ty = vec2(0.0, u_texelSize.y);
  vec3 n = texture(u_tex, uv - ty).rgb;
  vec3 s = texture(u_tex, uv + ty).rgb;
  vec3 w = texture(u_tex, uv - tx).rgb;
  vec3 e = texture(u_tex, uv + tx).rgb;

  vec3 mn = min(baseColor, min(min(n, s), min(w, e)));
  vec3 mx = max(baseColor, max(max(n, s), max(w, e)));
  vec3 lap = baseColor - 0.25 * (n + s + w + e);
  float k = strength * 1.15;
  return clamp(baseColor + lap * k, mn, mx);
}

vec3 applyColorProfile(vec3 c, int mode) {
  if (mode == 0) return c;
  float luma = dot(c, vec3(0.299, 0.587, 0.114));
  if (mode == 1) {
    // Clarity
    c = (c - 0.5) * 1.08 + 0.5;
    c = mix(vec3(luma), c, 1.08);
    c *= 1.02;
  } else if (mode == 2) {
    // Terang Malam (angkat bayangan gelap tanpa clipping ekstrem)
    c = pow(max(c, vec3(0.0001)), vec3(0.88));
    c = (c - 0.5) * 1.07 + 0.5;
    c = mix(vec3(luma), c, 1.06);
    c *= 1.05;
  } else if (mode == 3) {
    // Vivid
    c = (c - 0.5) * 1.14 + 0.5;
    c = mix(vec3(luma), c, 1.24);
    c *= 1.04;
  }
  return clamp(c, 0.0, 1.0);
}

void main() {
  vec3 color;
  if (u_doUpscale == 1) {
    if (u_mode == 1) color = sampleCatmullRom(v_uv);
    else if (u_mode == 2) color = sampleEasuLite(v_uv);
    else color = texture(u_tex, v_uv).rgb;
  } else {
    color = texture(u_tex, v_uv).rgb;
  }
  if (u_doSharpen == 1) {
    color = applyRcas(v_uv, color, u_sharpness);
  }
  color = applyColorProfile(color, u_colorMode);
  outColor = vec4(color, 1.0);
}`;

  const VERT_100 = `
precision highp float;
attribute vec2 a_pos;
uniform float u_flipY;
uniform vec2 u_uvScale;
varying vec2 v_uv;
void main() {
  float uy = mix(0.5 + a_pos.y * 0.5, 0.5 - a_pos.y * 0.5, u_flipY);
  v_uv = vec2(
    0.5 + (a_pos.x * 0.5) * u_uvScale.x,
    0.5 + (uy - 0.5) * u_uvScale.y
  );
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

  const FRAG_100 = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 v_uv;
uniform sampler2D u_tex;
uniform vec2 u_texSize;
uniform vec2 u_texelSize;
uniform int u_mode;
uniform float u_sharpness;
uniform int u_doUpscale;
uniform int u_doSharpen;
uniform int u_colorMode;

vec3 sampleCatmullRom(vec2 uv) {
  vec2 pos = uv * u_texSize - 0.5;
  vec2 f = fract(pos);
  vec2 base = floor(pos);
  vec2 f2 = f * f;
  vec2 f3 = f2 * f;

  vec2 w0 = f2 - 0.5 * (f3 + f);
  vec2 w1 = 1.5 * f3 - 2.5 * f2 + 1.0;
  vec2 w3 = 0.5 * (f3 - f2);
  vec2 w2 = 1.0 - w0 - w1 - w3;

  vec2 w12 = w1 + w2;
  vec2 t0 = (base - 0.5) * u_texelSize;
  vec2 t3 = (base + 2.5) * u_texelSize;
  vec2 t12 = (base + 0.5 + w2 / max(w12, vec2(0.0001))) * u_texelSize;

  vec3 res = vec3(0.0);
  res += texture2D(u_tex, vec2(t12.x, t0.y)).rgb * (w12.x * w0.y);
  res += texture2D(u_tex, vec2(t0.x, t12.y)).rgb * (w0.x * w12.y);
  res += texture2D(u_tex, vec2(t12.x, t12.y)).rgb * (w12.x * w12.y);
  res += texture2D(u_tex, vec2(t3.x, t12.y)).rgb * (w3.x * w12.y);
  res += texture2D(u_tex, vec2(t12.x, t3.y)).rgb * (w12.x * w3.y);

  float wSum = w12.x * w0.y + w0.x * w12.y + w12.x * w12.y + w3.x * w12.y + w12.x * w3.y;
  return clamp(res / max(wSum, 0.0001), 0.0, 1.0);
}

vec3 sampleEasuLite(vec2 uv) {
  vec2 tx = vec2(u_texelSize.x, 0.0);
  vec2 ty = vec2(0.0, u_texelSize.y);
  vec3 c = texture2D(u_tex, uv).rgb;
  vec3 n = texture2D(u_tex, uv - ty).rgb;
  vec3 s = texture2D(u_tex, uv + ty).rgb;
  vec3 w = texture2D(u_tex, uv - tx).rgb;
  vec3 e = texture2D(u_tex, uv + tx).rgb;

  vec3 lumaW = vec3(0.299, 0.587, 0.114);
  float lN = dot(n, lumaW);
  float lS = dot(s, lumaW);
  float lW = dot(w, lumaW);
  float lE = dot(e, lumaW);

  float gradH = abs(lE - lW);
  float gradV = abs(lS - lN);
  float weightH = 1.0 / (0.04 + gradH);
  float weightV = 1.0 / (0.04 + gradV);
  vec3 dirSample = ((w + e) * 0.5 * weightH + (n + s) * 0.5 * weightV) / (weightH + weightV);

  vec3 cr = sampleCatmullRom(uv);
  vec3 mn = min(c, min(min(n, s), min(w, e)));
  vec3 mx = max(c, max(max(n, s), max(w, e)));
  return clamp(mix(cr, dirSample, 0.25), mn, mx);
}

vec3 applyRcas(vec2 uv, vec3 baseColor, float strength) {
  if (strength <= 0.001) return baseColor;
  vec2 tx = vec2(u_texelSize.x, 0.0);
  vec2 ty = vec2(0.0, u_texelSize.y);
  vec3 n = texture2D(u_tex, uv - ty).rgb;
  vec3 s = texture2D(u_tex, uv + ty).rgb;
  vec3 w = texture2D(u_tex, uv - tx).rgb;
  vec3 e = texture2D(u_tex, uv + tx).rgb;

  vec3 mn = min(baseColor, min(min(n, s), min(w, e)));
  vec3 mx = max(baseColor, max(max(n, s), max(w, e)));
  vec3 lap = baseColor - 0.25 * (n + s + w + e);
  float k = strength * 1.15;
  return clamp(baseColor + lap * k, mn, mx);
}

vec3 applyColorProfile(vec3 c, int mode) {
  if (mode == 0) return c;
  float luma = dot(c, vec3(0.299, 0.587, 0.114));
  if (mode == 1) {
    c = (c - 0.5) * 1.08 + 0.5;
    c = mix(vec3(luma), c, 1.08);
    c *= 1.02;
  } else if (mode == 2) {
    c = pow(max(c, vec3(0.0001)), vec3(0.88));
    c = (c - 0.5) * 1.07 + 0.5;
    c = mix(vec3(luma), c, 1.06);
    c *= 1.05;
  } else if (mode == 3) {
    c = (c - 0.5) * 1.14 + 0.5;
    c = mix(vec3(luma), c, 1.24);
    c *= 1.04;
  }
  return clamp(c, 0.0, 1.0);
}

void main() {
  vec3 color;
  if (u_doUpscale == 1) {
    if (u_mode == 1) color = sampleCatmullRom(v_uv);
    else if (u_mode == 2) color = sampleEasuLite(v_uv);
    else color = texture2D(u_tex, v_uv).rgb;
  } else {
    color = texture2D(u_tex, v_uv).rgb;
  }
  if (u_doSharpen == 1) {
    color = applyRcas(v_uv, color, u_sharpness);
  }
  color = applyColorProfile(color, u_colorMode);
  gl_FragColor = vec4(color, 1.0);
}`;

  function compileShader(gl, type, src) {
    const s = gl.createShader(type);
    if (!s) return null;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      gl.deleteShader(s);
      return null;
    }
    return s;
  }

  function createProgram(gl, vsSrc, fsSrc) {
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return null;
    }
    const p = gl.createProgram();
    if (!p) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return null;
    }
    gl.attachShader(p, vs);
    gl.attachShader(p, fs);
    gl.linkProgram(p);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      gl.deleteProgram(p);
      return null;
    }
    return p;
  }

  function releaseFbo() {
    const gl = glState.gl;
    if (gl) {
      if (glState.fbo) try { gl.deleteFramebuffer(glState.fbo); } catch (_) {}
      if (glState.fboTex) try { gl.deleteTexture(glState.fboTex); } catch (_) {}
    }
    glState.fbo = null;
    glState.fboTex = null;
    glState.fboW = 0;
    glState.fboH = 0;
  }

  function destroyPipeline() {
    releaseFbo();
    const gl = glState.gl;
    if (gl) {
      if (glState.videoTex) try { gl.deleteTexture(glState.videoTex); } catch (_) {}
      if (glState.vbo) try { gl.deleteBuffer(glState.vbo); } catch (_) {}
      if (glState.prog) try { gl.deleteProgram(glState.prog); } catch (_) {}
    }
    glState.gl = null;
    glState.isWebGL2 = false;
    glState.prog = null;
    glState.vbo = null;
    glState.videoTex = null;
    glState.texW = 0;
    glState.texH = 0;
    glState.renderedFirstFrame = false;
    glState.contextLost = false;
    if (glCanvas && glCanvas.parentNode) {
      glCanvas.parentNode.removeChild(glCanvas);
    }
    glCanvas = null;
  }

  function createFreshCanvas() {
    const c = document.createElement('canvas');
    c.className = 'xnc-gl-canvas';
    c.style.cssText = [
      'position:fixed',
      'pointer-events:none',
      'left:0',
      'top:0',
      'width:0',
      'height:0',
      'z-index:0',
      'display:none'
    ].join(';');
    return c;
  }

  function mountCanvasNearVideo(video) {
    if (!glCanvas || !video) return;
    const targetParent = video.parentElement || document.fullscreenElement || document.body;
    if (!targetParent) return;
    if (glCanvas.parentNode !== targetParent || glCanvas.previousSibling !== video) {
      try {
        if (video.nextSibling) {
          targetParent.insertBefore(glCanvas, video.nextSibling);
        } else {
          targetParent.appendChild(glCanvas);
        }
      } catch (_) {
        (document.fullscreenElement || document.body).appendChild(glCanvas);
      }
    }
  }

  function initPipeline() {
    destroyPipeline();

    const attrs = {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance'
    };

    const order = config.preferWebGL2
      ? ['webgl2', 'webgl', 'experimental-webgl']
      : ['webgl', 'webgl2', 'experimental-webgl'];

    for (let i = 0; i < order.length; i++) {
      const ctxName = order[i];
      const candidate = createFreshCanvas();
      let ctx = null;
      let is2 = false;
      try {
        ctx = candidate.getContext(ctxName, attrs);
        is2 = Boolean(ctx && typeof WebGL2RenderingContext !== 'undefined' && ctx instanceof WebGL2RenderingContext);
      } catch (_) {
        ctx = null;
      }
      if (!ctx) continue;

      const prog = is2
        ? createProgram(ctx, VERT_300, FRAG_300)
        : createProgram(ctx, VERT_100, FRAG_100);

      if (!prog) {
        // True fallback: buang canvas lama dan coba versi WebGL berikutnya dengan canvas baru
        continue;
      }

      // Optimasi upload tekstur mobile (zero flip, zero premultiply, zero colorspace convert)
      try {
        ctx.pixelStorei(ctx.UNPACK_FLIP_Y_WEBGL, false);
        ctx.pixelStorei(ctx.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        if (ctx.UNPACK_COLORSPACE_CONVERSION_WEBGL) {
          ctx.pixelStorei(ctx.UNPACK_COLORSPACE_CONVERSION_WEBGL, ctx.NONE);
        }
      } catch (_) {}

      glCanvas = candidate;
      glCanvas.addEventListener('webglcontextlost', (ev) => {
        ev.preventDefault();
        glState.contextLost = true;
        glState.renderedFirstFrame = false;
        if (activeVideo) {
          activeVideo.style.opacity = '';
          applyVideoAttributes(activeVideo, false);
        }
        updateBackendStats();
        postStatsNow();
      }, false);

      glCanvas.addEventListener('webglcontextrestored', () => {
        initPipeline();
        forceNextRedraw = true;
        scheduleRender();
      }, false);

      glState.gl = ctx;
      glState.isWebGL2 = is2;
      glState.prog = prog;
      glState.maxTexSize = ctx.getParameter(ctx.MAX_TEXTURE_SIZE) || 4096;
      glState.contextLost = false;
      glState.renderedFirstFrame = false;
      glState.texW = 0;
      glState.texH = 0;

      const quad = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
      glState.vbo = ctx.createBuffer();
      ctx.bindBuffer(ctx.ARRAY_BUFFER, glState.vbo);
      ctx.bufferData(ctx.ARRAY_BUFFER, quad, ctx.STATIC_DRAW);

      glState.attribs.pos = ctx.getAttribLocation(prog, 'a_pos');
      [
        'u_flipY', 'u_uvScale', 'u_tex', 'u_texSize', 'u_texelSize',
        'u_mode', 'u_sharpness', 'u_doUpscale', 'u_doSharpen', 'u_colorMode'
      ].forEach((u) => {
        glState.uniforms[u] = ctx.getUniformLocation(prog, u);
      });

      glState.videoTex = ctx.createTexture();
      ctx.bindTexture(ctx.TEXTURE_2D, glState.videoTex);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_S, ctx.CLAMP_TO_EDGE);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_WRAP_T, ctx.CLAMP_TO_EDGE);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MIN_FILTER, ctx.LINEAR);
      ctx.texParameteri(ctx.TEXTURE_2D, ctx.TEXTURE_MAG_FILTER, ctx.LINEAR);

      ctx.disable(ctx.DEPTH_TEST);
      ctx.disable(ctx.BLEND);
      if (activeVideo) mountCanvasNearVideo(activeVideo);

      lastStats.glContext = is2 ? 'WebGL2' : 'WebGL1';
      lastStats.gpuMaxTex = glState.maxTexSize;
      updateBackendStats();
      return true;
    }

    lastStats.glContext = 'None';
    lastStats.renderBackend = 'Native';
    lastStats.pipelineLabel = 'Native';
    return false;
  }

  function ensureFbo(width, height) {
    const gl = glState.gl;
    if (!gl) return false;
    if (glState.fbo && glState.fboTex && glState.fboW === width && glState.fboH === height) {
      return true;
    }
    releaseFbo();

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, width, height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);

    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (!ok) {
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(tex);
      return false;
    }
    glState.fbo = fbo;
    glState.fboTex = tex;
    glState.fboW = width;
    glState.fboH = height;
    return true;
  }

  function computeTargetSize(cssW, cssH, capPixels) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2.0);
    let w = Math.max(1, Math.round(cssW * dpr));
    let h = Math.max(1, Math.round(cssH * dpr));

    const maxCap = Number(capPixels) || 0;
    if (maxCap > 0 && w * h > maxCap) {
      const s = Math.sqrt(maxCap / (w * h));
      w = Math.max(1, Math.round(w * s));
      h = Math.max(1, Math.round(h * s));
    }

    const gpuMax = glState.maxTexSize || 4096;
    if (w > gpuMax || h > gpuMax) {
      const s = Math.min(gpuMax / w, gpuMax / h);
      w = Math.max(1, Math.round(w * s));
      h = Math.max(1, Math.round(h * s));
    }
    return { w, h };
  }

  function effectiveSettings() {
    let mode = config.scalerMode;
    let cap = Number(config.maxPixels) || 0;
    let singlePass = Boolean(config.singlePassMode);
    let sharp = Math.max(0, Math.min(1, Number(config.sharpness) || 0));

    if (watchdog.state === 'degraded_1p') {
      singlePass = true;
    } else if (watchdog.state === 'degraded') {
      mode = 'bilinear';
      singlePass = true;
      cap = cap > 0 ? Math.min(cap, 921600) : 921600;
      sharp = Math.min(sharp, 0.25);
    }

    const enabled = Boolean(
      config.enabled &&
      config.scalerEnabled &&
      mode !== 'off' &&
      watchdog.state !== 'bypassed'
    );
    return { enabled, mode, cap, singlePass, sharp };
  }

  function updateBackendStats() {
    const eff = effectiveSettings();
    const glActive = Boolean(eff.enabled && glState.gl && !glState.contextLost);
    lastStats.renderBackend = glActive ? (glState.isWebGL2 ? 'WebGL2' : 'WebGL1') : 'Native';
    lastStats.scalerActive = glActive ? eff.mode : 'off';
    lastStats.singlePass = eff.singlePass;
    lastStats.pipelineLabel = glActive
      ? (lastStats.renderBackend + ' ' + (eff.singlePass ? '1P' : '2P'))
      : 'Native';
    lastStats.watchdogState = watchdog.state;
    lastStats.videoFit = config.videoFit || 'contain';
    lastStats.colorProfile = config.colorProfile || 'auto';
  }

  function syncCanvasBounds(video) {
    if (!glCanvas || !video) return false;
    const rect = video.getBoundingClientRect();
    const srcW = video.videoWidth || 0;
    const srcH = video.videoHeight || 0;
    if (rect.width < 16 || rect.height < 16 || srcW < 16 || srcH < 16) return false;

    const fit = config.videoFit || 'contain';
    let drawX = rect.left;
    let drawY = rect.top;
    let drawW = rect.width;
    let drawH = rect.height;
    let uvX = 1.0;
    let uvY = 1.0;

    if (fit === 'contain') {
      const srcRatio = srcW / srcH;
      const dstRatio = rect.width / rect.height;
      if (srcRatio > dstRatio) {
        drawW = rect.width;
        drawH = rect.width / srcRatio;
        drawY = rect.top + (rect.height - drawH) * 0.5;
      } else {
        drawH = rect.height;
        drawW = rect.height * srcRatio;
        drawX = rect.left + (rect.width - drawW) * 0.5;
      }
    } else if (fit === 'cover') {
      const srcRatio = srcW / srcH;
      const dstRatio = rect.width / rect.height;
      if (srcRatio > dstRatio) {
        uvX = Math.max(0.05, Math.min(1.0, dstRatio / srcRatio));
        uvY = 1.0;
      } else {
        uvX = 1.0;
        uvY = Math.max(0.05, Math.min(1.0, srcRatio / dstRatio));
      }
    }
    // fit === 'fill': penuh 100% rect dengan uv (1,1) -> Stretch tanpa bar hitam

    glState.uvScaleX = uvX;
    glState.uvScaleY = uvY;

    const eff = effectiveSettings();
    const size = computeTargetSize(drawW, drawH, eff.cap);

    if (glCanvas.width !== size.w || glCanvas.height !== size.h) {
      glCanvas.width = size.w;
      glCanvas.height = size.h;
    }
    glCanvas.style.left = drawX.toFixed(1) + 'px';
    glCanvas.style.top = drawY.toFixed(1) + 'px';
    glCanvas.style.width = drawW.toFixed(1) + 'px';
    glCanvas.style.height = drawH.toFixed(1) + 'px';
    glCanvas.style.display = 'block';
    return true;
  }

  function renderFrame() {
    if (!activeVideo || activeVideo.readyState < 2) return;
    const eff = effectiveSettings();

    if (!eff.enabled || glState.contextLost) {
      if (glCanvas) glCanvas.style.display = 'none';
      activeVideo.style.opacity = '';
      applyVideoAttributes(activeVideo, false);
      releaseFbo();
      updateBackendStats();
      return;
    }

    if (!glState.gl && !initPipeline()) {
      if (glCanvas) glCanvas.style.display = 'none';
      activeVideo.style.opacity = '';
      applyVideoAttributes(activeVideo, false);
      updateBackendStats();
      return;
    }

    mountCanvasNearVideo(activeVideo);
    applyVideoAttributes(activeVideo, true);

    if (!syncCanvasBounds(activeVideo)) return;

    const gl = glState.gl;
    const srcW = activeVideo.videoWidth;
    const srcH = activeVideo.videoHeight;
    const dstW = glCanvas.width;
    const dstH = glCanvas.height;

    try {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, glState.videoTex);
      if (glState.texW !== srcW || glState.texH !== srcH) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, activeVideo);
        glState.texW = srcW;
        glState.texH = srcH;
      } else {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, activeVideo);
      }

      gl.useProgram(glState.prog);
      gl.bindBuffer(gl.ARRAY_BUFFER, glState.vbo);
      gl.enableVertexAttribArray(glState.attribs.pos);
      gl.vertexAttribPointer(glState.attribs.pos, 2, gl.FLOAT, false, 0, 0);
      gl.uniform1i(glState.uniforms.u_tex, 0);

      const modeInt = eff.mode === 'catmull_rom' ? 1 : (eff.mode === 'easu' ? 2 : 0);
      const colorInt = getColorModeInt();
      const useSinglePass = eff.singlePass || !ensureFbo(dstW, dstH);

      if (useSinglePass) {
        if (glState.fbo) releaseFbo();
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, dstW, dstH);
        gl.uniform1f(glState.uniforms.u_flipY, 1.0);
        gl.uniform2f(glState.uniforms.u_uvScale, glState.uvScaleX, glState.uvScaleY);
        gl.uniform2f(glState.uniforms.u_texSize, srcW, srcH);
        gl.uniform2f(glState.uniforms.u_texelSize, 1.0 / srcW, 1.0 / srcH);
        gl.uniform1i(glState.uniforms.u_mode, modeInt);
        gl.uniform1f(glState.uniforms.u_sharpness, eff.sharp);
        gl.uniform1i(glState.uniforms.u_doUpscale, 1);
        gl.uniform1i(glState.uniforms.u_doSharpen, eff.sharp > 0.001 ? 1 : 0);
        gl.uniform1i(glState.uniforms.u_colorMode, colorInt);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      } else {
        // Pass 1: video -> FBO (upscale + crop UV, tanpa sharpen/warna)
        gl.bindFramebuffer(gl.FRAMEBUFFER, glState.fbo);
        gl.viewport(0, 0, dstW, dstH);
        gl.uniform1f(glState.uniforms.u_flipY, 1.0);
        gl.uniform2f(glState.uniforms.u_uvScale, glState.uvScaleX, glState.uvScaleY);
        gl.uniform2f(glState.uniforms.u_texSize, srcW, srcH);
        gl.uniform2f(glState.uniforms.u_texelSize, 1.0 / srcW, 1.0 / srcH);
        gl.uniform1i(glState.uniforms.u_mode, modeInt);
        gl.uniform1f(glState.uniforms.u_sharpness, 0.0);
        gl.uniform1i(glState.uniforms.u_doUpscale, 1);
        gl.uniform1i(glState.uniforms.u_doSharpen, 0);
        gl.uniform1i(glState.uniforms.u_colorMode, 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

        // Pass 2: FBO -> layar (RCAS sharpen + profil warna, u_flipY = 0, uvScale = 1)
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, dstW, dstH);
        gl.bindTexture(gl.TEXTURE_2D, glState.fboTex);
        gl.uniform1f(glState.uniforms.u_flipY, 0.0);
        gl.uniform2f(glState.uniforms.u_uvScale, 1.0, 1.0);
        gl.uniform2f(glState.uniforms.u_texSize, dstW, dstH);
        gl.uniform2f(glState.uniforms.u_texelSize, 1.0 / dstW, 1.0 / dstH);
        gl.uniform1i(glState.uniforms.u_mode, 0);
        gl.uniform1f(glState.uniforms.u_sharpness, eff.sharp);
        gl.uniform1i(glState.uniforms.u_doUpscale, 0);
        gl.uniform1i(glState.uniforms.u_doSharpen, eff.sharp > 0.001 ? 1 : 0);
        gl.uniform1i(glState.uniforms.u_colorMode, colorInt);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }

      if (!glState.renderedFirstFrame) {
        glState.renderedFirstFrame = true;
      }
      // 0.001 menjaga pipeline decode hardware Chromium Android tetap aktif
      activeVideo.style.opacity = '0.001';

      const now = performance.now();
      lastRenderTime = now;
      watchdog.lastFrameTs = now;
      forceNextRedraw = false;
      glFrameCount++;
      if (now - glFpsWindowStart >= 1000) {
        lastStats.glFps = Math.round((glFrameCount * 1000) / (now - glFpsWindowStart));
        glFrameCount = 0;
        glFpsWindowStart = now;
      }
      updateBackendStats();
    } catch (_) {
      activeVideo.style.opacity = '';
      applyVideoAttributes(activeVideo, false);
      if (glCanvas) glCanvas.style.display = 'none';
      if (config.anti1FpsWatchdog) {
        watchdog.state = 'bypassed';
        updateBackendStats();
      }
    }
  }

  function resetWatchdog() {
    watchdog.state = 'ok';
    watchdog.stallStreak = 0;
    watchdog.lastFrameTs = performance.now();
    updateBackendStats();
  }

  function checkWatchdog() {
    if (!config.enabled || !config.scalerEnabled || !config.anti1FpsWatchdog) return;
    if (!activeVideo || activeVideo.paused || activeVideo.readyState < 2) return;
    if (watchdog.state === 'bypassed') return;
    if (document.hidden) return;

    const now = performance.now();
    if (now - watchdog.lastCheckTs < 1000) return;
    watchdog.lastCheckTs = now;

    if (now - watchdog.lastAutoSwitchTs < 2500) return;

    const streamActive = lastStats.fps >= 15;
    const renderStalled = glState.gl && lastStats.glFps <= 2 && now - watchdog.lastFrameTs > 1400;

    if (streamActive && renderStalled) {
      watchdog.stallStreak++;
    } else if (lastStats.glFps >= 12) {
      watchdog.stallStreak = Math.max(0, watchdog.stallStreak - 1);
    }

    if (watchdog.stallStreak >= 2) {
      watchdog.stallStreak = 0;
      watchdog.lastAutoSwitchTs = now;
      if (watchdog.state === 'ok' && !config.singlePassMode) {
        watchdog.state = 'degraded_1p';
        releaseFbo();
        forceNextRedraw = true;
      } else if (watchdog.state === 'ok' || watchdog.state === 'degraded_1p') {
        watchdog.state = 'degraded';
        releaseFbo();
        forceNextRedraw = true;
      } else if (watchdog.state === 'degraded') {
        watchdog.state = 'bypassed';
        if (glCanvas) glCanvas.style.display = 'none';
        if (activeVideo) {
          activeVideo.style.opacity = '';
          applyVideoAttributes(activeVideo, false);
        }
      }
      updateBackendStats();
      postStatsNow();
    }
  }

  function scheduleRender() {
    if (rafId) return;
    rafId = requestAnimationFrame(() => {
      rafId = 0;
      if (!activeVideo) return;
      if (forceNextRedraw || activeVideo.currentTime !== lastVideoTime) {
        lastVideoTime = activeVideo.currentTime;
        renderFrame();
      }
      checkWatchdog();
    });
  }

  function bindVideoFrameCallback(video) {
    if (!video || typeof video.requestVideoFrameCallback !== 'function') return;
    if (vfcVideo === video && vfcHandle) return;
    if (vfcVideo && vfcHandle && typeof vfcVideo.cancelVideoFrameCallback === 'function') {
      try { vfcVideo.cancelVideoFrameCallback(vfcHandle); } catch (_) {}
    }
    vfcVideo = video;
    const step = () => {
      vfcHandle = 0;
      if (activeVideo !== video) return;
      renderFrame();
      checkWatchdog();
      vfcHandle = video.requestVideoFrameCallback(step);
    };
    vfcHandle = video.requestVideoFrameCallback(step);
  }

  /* =========================================================
   * 6. VIDEO DISCOVERY, FULLSCREEN & STATS TELEMETRY
   * ========================================================= */
  function findActiveVideo() {
    const videos = document.querySelectorAll('video');
    let best = null;
    let bestArea = 0;
    for (let i = 0; i < videos.length; i++) {
      const v = videos[i];
      if (!v) continue;
      const r = v.getBoundingClientRect();
      const area = r.width * r.height;
      const score = area + (v.srcObject ? 1e6 : 0) + (v.videoWidth > 0 ? 5e5 : 0);
      if (score > bestArea && (v.srcObject || v.videoWidth >= 320)) {
        bestArea = score;
        best = v;
      }
    }
    return best;
  }

  let mutedByExtension = false;

  function syncAudioAndVideoState(video) {
    if (!video) return;
    if (config.enabled && config.muteAudio) {
      video.muted = true;
      mutedByExtension = true;
    } else if (mutedByExtension) {
      video.muted = false;
      mutedByExtension = false;
    }

    if (video !== lastTrackedVideo) {
      if (lastTrackedVideo) {
        lastTrackedVideo.style.opacity = '';
        applyVideoAttributes(lastTrackedVideo, false);
      }
      lastTrackedVideo = video;
      autoFsAttempted = false;
      forceNextRedraw = true;
    }

    if (config.enabled && config.autoFullscreen && !autoFsAttempted && video.readyState >= 2) {
      autoFsAttempted = true;
      if (!document.fullscreenElement) {
        const target = document.documentElement;
        if (target && typeof target.requestFullscreen === 'function') {
          target.requestFullscreen().catch(() => undefined);
        }
      }
    }
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => undefined);
    } else {
      const el = document.documentElement;
      if (el && typeof el.requestFullscreen === 'function') {
        el.requestFullscreen().catch(() => undefined);
      }
    }
  }

  function inferDecoderTier(impl) {
    if (!impl) return '?';
    const s = String(impl).toLowerCase();
    if (/libvpx|openh264|ffmpeg|dav1d|software|sw|aom|c2\.android\.|omx\.google\./.test(s) && !/c2\.qti|c2\.mtk|c2\.exynos/.test(s)) {
      return 'SW';
    }
    if (/external|mediacodec|videotoolbox|vda|vaapi|d3d11|nvdec|qti|mtk|exynos|mojo|hw|hardware|dxva/.test(s)) {
      return 'HW';
    }
    return 'AUTO';
  }

  function formatCodecShort(mime) {
    if (!mime) return '-';
    const s = String(mime).toLowerCase();
    if (s.includes('h265') || s.includes('hevc') || s.includes('hvc1') || s.includes('hev1')) return 'H.265';
    if (s.includes('av1') || s.includes('av01')) return 'AV1';
    if (s.includes('vp9') || s.includes('vp09')) return 'VP9';
    if (s.includes('h264') || s.includes('avc')) return 'H.264';
    return mime.replace(/^video\//i, '').toUpperCase();
  }

  function postStatsNow() {
    postToBridge('STATS_UPDATE', { stats: Object.assign({}, lastStats) });
  }

  async function pollStats() {
    const vid = findActiveVideo();
    if (vid !== activeVideo) {
      activeVideo = vid;
      if (vid) {
        bindVideoFrameCallback(vid);
        mountCanvasNearVideo(vid);
      } else if (glCanvas) {
        glCanvas.style.display = 'none';
      }
    }

    lastStats.isFullscreen = Boolean(document.fullscreenElement);

    if (activeVideo) {
      syncAudioAndVideoState(activeVideo);
      lastStats.videoActive = activeVideo.readyState >= 2 && activeVideo.videoWidth > 0;
      lastStats.width = activeVideo.videoWidth || lastStats.width;
      lastStats.height = activeVideo.videoHeight || lastStats.height;

      const eff = effectiveSettings();
      const glActive = Boolean(eff.enabled && glState.gl && !glState.contextLost);
      applyVideoAttributes(activeVideo, glActive);

      if (typeof activeVideo.requestVideoFrameCallback !== 'function' && glActive) {
        scheduleRender();
      }
    } else {
      lastStats.videoActive = false;
      lastStats.glFps = 0;
      lastStats.fps = 0;
    }

    let pickedInbound = null;
    let pickedPair = null;
    const codecs = new Map();

    for (const pc of peerConnections) {
      try {
        const stats = await pc.getStats();
        stats.forEach((r) => {
          if (r.type === 'codec' && r.id) codecs.set(r.id, r);
          if (r.type === 'inbound-rtp' && (r.kind === 'video' || r.mediaType === 'video')) {
            if (!pickedInbound || (r.bytesReceived || 0) >= (pickedInbound.bytesReceived || 0)) {
              pickedInbound = r;
            }
          }
          if (r.type === 'candidate-pair' && r.state === 'succeeded' && (r.nominated || !pickedPair)) {
            pickedPair = r;
          }
        });
      } catch (_) {}
    }

    const now = performance.now();
    if (pickedInbound) {
      const bytes = pickedInbound.bytesReceived || 0;
      if (prevStatsTs > 0 && bytes >= prevBytes) {
        const dt = (now - prevStatsTs) / 1000;
        if (dt > 0.2) {
          lastStats.bitrateMbps = Math.round(((bytes - prevBytes) * 8 / dt / 1e6) * 100) / 100;
        }
      }
      prevBytes = bytes;
      prevStatsTs = now;

      if (typeof pickedInbound.framesPerSecond === 'number') {
        lastStats.fps = Math.round(pickedInbound.framesPerSecond);
      }
      if (pickedInbound.frameWidth) lastStats.width = pickedInbound.frameWidth;
      if (pickedInbound.frameHeight) lastStats.height = pickedInbound.frameHeight;
      lastStats.jitterMs = Math.round(((pickedInbound.jitter || 0) * 1000) * 10) / 10;
      lastStats.framesDropped = Number(pickedInbound.framesDropped || 0);
      lastStats.nacksSent = Number(pickedInbound.nackCount || 0);
      lastStats.decoderImpl = String(pickedInbound.decoderImplementation || '');
      lastStats.decoderTier = inferDecoderTier(lastStats.decoderImpl);

      const lost = pickedInbound.packetsLost || 0;
      const recv = pickedInbound.packetsReceived || 0;
      const dLost = Math.max(0, lost - prevLost);
      const dRecv = Math.max(0, recv - prevRecv);
      prevLost = lost;
      prevRecv = recv;
      if (dLost + dRecv > 0) {
        lastStats.lossPct = Math.round((dLost / (dLost + dRecv)) * 1000) / 10;
      } else {
        lastStats.lossPct = 0;
      }

      const cObj = pickedInbound.codecId ? codecs.get(pickedInbound.codecId) : null;
      if (cObj && cObj.mimeType) {
        lastStats.codec = cObj.mimeType.replace(/^video\//i, '').toUpperCase();
        lastStats.codecShort = formatCodecShort(cObj.mimeType);
      }
    }

    if (pickedPair && typeof pickedPair.currentRoundTripTime === 'number') {
      lastStats.rttMs = Math.round(pickedPair.currentRoundTripTime * 1000);
    }

    // Adaptive Bitrate berdasarkan packet loss & jitter
    if (config.enabled && config.adaptiveBitrate && config.maxBitrateMbps > 0 && pickedInbound) {
      const userBps = config.maxBitrateMbps * 1e6;
      if (adaptiveCapBps <= 0) adaptiveCapBps = userBps;
      if (lastStats.lossPct >= 3.0 || lastStats.jitterMs >= 45) {
        adaptiveCapBps = Math.max(3e6, adaptiveCapBps * 0.85);
      } else if (lastStats.lossPct < 0.8 && lastStats.jitterMs < 20 && adaptiveCapBps < userBps) {
        adaptiveCapBps = Math.min(userBps, adaptiveCapBps * 1.08);
      }
      lastStats.effectiveCapMbps = Math.round((adaptiveCapBps / 1e6) * 10) / 10;
      peerConnections.forEach((pc) => applySenderBitrate(pc));
    } else {
      adaptiveCapBps = 0;
      lastStats.effectiveCapMbps = 0;
    }

    if (!config.enabled || !config.scalerEnabled || watchdog.state === 'bypassed') {
      lastStats.glFps = 0;
    }
    updateBackendStats();
    postStatsNow();
  }

  /* =========================================================
   * 7. KEYBOARD SHORTCUTS
   * ========================================================= */
  window.addEventListener('keydown', (ev) => {
    if (!config.enabled || !isPlayRoute()) return;
    const tag = ev.target && ev.target.tagName ? ev.target.tagName.toLowerCase() : '';
    if (tag === 'input' || tag === 'textarea' || tag === 'select' || (ev.target && ev.target.isContentEditable)) {
      return;
    }

    if (ev.key === 'Escape') {
      postToBridge('CLOSE_DRAWER', {});
      return;
    }
    if (!ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;

    const k = ev.key.toLowerCase();
    if (k === 'h') {
      ev.preventDefault();
      postToBridge('PATCH_CONFIG', { patch: { zenMode: !config.zenMode } });
    } else if (k === 's') {
      ev.preventDefault();
      postToBridge('PATCH_CONFIG', { patch: { showHud: !config.showHud } });
    } else if (k === 'c') {
      ev.preventDefault();
      postToBridge('PATCH_CONFIG', { patch: { showHud: true, compactHud: !config.compactHud } });
    } else if (k === 'u') {
      ev.preventDefault();
      postToBridge('PATCH_CONFIG', { patch: { scalerEnabled: !config.scalerEnabled } });
    } else if (k === 'z') {
      ev.preventDefault();
      postToBridge('PATCH_CONFIG', { patch: { performanceBoost: !config.performanceBoost } });
    } else if (k === 'f') {
      ev.preventDefault();
      toggleFullscreen();
    } else if (k === 'm') {
      ev.preventDefault();
      postToBridge('PATCH_CONFIG', { patch: { muteAudio: !config.muteAudio } });
    } else if (k === 'q') {
      ev.preventDefault();
      postToBridge('TOGGLE_DRAWER', {});
    }
  });

  /* =========================================================
   * 8. KOMUNIKASI DARI BRIDGE (ISOLATED WORLD)
   * ========================================================= */
  window.addEventListener('message', (ev) => {
    if (ev.source !== window || !ev.data || ev.data.source !== MSG_SOURCE_BRIDGE) return;
    const msg = ev.data;

    if (msg.type === 'CONFIG_UPDATE' && msg.config) {
      const prev = config;
      config = Object.assign({}, DEFAULT_CONFIG, msg.config);
      saveBootCache();

      if (prev.uaSpoof !== config.uaSpoof || prev.experimentalSpoof !== config.experimentalSpoof || prev.enabled !== config.enabled) {
        applyNavigatorSpoof();
      }

      syncInjectedStyles();
      syncWakeLock().catch(() => undefined);

      // Reset watchdog otomatis ketika pengguna mengubah parameter WebGL secara manual
      const glParamChanged =
        prev.preferWebGL2 !== config.preferWebGL2 ||
        prev.scalerMode !== config.scalerMode ||
        prev.singlePassMode !== config.singlePassMode ||
        prev.maxPixels !== config.maxPixels ||
        prev.maxPixelsPreset !== config.maxPixelsPreset ||
        (prev.scalerEnabled !== config.scalerEnabled && config.scalerEnabled);

      if (glParamChanged) {
        resetWatchdog();
      }

      if (prev.preferWebGL2 !== config.preferWebGL2) {
        initPipeline();
      }

      if (prev.singlePassMode !== config.singlePassMode && config.singlePassMode) {
        releaseFbo();
      }

      if (prev.maxBitrateMbps !== config.maxBitrateMbps || prev.targetFps !== config.targetFps) {
        adaptiveCapBps = 0;
        peerConnections.forEach((pc) => applySenderBitrate(pc));
      }
      if (prev.jitterBufferMode !== config.jitterBufferMode) {
        peerConnections.forEach((pc) => applyReceiverJitterBuffer(pc));
      }

      const visualChanged =
        glParamChanged ||
        prev.enabled !== config.enabled ||
        prev.sharpness !== config.sharpness ||
        prev.videoFit !== config.videoFit ||
        prev.colorProfile !== config.colorProfile ||
        prev.scalerEnabled !== config.scalerEnabled;

      if (activeVideo) {
        syncAudioAndVideoState(activeVideo);
        const eff = effectiveSettings();
        applyVideoAttributes(activeVideo, Boolean(eff.enabled && glState.gl && !glState.contextLost));
        if (visualChanged) {
          forceNextRedraw = true;
          renderFrame();
        }
      }

      updateBackendStats();
      postStatsNow();
    }

    if (msg.type === 'RETRY_WEBGL') {
      resetWatchdog();
      initPipeline();
      forceNextRedraw = true;
      renderFrame();
      updateBackendStats();
      postStatsNow();
    }

    if (msg.type === 'TOGGLE_FULLSCREEN') {
      toggleFullscreen();
    }
  });

  window.addEventListener('resize', () => {
    forceNextRedraw = true;
    scheduleRender();
  });

  document.addEventListener('fullscreenchange', () => {
    lastStats.isFullscreen = Boolean(document.fullscreenElement);
    forceNextRedraw = true;
    if (activeVideo && glCanvas) mountCanvasNearVideo(activeVideo);
    scheduleRender();
    postStatsNow();
  });

  // Inisialisasi awal & interval polling ringan
  syncInjectedStyles();
  syncWakeLock().catch(() => undefined);
  setInterval(pollStats, 1000);
  setInterval(() => {
    syncInjectedStyles();
    syncWakeLock().catch(() => undefined);
  }, 3000);

  postToBridge('INJECT_READY', {});
})();
