// Always-On Xbox Controller v1.0.3
// Performance / Decoder Fixes:
//  1) Zero-Blur Decoder Boost (default ON): removes backdrop-filter readbacks over hardware-decoded video streams
//  2) No full-viewport opacity group layer: opacity applied strictly to individual compact controls (--xvc-op)
//  3) 100% GPU compositor positioning via translate3d() + single unified rAF loop (zero left/top reflow!)
//  4) Delta-checked single-hop postMessage (no iframe double-broadcast, no deadzone spam)
//  5) Removed permanent setInterval(1500) polling -> lightweight childList MutationObserver only
// Modern Design Upgrades:
//  - 4 themes: Obsidian Neon, Carbon Stealth, Arctic Frost, Cyber Indigo
//  - Xbox Series X|S inspired faceted D-Pad SVG, contoured LT/RT/LB/RB, precision stick ring with cardinal ticks
(() => {
  'use strict';

  if (window !== window.top) return;

  const GUARD = Symbol.for('alwaysOnXboxController.overlayLoaded.v103');
  if (window[GUARD]) return;
  Object.defineProperty(window, GUARD, {
    value: true,
    enumerable: false,
    configurable: false,
    writable: false
  });

  const CHANNEL = '__ALWAYS_ON_XBOX_CTRL_V1__';
  const HOST_ATTR = 'data-xvc-host';
  const SESSION_ID = Math.random().toString(36).slice(2) + '-' + Date.now().toString(36);
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const CONTROLS_META = {
    lt:       { name: 'LT Trigger',    w: 84, h: 30, kind: 'btn',      btnIdx: 6  },
    lb:       { name: 'LB Bumper',     w: 82, h: 27, kind: 'btn',      btnIdx: 4  },
    l3:       { name: 'L3 (Stick L)',  w: 42, h: 26, kind: 'btn',      btnIdx: 10 },
    lstick:   { name: 'Analog Kiri',   w: 98, h: 98, kind: 'stick',    stickKey: 'left'  },
    dpad:     { name: 'D-Pad',         w: 90, h: 90, kind: 'dpad' },
    rt:       { name: 'RT Trigger',    w: 84, h: 30, kind: 'btn',      btnIdx: 7  },
    rb:       { name: 'RB Bumper',     w: 82, h: 27, kind: 'btn',      btnIdx: 5  },
    r3:       { name: 'R3 (Stick R)',  w: 42, h: 26, kind: 'btn',      btnIdx: 11 },
    rstick:   { name: 'Analog Kanan',  w: 98, h: 98, kind: 'stick',    stickKey: 'right' },
    btnY:     { name: 'Tombol Y',      w: 42, h: 42, kind: 'btn',      btnIdx: 3  },
    btnA:     { name: 'Tombol A',      w: 42, h: 42, kind: 'btn',      btnIdx: 0  },
    btnX:     { name: 'Tombol X',      w: 42, h: 42, kind: 'btn',      btnIdx: 2  },
    btnB:     { name: 'Tombol B',      w: 42, h: 42, kind: 'btn',      btnIdx: 1  },
    view:     { name: 'View (Select)', w: 36, h: 26, kind: 'btn',      btnIdx: 8  },
    guide:    { name: 'Xbox Guide',    w: 42, h: 42, kind: 'btn',      btnIdx: 16 },
    menu:     { name: 'Menu (Start)',  w: 36, h: 26, kind: 'btn',      btnIdx: 9  },
    edit:     { name: 'Tombol Edit',   w: 30, h: 30, kind: 'action'   },
    collapse: { name: 'Ciutkan',       w: 30, h: 30, kind: 'action'   }
  };

  let settings = xvcClone(XVC_DEFAULT_SETTINGS);
  let seq = 0;

  const stateButtons = new Array(17).fill(0);
  const stateAxes = [0, 0, 0, 0];
  const lastSentButtons = new Array(17).fill(0);
  const lastSentAxes = [0, 0, 0, 0];
  const activeButtonSources = Array.from({ length: 17 }, () => new Set());

  // Reusable payload container (avoids GC churn during 60/120Hz analog drags)
  const reusablePayload = {
    source: CHANNEL,
    type: 'XVC_STATE',
    session: SESSION_ID,
    seq: 0,
    enabled: true,
    force: false,
    state: {
      buttons: stateButtons,
      axes: stateAxes
    }
  };

  // Closed Shadow DOM refs
  let hostEl = null;
  let shadowRoot = null;
  let rootLayer = null;
  let editToolbar = null;
  let editGrid = null;
  let wideZoneLeft = null;
  let wideZoneRight = null;
  let miniOrb = null;
  let selectedId = null;

  const controlEls = new Map();
  const buttonEls = new Map();

  const sticks = {
    left: {
      hitEl: null, ringEl: null, knobEl: null, badgeEl: null,
      pointerId: null, originX: 0, originY: 0, homeX: 0, homeY: 0,
      maxRadius: 34, rawX: 0, rawY: 0, activeScale: 1, pendingVisual: false
    },
    right: {
      hitEl: null, ringEl: null, knobEl: null, badgeEl: null,
      pointerId: null, originX: 0, originY: 0, homeX: 0, homeY: 0,
      maxRadius: 34, rawX: 0, rawY: 0, activeScale: 1, pendingVisual: false
    }
  };

  const dpadState = { padEl: null, arms: {}, pointerId: null, activeDirs: new Set() };
  const editDrag = {
    active: false, id: null, pointerId: null,
    startX: 0, startY: 0, startCX: 0, startCY: 0,
    curCX: 0, curCY: 0, curScale: 1,
    moved: false, pendingVisual: false
  };

  let dirtyState = false;
  let rafId = 0;

  const STYLE_TEXT = `
    :host {
      all: initial;
      position: fixed;
      inset: 0;
      z-index: 2147483647;
      pointer-events: none;
      display: block;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
    }

    * {
      box-sizing: border-box;
      -webkit-tap-highlight-color: transparent;
      user-select: none;
      -webkit-user-select: none;
    }

    /* ============================================================
       MODERN THEME TOKENS (100% pure CSS gradients — zero GPU blur!)
       ============================================================ */
    .xvc-layer,
    .xvc-mini-orb {
      --xvc-op: 0.84;
      --surf: linear-gradient(165deg, rgba(24, 31, 35, 0.88) 0%, rgba(10, 14, 17, 0.90) 100%);
      --surf-soft: linear-gradient(165deg, rgba(20, 27, 31, 0.72) 0%, rgba(9, 13, 16, 0.78) 100%);
      --surf-pressed: linear-gradient(165deg, #22c55e 0%, #059669 100%);
      --rim: rgba(255, 255, 255, 0.16);
      --rim-top: rgba(255, 255, 255, 0.28);
      --fg: #f1f5f9;
      --fg-pressed: #ffffff;
      --accent: #10b981;
      --accent-bright: #34d399;
      --accent-soft: rgba(16, 185, 129, 0.24);
      --stick-base: radial-gradient(circle at 50% 30%, rgba(28, 36, 40, 0.76) 0%, rgba(8, 12, 15, 0.84) 100%);
      --stick-cap: radial-gradient(circle at 38% 30%, #4b5563 0%, #232c33 58%, #0f1418 100%);
      --stick-cap-rim: rgba(255, 255, 255, 0.26);
      --stick-tick: rgba(255, 255, 255, 0.26);
      --dpad-bezel: rgba(12, 17, 20, 0.82);
      --dpad-arm: #1e272c;
      --dpad-arm-stroke: rgba(255, 255, 255, 0.16);
      --dpad-arrow: rgba(241, 245, 249, 0.84);
      --dpad-core: #0d1216;
      --face-bg: radial-gradient(circle at 36% 24%, rgba(36, 43, 49, 0.92) 0%, rgba(12, 16, 20, 0.92) 72%);
      --face-a: #34d399;
      --face-b: #fb7185;
      --face-x: #38bdf8;
      --face-y: #facc15;
      --guide-bg: radial-gradient(circle at 35% 28%, #22c55e 0%, #047857 100%);
      --guide-rim: rgba(167, 243, 208, 0.65);
      --bar-bg: rgba(10, 14, 17, 0.95);
    }

    .xvc-layer[data-theme="carbon"],
    .xvc-mini-orb[data-theme="carbon"] {
      --surf: linear-gradient(165deg, rgba(32, 34, 39, 0.84) 0%, rgba(16, 17, 20, 0.86) 100%);
      --surf-soft: linear-gradient(165deg, rgba(24, 25, 29, 0.68) 0%, rgba(12, 13, 16, 0.74) 100%);
      --surf-pressed: linear-gradient(165deg, #f8fafc 0%, #cbd5e1 100%);
      --rim: rgba(255, 255, 255, 0.14);
      --rim-top: rgba(255, 255, 255, 0.25);
      --fg: #f8fafc;
      --fg-pressed: #0f172a;
      --accent: #e2e8f0;
      --accent-bright: #ffffff;
      --accent-soft: rgba(241, 245, 249, 0.20);
      --stick-base: radial-gradient(circle at 50% 30%, rgba(36, 38, 44, 0.72) 0%, rgba(12, 13, 16, 0.80) 100%);
      --stick-cap: radial-gradient(circle at 38% 30%, #52525b 0%, #27272a 60%, #141417 100%);
      --dpad-bezel: rgba(16, 17, 20, 0.80);
      --dpad-arm: #25272d;
      --dpad-core: #121316;
      --face-bg: radial-gradient(circle at 36% 24%, rgba(42, 44, 50, 0.90) 0%, rgba(15, 16, 19, 0.90) 72%);
      --guide-bg: radial-gradient(circle at 35% 28%, #52525b 0%, #18181b 100%);
      --guide-rim: rgba(255, 255, 255, 0.45);
      --bar-bg: rgba(15, 16, 19, 0.95);
    }

    .xvc-layer[data-theme="arctic"],
    .xvc-mini-orb[data-theme="arctic"] {
      --surf: linear-gradient(165deg, rgba(255, 255, 255, 0.90) 0%, rgba(226, 232, 240, 0.86) 100%);
      --surf-soft: linear-gradient(165deg, rgba(248, 250, 252, 0.78) 0%, rgba(215, 224, 235, 0.76) 100%);
      --surf-pressed: linear-gradient(165deg, #10b981 0%, #047857 100%);
      --rim: rgba(15, 23, 42, 0.16);
      --rim-top: rgba(255, 255, 255, 0.90);
      --fg: #0f172a;
      --fg-pressed: #ffffff;
      --accent: #059669;
      --accent-bright: #10b981;
      --accent-soft: rgba(16, 185, 129, 0.18);
      --stick-base: radial-gradient(circle at 50% 30%, rgba(255, 255, 255, 0.80) 0%, rgba(203, 213, 225, 0.82) 100%);
      --stick-cap: radial-gradient(circle at 38% 30%, #ffffff 0%, #e2e8f0 62%, #94a3b8 100%);
      --stick-cap-rim: rgba(15, 23, 42, 0.20);
      --stick-tick: rgba(15, 23, 42, 0.28);
      --dpad-bezel: rgba(241, 245, 249, 0.86);
      --dpad-arm: #e2e8f0;
      --dpad-arm-stroke: rgba(15, 23, 42, 0.18);
      --dpad-arrow: rgba(15, 23, 42, 0.78);
      --dpad-core: #cbd5e1;
      --face-bg: radial-gradient(circle at 36% 24%, rgba(255, 255, 255, 0.95) 0%, rgba(226, 232, 240, 0.92) 74%);
      --face-a: #059669;
      --face-b: #e11d48;
      --face-x: #0284c7;
      --face-y: #ca8a04;
      --guide-bg: radial-gradient(circle at 35% 28%, #10b981 0%, #047857 100%);
      --guide-rim: rgba(255, 255, 255, 0.82);
      --bar-bg: rgba(248, 250, 252, 0.96);
    }

    .xvc-layer[data-theme="cyber"],
    .xvc-mini-orb[data-theme="cyber"] {
      --surf: linear-gradient(165deg, rgba(29, 31, 60, 0.88) 0%, rgba(12, 13, 28, 0.91) 100%);
      --surf-soft: linear-gradient(165deg, rgba(22, 24, 48, 0.74) 0%, rgba(10, 11, 24, 0.80) 100%);
      --surf-pressed: linear-gradient(165deg, #38bdf8 0%, #6366f1 100%);
      --rim: rgba(167, 139, 250, 0.28);
      --rim-top: rgba(56, 189, 248, 0.45);
      --fg: #f0f9ff;
      --fg-pressed: #ffffff;
      --accent: #38bdf8;
      --accent-bright: #7dd3fc;
      --accent-soft: rgba(56, 189, 248, 0.24);
      --stick-base: radial-gradient(circle at 50% 30%, rgba(30, 32, 64, 0.78) 0%, rgba(10, 11, 26, 0.84) 100%);
      --stick-cap: radial-gradient(circle at 38% 30%, #4f46e5 0%, #1e1b4b 64%, #0f1024 100%);
      --stick-cap-rim: rgba(125, 211, 252, 0.36);
      --stick-tick: rgba(125, 211, 252, 0.32);
      --dpad-bezel: rgba(14, 15, 34, 0.84);
      --dpad-arm: #22264a;
      --dpad-arm-stroke: rgba(125, 211, 252, 0.22);
      --dpad-core: #10122a;
      --face-bg: radial-gradient(circle at 36% 24%, rgba(38, 41, 78, 0.92) 0%, rgba(14, 15, 34, 0.92) 72%);
      --guide-bg: radial-gradient(circle at 35% 28%, #38bdf8 0%, #4f46e5 100%);
      --guide-rim: rgba(186, 230, 253, 0.65);
      --bar-bg: rgba(13, 14, 30, 0.96);
    }

    /* IMPORTANT: Keep .xvc-layer ALWAYS opacity: 1 so Chromium never allocates a full-screen 100vw×100vh surface! */
    .xvc-layer {
      position: fixed;
      inset: 0;
      pointer-events: none;
      opacity: 1;
      contain: style;
    }

    .xvc-layer.is-hidden {
      display: none !important;
    }

    /* Snap grid overlay (Edit Mode only) */
    .xvc-grid {
      display: none;
      position: fixed;
      inset: 0;
      pointer-events: none;
      background-image:
        linear-gradient(to right, rgba(52, 211, 153, 0.14) 1px, transparent 1px),
        linear-gradient(to bottom, rgba(52, 211, 153, 0.14) 1px, transparent 1px);
      background-size: 24px 24px;
      z-index: 0;
    }

    .xvc-layer.is-edit-mode.show-grid .xvc-grid {
      display: block;
    }

    .xvc-layer.is-edit-mode {
      background: rgba(6, 10, 12, 0.26);
    }

    /* Wide adaptive touch zones behind all controls */
    .xvc-wide-zone {
      display: none;
      position: fixed;
      bottom: 0;
      top: 28vh;
      width: 44vw;
      pointer-events: auto;
      touch-action: none;
      z-index: 1;
    }

    .xvc-wide-zone.left { left: 0; }
    .xvc-wide-zone.right { right: 0; }
    .xvc-wide-zone.is-enabled { display: block; }
    .xvc-layer.is-edit-mode .xvc-wide-zone { display: none !important; }

    /* Control wrappers anchored at (0,0), moved strictly via GPU translate3d() */
    .xvc-ctrl {
      position: fixed;
      left: 0;
      top: 0;
      transform: translate3d(0px, 0px, 0px) translate(-50%, -50%) scale(1);
      transform-origin: center center;
      pointer-events: none;
      z-index: 14;
      opacity: var(--xvc-op, 0.84);
      contain: layout style;
    }

    .xvc-ctrl[data-id="lstick"],
    .xvc-ctrl[data-id="rstick"] {
      z-index: 10;
      opacity: 1; /* hit target itself is transparent */
    }

    .xvc-layer.is-edit-mode .xvc-stick-ring { opacity: 1; }

    .xvc-layer.is-edit-mode .xvc-ctrl {
      pointer-events: auto !important;
      touch-action: none;
      cursor: grab;
      z-index: 20;
      opacity: 1;
    }

    .xvc-layer.is-edit-mode .xvc-ctrl::after {
      content: "";
      position: absolute;
      inset: -4px;
      border-radius: 14px;
      border: 1.5px dashed rgba(255, 255, 255, 0.42);
      pointer-events: none;
    }

    .xvc-layer.is-edit-mode .xvc-ctrl[data-shape="circle"]::after {
      border-radius: 50%;
    }

    .xvc-layer.is-edit-mode .xvc-ctrl.is-selected {
      z-index: 32;
    }

    .xvc-layer.is-edit-mode .xvc-ctrl.is-selected::after {
      inset: -5px;
      border: 2px solid var(--accent-bright);
    }

    .xvc-layer.is-edit-mode .xvc-ctrl.is-dragging {
      cursor: grabbing;
      z-index: 42;
      will-change: transform;
    }

    /* Modern Zero-Blur Glass Buttons (layered highlight gradient + crisp rim) */
    .xvc-btn {
      pointer-events: auto;
      touch-action: none;
      width: 100%;
      height: 100%;
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--fg);
      font-weight: 700;
      letter-spacing: 0.04em;
      background: var(--surf);
      border: 1.25px solid var(--rim);
      border-top-color: var(--rim-top);
      cursor: pointer;
      transform: scale3d(1, 1, 1);
      transition: transform 55ms cubic-bezier(0.2, 0.8, 0.2, 1), border-color 55ms ease;
    }

    /* Optional real blur ONLY when user explicitly disables Zero-Blur Decoder Boost */
    .xvc-layer.use-glass-blur .xvc-btn,
    .xvc-layer.use-glass-blur .xvc-stick-ring,
    .xvc-layer.use-glass-blur .xvc-dpad {
      backdrop-filter: blur(8px) saturate(130%);
      -webkit-backdrop-filter: blur(8px) saturate(130%);
    }

    .xvc-btn.is-pressed {
      transform: scale3d(0.91, 0.91, 1);
      background: var(--surf-pressed);
      border-color: var(--accent-bright);
      color: var(--fg-pressed);
    }

    /* Ergonomic Xbox Series X|S Shoulder Geometry */
    .xvc-trigger-l {
      border-radius: 16px 8px 6px 10px;
      font-size: 11px;
      border-bottom-width: 2.5px;
    }
    .xvc-trigger-r {
      border-radius: 8px 16px 10px 6px;
      font-size: 11px;
      border-bottom-width: 2.5px;
    }

    .xvc-bumper-l {
      border-radius: 12px 5px 5px 12px;
      font-size: 10.5px;
      background: var(--surf-soft);
    }
    .xvc-bumper-r {
      border-radius: 5px 12px 12px 5px;
      font-size: 10.5px;
      background: var(--surf-soft);
    }

    .xvc-stick-click {
      border-radius: 999px;
      font-size: 10px;
      background: var(--surf-soft);
      letter-spacing: 0.05em;
    }

    .xvc-pill {
      border-radius: 999px;
      font-size: 11px;
      background: var(--surf-soft);
    }

    .xvc-orb-guide {
      border-radius: 50%;
      background: var(--guide-bg);
      border: 1.5px solid var(--guide-rim);
      color: #ffffff;
    }

    .xvc-orb-guide.is-pressed {
      background: var(--surf-pressed);
      border-color: #ffffff;
    }

    .xvc-mini-action {
      border-radius: 50%;
      background: var(--surf-soft);
      border: 1.25px solid var(--rim);
      color: var(--fg);
    }

    .xvc-mini-action.is-active {
      background: var(--surf-pressed);
      border-color: var(--accent-bright);
      color: var(--fg-pressed);
    }

    /* Modern Domed ABXY Face Discs */
    .xvc-face {
      border-radius: 50%;
      font-size: 15.5px;
      font-weight: 800;
      border-width: 1.75px;
      background: var(--face-bg);
      letter-spacing: 0;
    }

    .xvc-face-y { color: var(--face-y); border-color: var(--face-y); }
    .xvc-face-a { color: var(--face-a); border-color: var(--face-a); }
    .xvc-face-x { color: var(--face-x); border-color: var(--face-x); }
    .xvc-face-b { color: var(--face-b); border-color: var(--face-b); }

    .xvc-face-y.is-pressed { background: #eab308; color: #0f172a; border-color: #fef08a; }
    .xvc-face-a.is-pressed { background: #16a34a; color: #ffffff; border-color: #bbf7d0; }
    .xvc-face-x.is-pressed { background: #0284c7; color: #ffffff; border-color: #bae6fd; }
    .xvc-face-b.is-pressed { background: #e11d48; color: #ffffff; border-color: #fecdd3; }

    /* Analog Stick Hit Target */
    .xvc-stick-hit {
      pointer-events: auto;
      touch-action: none;
      width: 100%;
      height: 100%;
      border-radius: 50%;
      position: relative;
    }

    .xvc-stick-hit::before {
      content: "";
      position: absolute;
      inset: -14px;
      border-radius: 50%;
    }

    .xvc-stick-hit.is-adaptive::before {
      inset: -24px;
    }

    /* Precision Stick Base Ring (GPU translate3d only — zero left/top reflow!) */
    .xvc-stick-ring {
      position: fixed;
      left: 0;
      top: 0;
      width: 98px;
      height: 98px;
      border-radius: 50%;
      transform: translate3d(0px, 0px, 0px) translate(-50%, -50%) scale(1);
      transform-origin: center center;
      background: var(--stick-base);
      border: 1.5px solid var(--rim);
      opacity: var(--xvc-op, 0.84);
      pointer-events: none;
      z-index: 5;
      contain: layout style;
    }

    .xvc-stick-ring::before {
      content: "";
      position: absolute;
      inset: 13px;
      border-radius: 50%;
      border: 1px dashed var(--stick-tick);
      pointer-events: none;
    }

    /* Cardinal tick marks SVG sits inside ring */
    .xvc-stick-ticks {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
    }

    .xvc-stick-ring.is-adaptive {
      border-color: var(--accent);
    }

    .xvc-stick-ring.is-active {
      z-index: 16;
      border-color: var(--accent-bright);
      will-change: transform;
    }

    .xvc-stick-ring.is-hidden-ring {
      display: none !important;
    }

    .xvc-stick-knob {
      position: absolute;
      left: 50%;
      top: 50%;
      width: 46px;
      height: 46px;
      margin-left: -23px;
      margin-top: -23px;
      border-radius: 50%;
      background: var(--stick-cap);
      border: 1.5px solid var(--stick-cap-rim);
      display: flex;
      align-items: center;
      justify-content: center;
      color: var(--fg);
      font-size: 11px;
      font-weight: 800;
      pointer-events: none;
      transform: translate3d(0px, 0px, 0px);
    }

    .xvc-stick-knob::after {
      content: "";
      position: absolute;
      inset: 7px;
      border-radius: 50%;
      border: 1px solid rgba(255, 255, 255, 0.14);
      pointer-events: none;
    }

    .xvc-stick-ring.is-active .xvc-stick-knob {
      border-color: var(--accent-bright);
      will-change: transform;
    }

    .xvc-adaptive-dot {
      display: none;
      position: absolute;
      bottom: 6px;
      left: 50%;
      transform: translateX(-50%);
      padding: 1px 4px;
      border-radius: 999px;
      background: var(--accent-soft);
      font-size: 6.5px;
      font-weight: 800;
      letter-spacing: 0.08em;
      color: var(--accent-bright);
      pointer-events: none;
    }

    .xvc-stick-ring.is-adaptive .xvc-adaptive-dot {
      display: block;
    }

    /* Modern Xbox Series X|S Faceted Hybrid D-Pad */
    .xvc-dpad {
      pointer-events: auto;
      touch-action: none;
      width: 100%;
      height: 100%;
      border-radius: 50%;
      background: var(--dpad-bezel);
      border: 1.25px solid var(--rim);
      border-top-color: var(--rim-top);
      display: flex;
      align-items: center;
      justify-content: center;
      cursor: pointer;
    }

    .xvc-dpad svg {
      width: 82px;
      height: 82px;
      pointer-events: none;
      display: block;
    }

    .xvc-dpad-arm {
      fill: var(--dpad-arm);
      stroke: var(--dpad-arm-stroke);
      stroke-width: 1.2;
      transition: fill 50ms ease, stroke 50ms ease;
    }

    .xvc-dpad-arrow {
      fill: var(--dpad-arrow);
      pointer-events: none;
    }

    .xvc-dpad-arm.is-pressed {
      fill: var(--accent);
      stroke: var(--accent-bright);
    }

    .xvc-dpad-core {
      fill: var(--dpad-core);
    }

    /* Floating Layout Editor Toolbar (always crisp opacity: 1) */
    .xvc-edit-bar {
      display: none;
      position: fixed;
      top: 10px;
      left: 50%;
      transform: translate3d(-50%, 0, 0);
      max-width: calc(100vw - 16px);
      flex-wrap: wrap;
      align-items: center;
      justify-content: center;
      gap: 6px;
      padding: 6px 10px;
      border-radius: 999px;
      background: var(--bar-bg);
      border: 1.5px solid var(--accent);
      color: var(--fg);
      font-size: 11.5px;
      pointer-events: auto;
      touch-action: none;
      z-index: 60;
      opacity: 1;
    }

    .xvc-layer.is-edit-mode .xvc-edit-bar {
      display: inline-flex;
    }

    .xvc-edit-title {
      font-weight: 700;
      color: var(--accent-bright);
      padding: 0 5px;
      white-space: nowrap;
    }

    .xvc-edit-sep {
      width: 1px;
      height: 16px;
      background: var(--rim);
    }

    .xvc-edit-btn {
      pointer-events: auto;
      cursor: pointer;
      border: 1px solid var(--rim);
      background: var(--surf-soft);
      color: var(--fg);
      border-radius: 999px;
      padding: 4px 9px;
      font-size: 11px;
      font-weight: 700;
      white-space: nowrap;
    }

    .xvc-edit-btn:disabled {
      opacity: 0.4;
      cursor: default;
    }

    .xvc-edit-btn.active {
      background: var(--accent-soft);
      border-color: var(--accent);
      color: var(--accent-bright);
    }

    .xvc-edit-btn.done {
      background: var(--surf-pressed);
      border-color: var(--accent-bright);
      color: var(--fg-pressed);
    }

    .xvc-edit-btn.size-btn {
      padding: 4px 8px;
      min-width: 26px;
    }

    .xvc-size-val {
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      min-width: 36px;
      text-align: center;
      color: var(--fg);
    }

    /* Collapsed Mini Orb */
    .xvc-mini-orb {
      display: none;
      position: fixed;
      right: 16px;
      bottom: 16px;
      width: 44px;
      height: 44px;
      border-radius: 50%;
      background: var(--guide-bg);
      border: 1.5px solid var(--guide-rim);
      color: #ffffff;
      align-items: center;
      justify-content: center;
      pointer-events: auto;
      touch-action: none;
      cursor: pointer;
      z-index: 50;
      opacity: var(--xvc-op, 0.90);
    }

    .xvc-mini-orb.is-active {
      display: flex;
    }
  `;

  function clamp(v, min, max) {
    return v < min ? min : v > max ? max : v;
  }

  function hapticTap(ms = 8) {
    if (settings.haptics && typeof navigator.vibrate === 'function') {
      try { navigator.vibrate(ms); } catch (_) {}
    }
  }

  function h(tag, attrs = {}, children = []) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'className') el.className = v;
      else if (k === 'text') el.textContent = v;
      else el.setAttribute(k, String(v));
    }
    for (const ch of children) {
      if (ch) el.appendChild(ch);
    }
    return el;
  }

  function svgEl(tag, attrs = {}, children = []) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) {
      el.setAttribute(k, String(v));
    }
    for (const ch of children) {
      if (ch) el.appendChild(ch);
    }
    return el;
  }

  function setGpuTransform(el, cx, cy, scale) {
    el.style.transform = `translate3d(${cx.toFixed(1)}px, ${cy.toFixed(1)}px, 0px) translate(-50%, -50%) scale(${scale})`;
  }

  function anchorOrigin(ax, ay, vw, vh) {
    const ox = ax === 'left' ? 0 : (ax === 'center' ? vw / 2 : vw);
    const oy = ay === 'top' ? 0 : vh;
    return { ox, oy };
  }

  function getActiveLayoutMap() {
    const lk = settings.layout === 'classic' ? 'classic' : 'split';
    if (!settings.positions || !settings.positions[lk]) {
      settings.positions = xvcClone(XVC_DEFAULT_LAYOUTS);
    }
    return settings.positions[lk];
  }

  function resolveControlScreenPos(id, vw, vh) {
    const meta = CONTROLS_META[id];
    const map = getActiveLayoutMap();
    const pos = map[id] || XVC_DEFAULT_LAYOUTS.split[id];
    const effScale = clamp((Number(settings.scale) || 1.0) * (Number(pos.scale) || 1.0), 0.5, 2.0);
    const hw = (meta.w * effScale) / 2;
    const hh = (meta.h * effScale) / 2;
    const { ox, oy } = anchorOrigin(pos.ax, pos.ay, vw, vh);
    const cx = clamp(ox + pos.dx, hw + 6, Math.max(hw + 6, vw - hw - 6));
    const cy = clamp(oy + pos.dy, hh + 6, Math.max(hh + 6, vh - hh - 6));
    return { cx, cy, effScale, hw, hh };
  }

  function saveControlScreenPos(id, cx, cy) {
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const ax = cx < vw * 0.34 ? 'left' : (cx > vw * 0.66 ? 'right' : 'center');
    const ay = cy < vh * 0.45 ? 'top' : 'bottom';
    const { ox, oy } = anchorOrigin(ax, ay, vw, vh);
    const map = getActiveLayoutMap();
    const cur = map[id] || { scale: 1.0 };
    map[id] = {
      ax,
      ay,
      dx: Math.round(cx - ox),
      dy: Math.round(cy - oy),
      scale: Number(cur.scale) || 1.0
    };
  }

  function persistSettingsNow() {
    try {
      chrome.storage.local.set({ xvcSettings: settings });
    } catch (_) {}
  }

  // Delta check & single-hop broadcast (MAIN world top-frame forwards once to iframes)
  function hasStateChanged() {
    for (let i = 0; i < 17; i++) {
      if (stateButtons[i] !== lastSentButtons[i]) return true;
    }
    for (let i = 0; i < 4; i++) {
      if (Math.abs(stateAxes[i] - lastSentAxes[i]) >= 0.0005 || (stateAxes[i] === 0 && lastSentAxes[i] !== 0)) {
        return true;
      }
    }
    return false;
  }

  function sendStateNow(force = false) {
    dirtyState = false;
    if (!force && !hasStateChanged()) return;
    for (let i = 0; i < 17; i++) lastSentButtons[i] = stateButtons[i];
    for (let i = 0; i < 4; i++) lastSentAxes[i] = stateAxes[i];
    seq += 1;
    reusablePayload.seq = seq;
    reusablePayload.enabled = !!settings.enabled;
    reusablePayload.force = !!force;
    // Single post to top window only; gamepad-emulator.js forwards once to child iframes
    try { window.postMessage(reusablePayload, '*'); } catch (_) {}
  }

  // Unified rAF scheduler for 120/240Hz touch coalescing
  function flushFrame() {
    rafId = 0;
    if (document.hidden) return;

    for (const key of ['left', 'right']) {
      const st = sticks[key];
      if (st.pendingVisual) {
        st.pendingVisual = false;
        const tx = st.pointerId !== null ? st.originX : st.homeX;
        const ty = st.pointerId !== null ? st.originY : st.homeY;
        if (st.ringEl) setGpuTransform(st.ringEl, tx, ty, st.activeScale);
        if (st.knobEl) {
          const travel = 35;
          st.knobEl.style.transform = `translate3d(${(st.rawX * travel).toFixed(1)}px, ${(st.rawY * travel).toFixed(1)}px, 0px)`;
        }
      }
    }

    if (editDrag.active && editDrag.pendingVisual) {
      editDrag.pendingVisual = false;
      const wrap = controlEls.get(editDrag.id);
      if (wrap) setGpuTransform(wrap, editDrag.curCX, editDrag.curCY, editDrag.curScale);
      const meta = CONTROLS_META[editDrag.id];
      if (meta && meta.kind === 'stick') {
        const st = sticks[meta.stickKey];
        st.homeX = editDrag.curCX;
        st.homeY = editDrag.curCY;
        st.originX = editDrag.curCX;
        st.originY = editDrag.curCY;
        if (st.ringEl) setGpuTransform(st.ringEl, editDrag.curCX, editDrag.curCY, editDrag.curScale);
      }
    }

    if (dirtyState) {
      dirtyState = false;
      sendStateNow(false);
    }
  }

  function scheduleFrame() {
    if (rafId || document.hidden) return;
    rafId = requestAnimationFrame(flushFrame);
  }

  function setButtonSource(btnIdx, sourceId, pressed, value = null) {
    const set = activeButtonSources[btnIdx];
    if (!set) return;
    const prev = stateButtons[btnIdx];
    if (pressed) {
      set.add(sourceId);
      stateButtons[btnIdx] = value !== null ? clamp(value, 0, 1) : 1;
    } else {
      set.delete(sourceId);
      stateButtons[btnIdx] = set.size > 0 ? 1 : 0;
    }
    const el = buttonEls.get(btnIdx);
    if (el) el.classList.toggle('is-pressed', stateButtons[btnIdx] > 0.05);
    // Instant flush for discrete button press/release (zero extra frame latency)
    if (prev !== stateButtons[btnIdx]) sendStateNow(false);
  }

  function updateAxisPair(stickKey, normX, normY) {
    const dz = clamp(Number(settings.deadzone) || 0, 0, 0.35);
    const sens = clamp(Number(settings.stickSensitivity) || 1.0, 0.5, 2.0);
    const mag = Math.hypot(normX, normY);
    let outX = 0;
    let outY = 0;
    if (mag > dz) {
      const clampedMag = Math.min(1, mag);
      const rescaled = Math.min(1, ((clampedMag - dz) / (1 - dz)) * sens);
      outX = (normX / mag) * rescaled;
      outY = (normY / mag) * rescaled;
    }
    outX = Math.round(outX * 1000) / 1000;
    outY = Math.round(outY * 1000) / 1000;

    const baseIdx = stickKey === 'left' ? 0 : 2;
    if (stateAxes[baseIdx] !== outX || stateAxes[baseIdx + 1] !== outY) {
      stateAxes[baseIdx] = outX;
      stateAxes[baseIdx + 1] = outY;
      dirtyState = true;
      scheduleFrame();
    }
  }

  window.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || typeof data !== 'object' || data.source !== CHANNEL) return;
    if (data.type === 'XVC_REQUEST_SYNC') sendStateNow(true);
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  });

  // Stick mode helpers
  function isStickAdaptive(stickKey) {
    return stickKey === 'left'
      ? settings.stickModeLeft === 'adaptive'
      : settings.stickModeRight === 'adaptive';
  }

  function syncStickVisualImmediate(stickKey) {
    const st = sticks[stickKey];
    if (!st.ringEl) return;
    const showRing = !!settings.visible && !settings.miniCollapsed;
    st.ringEl.classList.toggle('is-hidden-ring', !showRing);
    st.ringEl.classList.toggle('is-adaptive', isStickAdaptive(stickKey));
    st.ringEl.classList.toggle('is-active', st.pointerId !== null);
    const tx = st.pointerId !== null ? st.originX : st.homeX;
    const ty = st.pointerId !== null ? st.originY : st.homeY;
    setGpuTransform(st.ringEl, tx, ty, st.activeScale);
    if (st.hitEl) st.hitEl.classList.toggle('is-adaptive', isStickAdaptive(stickKey));
  }

  function beginStick(stickKey, e, captureTarget) {
    const st = sticks[stickKey];
    if (settings.editMode || st.pointerId !== null) return;
    e.preventDefault();
    e.stopPropagation();
    st.pointerId = e.pointerId;
    try { captureTarget.setPointerCapture(e.pointerId); } catch (_) {}

    const adaptive = isStickAdaptive(stickKey);
    const maxR = 35 * st.activeScale;
    st.maxRadius = maxR;

    if (adaptive) {
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 720;
      const pad = 49 * st.activeScale + 6;
      st.originX = clamp(e.clientX, pad, Math.max(pad, vw - pad));
      st.originY = clamp(e.clientY, pad, Math.max(pad, vh - pad));
    } else {
      st.originX = st.homeX;
      st.originY = st.homeY;
    }

    moveStick(stickKey, e.clientX, e.clientY, true);
  }

  function moveStick(stickKey, clientX, clientY, immediate = false) {
    const st = sticks[stickKey];
    const maxR = st.maxRadius || 35;
    let dx = clientX - st.originX;
    let dy = clientY - st.originY;
    let dist = Math.hypot(dx, dy);

    if (dist > maxR) {
      if (isStickAdaptive(stickKey) && settings.adaptiveFollow) {
        const vw = window.innerWidth || 1280;
        const vh = window.innerHeight || 720;
        const shift = dist - maxR;
        st.originX += (dx / dist) * shift;
        st.originY += (dy / dist) * shift;
        const pad = 49 * st.activeScale + 4;
        st.originX = clamp(st.originX, pad, Math.max(pad, vw - pad));
        st.originY = clamp(st.originY, pad, Math.max(pad, vh - pad));
        dx = clientX - st.originX;
        dy = clientY - st.originY;
        dist = Math.hypot(dx, dy);
      }
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
    }

    st.rawX = clamp(dx / maxR, -1, 1);
    st.rawY = clamp(dy / maxR, -1, 1);

    if (immediate) {
      syncStickVisualImmediate(stickKey);
      const travel = 35;
      st.knobEl.style.transform = `translate3d(${(st.rawX * travel).toFixed(1)}px, ${(st.rawY * travel).toFixed(1)}px, 0px)`;
    } else {
      st.pendingVisual = true;
      scheduleFrame();
    }

    updateAxisPair(stickKey, st.rawX, st.rawY);
  }

  function endStick(stickKey) {
    const st = sticks[stickKey];
    st.pointerId = null;
    st.originX = st.homeX;
    st.originY = st.homeY;
    st.rawX = 0;
    st.rawY = 0;
    st.pendingVisual = false;
    if (st.knobEl) st.knobEl.style.transform = 'translate3d(0px, 0px, 0px)';
    syncStickVisualImmediate(stickKey);
    const baseIdx = stickKey === 'left' ? 0 : 2;
    stateAxes[baseIdx] = 0;
    stateAxes[baseIdx + 1] = 0;
    sendStateNow(false);
  }

  // Per-Control Edit Mode Dragging (GPU translate3d + rAF)
  function selectControl(id) {
    selectedId = id;
    for (const [cid, el] of controlEls.entries()) {
      el.classList.toggle('is-selected', cid === selectedId);
    }
    updateEditToolbar();
  }

  function attachEditHandlers(id, wrapper) {
    wrapper.addEventListener(
      'pointerdown',
      (e) => {
        if (!settings.editMode) return;
        e.preventDefault();
        e.stopPropagation();
        selectControl(id);
        const vw = window.innerWidth || 1280;
        const vh = window.innerHeight || 720;
        const cur = resolveControlScreenPos(id, vw, vh);
        editDrag.active = true;
        editDrag.id = id;
        editDrag.pointerId = e.pointerId;
        editDrag.startX = e.clientX;
        editDrag.startY = e.clientY;
        editDrag.startCX = cur.cx;
        editDrag.startCY = cur.cy;
        editDrag.curCX = cur.cx;
        editDrag.curCY = cur.cy;
        editDrag.curScale = cur.effScale;
        editDrag.moved = false;
        editDrag.pendingVisual = false;
        wrapper.classList.add('is-dragging');
        try { wrapper.setPointerCapture(e.pointerId); } catch (_) {}
      },
      true
    );

    wrapper.addEventListener(
      'pointermove',
      (e) => {
        if (!editDrag.active || editDrag.id !== id || e.pointerId !== editDrag.pointerId) return;
        e.preventDefault();
        e.stopPropagation();
        const vw = window.innerWidth || 1280;
        const vh = window.innerHeight || 720;
        const cur = resolveControlScreenPos(id, vw, vh);
        let nx = editDrag.startCX + (e.clientX - editDrag.startX);
        let ny = editDrag.startCY + (e.clientY - editDrag.startY);
        if (Math.abs(e.clientX - editDrag.startX) > 2 || Math.abs(e.clientY - editDrag.startY) > 2) {
          editDrag.moved = true;
        }
        if (settings.snapGrid) {
          nx = Math.round(nx / 8) * 8;
          ny = Math.round(ny / 8) * 8;
        }
        editDrag.curCX = clamp(nx, cur.hw + 6, Math.max(cur.hw + 6, vw - cur.hw - 6));
        editDrag.curCY = clamp(ny, cur.hh + 6, Math.max(cur.hh + 6, vh - cur.hh - 6));
        editDrag.curScale = cur.effScale;
        editDrag.pendingVisual = true;
        scheduleFrame();
      },
      true
    );

    const endDrag = (e) => {
      if (!editDrag.active || editDrag.id !== id || e.pointerId !== editDrag.pointerId) return;
      e.preventDefault();
      e.stopPropagation();
      wrapper.classList.remove('is-dragging');
      const moved = editDrag.moved;
      const fx = editDrag.curCX;
      const fy = editDrag.curCY;
      editDrag.active = false;
      editDrag.id = null;
      editDrag.pointerId = null;
      editDrag.pendingVisual = false;
      if (moved) {
        saveControlScreenPos(id, fx, fy);
        applyLayoutAndVisuals();
        persistSettingsNow();
      }
    };
    wrapper.addEventListener('pointerup', endDrag, true);
    wrapper.addEventListener('pointercancel', endDrag, true);
    wrapper.addEventListener('lostpointercapture', endDrag, true);
  }

  // Crisp Modern SVG Icons
  function makeXboxSvg(size = 22) {
    return svgEl('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'none' }, [
      svgEl('circle', { cx: 12, cy: 12, r: 9.2, stroke: 'currentColor', 'stroke-width': 1.7, opacity: 0.9 }),
      svgEl('path', { d: 'M6.9 6.9C10 8.8 14.2 13.7 16.9 17.4', stroke: 'currentColor', 'stroke-width': 2.1, 'stroke-linecap': 'round' }),
      svgEl('path', { d: 'M17.1 6.9C14 8.8 9.8 13.7 7.1 17.4', stroke: 'currentColor', 'stroke-width': 2.1, 'stroke-linecap': 'round' })
    ]);
  }

  function makeViewSvg() {
    return svgEl('svg', { viewBox: '0 0 24 24', width: 15, height: 15, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.9 }, [
      svgEl('rect', { x: 4, y: 5, width: 10, height: 9, rx: 2 }),
      svgEl('path', { d: 'M10 14v3.2A1.8 1.8 0 0 0 11.8 19h6.4a1.8 1.8 0 0 0 1.8-1.8v-6.4A1.8 1.8 0 0 0 18.2 9H15' })
    ]);
  }

  function makeMenuSvg() {
    return svgEl('svg', { viewBox: '0 0 24 24', width: 15, height: 15, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.1, 'stroke-linecap': 'round' }, [
      svgEl('line', { x1: 5, y1: 7.5, x2: 19, y2: 7.5 }),
      svgEl('line', { x1: 5, y1: 12, x2: 19, y2: 12 }),
      svgEl('line', { x1: 5, y1: 16.5, x2: 19, y2: 16.5 })
    ]);
  }

  function makeEditSvg() {
    return svgEl('svg', { viewBox: '0 0 24 24', width: 13, height: 13, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, [
      svgEl('path', { d: 'M12 20h9' }),
      svgEl('path', { d: 'M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z' })
    ]);
  }

  function makeMinusSvg() {
    return svgEl('svg', { viewBox: '0 0 24 24', width: 13, height: 13, fill: 'none', stroke: 'currentColor', 'stroke-width': 2.2, 'stroke-linecap': 'round' }, [
      svgEl('line', { x1: 6, y1: 12, x2: 18, y2: 12 })
    ]);
  }

  function makeStickTicksSvg() {
    return svgEl('svg', { class: 'xvc-stick-ticks', viewBox: '0 0 100 100', fill: 'none' }, [
      svgEl('line', { x1: 50, y1: 5, x2: 50, y2: 11, stroke: 'var(--stick-tick)', 'stroke-width': 2, 'stroke-linecap': 'round' }),
      svgEl('line', { x1: 50, y1: 89, x2: 50, y2: 95, stroke: 'var(--stick-tick)', 'stroke-width': 2, 'stroke-linecap': 'round' }),
      svgEl('line', { x1: 5, y1: 50, x2: 11, y2: 50, stroke: 'var(--stick-tick)', 'stroke-width': 2, 'stroke-linecap': 'round' }),
      svgEl('line', { x1: 89, y1: 50, x2: 95, y2: 50, stroke: 'var(--stick-tick)', 'stroke-width': 2, 'stroke-linecap': 'round' })
    ]);
  }

  function buildButtonControl(id, btnIdx, className, contentNode) {
    const meta = CONTROLS_META[id];
    const btn = h('div', { className: `xvc-btn ${className}`, role: 'button', 'aria-label': meta.name }, [
      typeof contentNode === 'string' ? document.createTextNode(contentNode) : contentNode
    ]);
    buttonEls.set(btnIdx, btn);

    const srcPrefix = `ptr-${btnIdx}`;
    btn.addEventListener('pointerdown', (e) => {
      if (settings.editMode) return;
      e.preventDefault();
      e.stopPropagation();
      try { btn.setPointerCapture(e.pointerId); } catch (_) {}
      hapticTap(8);
      setButtonSource(btnIdx, `${srcPrefix}-${e.pointerId}`, true, 1);
    });
    const up = (e) => {
      if (settings.editMode) return;
      e.preventDefault();
      e.stopPropagation();
      setButtonSource(btnIdx, `${srcPrefix}-${e.pointerId}`, false, 0);
    };
    btn.addEventListener('pointerup', up);
    btn.addEventListener('pointercancel', up);
    btn.addEventListener('lostpointercapture', up);

    const isCircle = meta.w === meta.h;
    const wrap = h('div', {
      className: 'xvc-ctrl',
      'data-id': id,
      'data-shape': isCircle ? 'circle' : 'rect'
    }, [btn]);
    wrap.style.width = `${meta.w}px`;
    wrap.style.height = `${meta.h}px`;
    attachEditHandlers(id, wrap);
    return wrap;
  }

  function buildStickControl(id, stickKey, label) {
    const meta = CONTROLS_META[id];
    const hitEl = h('div', { className: 'xvc-stick-hit', 'aria-label': meta.name });
    const wrap = h('div', { className: 'xvc-ctrl', 'data-id': id, 'data-shape': 'circle' }, [hitEl]);
    wrap.style.width = `${meta.w}px`;
    wrap.style.height = `${meta.h}px`;

    const knobEl = h('div', { className: 'xvc-stick-knob', text: label });
    const badgeEl = h('div', { className: 'xvc-adaptive-dot', text: 'ADAPT' });
    const ringEl = h('div', { className: 'xvc-stick-ring' }, [makeStickTicksSvg(), knobEl, badgeEl]);

    const st = sticks[stickKey];
    st.hitEl = hitEl;
    st.ringEl = ringEl;
    st.knobEl = knobEl;
    st.badgeEl = badgeEl;

    hitEl.addEventListener('pointerdown', (e) => beginStick(stickKey, e, hitEl));
    hitEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== st.pointerId) return;
      e.preventDefault();
      moveStick(stickKey, e.clientX, e.clientY, false);
    });
    const up = (e) => {
      if (e.pointerId !== st.pointerId) return;
      e.preventDefault();
      endStick(stickKey);
    };
    hitEl.addEventListener('pointerup', up);
    hitEl.addEventListener('pointercancel', up);
    hitEl.addEventListener('lostpointercapture', up);

    attachEditHandlers(id, wrap);
    return { wrap, ringEl };
  }

  function buildDpadControl() {
    const meta = CONTROLS_META.dpad;
    // Modern Xbox Series X|S faceted hybrid octagonal cross-dish
    const dishBg = svgEl('polygon', {
      points: '32,6 68,6 94,32 94,68 68,94 32,94 6,68 6,32',
      fill: 'none',
      stroke: 'var(--stick-tick)',
      'stroke-width': 1,
      opacity: 0.45
    });
    const armUp    = svgEl('path', { class: 'xvc-dpad-arm', d: 'M37,6 H63 Q67,6 67,10 V35 L50,47 L33,35 V10 Q33,6 37,6 Z' });
    const armDown  = svgEl('path', { class: 'xvc-dpad-arm', d: 'M33,65 L50,53 L67,65 V90 Q67,94 63,94 H37 Q33,94 33,90 Z' });
    const armLeft  = svgEl('path', { class: 'xvc-dpad-arm', d: 'M6,37 Q6,33 10,33 H35 L47,50 L35,67 H10 Q6,67 6,63 Z' });
    const armRight = svgEl('path', { class: 'xvc-dpad-arm', d: 'M65,33 H90 Q94,33 94,37 V63 Q94,67 90,67 H65 L53,50 Z' });

    const svg = svgEl('svg', { viewBox: '0 0 100 100' }, [
      dishBg, armUp, armDown, armLeft, armRight,
      svgEl('circle', { class: 'xvc-dpad-core', cx: 50, cy: 50, r: 9.5 }),
      svgEl('path', { class: 'xvc-dpad-arrow', d: 'M45,21 L50,14 L55,21', stroke: 'none' }),
      svgEl('path', { class: 'xvc-dpad-arrow', d: 'M45,79 L50,86 L55,79', stroke: 'none' }),
      svgEl('path', { class: 'xvc-dpad-arrow', d: 'M21,45 L14,50 L21,55', stroke: 'none' }),
      svgEl('path', { class: 'xvc-dpad-arrow', d: 'M79,45 L86,50 L79,55', stroke: 'none' })
    ]);

    dpadState.arms = { 12: armUp, 13: armDown, 14: armLeft, 15: armRight };
    buttonEls.set(12, armUp);
    buttonEls.set(13, armDown);
    buttonEls.set(14, armLeft);
    buttonEls.set(15, armRight);

    const padEl = h('div', { className: 'xvc-dpad', 'aria-label': 'D-Pad' }, [svg]);
    dpadState.padEl = padEl;

    function updateDirs(clientX, clientY) {
      const rect = padEl.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      const dx = clientX - cx;
      const dy = clientY - cy;
      const next = new Set();
      if (Math.hypot(dx, dy) > 8) {
        const ang = (Math.atan2(dy, dx) * 180) / Math.PI;
        if (ang > -150 && ang < -30) next.add(12);
        if (ang > 30 && ang < 150) next.add(13);
        if (ang > 120 || ang < -120) next.add(14);
        if (ang > -60 && ang < 60) next.add(15);
      }
      for (const id of [12, 13, 14, 15]) {
        const wasOn = dpadState.activeDirs.has(id);
        const isOn = next.has(id);
        if (isOn && !wasOn) {
          hapticTap(6);
          setButtonSource(id, 'ptr-dpad', true, 1);
        } else if (!isOn && wasOn) {
          setButtonSource(id, 'ptr-dpad', false, 0);
        }
      }
      dpadState.activeDirs = next;
    }

    function clearDirs() {
      dpadState.pointerId = null;
      for (const id of [12, 13, 14, 15]) setButtonSource(id, 'ptr-dpad', false, 0);
      dpadState.activeDirs.clear();
    }

    padEl.addEventListener('pointerdown', (e) => {
      if (settings.editMode || dpadState.pointerId !== null) return;
      e.preventDefault();
      e.stopPropagation();
      dpadState.pointerId = e.pointerId;
      try { padEl.setPointerCapture(e.pointerId); } catch (_) {}
      updateDirs(e.clientX, e.clientY);
    });
    padEl.addEventListener('pointermove', (e) => {
      if (e.pointerId !== dpadState.pointerId) return;
      e.preventDefault();
      updateDirs(e.clientX, e.clientY);
    });
    const up = (e) => {
      if (e.pointerId !== dpadState.pointerId) return;
      e.preventDefault();
      clearDirs();
    };
    padEl.addEventListener('pointerup', up);
    padEl.addEventListener('pointercancel', up);
    padEl.addEventListener('lostpointercapture', up);

    const wrap = h('div', { className: 'xvc-ctrl', 'data-id': 'dpad', 'data-shape': 'circle' }, [padEl]);
    wrap.style.width = `${meta.w}px`;
    wrap.style.height = `${meta.h}px`;
    attachEditHandlers('dpad', wrap);
    return wrap;
  }

  function buildActionControl(id, iconNode, title, onTap) {
    const meta = CONTROLS_META[id];
    const btn = h('div', { className: 'xvc-btn xvc-mini-action', role: 'button', title }, [iconNode]);
    btn.addEventListener('pointerdown', (e) => {
      if (settings.editMode) return;
      e.preventDefault();
      e.stopPropagation();
      hapticTap(7);
      onTap();
    });
    const wrap = h('div', { className: 'xvc-ctrl', 'data-id': id, 'data-shape': 'circle' }, [btn]);
    wrap.style.width = `${meta.w}px`;
    wrap.style.height = `${meta.h}px`;
    wrap._actionBtn = btn;
    attachEditHandlers(id, wrap);
    return wrap;
  }

  let tbRefs = null;
  function buildEditToolbar() {
    const title = h('span', { className: 'xvc-edit-title', text: 'Seret tombol mana saja' });
    const btnMinus = h('button', { className: 'xvc-edit-btn size-btn', text: '−' });
    const sizeVal = h('span', { className: 'xvc-size-val', text: '—' });
    const btnPlus = h('button', { className: 'xvc-edit-btn size-btn', text: '+' });
    const btnResetOne = h('button', { className: 'xvc-edit-btn', text: 'Reset Ini' });
    const btnGrid = h('button', { className: 'xvc-edit-btn', text: 'Grid' });
    const btnResetAll = h('button', { className: 'xvc-edit-btn', text: 'Reset Semua' });
    const btnDone = h('button', { className: 'xvc-edit-btn done', text: 'Selesai ✓' });

    function adjustSelectedScale(delta) {
      if (!selectedId) return;
      const map = getActiveLayoutMap();
      const entry = map[selectedId];
      if (!entry) return;
      entry.scale = Math.round(clamp((Number(entry.scale) || 1.0) + delta, 0.55, 1.8) * 100) / 100;
      applyLayoutAndVisuals();
      updateEditToolbar();
      persistSettingsNow();
    }

    btnMinus.addEventListener('click', () => adjustSelectedScale(-0.1));
    btnPlus.addEventListener('click', () => adjustSelectedScale(0.1));

    btnResetOne.addEventListener('click', () => {
      if (!selectedId) return;
      const lk = settings.layout === 'classic' ? 'classic' : 'split';
      getActiveLayoutMap()[selectedId] = Object.assign({}, XVC_DEFAULT_LAYOUTS[lk][selectedId]);
      applyLayoutAndVisuals();
      updateEditToolbar();
      persistSettingsNow();
    });

    btnGrid.addEventListener('click', () => {
      settings.snapGrid = !settings.snapGrid;
      applyLayoutAndVisuals();
      updateEditToolbar();
      persistSettingsNow();
    });

    btnResetAll.addEventListener('click', () => {
      const lk = settings.layout === 'classic' ? 'classic' : 'split';
      settings.positions[lk] = xvcClone(XVC_DEFAULT_LAYOUTS[lk]);
      applyLayoutAndVisuals();
      updateEditToolbar();
      persistSettingsNow();
    });

    btnDone.addEventListener('click', () => {
      settings.editMode = false;
      selectedId = null;
      applyLayoutAndVisuals();
      persistSettingsNow();
    });

    editToolbar = h('div', { className: 'xvc-edit-bar' }, [
      title,
      h('span', { className: 'xvc-edit-sep' }),
      btnMinus, sizeVal, btnPlus,
      btnResetOne,
      h('span', { className: 'xvc-edit-sep' }),
      btnGrid,
      btnResetAll,
      btnDone
    ]);
    tbRefs = { title, btnMinus, sizeVal, btnPlus, btnResetOne, btnGrid };
    return editToolbar;
  }

  function updateEditToolbar() {
    if (!tbRefs) return;
    if (selectedId && CONTROLS_META[selectedId]) {
      const map = getActiveLayoutMap();
      const s = Math.round(((map[selectedId] && map[selectedId].scale) || 1.0) * 100);
      tbRefs.title.textContent = CONTROLS_META[selectedId].name;
      tbRefs.sizeVal.textContent = `${s}%`;
      tbRefs.btnMinus.disabled = false;
      tbRefs.btnPlus.disabled = false;
      tbRefs.btnResetOne.disabled = false;
    } else {
      tbRefs.title.textContent = 'Seret tombol mana saja';
      tbRefs.sizeVal.textContent = '—';
      tbRefs.btnMinus.disabled = true;
      tbRefs.btnPlus.disabled = true;
      tbRefs.btnResetOne.disabled = true;
    }
    tbRefs.btnGrid.textContent = settings.snapGrid ? 'Grid: ON' : 'Grid: OFF';
    tbRefs.btnGrid.classList.toggle('active', !!settings.snapGrid);
  }

  function buildUI() {
    controlEls.clear();
    buttonEls.clear();

    const styleEl = document.createElement('style');
    styleEl.textContent = STYLE_TEXT;

    editGrid = h('div', { className: 'xvc-grid' });

    wideZoneLeft = h('div', { className: 'xvc-wide-zone left' });
    wideZoneRight = h('div', { className: 'xvc-wide-zone right' });

    wideZoneLeft.addEventListener('pointerdown', (e) => beginStick('left', e, wideZoneLeft));
    wideZoneLeft.addEventListener('pointermove', (e) => {
      if (e.pointerId !== sticks.left.pointerId) return;
      e.preventDefault();
      moveStick('left', e.clientX, e.clientY, false);
    });
    const upLeft = (e) => {
      if (e.pointerId !== sticks.left.pointerId) return;
      e.preventDefault();
      endStick('left');
    };
    wideZoneLeft.addEventListener('pointerup', upLeft);
    wideZoneLeft.addEventListener('pointercancel', upLeft);
    wideZoneLeft.addEventListener('lostpointercapture', upLeft);

    wideZoneRight.addEventListener('pointerdown', (e) => beginStick('right', e, wideZoneRight));
    wideZoneRight.addEventListener('pointermove', (e) => {
      if (e.pointerId !== sticks.right.pointerId) return;
      e.preventDefault();
      moveStick('right', e.clientX, e.clientY, false);
    });
    const upRight = (e) => {
      if (e.pointerId !== sticks.right.pointerId) return;
      e.preventDefault();
      endStick('right');
    };
    wideZoneRight.addEventListener('pointerup', upRight);
    wideZoneRight.addEventListener('pointercancel', upRight);
    wideZoneRight.addEventListener('lostpointercapture', upRight);

    const ls = buildStickControl('lstick', 'left', 'L');
    const rs = buildStickControl('rstick', 'right', 'R');

    const mapNodes = {
      lt:       buildButtonControl('lt', 6, 'xvc-trigger-l', 'LT'),
      lb:       buildButtonControl('lb', 4, 'xvc-bumper-l', 'LB'),
      l3:       buildButtonControl('l3', 10, 'xvc-stick-click', 'L3'),
      lstick:   ls.wrap,
      dpad:     buildDpadControl(),

      rt:       buildButtonControl('rt', 7, 'xvc-trigger-r', 'RT'),
      rb:       buildButtonControl('rb', 5, 'xvc-bumper-r', 'RB'),
      r3:       buildButtonControl('r3', 11, 'xvc-stick-click', 'R3'),
      rstick:   rs.wrap,
      btnY:     buildButtonControl('btnY', 3, 'xvc-face xvc-face-y', 'Y'),
      btnA:     buildButtonControl('btnA', 0, 'xvc-face xvc-face-a', 'A'),
      btnX:     buildButtonControl('btnX', 2, 'xvc-face xvc-face-x', 'X'),
      btnB:     buildButtonControl('btnB', 1, 'xvc-face xvc-face-b', 'B'),

      view:     buildButtonControl('view', 8, 'xvc-pill', makeViewSvg()),
      guide:    buildButtonControl('guide', 16, 'xvc-orb-guide', makeXboxSvg(21)),
      menu:     buildButtonControl('menu', 9, 'xvc-pill', makeMenuSvg()),
      edit:     buildActionControl('edit', makeEditSvg(), 'Atur posisi tombol satu per satu', () => {
                  settings.editMode = !settings.editMode;
                  if (!settings.editMode) selectedId = null;
                  applyLayoutAndVisuals();
                  updateEditToolbar();
                  persistSettingsNow();
                }),
      collapse: buildActionControl('collapse', makeMinusSvg(), 'Ciutkan overlay', () => {
                  settings.miniCollapsed = true;
                  settings.editMode = false;
                  selectedId = null;
                  applyLayoutAndVisuals();
                  persistSettingsNow();
                })
    };

    rootLayer = h('div', { className: 'xvc-layer', 'data-theme': settings.theme || 'obsidian' }, [
      editGrid,
      wideZoneLeft,
      wideZoneRight,
      ls.ringEl,
      rs.ringEl,
      buildEditToolbar()
    ]);

    for (const [id, node] of Object.entries(mapNodes)) {
      controlEls.set(id, node);
      rootLayer.appendChild(node);
    }

    miniOrb = h('div', {
      className: 'xvc-mini-orb',
      'data-theme': settings.theme || 'obsidian',
      title: 'Tampilkan Xbox Controller (Alt + X)'
    }, [makeXboxSvg(22)]);
    miniOrb.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      hapticTap(8);
      settings.miniCollapsed = false;
      settings.visible = true;
      applyLayoutAndVisuals();
      persistSettingsNow();
    });

    shadowRoot.appendChild(styleEl);
    shadowRoot.appendChild(rootLayer);
    shadowRoot.appendChild(miniOrb);

    applyLayoutAndVisuals();
  }

  function applyLayoutAndVisuals() {
    if (!rootLayer || !miniOrb) return;

    const showFull = !!settings.visible && !settings.miniCollapsed;
    const showMini = !!settings.visible && !!settings.miniCollapsed;
    const vw = window.innerWidth || 1280;
    const vh = window.innerHeight || 720;
    const themeName = XVC_THEMES.includes(settings.theme) ? settings.theme : 'obsidian';
    const op = clamp(Number(settings.opacity) || 0.84, 0.15, 1);

    rootLayer.setAttribute('data-theme', themeName);
    miniOrb.setAttribute('data-theme', themeName);
    rootLayer.style.setProperty('--xvc-op', String(op));
    miniOrb.style.setProperty('--xvc-op', String(Math.max(0.7, op)));

    rootLayer.classList.toggle('is-hidden', !showFull);
    rootLayer.classList.toggle('is-edit-mode', !!settings.editMode);
    rootLayer.classList.toggle('show-grid', !!settings.snapGrid);
    rootLayer.classList.toggle('use-glass-blur', !settings.zeroBlur);
    miniOrb.classList.toggle('is-active', showMini);

    wideZoneLeft.classList.toggle('is-enabled', !!settings.adaptiveWideZone && isStickAdaptive('left'));
    wideZoneRight.classList.toggle('is-enabled', !!settings.adaptiveWideZone && isStickAdaptive('right'));

    for (const [id, el] of controlEls.entries()) {
      const r = resolveControlScreenPos(id, vw, vh);
      setGpuTransform(el, r.cx, r.cy, r.effScale);
      el.classList.toggle('is-selected', !!settings.editMode && id === selectedId);
      if (id === 'edit' && el._actionBtn) {
        el._actionBtn.classList.toggle('is-active', !!settings.editMode);
      }

      const meta = CONTROLS_META[id];
      if (meta.kind === 'stick') {
        const st = sticks[meta.stickKey];
        st.homeX = r.cx;
        st.homeY = r.cy;
        st.activeScale = r.effScale;
        st.maxRadius = 35 * r.effScale;
        if (st.pointerId === null) {
          st.originX = r.cx;
          st.originY = r.cy;
        }
        syncStickVisualImmediate(meta.stickKey);
      }
    }

    updateEditToolbar();
  }

  function getAttachTarget() {
    return document.fullscreenElement || document.webkitFullscreenElement || document.documentElement || document.body;
  }

  function ensureAttached() {
    const target = getAttachTarget();
    if (!target) return;
    if (!hostEl) {
      hostEl = document.createElement('div');
      hostEl.setAttribute(HOST_ATTR, '1');
      shadowRoot = hostEl.attachShadow({ mode: 'closed' });
      buildUI();
    }
    if (hostEl.parentNode !== target) target.appendChild(hostEl);
  }

  // Optional Keyboard Fallback (default OFF)
  const KEY_TO_BTN = {
    KeyJ: 0, KeyZ: 0,
    KeyK: 1, KeyX: 1,
    KeyU: 2, KeyC: 2,
    KeyI: 3, KeyV: 3,
    KeyQ: 4, KeyE: 5,
    Digit1: 6, Digit3: 7,
    Backspace: 8, Enter: 9,
    KeyF: 10, KeyH: 11
  };
  const heldKeys = new Set();

  function updateKeyboardSticks() {
    if (!settings.keyboardFallback) return;
    const lx = (heldKeys.has('KeyD') ? 1 : 0) - (heldKeys.has('KeyA') ? 1 : 0);
    const ly = (heldKeys.has('KeyS') ? 1 : 0) - (heldKeys.has('KeyW') ? 1 : 0);
    const rx = (heldKeys.has('ArrowRight') ? 1 : 0) - (heldKeys.has('ArrowLeft') ? 1 : 0);
    const ry = (heldKeys.has('ArrowDown') ? 1 : 0) - (heldKeys.has('ArrowUp') ? 1 : 0);
    if (sticks.left.pointerId === null) updateAxisPair('left', lx, ly);
    if (sticks.right.pointerId === null) updateAxisPair('right', rx, ry);
  }

  window.addEventListener('keydown', (e) => {
    if (!settings.keyboardFallback || settings.editMode || e.altKey || e.ctrlKey || e.metaKey) return;
    const tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || (e.target && e.target.isContentEditable)) return;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
      heldKeys.add(e.code);
      updateKeyboardSticks();
      return;
    }
    if (Object.prototype.hasOwnProperty.call(KEY_TO_BTN, e.code)) {
      setButtonSource(KEY_TO_BTN[e.code], `kbd-${e.code}`, true, 1);
    }
  });

  window.addEventListener('keyup', (e) => {
    if (heldKeys.delete(e.code)) updateKeyboardSticks();
    if (Object.prototype.hasOwnProperty.call(KEY_TO_BTN, e.code)) {
      setButtonSource(KEY_TO_BTN[e.code], `kbd-${e.code}`, false, 0);
    }
  });

  window.addEventListener('resize', () => {
    if (!editDrag.active) applyLayoutAndVisuals();
  });

  window.addEventListener('xvc-internal-settings', (e) => {
    if (!e.detail || typeof e.detail !== 'object') return;
    if (editDrag.active) return;
    const prevEnabled = settings.enabled;
    settings = xvcMergeSettings(e.detail);
    if (!settings.editMode) selectedId = null;
    applyLayoutAndVisuals();
    if (prevEnabled !== settings.enabled) sendStateNow(true);
  });

  // Zero-polling attachment watcher (replaces permanent setInterval(1500))
  let observer = null;
  function startWatchers() {
    ensureAttached();
    if (!observer && document.documentElement) {
      observer = new MutationObserver(() => {
        if (!hostEl || !hostEl.isConnected) ensureAttached();
      });
      observer.observe(document.documentElement, { childList: true, subtree: false });
    }
    document.addEventListener('fullscreenchange', ensureAttached);
    document.addEventListener('webkitfullscreenchange', ensureAttached);
  }

  try {
    chrome.storage.local.get(['xvcSettings'], (res) => {
      if (!chrome.runtime.lastError && res && res.xvcSettings) {
        settings = xvcMergeSettings(res.xvcSettings);
      }
      if (document.documentElement) startWatchers();
      else document.addEventListener('DOMContentLoaded', startWatchers, { once: true });
      sendStateNow(true);
    });
  } catch (_) {
    if (document.documentElement) startWatchers();
    else document.addEventListener('DOMContentLoaded', startWatchers, { once: true });
  }
})();
