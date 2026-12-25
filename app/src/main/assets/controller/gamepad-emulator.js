// Always-On Xbox Controller v1.0.3 - MAIN World Gamepad API Emulator
// Optimized: pooled frozen Button objects, zero Array.from() hot-path allocation,
// delta-checked state decoding, and single-hop iframe forwarding (no double-broadcast).
(() => {
  'use strict';

  const GUARD = Symbol.for('alwaysOnXboxController.mainLoaded.v103');
  if (window[GUARD]) return;
  Object.defineProperty(window, GUARD, {
    value: true,
    enumerable: false,
    configurable: false,
    writable: false
  });

  const CHANNEL = '__ALWAYS_ON_XBOX_CTRL_V1__';
  const VIRTUAL_ID = 'Xbox 360 Controller (XInput STANDARD GAMEPAD)';
  const BUTTON_COUNT = 17;
  const AXIS_COUNT = 4;

  const navProto = typeof Navigator !== 'undefined' ? Navigator.prototype : null;
  const nativeGetGamepads =
    (navProto && typeof navProto.getGamepads === 'function' && navProto.getGamepads) ||
    (typeof navigator.getGamepads === 'function' && navigator.getGamepads.bind(navigator)) ||
    null;

  const nativeWebkitGetGamepads =
    (navProto && typeof navProto.webkitGetGamepads === 'function' && navProto.webkitGetGamepads) ||
    null;

  // Pre-allocated frozen Button object pool (eliminates 17 allocations per state frame!)
  const BTN_RELEASED = Object.freeze({ pressed: false, touched: false, value: 0 });
  const BTN_PRESSED = Object.freeze({ pressed: true, touched: true, value: 1 });
  const BTN_QUANT_POOL = new Array(101);
  BTN_QUANT_POOL[0] = BTN_RELEASED;
  BTN_QUANT_POOL[100] = BTN_PRESSED;

  function getPooledButton(rawVal) {
    let v = Number(rawVal);
    if (!Number.isFinite(v) || v <= 0) return BTN_RELEASED;
    if (v >= 1) return BTN_PRESSED;
    const q = (v * 100 + 0.5) | 0;
    let obj = BTN_QUANT_POOL[q];
    if (!obj) {
      const nv = q / 100;
      obj = Object.freeze({
        pressed: nv > 0.05,
        touched: nv > 0.01,
        value: nv
      });
      BTN_QUANT_POOL[q] = obj;
    }
    return obj;
  }

  let enabled = true;
  let connected = false;
  let virtualSlot = 0;
  let lastTimestamp = performance.now();
  let lastSeq = -1;
  let lastSession = '';

  const stateButtons = new Float32Array(BUTTON_COUNT);
  const stateAxes = new Float32Array(AXIS_COUNT);
  let cachedGamepad = null;

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function makeVibrationActuator() {
    return Object.freeze({
      type: 'dual-rumble',
      playEffect(type, params) {
        if (params && typeof params === 'object') {
          const duration = clamp(Number(params.duration) || 80, 10, 800);
          const strong = clamp(Number(params.strongMagnitude) || 0, 0, 1);
          const weak = clamp(Number(params.weakMagnitude) || 0, 0, 1);
          if (strong > 0.1 || weak > 0.1) {
            const msg = {
              source: CHANNEL,
              type: 'XVC_RUMBLE',
              duration,
              intensity: strong > weak ? strong : weak
            };
            try {
              window.top.postMessage(msg, '*');
            } catch (_) {
              try { window.parent.postMessage(msg, '*'); } catch (__) {}
            }
          }
        }
        return Promise.resolve('complete');
      },
      reset() {
        return Promise.resolve('complete');
      }
    });
  }

  const sharedActuator = makeVibrationActuator();
  const emptyHaptics = Object.freeze([]);

  function buildVirtualGamepad(isConnected) {
    const buttons = new Array(BUTTON_COUNT);
    for (let i = 0; i < BUTTON_COUNT; i++) {
      buttons[i] = getPooledButton(stateButtons[i]);
    }
    const axes = [stateAxes[0], stateAxes[1], stateAxes[2], stateAxes[3]];

    return Object.freeze({
      id: VIRTUAL_ID,
      index: virtualSlot,
      connected: !!isConnected,
      timestamp: lastTimestamp,
      mapping: 'standard',
      axes: Object.freeze(axes),
      buttons: Object.freeze(buttons),
      hand: '',
      pose: null,
      hapticActuators: emptyHaptics,
      vibrationActuator: sharedActuator
    });
  }

  function dispatchGamepadEvent(eventName, pad) {
    try {
      let ev;
      if (typeof GamepadEvent === 'function') {
        try {
          ev = new GamepadEvent(eventName, { gamepad: pad });
        } catch (_) {
          ev = new Event(eventName, { bubbles: false, cancelable: false });
          Object.defineProperty(ev, 'gamepad', { value: pad, enumerable: true });
        }
      } else {
        ev = new Event(eventName, { bubbles: false, cancelable: false });
        Object.defineProperty(ev, 'gamepad', { value: pad, enumerable: true });
      }
      window.dispatchEvent(ev);
    } catch (_) {}
  }

  function readNativeRaw() {
    if (!nativeGetGamepads) return null;
    try {
      return navProto ? nativeGetGamepads.call(navigator) : nativeGetGamepads();
    } catch (_) {
      return null;
    }
  }

  function computeAvailableSlot(raw) {
    if (!raw) return 0;
    const rawLen = raw.length || 0;
    const maxLen = rawLen > 4 ? rawLen : 4;
    for (let i = 0; i < maxLen; i++) {
      const item = i < rawLen ? raw[i] : null;
      if (!item || !item.connected) return i;
    }
    return maxLen;
  }

  function connectVirtual(forceReconnect) {
    if (!enabled) return;
    if (connected && !forceReconnect) return;
    if (connected && forceReconnect) disconnectVirtual();
    const raw = readNativeRaw();
    virtualSlot = computeAvailableSlot(raw);
    connected = true;
    lastTimestamp = performance.now();
    cachedGamepad = buildVirtualGamepad(true);
    dispatchGamepadEvent('gamepadconnected', cachedGamepad);
  }

  function disconnectVirtual() {
    if (!connected) return;
    const snapshot = buildVirtualGamepad(false);
    connected = false;
    cachedGamepad = null;
    lastTimestamp = performance.now();
    dispatchGamepadEvent('gamepaddisconnected', snapshot);
  }

  // Hot-path optimized: zero Array.from(), zero extra allocations when empty
  function patchedGetGamepads() {
    const raw = readNativeRaw();
    const rawLen = raw ? (raw.length || 0) : 0;
    const outLen = Math.max(4, rawLen, enabled && connected ? virtualSlot + 1 : 0);
    const out = new Array(outLen);

    for (let i = 0; i < outLen; i++) {
      const item = i < rawLen ? raw[i] : null;
      out[i] = item && item.connected ? item : null;
    }

    if (enabled && connected) {
      if (out[virtualSlot]) {
        virtualSlot = computeAvailableSlot(out);
        if (virtualSlot >= out.length) out.length = virtualSlot + 1;
        cachedGamepad = buildVirtualGamepad(true);
      } else if (!cachedGamepad) {
        cachedGamepad = buildVirtualGamepad(true);
      }
      out[virtualSlot] = cachedGamepad;
    }
    return out;
  }

  function installPatch() {
    try {
      if (navProto) {
        Object.defineProperty(navProto, 'getGamepads', {
          value: patchedGetGamepads,
          writable: true,
          configurable: true,
          enumerable: true
        });
      }
    } catch (_) {
      try {
        Object.defineProperty(navigator, 'getGamepads', {
          value: patchedGetGamepads,
          writable: true,
          configurable: true,
          enumerable: true
        });
      } catch (__) {}
    }

    if (nativeWebkitGetGamepads) {
      try {
        Object.defineProperty(navProto, 'webkitGetGamepads', {
          value: patchedGetGamepads,
          writable: true,
          configurable: true,
          enumerable: true
        });
      } catch (_) {}
    }
  }

  installPatch();

  function forwardDown(payload) {
    const frames = window.frames;
    const len = frames ? frames.length : 0;
    if (len === 0) return;
    for (let i = 0; i < len; i++) {
      try { frames[i].postMessage(payload, '*'); } catch (_) {}
    }
  }

  // Delta-checked decoder: rebuilds frozen gamepad object ONLY when an input actually changed
  function applyState(newState) {
    if (!newState || typeof newState !== 'object') return false;
    let changed = false;

    const nb = newState.buttons;
    if (nb && nb.length >= BUTTON_COUNT) {
      for (let i = 0; i < BUTTON_COUNT; i++) {
        let v = Number(nb[i]);
        if (!Number.isFinite(v)) v = 0;
        if (v < 0) v = 0;
        else if (v > 1) v = 1;
        if (stateButtons[i] !== v) {
          stateButtons[i] = v;
          changed = true;
        }
      }
    }

    const na = newState.axes;
    if (na && na.length >= AXIS_COUNT) {
      for (let i = 0; i < AXIS_COUNT; i++) {
        let v = Number(na[i]);
        if (!Number.isFinite(v)) v = 0;
        if (v < -1) v = -1;
        else if (v > 1) v = 1;
        if (Math.abs(stateAxes[i] - v) >= 0.0005 || (v === 0 && stateAxes[i] !== 0)) {
          stateAxes[i] = v;
          changed = true;
        }
      }
    }

    if (changed) {
      lastTimestamp = performance.now();
      if (enabled && connected) cachedGamepad = buildVirtualGamepad(true);
    }
    return changed;
  }

  function applyEnabled(flag) {
    const nextEnabled = !!flag;
    if (nextEnabled === enabled) {
      if (enabled && !connected) connectVirtual(false);
      return;
    }
    enabled = nextEnabled;
    if (enabled) connectVirtual(false);
    else disconnectVirtual();
  }

  window.addEventListener(
    'message',
    (event) => {
      const data = event.data;
      if (!data || typeof data !== 'object' || data.source !== CHANNEL) return;

      if (data.type === 'XVC_STATE') {
        if (typeof data.session === 'string' && typeof data.seq === 'number') {
          if (data.session === lastSession && data.seq <= lastSeq) return;
          lastSession = data.session;
          lastSeq = data.seq;
        }
        const changed = applyState(data.state);
        if (typeof data.enabled === 'boolean') applyEnabled(data.enabled);
        else if (enabled && !connected) connectVirtual(false);
        // Single-hop forward downward ONLY if child frames exist & state changed or forced
        if (changed || data.force) forwardDown(data);
        return;
      }

      if (data.type === 'XVC_CONFIG') {
        if (typeof data.enabled === 'boolean') applyEnabled(data.enabled);
        if (data.forward) forwardDown(data);
        return;
      }

      if (data.type === 'XVC_RECONNECT') {
        if (enabled) connectVirtual(true);
        if (data.forward) forwardDown(data);
        return;
      }

      if (data.type === 'XVC_REQUEST_SYNC' && window !== window.top) {
        try { window.parent.postMessage(data, '*'); } catch (_) {}
      }
    },
    false
  );

  // Immediately expose in getGamepads(), emit gamepadconnected once listeners attach
  if (document.readyState === 'loading') {
    const raw = readNativeRaw();
    virtualSlot = computeAvailableSlot(raw);
    connected = true;
    lastTimestamp = performance.now();
    cachedGamepad = buildVirtualGamepad(true);
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        if (enabled && connected && cachedGamepad) {
          dispatchGamepadEvent('gamepadconnected', cachedGamepad);
        }
      },
      { once: true }
    );
  } else {
    connectVirtual(false);
  }

  if (window !== window.top) {
    try {
      window.parent.postMessage({ source: CHANNEL, type: 'XVC_REQUEST_SYNC' }, '*');
    } catch (_) {}
  }
})();
