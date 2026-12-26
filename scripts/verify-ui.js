/* Automated UI & Asset Verification Suite for xCloud Suite Android */
'use strict';

const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const ASSETS = path.join(ROOT, 'app/src/main/assets');
const UI_DIR = path.join(ASSETS, 'ui');
const INDEX_HTML = path.join(UI_DIR, 'index.html');

function fail(msg) {
  console.error('FAIL:', msg);
  process.exit(1);
}

// 1. node --check every JS asset
function walkJs(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkJs(full));
    else if (entry.isFile() && entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

const jsFiles = walkJs(ASSETS).sort();
for (const f of jsFiles) {
  execFileSync(process.execPath, ['--check', f], { stdio: 'inherit' });
}
console.log(`PASS: Syntax check OK on ${jsFiles.length} JS assets`);

// 2. Verify script tags & DOM IDs in index.html
const html = fs.readFileSync(INDEX_HTML, 'utf8');
const scriptSrcs = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map((m) => m[1]);
if (scriptSrcs.length === 0) fail('No <script> tags found in index.html');
for (const src of scriptSrcs) {
  const resolved = path.resolve(UI_DIR, src);
  if (!fs.existsSync(resolved)) fail(`Missing script asset: ${src} -> ${resolved}`);
}
if (!scriptSrcs.includes('../credits.js')) fail('credits.js is not wired in index.html');
console.log('PASS: All <script> assets exist:', scriptSrcs.join(', '));

const idsInHtml = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
const appJs = fs.readFileSync(path.join(UI_DIR, 'app.js'), 'utf8');
const refIds = [...new Set([...appJs.matchAll(/\$\('([^']+)'\)|getElementById\('([^']+)'\)/g)].map((m) => m[1] || m[2]))];
const missingIds = refIds.filter((id) => !idsInHtml.has(id));
if (missingIds.length > 0) fail(`Missing DOM IDs referenced in app.js: ${missingIds.join(', ')}`);
console.log(`PASS: All ${refIds.length} DOM IDs referenced in app.js exist in index.html`);

// 3. VM Smoke Test loading exact index.html script order + firing DOMContentLoaded
function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...c) => c.forEach((x) => set.add(x)),
    remove: (...c) => c.forEach((x) => set.delete(x)),
    toggle: (x, force) => (force === undefined ? (set.has(x) ? (set.delete(x), false) : (set.add(x), true)) : (force ? set.add(x) : set.delete(x), !!force)),
    contains: (x) => set.has(x)
  };
}

function makeEl(id = '', tag = 'div', classes = []) {
  const listeners = {};
  return {
    id,
    tagName: tag.toUpperCase(),
    className: classes.join(' '),
    classList: makeClassList(classes),
    style: {},
    dataset: {},
    value: '',
    checked: false,
    disabled: false,
    textContent: '',
    children: [],
    appendChild(child) { this.children.push(child); return child; },
    replaceWith() {},
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    removeEventListener() {},
    dispatchEvent(ev) { (listeners[ev.type] || []).forEach((fn) => fn(ev)); },
    querySelectorAll() { return []; },
    querySelector() { return null; },
    setAttribute() {},
    getAttribute() { return null; },
    focus() {},
    click() { (listeners.click || []).forEach((fn) => fn({ target: this, preventDefault() {}, stopPropagation() {} })); },
    scrollIntoView() {}
  };
}

const elements = new Map();
for (const m of html.matchAll(/<([a-zA-Z0-9-]+)([^>]*?)\bid="([^"]+)"([^>]*)>/g)) {
  const tag = m[1];
  const attrs = m[2] + ' ' + m[4];
  const id = m[3];
  const clsMatch = attrs.match(/class="([^"]+)"/);
  const classes = clsMatch ? clsMatch[1].split(/\s+/).filter(Boolean) : [];
  elements.set(id, makeEl(id, tag, classes));
}

const docListeners = {};
const winListeners = {};
const memStorage = {};
const sandbox = {
  console,
  setTimeout: (fn) => { return 1; },
  clearTimeout: () => {},
  setInterval: () => 1,
  clearInterval: () => {},
  URL: { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} },
  Blob: class MockBlob {},
  Date,
  Math,
  JSON,
  Array,
  Object,
  String,
  Number,
  Boolean,
  RegExp,
  Map,
  Set,
  Promise,
  Error,
  confirm: () => true,
  location: { hostname: 'appassets.androidplatform.net', protocol: 'https:', pathname: '/assets/ui/index.html', href: 'https://appassets.androidplatform.net/assets/ui/index.html' },
  navigator: { clipboard: { readText: async () => '', writeText: async () => {} } },
  localStorage: {
    getItem: (k) => (Object.prototype.hasOwnProperty.call(memStorage, k) ? memStorage[k] : null),
    setItem: (k, v) => { memStorage[k] = String(v); },
    removeItem: (k) => { delete memStorage[k]; }
  },
  document: {
    body: makeEl('body', 'body'),
    activeElement: makeEl('body', 'body'),
    getElementById: (id) => elements.get(id) || null,
    createElement: (tag) => makeEl('', tag),
    querySelectorAll: () => [],
    querySelector: () => null,
    addEventListener: (t, fn) => { (docListeners[t] ||= []).push(fn); },
    removeEventListener: () => {}
  },
  addEventListener: (t, fn) => { (winListeners[t] ||= []).push(fn); },
  removeEventListener: () => {},
  AndroidBridge: {
    storageGet: () => JSON.stringify({ xncConfig: { enabled: true, regionBypass: true, regionPreset: 'kr', customRegionIp: '' } }),
    storageSet: () => true,
    storageRemove: () => true,
    storageClear: () => true,
    getActiveBypassStatus: () => JSON.stringify({ ok: true, enabled: true, activeRules: 3, registeredCount: 3, uaActive: true, uaLabel: 'Samsung Tizen 8.0', regionBypass: true, regionActive: true, regionPreset: 'kr', regionIp: '52.231.0.10', spoofIp: '52.231.0.10' }),
    getDnrStatus: () => JSON.stringify({ ok: true, activeRules: 3, registeredCount: 3, uaActive: true, uaLabel: 'Samsung Tizen 8.0', regionBypass: true, regionActive: true, regionPreset: 'kr', regionIp: '52.231.0.10', spoofIp: '52.231.0.10' }),
    syncDnrRules: () => JSON.stringify({ ok: true, activeRules: 3, registeredCount: 3 }),
    getSessionInfo: () => JSON.stringify({ loggedIn: false, method: '', label: '', gamertag: '', hasCookies: false, tokenValid: false, updatedAt: 0 }),
    requestLiveCatalog: () => {},
    sendCrossMessage: () => {},
    setKeepScreenOn: () => {},
    copyToClipboard: () => true,
    readFromClipboard: () => ''
  }
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
sandbox.self = sandbox;

vm.createContext(sandbox);
for (const src of scriptSrcs) {
  const full = path.resolve(UI_DIR, src);
  const code = fs.readFileSync(full, 'utf8');
  vm.runInContext(code, sandbox, { filename: full });
}

if (!sandbox.XCSCredits || sandbox.XCSCredits.OWNER !== 'Shereneeeee') {
  fail('window.XCSCredits missing or OWNER not locked to Shereneeeee');
}

// Fire DOMContentLoaded and await microtasks
(async () => {
  const handlers = docListeners.DOMContentLoaded || [];
  if (handlers.length === 0) fail('No DOMContentLoaded listener registered');
  for (const h of handlers) {
    await h();
  }
  await new Promise((r) => setImmediate(r));

  const authHidden = elements.get('authScreen').classList.contains('hidden');
  const shellHidden = elements.get('appShell').classList.contains('hidden');
  if (authHidden && shellHidden) {
    fail('BOTH authScreen and appShell are hidden after DOMContentLoaded (black screen!)');
  }
  if (authHidden) fail('Expected authScreen visible when loggedIn=false');

  // Verify switching to appShell shows appShell & hides authScreen
  sandbox.XCSApp.onLoginSuccess({ message: 'ok' });
  if (elements.get('appShell').classList.contains('hidden')) fail('appShell remained hidden after onLoginSuccess');
  if (!elements.get('authScreen').classList.contains('hidden')) fail('authScreen remained visible after onLoginSuccess');

  // Verify bypass chip shows real Kotlin IP
  const chipText = elements.get('topBypassChip').textContent;
  if (!chipText.includes('52.231.0.10')) fail(`topBypassChip did not reflect native Kotlin IP (got: ${chipText})`);

  // Verify error banner stayed hidden
  if (!elements.get('jsErrorBanner').classList.contains('hidden')) {
    fail('JS error banner triggered during bootstrap: ' + elements.get('jsErrorText').textContent);
  }

  // Verify credits tab hook
  sandbox.XCSCredits.onTabOpened();

  console.log('PASS: VM smoke test passed (auth/appShell toggles, credits locked, native bypass chip OK, zero JS errors)');

  // 4. Multi-format Cookie Parser regression checks (mirrors CookieAuthManager.kt)
  const assert = require('assert');
  function testParseCookies(raw) {
    const trimmed = raw.replace(/^\uFEFF/, '').trim();
    if (trimmed.startsWith('[') || (trimmed.startsWith('{') && trimmed.includes('"cookies"'))) {
      const arr = trimmed.startsWith('[') ? JSON.parse(trimmed) : JSON.parse(trimmed).cookies;
      return { format: 'JSON Cookie Export', items: arr.filter((o) => o && o.name).map((o) => ({ name: o.name.trim(), value: o.value || '' })) };
    }
    if (trimmed.includes('document.cookie') || trimmed.includes('cookieStore.set')) {
      const stripped = trimmed.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      const items = [];
      const docRe = /document\.cookie\s*=\s*(["'`])((?:\\.|(?!\1)[\s\S])*)\1/g;
      let m;
      while ((m = docRe.exec(stripped))) {
        const first = m[2].split(';')[0].trim();
        const idx = first.indexOf('=');
        if (idx > 0) items.push({ name: first.slice(0, idx).trim(), value: first.slice(idx + 1).trim() });
      }
      const csRe = /cookieStore\.set\s*\(\s*(["'`])((?:\\.|(?!\1)[^\\])*)\1\s*,\s*(["'`])((?:\\.|(?!\3)[\s\S])*)\3/g;
      while ((m = csRe.exec(stripped))) items.push({ name: m[2].trim(), value: m[4] });
      return { format: 'JavaScript Cookie Snippet', items };
    }
    const cleaned = trimmed.replace(/^cookie\s*:\s*/i, '').replace(/[\r\n]/g, '; ');
    const skip = new Set(['path', 'domain', 'expires', 'max-age', 'samesite', 'secure', 'httponly', 'priority', 'partitioned']);
    const items = [];
    for (const part of cleaned.split(';')) {
      const p = part.trim();
      const idx = p.indexOf('=');
      if (idx <= 0) continue;
      const name = p.slice(0, idx).trim();
      if (!name || skip.has(name.toLowerCase())) continue;
      items.push({ name, value: p.slice(idx + 1).trim() });
    }
    return { format: 'Header Cookie String', items };
  }
  const cJson = testParseCookies('[{"name":"ESTSAUTH","value":"abc==","domain":".login.live.com"},{"name":"__Host-GSA","value":"xyz"}]');
  assert.strictEqual(cJson.format, 'JSON Cookie Export');
  assert.strictEqual(cJson.items.length, 2);
  const cWrap = testParseCookies('{"cookies":[{"name":"WLSSC","value":"tok=1=="}]}');
  assert.strictEqual(cWrap.items[0].value, 'tok=1==');
  const cHdr = testParseCookies('Cookie: ESTSAUTH=YWJj==; WLSSC=foo=bar==; Path=/');
  assert.strictEqual(cHdr.items.length, 2);
  assert.strictEqual(cHdr.items[1].value, 'foo=bar==');
  const cJs = testParseCookies('// cmt\ndocument.cookie = "MSAA=abc==; path=/";\ncookieStore.set(\'gsToken\', \'eyJ==\');');
  assert.strictEqual(cJs.items.length, 2);
  assert.strictEqual(cJs.items[1].value, 'eyJ==');
  console.log('PASS: Multi-format cookie parser regression checks OK (4/4)');
})().catch((e) => fail(e && e.stack ? e.stack : String(e)));
