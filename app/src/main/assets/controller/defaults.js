// Always-On Xbox Controller v1.0.3 - Shared Defaults (idempotent across MV3 worlds)
if (!globalThis.__XVC_DEFAULTS_READY_V103__) {
  globalThis.__XVC_DEFAULTS_READY_V103__ = true;

  globalThis.XVC_THEMES = ['obsidian', 'carbon', 'arctic', 'cyber'];

  globalThis.XVC_DEFAULT_LAYOUTS = {
    split: {
  "lt": {
    "ax": "left",
    "ay": "bottom",
    "dx": 62,
    "dy": -248,
    "scale": 1.0
  },
  "lb": {
    "ax": "left",
    "ay": "bottom",
    "dx": 62,
    "dy": -208,
    "scale": 1.0
  },
  "lstick": {
    "ax": "left",
    "ay": "bottom",
    "dx": 68,
    "dy": -114,
    "scale": 1.0
  },
  "l3": {
    "ax": "left",
    "ay": "bottom",
    "dx": 176,
    "dy": -164,
    "scale": 1.0
  },
  "dpad": {
    "ax": "left",
    "ay": "bottom",
    "dx": 184,
    "dy": -74,
    "scale": 1.0
  },
  "rt": {
    "ax": "right",
    "ay": "bottom",
    "dx": -62,
    "dy": -248,
    "scale": 1.0
  },
  "rb": {
    "ax": "right",
    "ay": "bottom",
    "dx": -62,
    "dy": -208,
    "scale": 1.0
  },
  "btnY": {
    "ax": "right",
    "ay": "bottom",
    "dx": -76,
    "dy": -150,
    "scale": 1.0
  },
  "btnA": {
    "ax": "right",
    "ay": "bottom",
    "dx": -76,
    "dy": -68,
    "scale": 1.0
  },
  "btnX": {
    "ax": "right",
    "ay": "bottom",
    "dx": -117,
    "dy": -109,
    "scale": 1.0
  },
  "btnB": {
    "ax": "right",
    "ay": "bottom",
    "dx": -35,
    "dy": -109,
    "scale": 1.0
  },
  "r3": {
    "ax": "right",
    "ay": "bottom",
    "dx": -182,
    "dy": -164,
    "scale": 1.0
  },
  "rstick": {
    "ax": "right",
    "ay": "bottom",
    "dx": -192,
    "dy": -74,
    "scale": 1.0
  },
  "edit": {
    "ax": "center",
    "ay": "bottom",
    "dx": -96,
    "dy": -32,
    "scale": 1.0
  },
  "view": {
    "ax": "center",
    "ay": "bottom",
    "dx": -54,
    "dy": -32,
    "scale": 1.0
  },
  "guide": {
    "ax": "center",
    "ay": "bottom",
    "dx": 0,
    "dy": -32,
    "scale": 1.0
  },
  "menu": {
    "ax": "center",
    "ay": "bottom",
    "dx": 54,
    "dy": -32,
    "scale": 1.0
  },
  "collapse": {
    "ax": "center",
    "ay": "bottom",
    "dx": 96,
    "dy": -32,
    "scale": 1.0
  }
},
    classic: {
  "lt": {
    "ax": "center",
    "ay": "bottom",
    "dx": -222,
    "dy": -208,
    "scale": 1.0
  },
  "lb": {
    "ax": "center",
    "ay": "bottom",
    "dx": -222,
    "dy": -170,
    "scale": 1.0
  },
  "l3": {
    "ax": "center",
    "ay": "bottom",
    "dx": -132,
    "dy": -170,
    "scale": 1.0
  },
  "lstick": {
    "ax": "center",
    "ay": "bottom",
    "dx": -212,
    "dy": -92,
    "scale": 1.0
  },
  "dpad": {
    "ax": "center",
    "ay": "bottom",
    "dx": -104,
    "dy": -64,
    "scale": 1.0
  },
  "rt": {
    "ax": "center",
    "ay": "bottom",
    "dx": 222,
    "dy": -208,
    "scale": 1.0
  },
  "rb": {
    "ax": "center",
    "ay": "bottom",
    "dx": 222,
    "dy": -170,
    "scale": 1.0
  },
  "r3": {
    "ax": "center",
    "ay": "bottom",
    "dx": 132,
    "dy": -170,
    "scale": 1.0
  },
  "rstick": {
    "ax": "center",
    "ay": "bottom",
    "dx": 104,
    "dy": -64,
    "scale": 1.0
  },
  "btnY": {
    "ax": "center",
    "ay": "bottom",
    "dx": 212,
    "dy": -132,
    "scale": 1.0
  },
  "btnA": {
    "ax": "center",
    "ay": "bottom",
    "dx": 212,
    "dy": -52,
    "scale": 1.0
  },
  "btnX": {
    "ax": "center",
    "ay": "bottom",
    "dx": 172,
    "dy": -92,
    "scale": 1.0
  },
  "btnB": {
    "ax": "center",
    "ay": "bottom",
    "dx": 252,
    "dy": -92,
    "scale": 1.0
  },
  "edit": {
    "ax": "center",
    "ay": "bottom",
    "dx": -24,
    "dy": -188,
    "scale": 1.0
  },
  "collapse": {
    "ax": "center",
    "ay": "bottom",
    "dx": 24,
    "dy": -188,
    "scale": 1.0
  },
  "view": {
    "ax": "center",
    "ay": "bottom",
    "dx": -52,
    "dy": -138,
    "scale": 1.0
  },
  "guide": {
    "ax": "center",
    "ay": "bottom",
    "dx": 0,
    "dy": -138,
    "scale": 1.0
  },
  "menu": {
    "ax": "center",
    "ay": "bottom",
    "dx": 52,
    "dy": -138,
    "scale": 1.0
  }
}
  };

  globalThis.xvcClone = function xvcClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  };

  globalThis.XVC_DEFAULT_SETTINGS = {
    schemaVersion: 3,
    enabled: true,
    visible: true,
    theme: 'obsidian',
    zeroBlur: true,
    opacity: 0.84,
    scale: 1.0,
    deadzone: 0.08,
    stickSensitivity: 1.0,
    stickModeLeft: 'adaptive',
    stickModeRight: 'fixed',
    adaptiveFollow: true,
    adaptiveWideZone: false,
    layout: 'split',
    editMode: false,
    snapGrid: true,
    haptics: true,
    keyboardFallback: false,
    miniCollapsed: false,
    positions: globalThis.xvcClone(globalThis.XVC_DEFAULT_LAYOUTS)
  };

  globalThis.xvcMergeLayout = function xvcMergeLayout(base, override) {
    const out = {};
    for (const id of Object.keys(base)) {
      const def = base[id];
      const ov = override && override[id];
      if (ov && typeof ov === 'object') {
        out[id] = {
          ax: ov.ax === 'left' || ov.ax === 'center' || ov.ax === 'right' ? ov.ax : def.ax,
          ay: ov.ay === 'top' || ov.ay === 'bottom' ? ov.ay : def.ay,
          dx: Number.isFinite(Number(ov.dx)) ? Number(ov.dx) : def.dx,
          dy: Number.isFinite(Number(ov.dy)) ? Number(ov.dy) : def.dy,
          scale: Number.isFinite(Number(ov.scale)) ? Math.min(1.8, Math.max(0.55, Number(ov.scale))) : def.scale
        };
      } else {
        out[id] = Object.assign({}, def);
      }
    }
    return out;
  };

  globalThis.xvcMergeSettings = function xvcMergeSettings(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const base = globalThis.xvcClone(globalThis.XVC_DEFAULT_SETTINGS);
    const merged = Object.assign(base, src);
    merged.schemaVersion = 3;
    merged.layout = src.layout === 'classic' ? 'classic' : 'split';
    merged.theme = globalThis.XVC_THEMES.includes(src.theme) ? src.theme : 'obsidian';
    merged.zeroBlur = typeof src.zeroBlur === 'boolean' ? src.zeroBlur : true;
    merged.stickModeLeft = src.stickModeLeft === 'fixed' ? 'fixed' : (src.stickModeLeft === 'adaptive' ? 'adaptive' : base.stickModeLeft);
    merged.stickModeRight = src.stickModeRight === 'adaptive' ? 'adaptive' : (src.stickModeRight === 'fixed' ? 'fixed' : base.stickModeRight);
    merged.positions = {
      split: globalThis.xvcMergeLayout(globalThis.XVC_DEFAULT_LAYOUTS.split, src.positions && src.positions.split),
      classic: globalThis.xvcMergeLayout(globalThis.XVC_DEFAULT_LAYOUTS.classic, src.positions && src.positions.classic)
    };
    delete merged.dragMode;
    delete merged.offsetX;
    delete merged.offsetY;
    return merged;
  };
}


// ==================== v1.1.0 KB+M, Keybind & Mouse Helpers ====================
if (!globalThis.__XVC_KBM_DEFAULTS_READY_V110__) {
  globalThis.__XVC_KBM_DEFAULTS_READY_V110__ = true;

  globalThis.XVC_BUTTON_OPTIONS = [
    { id: 'none', label: 'Tidak ada' },
    { id: 'A', label: 'A' },
    { id: 'B', label: 'B' },
    { id: 'X', label: 'X' },
    { id: 'Y', label: 'Y' },
    { id: 'LB', label: 'LB' },
    { id: 'RB', label: 'RB' },
    { id: 'LT', label: 'LT' },
    { id: 'RT', label: 'RT' },
    { id: 'LS', label: 'LS (L3)' },
    { id: 'RS', label: 'RS (R3)' },
    { id: 'View', label: 'View / Back' },
    { id: 'Menu', label: 'Menu / Start' },
    { id: 'Xbox', label: 'Xbox Guide' },
    { id: 'DpadUp', label: 'D-Pad Atas' },
    { id: 'DpadDown', label: 'D-Pad Bawah' },
    { id: 'DpadLeft', label: 'D-Pad Kiri' },
    { id: 'DpadRight', label: 'D-Pad Kanan' }
  ];

  globalThis.XVC_DEFAULT_MOUSE_CONFIG = {
    enabled: false,
    targetStick: 'right',
    lockMode: 'pointerlock',
    sensitivityX: 1.15,
    sensitivityY: 1.0,
    smoothing: 0.25,
    deadzone: 0.02,
    invertX: false,
    invertY: false,
    preventContextMenu: true,
    wheelUpAction: 'none',
    wheelDownAction: 'none'
  };

  globalThis.XVC_DEFAULT_KEYBINDS = {
    ls_up: 'KeyW',
    ls_down: 'KeyS',
    ls_left: 'KeyA',
    ls_right: 'KeyD',
    btn_a: 'Space',
    btn_b: 'KeyC',
    btn_x: 'KeyR',
    btn_y: 'KeyE',
    btn_lb: 'KeyQ',
    btn_rb: 'KeyF',
    btn_lt: 'MouseRight',
    btn_rt: 'MouseLeft',
    btn_l3: 'ShiftLeft',
    btn_r3: 'KeyV',
    dpad_up: 'ArrowUp',
    dpad_down: 'ArrowDown',
    dpad_left: 'ArrowLeft',
    dpad_right: 'ArrowRight',
    btn_view: 'Tab',
    btn_menu: 'Escape',
    btn_guide: 'KeyG',
    mouse_lock: 'Backquote'
  };

  globalThis.XVC_KEYBIND_META = [
    {
      group: 'Gerak (Analog Kiri)',
      items: [
        { id: 'ls_up', label: 'Maju / Atas' },
        { id: 'ls_down', label: 'Mundur / Bawah' },
        { id: 'ls_left', label: 'Kiri' },
        { id: 'ls_right', label: 'Kanan' },
        { id: 'btn_l3', label: 'L3 (Sprint)' }
      ]
    },
    {
      group: 'Aksi & Tombol Wajah',
      items: [
        { id: 'btn_a', label: 'A (Lompat / Konfirmasi)' },
        { id: 'btn_b', label: 'B (Kembali / Jongkok)' },
        { id: 'btn_x', label: 'X (Reload / Interaksi)' },
        { id: 'btn_y', label: 'Y (Ganti Senjata)' },
        { id: 'btn_r3', label: 'R3 (Melee / Klik Kanan)' }
      ]
    },
    {
      group: 'Bumper & Trigger',
      items: [
        { id: 'btn_lb', label: 'LB' },
        { id: 'btn_rb', label: 'RB' },
        { id: 'btn_lt', label: 'LT (Bidik / Rem)' },
        { id: 'btn_rt', label: 'RT (Tembak / Gas)' }
      ]
    },
    {
      group: 'D-Pad & Sistem',
      items: [
        { id: 'dpad_up', label: 'D-Pad Atas' },
        { id: 'dpad_down', label: 'D-Pad Bawah' },
        { id: 'dpad_left', label: 'D-Pad Kiri' },
        { id: 'dpad_right', label: 'D-Pad Kanan' },
        { id: 'btn_view', label: 'View / Back' },
        { id: 'btn_menu', label: 'Menu / Start' },
        { id: 'btn_guide', label: 'Xbox Guide' },
        { id: 'mouse_lock', label: 'Toggle Mouse Lock' }
      ]
    }
  ];

  globalThis.xvcMergeMouseConfig = function xvcMergeMouseConfig(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const out = Object.assign({}, globalThis.XVC_DEFAULT_MOUSE_CONFIG, src);
    out.targetStick = out.targetStick === 'left' ? 'left' : 'right';
    out.lockMode = (out.lockMode === 'drag' || out.lockMode === 'cursor') ? out.lockMode : 'pointerlock';
    out.sensitivityX = Math.min(4, Math.max(0.1, Number(out.sensitivityX) || 1.15));
    out.sensitivityY = Math.min(4, Math.max(0.1, Number(out.sensitivityY) || 1.0));
    out.smoothing = Math.min(0.85, Math.max(0, Number(out.smoothing) || 0));
    out.deadzone = Math.min(0.25, Math.max(0, Number(out.deadzone) || 0));
    out.wheelUpAction = typeof out.wheelUpAction === 'string' && out.wheelUpAction ? out.wheelUpAction : 'none';
    out.wheelDownAction = typeof out.wheelDownAction === 'string' && out.wheelDownAction ? out.wheelDownAction : 'none';
    return out;
  };

  globalThis.xvcMergeKeybinds = function xvcMergeKeybinds(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const out = Object.assign({}, globalThis.XVC_DEFAULT_KEYBINDS);
    Object.keys(src).forEach((k) => {
      if (typeof src[k] === 'string') out[k] = src[k];
    });
    return out;
  };

  globalThis.xvcFormatKeyCode = function xvcFormatKeyCode(code) {
    if (!code) return 'Kosong';
    const map = {
      Space: 'Space',
      Backquote: '` / ~',
      MouseLeft: 'LMB',
      MouseRight: 'RMB',
      MouseMiddle: 'MMB',
      Mouse4: 'M4',
      Mouse5: 'M5',
      ShiftLeft: 'L-Shift',
      ShiftRight: 'R-Shift',
      ControlLeft: 'L-Ctrl',
      ControlRight: 'R-Ctrl',
      AltLeft: 'L-Alt',
      AltRight: 'R-Alt',
      ArrowUp: '↑',
      ArrowDown: '↓',
      ArrowLeft: '←',
      ArrowRight: '→',
      Escape: 'Esc'
    };
    if (map[code]) return map[code];
    if (code.startsWith('Key')) return code.slice(3);
    if (code.startsWith('Digit')) return code.slice(5);
    return code;
  };

  globalThis.XVC_KBM_PRESETS = {
    fps: {
      label: 'FPS Shooter',
      keyboardFallback: true,
      preventScrollKeys: true,
      hideOverlayWhenKbm: true,
      keybinds: Object.assign({}, globalThis.XVC_DEFAULT_KEYBINDS),
      mouseConfig: Object.assign({}, globalThis.XVC_DEFAULT_MOUSE_CONFIG, { enabled: true, lockMode: 'pointerlock', sensitivityX: 1.25, sensitivityY: 1.05 })
    },
    action: {
      label: 'Action / Adventure',
      keyboardFallback: true,
      preventScrollKeys: true,
      hideOverlayWhenKbm: false,
      keybinds: Object.assign({}, globalThis.XVC_DEFAULT_KEYBINDS, { btn_b: 'ShiftLeft', btn_l3: 'KeyZ', btn_rb: 'MouseRight', btn_lt: 'KeyF' }),
      mouseConfig: Object.assign({}, globalThis.XVC_DEFAULT_MOUSE_CONFIG, { enabled: true, lockMode: 'pointerlock', sensitivityX: 1.0, sensitivityY: 0.95 })
    },
    racing: {
      label: 'Racing',
      keyboardFallback: true,
      preventScrollKeys: true,
      hideOverlayWhenKbm: false,
      keybinds: Object.assign({}, globalThis.XVC_DEFAULT_KEYBINDS, { btn_rt: 'KeyW', btn_lt: 'KeyS', ls_up: '', ls_down: '', btn_a: 'Space', btn_b: 'KeyE', btn_x: 'KeyR' }),
      mouseConfig: Object.assign({}, globalThis.XVC_DEFAULT_MOUSE_CONFIG, { enabled: false })
    },
    classic_kbd: {
      label: 'Classic Keyboard',
      keyboardFallback: true,
      preventScrollKeys: true,
      hideOverlayWhenKbm: false,
      keybinds: Object.assign({}, globalThis.XVC_DEFAULT_KEYBINDS, { btn_rt: 'KeyJ', btn_lt: 'KeyK', btn_a: 'Space', btn_b: 'KeyL' }),
      mouseConfig: Object.assign({}, globalThis.XVC_DEFAULT_MOUSE_CONFIG, { enabled: false })
    }
  };

  // Pastikan XVC_DEFAULT_SETTINGS & xvcMergeSettings selalu menyertakan KB+M & mouseConfig
  globalThis.XVC_DEFAULT_SETTINGS.mouseConfig = globalThis.xvcClone(globalThis.XVC_DEFAULT_MOUSE_CONFIG);
  globalThis.XVC_DEFAULT_SETTINGS.keybinds = globalThis.xvcClone(globalThis.XVC_DEFAULT_KEYBINDS);
  globalThis.XVC_DEFAULT_SETTINGS.activeKbmPreset = 'fps';
  globalThis.XVC_DEFAULT_SETTINGS.preventScrollKeys = true;
  globalThis.XVC_DEFAULT_SETTINGS.hideOverlayWhenKbm = false;

  const _origMerge = globalThis.xvcMergeSettings;
  globalThis.xvcMergeSettings = function xvcMergeSettings(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    const merged = _origMerge(src);
    merged.mouseConfig = globalThis.xvcMergeMouseConfig(src.mouseConfig);
    merged.keybinds = globalThis.xvcMergeKeybinds(src.keybinds);
    merged.activeKbmPreset = typeof src.activeKbmPreset === 'string' ? src.activeKbmPreset : 'fps';
    merged.preventScrollKeys = typeof src.preventScrollKeys === 'boolean' ? src.preventScrollKeys : true;
    merged.hideOverlayWhenKbm = typeof src.hideOverlayWhenKbm === 'boolean' ? src.hideOverlayWhenKbm : false;
    return merged;
  };
}

