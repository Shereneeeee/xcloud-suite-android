/* xCloud Native Codec v1.4.2 - Background Service Worker (MV3) */
'use strict';

const STORAGE_KEY = 'xncConfig';

const DEFAULT_CONFIG = Object.freeze({
  enabled: true,

  // Codec & Stream
  codec: 'auto',                  // 'auto' | 'h264' | 'hevc' | 'av1' | 'vp9'
  codecProfile: 'high',           // 'auto' | 'high' | 'main' | 'baseline'
  maxBitrateMbps: 20,             // 0 = unlimited/default, 5..50 Mbps
  adaptiveBitrate: true,
  targetResolution: '1080p',      // 'auto' | '720p' | '1080p' | '1440p'
  lock1080p: true,
  targetFps: 60,                  // 30 | 60
  jitterBufferMode: 'balanced',   // 'low_latency' | 'balanced' | 'stable' | 'auto'

  // WebGL2 / Upscaling / Sharpening
  scalerEnabled: true,
  preferWebGL2: true,
  scalerMode: 'catmull_rom',      // 'off' | 'easu' | 'catmull_rom' | 'bilinear'
  singlePassMode: true,           // true = 1-Pass (hemat GPU), false = 2-Pass FBO + RCAS
  sharpness: 0.45,                // 0.0..1.0 (RCAS)
  maxPixelsPreset: 'mobile_fhd',  // '720p' | '1080p' | 'mobile_fhd' | 'native'
  maxPixels: 2592000,             // 2400x1080 mobile FHD+ native cap
  anti1FpsWatchdog: true,

  // Layar, Warna & Kontrol Mobile
  videoFit: 'contain',            // 'contain' | 'cover' | 'fill'
  colorProfile: 'auto',           // 'auto' | 'normal' | 'clarity' | 'bright' | 'vivid'
  lockTouchGestures: false,       // Anti-zoom / kunci sentuh / blok context menu
  keepAwake: false,               // Screen Wake Lock

  // Performance & Overlay / HUD / Zen Mode
  performanceBoost: true,         // Zero-Blur CSS override
  zenMode: false,                 // Sembunyikan header/footer Xbox + HUD + redupkan FAB
  showHud: true,                  // Statistics Overlay
  compactHud: false,              // true = strip 1 baris, false = kartu lengkap
  hudPosition: 'top-right',       // 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
  hudOpacity: 90,                 // 25..100 (%)
  muteAudio: false,
  autoFullscreen: false,

  // Network / UA Spoof / Region Bypass
  uaSpoof: 'tizen',               // 'off' | 'tizen' | 'tizen7' | 'edge_desktop'
  experimentalSpoof: 'off',       // 'off' | 'samsung_hub_2022' | 'xbox_one'
  regionBypass: false,
  regionPreset: 'sg',             // 'sg' | 'jp' | 'kr' | 'us' | 'uk' | 'au' | 'br'
  customRegionIp: '',

  // Floating Quick Toggle Center
  fabEnabled: true,
  fabPosition: { x: null, y: null }
});

const RULE_IDS = Object.freeze({
  UA: 1001,
  CLIENT_HINTS: 1002,
  REGION: 1003
});
const MANAGED_RULE_IDS = [RULE_IDS.UA, RULE_IDS.CLIENT_HINTS, RULE_IDS.REGION];

const TARGET_DOMAINS = ['xbox.com', 'xboxlive.com', 'gamepass.com'];
const TARGET_RESOURCE_TYPES = ['main_frame', 'sub_frame', 'xmlhttprequest', 'other'];

const UA_PROFILES = Object.freeze({
  tizen: {
    label: 'Samsung Tizen 8.0',
    userAgent: 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 8.0) AppleWebKit/537.36 (KHTML, like Gecko) 108.0.5359.1/8.0 TV Safari/537.36',
    secChUa: null,
    secChUaMobile: '?0',
    secChUaPlatform: '"Linux"'
  },
  tizen7: {
    label: 'Samsung Tizen 7.0',
    userAgent: 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 7.0) AppleWebKit/537.36 (KHTML, like Gecko) 94.0.4606.31/7.0 TV Safari/537.36',
    secChUa: null,
    secChUaMobile: '?0',
    secChUaPlatform: '"Linux"'
  },
  edge_desktop: {
    label: 'Edge Desktop (Win10)',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0',
    secChUa: '"Microsoft Edge";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
    secChUaMobile: '?0',
    secChUaPlatform: '"Windows"'
  },
  samsung_hub_2022: {
    label: 'Samsung Gaming Hub (Tizen 8.0 / FW 2020)',
    userAgent: 'Mozilla/5.0 (SMART-TV; LINUX; Tizen 8.0) AppleWebKit/537.36 (KHTML, like Gecko) 120.0.6099.5/8.0 TV Safari/537.36',
    secChUa: '"Chromium";v="120", "Not-A.Brand";v="99"',
    secChUaMobile: '?0',
    secChUaPlatform: '"Linux"'
  },
  xbox_one: {
    label: 'Xbox One (Edge Console)',
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; Xbox; Xbox One) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edge/44.18363.8131',
    secChUa: '"Microsoft Edge";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
    secChUaMobile: '?0',
    secChUaPlatform: '"Windows"'
  }
});

const REGION_IPS = Object.freeze({
  sg: '13.76.0.10',
  jp: '138.199.21.239',
  kr: '121.125.60.151',
  us: '143.244.47.65',
  uk: '51.140.0.10',
  au: '13.70.0.10',
  br: '169.150.198.66',
  pl: '45.134.212.66'
});

const MAX_PIXELS_MAP = Object.freeze({
  '720p': 921600,
  '1080p': 2073600,
  'mobile_fhd': 2592000,
  'native': 0
});

const VALID_VIDEO_FIT = new Set(['contain', 'cover', 'fill']);
const VALID_COLOR = new Set(['auto', 'normal', 'clarity', 'bright', 'vivid']);
const VALID_HUD_POS = new Set(['top-left', 'top-right', 'bottom-left', 'bottom-right']);
const VALID_UA = new Set(['off', 'tizen', 'tizen7', 'edge_desktop']);
const VALID_EXP_SPOOF = new Set(['off', 'samsung_hub_2022', 'xbox_one']);
const VALID_CODEC = new Set(['auto', 'h264', 'hevc', 'av1', 'vp9']);
const VALID_SCALER = new Set(['off', 'easu', 'catmull_rom', 'bilinear']);

let syncQueue = Promise.resolve({ ok: true, activeRules: 0 });
let lastRuleStatus = {
  ok: true,
  activeRules: 0,
  uaActive: false,
  uaLabel: 'Off',
  regionActive: false,
  regionIp: '',
  error: null,
  updatedAt: 0
};

function isValidIPv4(ip) {
  if (typeof ip !== 'string') return false;
  const trimmed = ip.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 4) return false;
  for (let i = 0; i < 4; i++) {
    if (!/^\d{1,3}$/.test(parts[i])) return false;
    const n = Number(parts[i]);
    if (n < 0 || n > 255) return false;
  }
  if (
    trimmed === '0.0.0.0' ||
    trimmed === '255.255.255.255' ||
    Number(parts[0]) === 0 ||
    Number(parts[0]) === 127
  ) {
    return false;
  }
  return true;
}

function clampNum(v, min, max, fallback) {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function mergeConfig(stored) {
  const src = stored && typeof stored === 'object' ? stored : {};
  const merged = Object.assign({}, DEFAULT_CONFIG, src);

  if (!VALID_CODEC.has(merged.codec)) merged.codec = DEFAULT_CONFIG.codec;
  if (!VALID_SCALER.has(merged.scalerMode)) merged.scalerMode = DEFAULT_CONFIG.scalerMode;
  if (!VALID_VIDEO_FIT.has(merged.videoFit)) merged.videoFit = DEFAULT_CONFIG.videoFit;
  if (!VALID_COLOR.has(merged.colorProfile)) merged.colorProfile = DEFAULT_CONFIG.colorProfile;
  if (!VALID_HUD_POS.has(merged.hudPosition)) merged.hudPosition = DEFAULT_CONFIG.hudPosition;
  if (!VALID_UA.has(merged.uaSpoof)) merged.uaSpoof = DEFAULT_CONFIG.uaSpoof;
  if (!VALID_EXP_SPOOF.has(merged.experimentalSpoof)) merged.experimentalSpoof = DEFAULT_CONFIG.experimentalSpoof;

  merged.maxBitrateMbps = Math.round(clampNum(merged.maxBitrateMbps, 0, 50, DEFAULT_CONFIG.maxBitrateMbps));
  merged.sharpness = Math.round(clampNum(merged.sharpness, 0, 1, DEFAULT_CONFIG.sharpness) * 100) / 100;
  merged.hudOpacity = Math.round(clampNum(merged.hudOpacity, 25, 100, DEFAULT_CONFIG.hudOpacity));
  merged.targetFps = Number(merged.targetFps) === 30 ? 30 : 60;

  // Migrasi ramah dari v1.4.1 jika user sebelumnya menyalakan compactHud namun belum memiliki showHud
  if (!Object.prototype.hasOwnProperty.call(src, 'showHud') && src.compactHud === true) {
    merged.showHud = true;
  }

  if (!merged.fabPosition || typeof merged.fabPosition !== 'object') {
    merged.fabPosition = { x: null, y: null };
  }
  if (Object.prototype.hasOwnProperty.call(MAX_PIXELS_MAP, merged.maxPixelsPreset)) {
    merged.maxPixels = MAX_PIXELS_MAP[merged.maxPixelsPreset];
  } else if (typeof merged.maxPixels !== 'number' || Number.isNaN(merged.maxPixels) || merged.maxPixels < 0) {
    merged.maxPixels = DEFAULT_CONFIG.maxPixels;
    merged.maxPixelsPreset = DEFAULT_CONFIG.maxPixelsPreset;
  }
  return merged;
}

function buildDynamicRules(config) {
  const rules = [];
  const status = {
    ok: true,
    activeRules: 0,
    uaActive: false,
    uaLabel: 'Off',
    regionActive: false,
    regionIp: '',
    error: null,
    updatedAt: Date.now()
  };

  if (!config.enabled) {
    return { rules, status };
  }

  // Rule 1001 & 1002: User-Agent + Client Hints consistency
  const effectiveUaKey = (config.experimentalSpoof && config.experimentalSpoof !== 'off') ? config.experimentalSpoof : config.uaSpoof;
  const uaProfile = UA_PROFILES[effectiveUaKey];
  if (uaProfile) {
    rules.push({
      id: RULE_IDS.UA,
      priority: 2,
      action: {
        type: 'modifyHeaders',
        requestHeaders: [
          { header: 'user-agent', operation: 'set', value: uaProfile.userAgent }
        ]
      },
      condition: {
        requestDomains: TARGET_DOMAINS,
        resourceTypes: TARGET_RESOURCE_TYPES
      }
    });

    const chHeaders = [
      { header: 'sec-ch-ua-mobile', operation: 'set', value: uaProfile.secChUaMobile },
      { header: 'sec-ch-ua-platform', operation: 'set', value: uaProfile.secChUaPlatform }
    ];
    if (uaProfile.secChUa) {
      chHeaders.push({ header: 'sec-ch-ua', operation: 'set', value: uaProfile.secChUa });
    } else {
      chHeaders.push({ header: 'sec-ch-ua', operation: 'remove' });
    }

    rules.push({
      id: RULE_IDS.CLIENT_HINTS,
      priority: 2,
      action: {
        type: 'modifyHeaders',
        requestHeaders: chHeaders
      },
      condition: {
        requestDomains: TARGET_DOMAINS,
        resourceTypes: TARGET_RESOURCE_TYPES
      }
    });

    status.uaActive = true;
    status.uaLabel = uaProfile.label;
  }

  // Rule 1003: Region Bypass via X-Forwarded-For
  if (config.regionBypass) {
    const custom = (config.customRegionIp || '').trim();
    const resolvedIp = isValidIPv4(custom)
      ? custom
      : (REGION_IPS[config.regionPreset] || REGION_IPS.sg);

    if (isValidIPv4(resolvedIp)) {
      rules.push({
        id: RULE_IDS.REGION,
        priority: 3,
        action: {
          type: 'modifyHeaders',
          requestHeaders: [
            { header: 'x-forwarded-for', operation: 'set', value: resolvedIp }
          ]
        },
        condition: {
          requestDomains: TARGET_DOMAINS,
          resourceTypes: TARGET_RESOURCE_TYPES
        }
      });
      status.regionActive = true;
      status.regionIp = resolvedIp;
    }
  }

  status.activeRules = rules.length;
  return { rules, status };
}

function enqueueRuleSync(configOverride) {
  syncQueue = syncQueue
    .catch(() => undefined)
    .then(async () => {
      try {
        let config = configOverride;
        if (!config) {
          const data = await chrome.storage.local.get(STORAGE_KEY);
          config = mergeConfig(data[STORAGE_KEY]);
        } else {
          config = mergeConfig(config);
        }

        const { rules, status } = buildDynamicRules(config);

        if (chrome.declarativeNetRequest && chrome.declarativeNetRequest.updateDynamicRules) {
          await chrome.declarativeNetRequest.updateDynamicRules({
            removeRuleIds: MANAGED_RULE_IDS,
            addRules: rules
          });
        } else {
          status.ok = false;
          status.error = 'declarativeNetRequest tidak tersedia';
        }

        lastRuleStatus = status;
        return status;
      } catch (err) {
        const message = err && err.message ? err.message : String(err);
        lastRuleStatus = {
          ok: false,
          activeRules: 0,
          uaActive: false,
          uaLabel: 'Error',
          regionActive: false,
          regionIp: '',
          error: message,
          updatedAt: Date.now()
        };
        return lastRuleStatus;
      }
    });
  return syncQueue;
}

async function ensureConfigInitialized() {
  const data = await chrome.storage.local.get(STORAGE_KEY);
  const merged = mergeConfig(data[STORAGE_KEY]);
  await chrome.storage.local.set({ [STORAGE_KEY]: merged });
  await enqueueRuleSync(merged);
}

chrome.runtime.onInstalled.addListener(() => {
  ensureConfigInitialized().catch(() => undefined);
});

chrome.runtime.onStartup.addListener(() => {
  enqueueRuleSync().catch(() => undefined);
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local' || !changes[STORAGE_KEY]) return;
  const next = mergeConfig(changes[STORAGE_KEY].newValue);
  const prev = mergeConfig(changes[STORAGE_KEY].oldValue);

  const ruleRelevantChanged =
    next.enabled !== prev.enabled ||
    next.uaSpoof !== prev.uaSpoof ||
    next.experimentalSpoof !== prev.experimentalSpoof ||
    next.regionBypass !== prev.regionBypass ||
    next.regionPreset !== prev.regionPreset ||
    next.customRegionIp !== prev.customRegionIp;

  if (ruleRelevantChanged) {
    enqueueRuleSync(next).catch(() => undefined);
  }
});

chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
  if (!message || typeof message !== 'object') return false;

  if (message.type === 'SYNC_RULES') {
    enqueueRuleSync(message.config || null).then((status) => {
      sendResponse(status);
    });
    return true;
  }

  if (message.type === 'GET_RULE_STATUS') {
    if (chrome.declarativeNetRequest && chrome.declarativeNetRequest.getDynamicRules) {
      chrome.declarativeNetRequest.getDynamicRules().then((existing) => {
        sendResponse(Object.assign({}, lastRuleStatus, {
          registeredCount: Array.isArray(existing) ? existing.length : 0
        }));
      }).catch(() => {
        sendResponse(lastRuleStatus);
      });
      return true;
    }
    sendResponse(lastRuleStatus);
    return false;
  }

  if (message.type === 'RESET_CONFIG') {
    const fresh = mergeConfig(DEFAULT_CONFIG);
    chrome.storage.local.set({ [STORAGE_KEY]: fresh }).then(() => {
      return enqueueRuleSync(fresh);
    }).then((status) => {
      sendResponse({ ok: true, config: fresh, status });
    }).catch((err) => {
      sendResponse({ ok: false, error: err && err.message ? err.message : String(err) });
    });
    return true;
  }

  return false;
});
