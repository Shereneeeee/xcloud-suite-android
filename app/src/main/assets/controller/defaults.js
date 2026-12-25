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


if (!Array.isArray(globalThis.XVC_BUTTON_OPTIONS)) {
  globalThis.XVC_BUTTON_OPTIONS = [
    { id: '', label: 'Tidak ada' },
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
    { id: 'DpadUp', label: 'D-Pad Up' },
    { id: 'DpadDown', label: 'D-Pad Down' },
    { id: 'DpadLeft', label: 'D-Pad Left' },
    { id: 'DpadRight', label: 'D-Pad Right' }
  ];
}
