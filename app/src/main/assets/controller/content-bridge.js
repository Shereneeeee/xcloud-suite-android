// Always-On Xbox Controller v1.0.3 - ISOLATED World Bridge
(() => {
  'use strict';

  const GUARD = Symbol.for('alwaysOnXboxController.bridgeLoaded.v103');
  if (window[GUARD]) return;
  Object.defineProperty(window, GUARD, {
    value: true,
    enumerable: false,
    configurable: false,
    writable: false
  });

  const CHANNEL = '__ALWAYS_ON_XBOX_CTRL_V1__';
  let currentSettings = xvcClone(XVC_DEFAULT_SETTINGS);

  function pushConfigToMain(settings) {
    try {
      window.postMessage(
        {
          source: CHANNEL,
          type: 'XVC_CONFIG',
          enabled: !!settings.enabled,
          forward: window === window.top
        },
        '*'
      );
    } catch (_) {}
  }

  function pushReconnectToMain() {
    try {
      window.postMessage(
        {
          source: CHANNEL,
          type: 'XVC_RECONNECT',
          forward: window === window.top
        },
        '*'
      );
    } catch (_) {}
  }

  function emitSettings(settings) {
    currentSettings = xvcMergeSettings(settings);
    pushConfigToMain(currentSettings);
    window.dispatchEvent(new CustomEvent('xvc-internal-settings', { detail: currentSettings }));
  }

  try {
    chrome.storage.local.get(['xvcSettings'], (res) => {
      if (chrome.runtime.lastError) return;
      emitSettings(res && res.xvcSettings);
    });
  } catch (_) {}

  try {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local' || !changes.xvcSettings) return;
      emitSettings(changes.xvcSettings.newValue);
    });
  } catch (_) {}

  try {
    chrome.runtime.onMessage.addListener((msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'XVC_SETTINGS_PUSH' && msg.settings) {
        emitSettings(msg.settings);
      } else if (msg.type === 'XVC_RECONNECT_CMD') {
        pushReconnectToMain();
      }
    });
  } catch (_) {}

  if (window === window.top) {
    window.addEventListener('message', (event) => {
      const data = event.data;
      if (!data || typeof data !== 'object' || data.source !== CHANNEL) return;
      if (data.type === 'XVC_RUMBLE' && currentSettings.haptics && typeof navigator.vibrate === 'function') {
        try {
          const dur = Math.min(180, Math.max(15, Math.round((data.duration || 50) * (data.intensity || 0.6))));
          navigator.vibrate(dur);
        } catch (_) {}
      }
    });
  }

  window.addEventListener(
    'keydown',
    (e) => {
      if (e.repeat) return;
      if (e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && e.code === 'KeyX') {
        e.preventDefault();
        try {
          chrome.runtime.sendMessage({ type: 'XVC_TOGGLE_VISIBLE' });
        } catch (_) {}
      }
    },
    true
  );
})();
