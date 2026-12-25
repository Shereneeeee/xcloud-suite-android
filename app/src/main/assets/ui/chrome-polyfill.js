/* xCloud Suite Android — Chrome Extension API Polyfill
 * Menghubungkan chrome.storage.local, chrome.storage.onChanged,
 * chrome.runtime.sendMessage/onMessage, chrome.tabs, chrome.commands,
 * dan chrome.declarativeNetRequest ke AndroidExtensionBridge (@JavascriptInterface).
 */
(function () {
  'use strict';

  if (window.__XCS_CHROME_POLYFILL__) return;
  window.__XCS_CHROME_POLYFILL__ = true;

  const hasNative = typeof window.AndroidBridge === 'object' && window.AndroidBridge !== null;
  const storageListeners = [];
  const runtimeMessageListeners = [];
  const pendingCrossCallbacks = new Map();
  let crossReqCounter = 1;

  const isUiHost = (location.hostname === 'appassets.androidplatform.net') ||
    (location.protocol === 'file:' && location.pathname.includes('/ui/'));

  const SELF_TAG = isUiHost ? 'ui' : 'game';

  function safeParse(str, fallback) {
    if (typeof str !== 'string' || !str) return fallback;
    try {
      return JSON.parse(str);
    } catch (_) {
      return fallback;
    }
  }

  function invokeWithMaybeCallback(result, callback) {
    if (typeof callback === 'function') {
      try {
        callback(result);
      } catch (e) {
        console.error('[xCS Polyfill] callback error:', e);
      }
      return undefined;
    }
    return Promise.resolve(result);
  }

  function fallbackGet(keys) {
    const out = {};
    try {
      const store = safeParse(localStorage.getItem('__xcs_fallback_storage__'), {});
      if (keys === null || keys === undefined) return store;
      if (typeof keys === 'string') {
        if (Object.prototype.hasOwnProperty.call(store, keys)) out[keys] = store[keys];
        return out;
      }
      if (Array.isArray(keys)) {
        keys.forEach((k) => {
          if (Object.prototype.hasOwnProperty.call(store, k)) out[k] = store[k];
        });
        return out;
      }
      if (typeof keys === 'object') {
        Object.keys(keys).forEach((k) => {
          out[k] = Object.prototype.hasOwnProperty.call(store, k) ? store[k] : keys[k];
        });
        return out;
      }
    } catch (_) {}
    return out;
  }

  function fallbackSet(items) {
    try {
      const store = safeParse(localStorage.getItem('__xcs_fallback_storage__'), {});
      const changes = {};
      Object.keys(items || {}).forEach((k) => {
        changes[k] = { oldValue: store[k], newValue: items[k] };
        store[k] = items[k];
      });
      localStorage.setItem('__xcs_fallback_storage__', JSON.stringify(store));
      window.__xcsOnStorageChanged(JSON.stringify(changes));
    } catch (_) {}
  }

  function emitStorageChanged(changesObj) {
    if (!changesObj || typeof changesObj !== 'object') return;
    storageListeners.slice().forEach((fn) => {
      try {
        fn(changesObj, 'local');
      } catch (e) {
        console.warn('[xCS Polyfill] storage.onChanged listener error:', e);
      }
    });
  }

  function dispatchRuntimeMessageLocal(message, sender, respondFn) {
    let handledAsync = false;
    let responded = false;

    const sendResponse = (resp) => {
      if (responded) return;
      responded = true;
      try {
        respondFn(resp);
      } catch (e) {
        console.warn('[xCS Polyfill] sendResponse error:', e);
      }
    };

    for (let i = 0; i < runtimeMessageListeners.length; i++) {
      const listener = runtimeMessageListeners[i];
      try {
        const ret = listener(message, sender, sendResponse);
        if (ret === true) {
          handledAsync = true;
        }
      } catch (e) {
        console.warn('[xCS Polyfill] runtime.onMessage listener error:', e);
      }
    }

    if (!handledAsync && !responded) {
      respondFn(undefined);
    }
  }

  // Dipanggil dari Kotlin MainActivity saat storage berubah di WebView lain
  window.__xcsOnStorageChanged = function (changesJson) {
    const changes = typeof changesJson === 'string' ? safeParse(changesJson, null) : changesJson;
    if (changes) emitStorageChanged(changes);
  };

  // Dipanggil dari Kotlin MainActivity untuk meneruskan runtime/tabs message antar WebView
  window.__xcsReceiveMessage = function (fromTag, messageJson, requestId) {
    const msg = typeof messageJson === 'string' ? safeParse(messageJson, null) : messageJson;
    if (!msg || typeof msg !== 'object') return;
    const sender = { tab: { id: 1, url: location.href }, id: 'xcloud-suite-android', fromTag };
    dispatchRuntimeMessageLocal(msg, sender, (response) => {
      if (requestId && hasNative && typeof window.AndroidBridge.sendCrossMessage === 'function') {
        const replyPayload = JSON.stringify({
          __xcs_reply__: true,
          replyTo: requestId,
          response: response === undefined ? null : response
        });
        window.AndroidBridge.sendCrossMessage(fromTag || 'ui', replyPayload, '');
      }
    });
  };

  // Dipanggil dari Kotlin MainActivity saat balasan message tiba
  window.__xcsReceiveReply = function (messageJson) {
    const data = typeof messageJson === 'string' ? safeParse(messageJson, null) : messageJson;
    if (!data || !data.__xcs_reply__) return;
    const entry = pendingCrossCallbacks.get(data.replyTo);
    if (entry) {
      pendingCrossCallbacks.delete(data.replyTo);
      clearTimeout(entry.timer);
      entry.resolve(data.response);
    }
  };

  const LOCAL_BACKEND_TYPES = new Set([
    'SYNC_RULES', 'GET_RULE_STATUS', 'RESET_CONFIG',
    'XVC_GET_SETTINGS', 'XVC_UPDATE_SETTINGS', 'XVC_RESET_LAYOUT',
    'XVC_RESET_KEYBINDS', 'XVC_RESET_MOUSE', 'XVC_RESET_ALL',
    'XVC_TOGGLE_VISIBLE', 'XVC_RECONNECT_PAD'
  ]);

  const GAME_TARGET_TYPES = new Set([
    'GET_LIVE_STATS', 'TOGGLE_DRAWER', 'XVC_SETTINGS_PUSH', 'XVC_RECONNECT_CMD'
  ]);

  function sendCross(targetTag, message, callback) {
    const reqId = `${SELF_TAG}_${crossReqCounter++}_${Date.now()}`;
    const promise = new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (pendingCrossCallbacks.has(reqId)) {
          pendingCrossCallbacks.delete(reqId);
          resolve(undefined);
        }
      }, 2500);
      pendingCrossCallbacks.set(reqId, { resolve, timer });
      try {
        window.AndroidBridge.sendCrossMessage(targetTag, JSON.stringify(message), reqId);
      } catch (_) {
        clearTimeout(timer);
        pendingCrossCallbacks.delete(reqId);
        resolve(undefined);
      }
    });
    if (typeof callback === 'function') {
      promise.then((res) => callback(res));
      return undefined;
    }
    return promise;
  }

  function handleSendMessage(message, callback) {
    const msgType = message && typeof message === 'object' ? message.type : '';

    // Rute khusus DNR langsung ke interceptor native Kotlin
    if (msgType === 'GET_RULE_STATUS' && hasNative && typeof window.AndroidBridge.getDnrStatus === 'function') {
      const st = safeParse(window.AndroidBridge.getDnrStatus(), { ok: true, activeRules: 0, registeredCount: 0 });
      return invokeWithMaybeCallback(st, callback);
    }
    if (msgType === 'SYNC_RULES' && hasNative && typeof window.AndroidBridge.syncDnrRules === 'function') {
      const cfgStr = message.config ? JSON.stringify(message.config) : 'null';
      const st = safeParse(window.AndroidBridge.syncDnrRules(cfgStr), { ok: true, activeRules: 0, registeredCount: 0 });
      return invokeWithMaybeCallback(st, callback);
    }

    // Jika pesan ditujukan ke gameWebView dari uiWebView
    if (SELF_TAG === 'ui' && GAME_TARGET_TYPES.has(msgType) && hasNative) {
      return sendCross('game', message, callback);
    }

    // Jika pesan dari gameWebView membutuhkan background handler yang hidup di uiWebView
    if (SELF_TAG === 'game' && LOCAL_BACKEND_TYPES.has(msgType) && runtimeMessageListeners.length === 0 && hasNative) {
      return sendCross('ui', message, callback);
    }

    // Dispatch ke listener lokal (background.js / bridge.js / content-bridge.js)
    const promise = new Promise((resolve) => {
      const sender = { tab: { id: 1, url: location.href }, id: 'xcloud-suite-android' };
      dispatchRuntimeMessageLocal(message, sender, (resp) => resolve(resp));
    });

    if (typeof callback === 'function') {
      promise.then((r) => callback(r));
      return undefined;
    }
    return promise;
  }

  const noopEvent = () => ({
    addListener: () => {},
    removeListener: () => {},
    hasListener: () => false
  });

  const chromePolyfill = {
    storage: {
      local: {
        get(keys, callback) {
          let res;
          if (hasNative && typeof window.AndroidBridge.storageGet === 'function') {
            const payload = keys === undefined ? 'null' : JSON.stringify(keys);
            res = safeParse(window.AndroidBridge.storageGet(payload), {});
          } else {
            res = fallbackGet(keys);
          }
          return invokeWithMaybeCallback(res, callback);
        },
        set(items, callback) {
          if (hasNative && typeof window.AndroidBridge.storageSet === 'function') {
            window.AndroidBridge.storageSet(JSON.stringify(items || {}));
          } else {
            fallbackSet(items || {});
          }
          return invokeWithMaybeCallback(undefined, callback);
        },
        remove(keys, callback) {
          if (hasNative && typeof window.AndroidBridge.storageRemove === 'function') {
            window.AndroidBridge.storageRemove(JSON.stringify(keys));
          }
          return invokeWithMaybeCallback(undefined, callback);
        },
        clear(callback) {
          if (hasNative && typeof window.AndroidBridge.storageClear === 'function') {
            window.AndroidBridge.storageClear();
          } else {
            try { localStorage.removeItem('__xcs_fallback_storage__'); } catch (_) {}
          }
          return invokeWithMaybeCallback(undefined, callback);
        }
      },
      onChanged: {
        addListener(fn) {
          if (typeof fn === 'function' && !storageListeners.includes(fn)) {
            storageListeners.push(fn);
          }
        },
        removeListener(fn) {
          const idx = storageListeners.indexOf(fn);
          if (idx >= 0) storageListeners.splice(idx, 1);
        },
        hasListener(fn) {
          return storageListeners.includes(fn);
        }
      }
    },
    runtime: {
      id: 'xcloud-suite-android',
      lastError: null,
      getURL(path) {
        const clean = String(path || '').replace(/^\/+/, '');
        return 'https://appassets.androidplatform.net/assets/' + clean;
      },
      sendMessage(message, callback) {
        return handleSendMessage(message, callback);
      },
      onMessage: {
        addListener(fn) {
          if (typeof fn === 'function' && !runtimeMessageListeners.includes(fn)) {
            runtimeMessageListeners.push(fn);
          }
        },
        removeListener(fn) {
          const idx = runtimeMessageListeners.indexOf(fn);
          if (idx >= 0) runtimeMessageListeners.splice(idx, 1);
        },
        hasListener(fn) {
          return runtimeMessageListeners.includes(fn);
        }
      },
      onInstalled: noopEvent(),
      onStartup: noopEvent()
    },
    tabs: {
      query(_info, callback) {
        const tabs = [{ id: 1, active: true, url: 'https://www.xbox.com/play', title: 'Xbox Cloud Gaming' }];
        return invokeWithMaybeCallback(tabs, callback);
      },
      sendMessage(_tabId, message, callback) {
        if (SELF_TAG === 'ui' && hasNative) {
          return sendCross('game', message, callback);
        }
        return handleSendMessage(message, callback);
      }
    },
    commands: {
      onCommand: noopEvent()
    },
    declarativeNetRequest: {
      updateDynamicRules(_opts, callback) {
        const status = hasNative && typeof window.AndroidBridge.syncDnrRules === 'function'
          ? safeParse(window.AndroidBridge.syncDnrRules('null'), { ok: true })
          : { ok: true };
        return invokeWithMaybeCallback(status, callback);
      },
      getDynamicRules(callback) {
        const rules = [];
        if (hasNative && typeof window.AndroidBridge.getDnrStatus === 'function') {
          const st = safeParse(window.AndroidBridge.getDnrStatus(), {});
          const count = Number(st.activeRules || 0);
          for (let i = 0; i < count; i++) rules.push({ id: 1001 + i });
        }
        return invokeWithMaybeCallback(rules, callback);
      }
    }
  };

  window.chrome = Object.assign(window.chrome || {}, chromePolyfill);
})();
