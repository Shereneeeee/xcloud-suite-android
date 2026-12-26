/* xCloud Suite Android — Modern Console UI Controller
 * Menghubungkan Auth Gateway (3 metode login), Jelajahi, Pustaka,
 * Pengaturan (Native Codec + Xbox Controller + Credits @Shereneeeee + Akun),
 * dan In-Game Quick Menu Drawer ke AndroidExtensionBridge & chrome.* polyfill.
 */
(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const bridge = (typeof window.AndroidBridge === 'object' && window.AndroidBridge !== null)
    ? window.AndroidBridge
    : null;

  let catalog = Array.isArray(window.XCS_CATALOG) ? window.XCS_CATALOG : [];
  let activeGameIdx = 0;
  let activeFilter = 'Semua';
  let activeBgLayer = 'A';
  let toastTimer = null;
  let dcTimer = null;
  let dcExpiresAt = 0;
  let lastDcUri = 'https://www.microsoft.com/link';
  let lastDcCode = '';
  let cookieCbSeq = 1;

  // ==================== HELPERS ====================
  function showToast(msg, ms = 2400) {
    const el = $('toast');
    if (!el) return;
    el.textContent = msg;
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), ms);
  }

  function safeParse(str, fb) {
    try { return JSON.parse(str); } catch (_) { return fb; }
  }

  function formatTime(ts) {
    if (!ts) return '—';
    try {
      return new Date(ts).toLocaleString('id-ID', {
        day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
      });
    } catch (_) { return '—'; }
  }

  function gameBgStyle(g) {
    const grad = 'radial-gradient(circle at 72% 30%, #163046 0%, #09121b 55%, #05080d 100%)';
    const img = g.hero || g.art || g.poster || '';
    if (img) {
      return `url("${img}"), ${grad}`;
    }
    return grad;
  }

  // ==================== AUTH GATEWAY ====================
  function selectAuthMethod(key) {
    document.querySelectorAll('.auth-method-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.auth === key);
    });
    document.querySelectorAll('.auth-panel').forEach((p) => {
      p.classList.toggle('active', p.id === `authPanel-${key}`);
    });
  }

  function setAuthStatus(elId, msg, cls) {
    const el = $(elId);
    if (!el) return;
    el.textContent = msg;
    el.className = 'auth-status-box' + (cls ? ' ' + cls : '');
  }

  function stopDeviceCodeCountdown() {
    if (dcTimer) {
      clearInterval(dcTimer);
      dcTimer = null;
    }
  }

  function startDeviceCodeCountdown(expiresAtMs) {
    stopDeviceCodeCountdown();
    dcExpiresAt = expiresAtMs;
    const tick = () => {
      const rem = Math.max(0, Math.floor((dcExpiresAt - Date.now()) / 1000));
      const m = String(Math.floor(rem / 60)).padStart(2, '0');
      const s = String(rem % 60).padStart(2, '0');
      $('dcMeta').textContent = rem > 0
        ? `Buka ${lastDcUri} · Berlaku ${m}:${s}`
        : 'Kode kedaluwarsa. Tekan "Buat Kode Verifikasi".';
      if (rem <= 0) stopDeviceCodeCountdown();
    };
    tick();
    dcTimer = setInterval(tick, 1000);
  }

  function showAuthScreen() {
    $('authScreen').classList.remove('hidden');
    $('appShell').classList.add('hidden');
    $('quickOverlay').classList.add('hidden');
    document.body.classList.remove('quick-overlay-mode');
  }

  function showAppShell(initialPage = 'explore') {
    $('authScreen').classList.add('hidden');
    $('appShell').classList.remove('hidden');
    $('quickOverlay').classList.add('hidden');
    document.body.classList.remove('quick-overlay-mode');
    switchPage(initialPage);
    refreshAccountPanel();
  }

  function refreshAccountPanel() {
    let info = { loggedIn: false, method: '', label: '', gamertag: '', hasCookies: false, updatedAt: 0 };
    if (bridge && typeof bridge.getSessionInfo === 'function') {
      info = safeParse(bridge.getSessionInfo(), info);
    }
    const methodNames = {
      microsoft_webview: 'Login via Microsoft (WebView OAuth)',
      device_code: 'Code Link Microsoft (Device Code Flow)',
      cookie_js: 'Cookie JS Xbox'
    };
    $('acctMethodVal').textContent = methodNames[info.method] || info.label || 'Belum Login';
    $('acctGamerVal').textContent = info.gamertag || (info.loggedIn ? 'Terhubung (Xbox Web)' : '—');
    $('acctCookieVal').textContent = info.hasCookies ? 'Tersedia & Valid' : (info.tokenValid ? 'Token Aktif' : 'Belum Ada');
    $('acctUpdatedVal').textContent = info.updatedAt ? formatTime(info.updatedAt) : '—';
    $('sSideAuthSub').textContent = info.loggedIn ? (info.gamertag || 'Terhubung') : 'Belum Login';

    const badge = $('acctStatusBadge');
    if (badge) {
      badge.textContent = info.loggedIn ? 'AKTIF' : 'OFFLINE';
      badge.className = 'xnc-badge ' + (info.loggedIn ? 'ok' : 'warn');
    }
    return info;
  }

  function bindAuthEvents() {
    document.querySelectorAll('.auth-method-btn').forEach((btn) => {
      btn.addEventListener('click', () => selectAuthMethod(btn.dataset.auth));
    });

    // 1) Microsoft Interactive WebView OAuth
    $('btnStartMsLogin').addEventListener('click', () => {
      setAuthStatus('msAuthStatus', 'Membuka halaman login resmi Microsoft...', 'warn');
      if (bridge && typeof bridge.startMicrosoftWebViewLogin === 'function') {
        bridge.startMicrosoftWebViewLogin();
      } else {
        showToast('Preview mode: WebView OAuth hanya aktif di APK Android.');
      }
    });

    const closeErrBtn = $('btnCloseJsError');
    if (closeErrBtn) {
      closeErrBtn.addEventListener('click', () => $('jsErrorBanner').classList.add('hidden'));
    }

    // 2) Device Code Flow
    $('btnStartDc').addEventListener('click', () => {
      lastDcDiagLog = '';
      $('dcCodeValue').textContent = '.... ....';
      $('btnCopyDcCode').disabled = true;
      $('btnCancelDc').classList.remove('hidden');
      $('btnCopyDcLog').classList.add('hidden');
      $('dcStageBadge').textContent = 'REQ';
      $('dcStageBadge').className = 'xnc-badge warn';
      setAuthStatus('dcStatusBox', 'Meminta kode verifikasi dari Microsoft...', 'warn');
      if (bridge && typeof bridge.startDeviceCodeLogin === 'function') {
        bridge.startDeviceCodeLogin();
      } else {
        setAuthStatus('dcStatusBox', 'Mode browser preview — jalankan di APK Android untuk Device Code Flow nyata.', 'warn');
      }
    });

    $('btnCancelDc').addEventListener('click', () => {
      stopDeviceCodeCountdown();
      $('btnCancelDc').classList.add('hidden');
      $('dcCodeValue').textContent = '---- ----';
      $('btnCopyDcCode').disabled = true;
      $('dcStageBadge').textContent = 'CANCEL';
      $('dcStageBadge').className = 'xnc-badge';
      setAuthStatus('dcStatusBox', 'Polling dibatalkan.', '');
      if (bridge && typeof bridge.cancelDeviceCodeLogin === 'function') {
        bridge.cancelDeviceCodeLogin();
      }
    });

    $('btnCopyDcCode').addEventListener('click', () => {
      if (!lastDcCode) return;
      copyText(lastDcCode, 'Microsoft Device Code', 'Kode verifikasi disalin: ' + lastDcCode);
    });

    $('btnCopyDcLog').addEventListener('click', () => {
      copyText(lastDcDiagLog, 'Device Code Log', 'Log Device Code disalin');
    });

    $('btnOpenDcLink').addEventListener('click', () => {
      if (bridge) bridge.openExternalUrl(lastDcUri);
      else window.open(lastDcUri, '_blank');
    });

    // 3) Cookie JS Xbox
    $('btnPasteCookie').addEventListener('click', () => {
      if (bridge && typeof bridge.readFromClipboard === 'function') {
        const txt = bridge.readFromClipboard();
        if (txt) {
          $('cookieJsInput').value = txt;
          setAuthStatus('cookieStatusBox', 'Clipboard ditempel. Tekan "Validasi & Masuk".', 'ok');
          return;
        }
      }
      if (navigator.clipboard && navigator.clipboard.readText) {
        navigator.clipboard.readText().then((t) => {
          if (t) {
            $('cookieJsInput').value = t;
            setAuthStatus('cookieStatusBox', 'Clipboard ditempel. Tekan "Validasi & Masuk".', 'ok');
          } else {
            setAuthStatus('cookieStatusBox', 'Clipboard kosong.', 'warn');
          }
        }).catch(() => {
          setAuthStatus('cookieStatusBox', 'Gagal membaca clipboard otomatis. Tempel manual ke kotak teks.', 'warn');
        });
      } else {
        setAuthStatus('cookieStatusBox', 'Clipboard kosong atau tidak didukung.', 'warn');
      }
    });

    $('btnClearCookie').addEventListener('click', () => {
      lastCookieDiagLog = '';
      $('cookieJsInput').value = '';
      $('btnCopyCookieLog').classList.add('hidden');
      $('cookieStageBadge').textContent = 'IDLE';
      $('cookieStageBadge').className = 'xnc-badge';
      setAuthStatus('cookieStatusBox', 'Input dibersihkan. Menunggu cookie Xbox / Microsoft / Live.', '');
    });

    $('btnCopyCookieLog').addEventListener('click', () => {
      copyText(lastCookieDiagLog, 'Cookie Auth Log', 'Log Cookie JS disalin');
    });

    $('btnInjectCookie').addEventListener('click', () => {
      const raw = $('cookieJsInput').value;
      if (!raw || !raw.trim()) {
        setAuthStatus('cookieStatusBox', 'Input cookie tidak boleh kosong.', 'err');
        $('cookieStageBadge').textContent = 'EMPTY';
        $('cookieStageBadge').className = 'xnc-badge err';
        return;
      }
      lastCookieDiagLog = '';
      $('btnCopyCookieLog').classList.add('hidden');
      $('cookieStageBadge').textContent = 'CHECK';
      $('cookieStageBadge').className = 'xnc-badge warn';
      setAuthStatus('cookieStatusBox', 'Memvalidasi format & menyimpan ke CookieManager...', 'warn');
      if (bridge && typeof bridge.injectCookieJs === 'function') {
        const cbId = 'ck_' + (cookieCbSeq++);
        bridge.injectCookieJs(raw, cbId);
      } else {
        setAuthStatus('cookieStatusBox', 'Preview mode: injeksi CookieManager berjalan penuh di APK Android.', 'warn');
      }
    });

    // Account buttons
    $('btnRefreshSession').addEventListener('click', () => {
      refreshAccountPanel();
      if (bridge && typeof bridge.refreshGameStream === 'function') {
        bridge.refreshGameStream();
      }
      showToast('Sesi & streaming dimuat ulang');
    });

    $('btnLogout').addEventListener('click', () => {
      if (!confirm('Hapus sesi login saat ini dan kembali ke halaman pilih metode login? Pengaturan Codec & Controller tetap aman.')) {
        return;
      }
      if (bridge && typeof bridge.logout === 'function') {
        bridge.logout();
      } else {
        showAuthScreen();
      }
    });
  }

  // ==================== CONSOLE NAVIGATION & CATALOG ====================
  function switchPage(pageName) {
    const valid = ['explore', 'library', 'settings'].includes(pageName) ? pageName : 'explore';
    document.querySelectorAll('.nav-tab').forEach((b) => {
      b.classList.toggle('active', b.dataset.page === valid);
    });
    document.querySelectorAll('.view-page').forEach((p) => {
      p.classList.toggle('active', p.id === `page-${valid}`);
    });
    if (valid === 'settings' && activeSettingsTab === 'credits' && window.XCSCredits) {
      window.XCSCredits.onTabOpened();
    }
  }

  function filteredCatalog() {
    if (activeFilter === 'Semua') return catalog;
    if (activeFilter === 'F2P') return catalog.filter((g) => !!g.isF2P || String(g.id || '').toLowerCase() === 'fortnite');
    if (activeFilter === 'Game Pass') return catalog.filter((g) => !g.isF2P && String(g.id || '').toLowerCase() !== 'fortnite');
    if (activeFilter === 'Favorit') return catalog.filter((g) => g.favorite);
    return catalog.filter((g) => g.genre === activeFilter);
  }

  function updateHero(game, idx, total) {
    if (!game) return;
    $('heroPublisher').textContent = game.publisher || 'XBOX CLOUD GAMING';
    $('heroTitle').textContent = game.title;
    $('heroBadge').textContent = game.badge || (game.isF2P ? 'GRATIS · F2P' : 'CLOUD');
    $('heroGenre').textContent = game.genre || 'Game';
    $('heroRating').textContent = game.rating || '1080p';
    $('heroDesc').textContent = game.description || '';
    $('carouselPos').textContent = `${idx + 1} / ${total}`;

    // Cross-fade hero artwork layer
    const nextLayer = activeBgLayer === 'A' ? $('heroBgB') : $('heroBgA');
    const prevLayer = activeBgLayer === 'A' ? $('heroBgA') : $('heroBgB');
    nextLayer.style.backgroundImage = gameBgStyle(game);
    nextLayer.classList.add('active');
    prevLayer.classList.remove('active');
    activeBgLayer = activeBgLayer === 'A' ? 'B' : 'A';
  }

  function makePosterCard(game, idx, isActive) {
    const card = document.createElement('div');
    card.className = 'poster-card' + (isActive ? ' active' : '');
    card.dataset.idx = String(idx);
    card.tabIndex = 0;

    const art = document.createElement('div');
    art.className = 'p-art';
    art.style.backgroundImage = `radial-gradient(circle at 72% 30%, ${game.bgB || '#163046'} 0%, ${game.bgA || '#09121b'} 55%, ${game.bgC || '#05080d'} 100%)`;
    const imgUrl = game.poster || game.hero || game.art || '';
    if (imgUrl) {
      const img = document.createElement('img');
      img.className = 'p-img';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.alt = game.title || '';
      img.src = imgUrl;
      img.addEventListener('load', () => img.classList.add('loaded'));
      img.addEventListener('error', () => img.remove());
      art.appendChild(img);
    }
    card.appendChild(art);

    card.appendChild(document.createElement('div')).className = 'p-grad';

    const isF2p = !!game.isF2P || String(game.id || '').toLowerCase() === 'fortnite';
    const badgeText = isF2p ? 'F2P' : (game.badge || '');
    if (badgeText) {
      const b = document.createElement('span');
      b.className = 'p-badge' + (isF2p ? ' f2p' : '');
      b.textContent = badgeText;
      card.appendChild(b);
    }

    const info = document.createElement('div');
    info.className = 'p-info';
    const t = document.createElement('div');
    t.className = 'p-title';
    t.textContent = game.title;
    const g = document.createElement('div');
    g.className = 'p-genre';
    g.textContent = isF2p ? `${game.genre} · xgpuwebf2p` : game.genre;
    info.appendChild(t);
    info.appendChild(g);
    card.appendChild(info);

    return card;
  }

  function renderCarousel() {
    const list = filteredCatalog();
    if (activeGameIdx >= list.length) activeGameIdx = 0;
    const track = $('posterTrack');
    track.textContent = '';

    list.forEach((game, idx) => {
      const card = makePosterCard(game, idx, idx === activeGameIdx);
      card.addEventListener('click', () => {
        if (idx === activeGameIdx) {
          launchGame(game);
        } else {
          selectCarouselIndex(idx);
        }
      });
      track.appendChild(card);
    });

    if (list[activeGameIdx]) updateHero(list[activeGameIdx], activeGameIdx, list.length);
  }

  function selectCarouselIndex(idx) {
    const list = filteredCatalog();
    if (list.length === 0) return;
    activeGameIdx = ((idx % list.length) + list.length) % list.length;
    const cards = $('posterTrack').querySelectorAll('.poster-card');
    cards.forEach((c, i) => {
      c.classList.toggle('active', i === activeGameIdx);
      if (i === activeGameIdx && typeof c.scrollIntoView === 'function') {
        c.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      }
    });
    updateHero(list[activeGameIdx], activeGameIdx, list.length);
  }

  function renderLibrary() {
    const genres = ['Semua', 'F2P', 'Game Pass', 'Favorit', ...Array.from(new Set(catalog.map((g) => g.genre)))];
    const bar = $('libraryFilterBar');
    bar.textContent = '';
    genres.forEach((gn) => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'pill-chip' + (activeFilter === gn ? ' active' : '');
      chip.textContent = gn;
      chip.addEventListener('click', () => {
        activeFilter = gn;
        activeGameIdx = 0;
        $('btnQuickFilter').textContent = `Filter: ${gn}`;
        renderLibrary();
        renderCarousel();
      });
      bar.appendChild(chip);
    });

    const grid = $('libraryGrid');
    grid.textContent = '';
    filteredCatalog().forEach((game, idx) => {
      const card = makePosterCard(game, idx, false);
      card.addEventListener('click', () => launchGame(game));
      grid.appendChild(card);
    });
  }

  function launchGame(game) {
    if (!game) return;
    const title = game.title || 'Xbox Cloud Gaming';
    const titleId = game.titleId || game.productId || '';
    const heroUrl = game.hero || game.art || game.poster || '';
    const isF2P = !!game.isF2P || String(game.id || '').toLowerCase() === 'fortnite';
    if (bridge && typeof bridge.launchDirectGame === 'function' && titleId) {
      bridge.launchDirectGame(titleId, title, heroUrl, isF2P);
    } else if (bridge && typeof bridge.launchGame === 'function') {
      bridge.launchGame(titleId || game.playUrl || '', title);
    } else {
      showToast(`Meluncurkan Direct Stream: ${title}`);
    }
  }

  function bindSearchAndNav() {
    document.querySelectorAll('.nav-tab').forEach((btn) => {
      btn.addEventListener('click', () => switchPage(btn.dataset.page));
    });

    $('btnHeroPlay').addEventListener('click', () => {
      const list = filteredCatalog();
      launchGame(list[activeGameIdx] || catalog[0]);
    });

    $('btnSeeAllGames').addEventListener('click', () => switchPage('library'));

    $('btnQuickFilter').addEventListener('click', () => {
      const genres = ['Semua', 'Favorit', ...Array.from(new Set(catalog.map((g) => g.genre)))];
      const nextIdx = (genres.indexOf(activeFilter) + 1) % genres.length;
      activeFilter = genres[nextIdx];
      activeGameIdx = 0;
      $('btnQuickFilter').textContent = `Filter: ${activeFilter}`;
      renderCarousel();
      renderLibrary();
    });

    $('btnOpenSearch').addEventListener('click', () => {
      $('searchModal').classList.remove('hidden');
      renderSearchResults('');
      setTimeout(() => $('searchInput').focus(), 50);
    });

    $('btnCloseSearch').addEventListener('click', () => $('searchModal').classList.add('hidden'));
    $('searchModal').addEventListener('click', (e) => {
      if (e.target === $('searchModal')) $('searchModal').classList.add('hidden');
    });
    $('searchInput').addEventListener('input', () => renderSearchResults($('searchInput').value));

    $('btnRefreshAll').addEventListener('click', () => {
      refreshRuleStatus();
      refreshAccountPanel();
      refreshLiveStats();
      if (bridge && typeof bridge.requestLiveCatalog === 'function') {
        bridge.requestLiveCatalog('refresh_' + Date.now());
      }
      if (window.XCSCredits && activeSettingsTab === 'credits') {
        window.XCSCredits.syncProfile(true);
      }
      showToast('Status & katalog disinkronkan');
    });

    // D-Pad & Keyboard Navigation pada halaman Jelajahi
    window.addEventListener('keydown', (e) => {
      if (!$('authScreen').classList.contains('hidden')) return;
      if (!$('searchModal').classList.contains('hidden')) {
        if (e.key === 'Escape') $('searchModal').classList.add('hidden');
        return;
      }
      const exploreActive = $('page-explore').classList.contains('active');
      if (!exploreActive) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        selectCarouselIndex(activeGameIdx + 1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        selectCarouselIndex(activeGameIdx - 1);
      } else if (e.key === 'Enter' && document.activeElement.tagName !== 'BUTTON') {
        e.preventDefault();
        const list = filteredCatalog();
        launchGame(list[activeGameIdx] || catalog[0]);
      }
    });
  }

  function renderSearchResults(q) {
    const query = String(q || '').trim().toLowerCase();
    const matches = catalog.filter((g) =>
      !query ||
      g.title.toLowerCase().includes(query) ||
      g.genre.toLowerCase().includes(query) ||
      g.publisher.toLowerCase().includes(query)
    );
    const box = $('searchResults');
    box.textContent = '';
    if (matches.length === 0) {
      box.appendChild(Object.assign(document.createElement('div'), {
        className: 'hint',
        textContent: 'Tidak ada game yang cocok. Buka "Xbox Cloud Gaming" untuk 360+ game.'
      }));
      return;
    }
    matches.forEach((game) => {
      const item = document.createElement('div');
      item.className = 'search-item';
      const st = document.createElement('strong');
      st.textContent = game.title;
      const sp = document.createElement('span');
      sp.textContent = `${game.genre} · ${game.publisher}`;
      item.appendChild(st);
      item.appendChild(sp);
      item.addEventListener('click', () => {
        $('searchModal').classList.add('hidden');
        launchGame(game);
      });
      box.appendChild(item);
    });
  }

  // ==================== SETTINGS TABS ====================
  let activeSettingsTab = 'codec';

  function switchSettingsTab(stab) {
    activeSettingsTab = ['codec', 'controller', 'credits', 'account'].includes(stab) ? stab : 'codec';
    document.querySelectorAll('.s-nav-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.stab === activeSettingsTab);
    });
    document.querySelectorAll('.s-section').forEach((s) => {
      s.classList.toggle('active', s.id === `stab-${activeSettingsTab}`);
    });
    if (activeSettingsTab === 'credits' && window.XCSCredits) {
      window.XCSCredits.onTabOpened();
    } else if (activeSettingsTab === 'account') {
      refreshAccountPanel();
      refreshRuleStatus();
    }
  }

  function bindSettingsTabs() {
    document.querySelectorAll('.s-nav-btn').forEach((btn) => {
      btn.addEventListener('click', () => switchSettingsTab(btn.dataset.stab));
    });
    document.querySelectorAll('#xncSubBar .pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.xtab;
        document.querySelectorAll('#xncSubBar .pill').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.xnc-panel').forEach((p) => p.classList.toggle('active', p.id === `xtab-${key}`));
      });
    });
    document.querySelectorAll('#ctrlSubBar .pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.ctab;
        document.querySelectorAll('#ctrlSubBar .pill').forEach((b) => b.classList.toggle('active', b === btn));
        document.querySelectorAll('.ctrl-panel').forEach((p) => p.classList.toggle('active', p.id === `ctab-${key}`));
      });
    });
  }

  // ==================== MODULE 1: xCLOUD NATIVE CODEC ====================
  const XNC_STORAGE_KEY = 'xncConfig';
  const XNC_DEFAULT_CONFIG = Object.freeze({
    enabled: true, codec: 'auto', codecProfile: 'high', maxBitrateMbps: 20, adaptiveBitrate: true,
    targetResolution: '1080p', lock1080p: true, targetFps: 60, jitterBufferMode: 'balanced',
    scalerEnabled: true, preferWebGL2: true, scalerMode: 'catmull_rom', singlePassMode: true,
    sharpness: 0.45, maxPixelsPreset: 'mobile_fhd', maxPixels: 2592000, anti1FpsWatchdog: true,
    videoFit: 'contain', colorProfile: 'auto', lockTouchGestures: false, keepAwake: false,
    performanceBoost: true, zenMode: false, showHud: true, compactHud: false,
    hudPosition: 'top-right', hudOpacity: 90, muteAudio: false, autoFullscreen: false,
    uaSpoof: 'tizen', experimentalSpoof: 'off', regionBypass: false, regionPreset: 'sg',
    customRegionIp: '', fabEnabled: true, fabPosition: { x: null, y: null }
  });
  const MAX_PIXELS_MAP = { '720p': 921600, '1080p': 2073600, 'mobile_fhd': 2592000, 'native': 0 };
  const MAX_PIXELS_DESC = {
    '720p': 'Cap aktif: 921.600 piksel (1280×720)',
    '1080p': 'Cap aktif: 2.073.600 piksel (1920×1080)',
    'mobile_fhd': 'Cap aktif: 2.592.000 piksel (2400×1080 FHD+)',
    'native': 'Cap aktif: Native (dibatasi MAX_TEXTURE_SIZE GPU)'
  };

  let xncConfig = Object.assign({}, XNC_DEFAULT_CONFIG);

  function mergeXnc(src) {
    const out = Object.assign({}, XNC_DEFAULT_CONFIG, src && typeof src === 'object' ? src : {});
    if (!out.fabPosition || typeof out.fabPosition !== 'object') out.fabPosition = { x: null, y: null };
    if (Object.prototype.hasOwnProperty.call(MAX_PIXELS_MAP, out.maxPixelsPreset)) {
      out.maxPixels = MAX_PIXELS_MAP[out.maxPixelsPreset];
    }
    out.hudOpacity = Math.min(100, Math.max(25, Math.round(Number(out.hudOpacity) || 90)));
    return out;
  }

  function isValidIPv4(ip) {
    if (!ip) return true;
    const t = ip.trim();
    const parts = t.split('.');
    if (parts.length !== 4) return false;
    for (let i = 0; i < 4; i++) {
      if (!/^\d{1,3}$/.test(parts[i])) return false;
      const n = Number(parts[i]);
      if (n < 0 || n > 255) return false;
    }
    return !(t === '0.0.0.0' || t === '255.255.255.255' || Number(parts[0]) === 0 || Number(parts[0]) === 127);
  }

  function populateXnc(cfg) {
    $('enabled').checked = !!cfg.enabled;
    $('dot-xcloud').classList.toggle('on', !!cfg.enabled);
    $('sSideCodecSub').textContent = cfg.enabled ? `${cfg.maxBitrateMbps || 'Auto'}M · ${cfg.scalerMode}` : 'Nonaktif';

    $('codec').value = cfg.codec;
    $('codecProfile').value = cfg.codecProfile;
    $('maxBitrateMbps').value = String(cfg.maxBitrateMbps);
    $('bitrate-val').textContent = cfg.maxBitrateMbps === 0 ? 'Auto (Server)' : `${cfg.maxBitrateMbps} Mbps`;
    $('targetResolution').value = cfg.targetResolution;
    $('targetFps').value = String(cfg.targetFps || 60);
    $('jitterBufferMode').value = cfg.jitterBufferMode;
    $('adaptiveBitrate').checked = !!cfg.adaptiveBitrate;
    $('lock1080p').checked = !!cfg.lock1080p;

    document.querySelectorAll('.pill[data-br]').forEach((b) => {
      b.classList.toggle('on', Number(b.dataset.br) === Number(cfg.maxBitrateMbps));
    });

    $('scalerEnabled').checked = !!cfg.scalerEnabled;
    $('preferWebGL2').checked = !!cfg.preferWebGL2;
    $('singlePassMode').checked = !!cfg.singlePassMode;
    $('scalerMode').value = cfg.scalerMode;
    $('maxPixelsPreset').value = cfg.maxPixelsPreset || 'mobile_fhd';
    $('maxpx-readout').textContent = MAX_PIXELS_DESC[cfg.maxPixelsPreset] || MAX_PIXELS_DESC.mobile_fhd;

    const shPct = Math.round((Number(cfg.sharpness) || 0) * 100);
    $('sharpness').value = String(shPct);
    $('sharp-val').textContent = shPct + '%';
    $('anti1FpsWatchdog').checked = !!cfg.anti1FpsWatchdog;
    $('videoFit').value = cfg.videoFit || 'contain';
    $('colorProfile').value = cfg.colorProfile || 'auto';

    $('showHud').checked = !!cfg.showHud;
    $('compactHud').checked = !!cfg.compactHud;
    $('hudPosition').value = cfg.hudPosition || 'top-right';
    $('hudOpacity').value = String(cfg.hudOpacity);
    $('hud-op-val').textContent = cfg.hudOpacity + '%';
    $('zenMode').checked = !!cfg.zenMode;
    $('performanceBoost').checked = !!cfg.performanceBoost;
    $('fabEnabled').checked = !!cfg.fabEnabled;
    $('muteAudio').checked = !!cfg.muteAudio;
    $('autoFullscreen').checked = !!cfg.autoFullscreen;
    $('lockTouchGestures').checked = !!cfg.lockTouchGestures;
    $('keepAwake').checked = !!cfg.keepAwake;

    $('uaSpoof').value = cfg.uaSpoof;
    $('experimentalSpoof').value = cfg.experimentalSpoof || 'off';
    const ek = cfg.experimentalSpoof || 'off';
    $('exp-badge').textContent = ek === 'samsung_hub_2022' ? 'HUB 2022' : (ek === 'xbox_one' ? 'XBOX ONE' : 'OFF');
    $('regionBypass').checked = !!cfg.regionBypass;
    $('regionPreset').value = cfg.regionPreset;
    $('customRegionIp').value = cfg.customRegionIp || '';

    // Quick Menu sync
    $('qCodecEnabled').checked = !!cfg.enabled;
    $('qScalerMode').value = cfg.scalerMode;
    $('qColorProfile').value = cfg.colorProfile || 'auto';
    $('qSharpRange').value = String(shPct);
    $('qSharpVal').textContent = shPct + '%';
    $('qShowHud').checked = !!cfg.showHud;
    $('qZenMode').checked = !!cfg.zenMode;
    document.querySelectorAll('.pill[data-qbr]').forEach((b) => {
      b.classList.toggle('on', Number(b.dataset.qbr) === Number(cfg.maxBitrateMbps));
    });

    if (bridge && typeof bridge.setKeepScreenOn === 'function' && cfg.keepAwake) {
      bridge.setKeepScreenOn(true);
    }
  }

  async function saveXncPatch(patch, toastMsg) {
    xncConfig = mergeXnc(Object.assign({}, xncConfig, patch));
    populateXnc(xncConfig);
    await chrome.storage.local.set({ [XNC_STORAGE_KEY]: xncConfig });
    $('save-toast').textContent = toastMsg || 'Tersimpan';
    if (toastMsg) showToast(toastMsg);
  }

  function switchXncSubTab(key) {
    document.querySelectorAll('#xncSubBar .pill').forEach((b) => b.classList.toggle('active', b.dataset.xtab === key));
    document.querySelectorAll('.xnc-panel').forEach((p) => p.classList.toggle('active', p.id === `xtab-${key}`));
  }

  function renderRuleStatus(status) {
    const badge = $('dnr-badge');
    const detail = $('dnr-detail');
    const chip = $('topBypassChip');
    const nativeBadge = $('nativeBypassBadge');

    if (!status || !status.ok) {
      badge.textContent = 'DNR: ERR';
      badge.className = 'xnc-badge err';
      detail.className = 'hint err';
      detail.textContent = 'Gagal: ' + (status && status.error ? status.error : 'unknown');
      if (chip) { chip.textContent = 'Bypass ERR'; chip.className = 'bypass-chip off'; }
      if (nativeBadge) { nativeBadge.textContent = 'ERROR'; nativeBadge.className = 'xnc-badge err'; }
      return;
    }

    const count = typeof status.registeredCount === 'number' ? status.registeredCount : (status.activeRules || 0);
    const regionOn = !!(status.regionActive && (status.regionIp || status.spoofIp));
    const regionIp = status.regionIp || status.spoofIp || '';
    const preset = String(status.regionPreset || xncConfig.regionPreset || 'sg').toUpperCase();
    const uaLabel = status.uaActive ? status.uaLabel : 'Off';

    badge.textContent = 'DNR: ' + count;
    badge.className = 'xnc-badge ok';
    detail.className = 'hint';
    const summary = `UA: ${uaLabel} • Region: ${regionOn ? `${preset} (${regionIp})` : 'Off'}`;
    detail.textContent = summary;
    $('acctDnrSummary').textContent = `${count} aturan aktif (${summary})`;

    if (chip) {
      if (regionOn) {
        chip.textContent = `${preset} · ${regionIp}`;
        chip.className = 'bypass-chip on';
      } else {
        chip.textContent = 'Bypass OFF';
        chip.className = 'bypass-chip off';
      }
    }
    if (nativeBadge) {
      nativeBadge.textContent = regionOn ? 'AKTIF' : 'OFF';
      nativeBadge.className = 'xnc-badge ' + (regionOn ? 'ok' : 'warn');
    }
    if ($('diagBypassActive')) $('diagBypassActive').textContent = regionOn ? `Aktif (${preset})` : 'Nonaktif';
    if ($('diagBypassIp')) $('diagBypassIp').textContent = regionOn ? regionIp : 'OFF';
    if ($('diagBypassUa')) $('diagBypassUa').textContent = uaLabel;
    if ($('diagBypassRules')) $('diagBypassRules').textContent = String(count);
  }

  function refreshRuleStatus() {
    if (bridge && typeof bridge.getActiveBypassStatus === 'function') {
      const live = safeParse(bridge.getActiveBypassStatus(), null);
      if (live) {
        renderRuleStatus(live);
        return;
      }
    }
    chrome.runtime.sendMessage({ type: 'GET_RULE_STATUS' }, (res) => {
      if (res) renderRuleStatus(res);
    });
  }

  function refreshLiveStats() {
    chrome.tabs.sendMessage(1, { type: 'GET_LIVE_STATS' }, (res) => {
      if (!res || !res.ok || !res.stats) return;
      const s = res.stats;
      const passLabel = s.renderBackend === 'Native' ? 'Native' : `${s.renderBackend} ${s.singlePass ? '1P' : '2P'}`;
      $('gl-backend-badge').textContent = passLabel;
      const topPill = $('topLiveStats');
      if (s.videoActive && s.fps > 0) {
        const line = `${s.fps} FPS · ${s.height || '?'}p · ${Number(s.bitrateMbps || 0).toFixed(1)} Mbps · RTT ${Math.round(s.rttMs || 0)}ms`;
        $('live-status').textContent = line;
        $('quickLiveBadge').textContent = line;
        topPill.textContent = `${s.fps} FPS · ${Number(s.bitrateMbps || 0).toFixed(1)}M`;
        topPill.classList.remove('hidden');
      } else if (res.isPlay) {
        $('live-status').textContent = 'Halaman /play aktif (menunggu video)';
        $('quickLiveBadge').textContent = 'Halaman /play aktif';
      }
    });
  }

  function bindXncControls() {
    if ($('topBypassChip')) {
      $('topBypassChip').addEventListener('click', () => {
        showAppShell('settings');
        switchSettingsTab('codec');
        switchXncSubTab('network');
        refreshRuleStatus();
      });
    }

    const boolIds = [
      'enabled', 'adaptiveBitrate', 'lock1080p', 'scalerEnabled', 'preferWebGL2',
      'singlePassMode', 'anti1FpsWatchdog', 'showHud', 'compactHud', 'zenMode',
      'performanceBoost', 'fabEnabled', 'muteAudio', 'autoFullscreen',
      'lockTouchGestures', 'keepAwake', 'regionBypass'
    ];
    boolIds.forEach((id) => {
      $(id).addEventListener('change', () => {
        saveXncPatch({ [id]: $(id).checked }).then(() => {
          if (id === 'enabled' || id === 'regionBypass') setTimeout(refreshRuleStatus, 60);
        });
      });
    });

    ['codec', 'codecProfile', 'targetResolution', 'jitterBufferMode', 'scalerMode', 'videoFit', 'colorProfile', 'hudPosition', 'uaSpoof', 'experimentalSpoof', 'regionPreset'].forEach((id) => {
      $(id).addEventListener('change', () => {
        const patch = { [id]: $(id).value };
        if (id === 'scalerMode') patch.scalerEnabled = $(id).value !== 'off';
        saveXncPatch(patch).then(() => {
          if (id === 'uaSpoof' || id === 'experimentalSpoof' || id === 'regionPreset') setTimeout(refreshRuleStatus, 60);
        });
      });
    });

    $('targetFps').addEventListener('change', () => saveXncPatch({ targetFps: Number($('targetFps').value) || 60 }));
    $('maxPixelsPreset').addEventListener('change', () => {
      const p = $('maxPixelsPreset').value;
      saveXncPatch({ maxPixelsPreset: p, maxPixels: MAX_PIXELS_MAP[p] ?? 2592000 });
    });

    $('maxBitrateMbps').addEventListener('input', () => {
      const v = Number($('maxBitrateMbps').value) || 0;
      $('bitrate-val').textContent = v === 0 ? 'Auto (Server)' : `${v} Mbps`;
    });
    $('maxBitrateMbps').addEventListener('change', () => saveXncPatch({ maxBitrateMbps: Number($('maxBitrateMbps').value) || 0 }, 'Bitrate tersimpan'));
    document.querySelectorAll('.pill[data-br]').forEach((b) => {
      b.addEventListener('click', () => saveXncPatch({ maxBitrateMbps: Number(b.dataset.br) || 0 }, 'Bitrate diubah'));
    });

    $('sharpness').addEventListener('input', () => { $('sharp-val').textContent = $('sharpness').value + '%'; });
    $('sharpness').addEventListener('change', () => saveXncPatch({ sharpness: Number($('sharpness').value) / 100 }));
    $('hudOpacity').addEventListener('input', () => { $('hud-op-val').textContent = $('hudOpacity').value + '%'; });
    $('hudOpacity').addEventListener('change', () => saveXncPatch({ hudOpacity: Number($('hudOpacity').value) || 90 }));

    $('btn-sync-rules').addEventListener('click', async () => {
      const ip = $('customRegionIp').value.trim();
      if (!isValidIPv4(ip)) {
        $('dnr-detail').className = 'hint err';
        $('dnr-detail').textContent = 'IPv4 tidak valid (hindari 0.0.0.0 / 127.x.x.x / 255.255.255.255).';
        return;
      }
      await saveXncPatch({ customRegionIp: ip });
      chrome.runtime.sendMessage({ type: 'SYNC_RULES', config: xncConfig }, (st) => {
        renderRuleStatus(st);
        refreshRuleStatus();
        showToast('Aturan DNR & bypass diterapkan');
      });
    });

    if ($('btnTestGssv')) {
      $('btnTestGssv').addEventListener('click', async () => {
        const ip = $('customRegionIp').value.trim();
        if (!isValidIPv4(ip)) {
          setAuthStatus('gssvTestResultBox', 'IPv4 kustom tidak valid.', 'err');
          return;
        }
        await saveXncPatch({ customRegionIp: ip });
        refreshRuleStatus();
        const box = $('gssvTestResultBox');
        box.textContent = 'Menguji endpoint GSSV (xgpuweb & xgpuwebf2p)...';
        box.className = 'auth-status-box compact warn';
        if (bridge && typeof bridge.testGssvBypass === 'function') {
          bridge.testGssvBypass('gssv_' + Date.now());
        } else {
          box.textContent = 'Tes GSSV live hanya tersedia di APK Android.';
        }
      });
    }

    $('btn-drawer').addEventListener('click', () => {
      chrome.tabs.sendMessage(1, { type: 'TOGGLE_DRAWER' }, (res) => {
        if (res && res.ok) showToast('Quick Drawer stream di-toggle');
        else showToast('Mulai game xbox.com/play terlebih dahulu');
      });
    });

    $('btn-reset').addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'RESET_CONFIG' }, (res) => {
        if (res && res.ok) {
          xncConfig = mergeXnc(res.config);
          populateXnc(xncConfig);
          renderRuleStatus(res.status);
          showToast('Konfigurasi Codec direset ke default');
        }
      });
    });

    $('btn-export').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(xncConfig, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'xcloud-native-codec-v1.4.2-config.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      showToast('Config Codec diekspor');
    });

    $('btn-import').addEventListener('click', () => $('import-file').click());
    $('import-file').addEventListener('change', async (ev) => {
      const f = ev.target.files && ev.target.files[0];
      if (!f) return;
      try {
        const parsed = JSON.parse(await f.text());
        await saveXncPatch(parsed, 'Config Codec diimpor');
        chrome.runtime.sendMessage({ type: 'SYNC_RULES', config: xncConfig }, renderRuleStatus);
      } catch (_) {
        showToast('File JSON tidak valid');
      }
      ev.target.value = '';
    });
  }

  // ==================== MODULE 2: XBOX CONTROLLER v1.1.0 ====================
  const THEME_LABELS = { obsidian: 'Obsidian Neon', carbon: 'Carbon Stealth', arctic: 'Arctic Frost', cyber: 'Cyber Indigo' };
  const LOCK_LABELS = { pointerlock: 'Pointer Lock', drag: 'Drag Stick', cursor: 'Cursor Bebas' };

  let ctrlCurrent = xvcClone(XVC_DEFAULT_SETTINGS);
  let listeningActionId = null;
  let listenCleanup = null;

  function populateWheelSelects() {
    [$('mouseWheelUp'), $('mouseWheelDown')].forEach((sel) => {
      sel.textContent = '';
      XVC_BUTTON_OPTIONS.forEach((opt) => {
        const o = document.createElement('option');
        o.value = opt.id;
        o.textContent = opt.label;
        sel.appendChild(o);
      });
    });
  }

  function findConflicts(kb) {
    const counts = Object.create(null);
    Object.values(kb || {}).forEach((code) => { if (code) counts[code] = (counts[code] || 0) + 1; });
    const dup = new Set();
    Object.keys(counts).forEach((c) => { if (counts[c] > 1) dup.add(c); });
    return dup;
  }

  function stopListening() {
    listeningActionId = null;
    if (listenCleanup) { listenCleanup(); listenCleanup = null; }
  }

  function startListening(actionId, btnEl) {
    stopListening();
    listeningActionId = actionId;
    btnEl.classList.add('listening');
    btnEl.textContent = 'Tekan tombol...';
    const finish = (code) => {
      stopListening();
      if (code !== undefined) {
        patchCtrl({ keybinds: Object.assign({}, ctrlCurrent.keybinds, { [actionId]: code }), activeKbmPreset: 'custom' });
      } else {
        renderKeybindEditor(ctrlCurrent.keybinds);
      }
    };
    const onKey = (e) => { e.preventDefault(); e.stopPropagation(); finish(e.code === 'Escape' ? undefined : e.code); };
    const onMouse = (e) => {
      e.preventDefault(); e.stopPropagation();
      const map = { 0: 'MouseLeft', 1: 'MouseMiddle', 2: 'MouseRight', 3: 'Mouse4', 4: 'Mouse5' };
      if (map[e.button]) finish(map[e.button]);
    };
    const onCtx = (e) => { e.preventDefault(); e.stopPropagation(); };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousedown', onMouse, true);
    window.addEventListener('contextmenu', onCtx, true);
    listenCleanup = () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousedown', onMouse, true);
      window.removeEventListener('contextmenu', onCtx, true);
    };
  }

  function renderKeybindEditor(kb) {
    const box = $('keybindEditor');
    box.textContent = '';
    const conflicts = findConflicts(kb);
    const badge = $('kbm-conflict-badge');
    if (conflicts.size > 0) {
      badge.textContent = `${conflicts.size} Duplikat`;
      badge.className = 'xnc-badge warn';
    } else {
      badge.textContent = 'OK';
      badge.className = 'xnc-badge ok';
    }

    XVC_KEYBIND_META.forEach((group) => {
      const gw = document.createElement('div');
      gw.className = 'kb-group';
      const gt = document.createElement('div');
      gt.className = 'kb-group-title';
      gt.textContent = group.group;
      gw.appendChild(gt);

      group.items.forEach((item) => {
        const row = document.createElement('div');
        row.className = 'kb-row';
        const lbl = document.createElement('span');
        lbl.textContent = item.label;
        const code = kb && typeof kb[item.id] === 'string' ? kb[item.id] : '';
        const bindBtn = document.createElement('button');
        bindBtn.type = 'button';
        bindBtn.className = 'kb-bind-btn' + (conflicts.has(code) ? ' conflict' : '');
        bindBtn.textContent = listeningActionId === item.id ? 'Tekan tombol...' : xvcFormatKeyCode(code);
        bindBtn.addEventListener('click', (ev) => {
          ev.stopPropagation();
          setTimeout(() => startListening(item.id, bindBtn), 20);
        });
        const clr = document.createElement('button');
        clr.type = 'button';
        clr.className = 'kb-clear-btn';
        clr.textContent = '×';
        clr.addEventListener('click', (ev) => {
          ev.stopPropagation();
          stopListening();
          patchCtrl({ keybinds: Object.assign({}, ctrlCurrent.keybinds, { [item.id]: '' }), activeKbmPreset: 'custom' });
        });
        row.appendChild(lbl);
        row.appendChild(bindBtn);
        row.appendChild(clr);
        gw.appendChild(row);
      });
      box.appendChild(gw);
    });
  }

  function renderCtrl(s) {
    const mc = s.mouseConfig || XVC_DEFAULT_MOUSE_CONFIG;
    const kb = s.keybinds || XVC_DEFAULT_KEYBINDS;

    $('enabledToggle').checked = !!s.enabled;
    $('visibleToggle').checked = !!s.visible;
    $('zeroBlurToggle').checked = !!s.zeroBlur;
    $('adaptiveFollowToggle').checked = !!s.adaptiveFollow;
    $('adaptiveWideToggle').checked = !!s.adaptiveWideZone;
    $('snapGridToggle').checked = !!s.snapGrid;
    $('hapticsToggle').checked = !!s.haptics;
    $('dot-ctrl').classList.toggle('on', !!s.enabled);
    $('statusBadge').textContent = s.enabled ? 'AKTIF' : 'NONAKTIF';
    $('statusBadge').className = 'xnc-badge ' + (s.enabled ? 'ok' : 'err');
    $('sSideCtrlSub').textContent = s.enabled ? (s.keyboardFallback ? 'KB+M Aktif' : 'Virtual Pad') : 'Nonaktif';

    $('themeLabel').textContent = THEME_LABELS[s.theme] || 'Obsidian Neon';
    document.querySelectorAll('#themeGrid .theme-chip').forEach((b) => b.classList.toggle('active', b.dataset.theme === s.theme));
    document.querySelectorAll('#stickLeftMode .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === s.stickModeLeft));
    document.querySelectorAll('#stickRightMode .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.mode === s.stickModeRight));
    document.querySelectorAll('#layoutSwitch .seg-btn').forEach((b) => b.classList.toggle('active', b.dataset.layout === s.layout));

    $('editModeBtn').textContent = s.editMode ? 'Selesai Mengedit Posisi ✓' : 'Atur Posisi Tombol Satu per Satu';
    $('deadzoneRange').value = String(Math.round((Number(s.deadzone) || 0) * 100));
    $('deadzoneVal').textContent = $('deadzoneRange').value + '%';
    $('sensRange').value = String(Math.round((Number(s.stickSensitivity) || 1) * 100));
    $('sensVal').textContent = $('sensRange').value + '%';
    $('opacityRange').value = String(Math.round((Number(s.opacity) || 0.84) * 100));
    $('opacityVal').textContent = $('opacityRange').value + '%';
    $('scaleRange').value = String(Math.round((Number(s.scale) || 1) * 100));
    $('scaleVal').textContent = $('scaleRange').value + '%';

    $('keyboardToggle').checked = !!s.keyboardFallback;
    $('hideOverlayKbmToggle').checked = !!s.hideOverlayWhenKbm;
    $('preventScrollToggle').checked = !!s.preventScrollKeys;
    $('kbm-status-badge').textContent = s.keyboardFallback ? (mc.enabled ? 'KB+M ON' : 'KB ON') : 'OFF';
    $('kbm-status-badge').className = 'xnc-badge ' + (s.keyboardFallback ? 'ok' : '');
    document.querySelectorAll('.kbm-preset-btn').forEach((b) => b.classList.toggle('active', b.dataset.preset === s.activeKbmPreset));

    $('mouseEnabledToggle').checked = !!mc.enabled;
    $('mouseTargetStick').value = mc.targetStick === 'left' ? 'left' : 'right';
    $('mouseLockMode').value = LOCK_LABELS[mc.lockMode] ? mc.lockMode : 'pointerlock';
    $('mouse-mode-label').textContent = LOCK_LABELS[mc.lockMode] || 'Pointer Lock';
    $('mouseSensXRange').value = String(mc.sensitivityX);
    $('mouseSensXVal').textContent = Number(mc.sensitivityX).toFixed(2) + '×';
    $('mouseSensYRange').value = String(mc.sensitivityY);
    $('mouseSensYVal').textContent = Number(mc.sensitivityY).toFixed(2) + '×';
    $('mouseSmoothRange').value = String(Math.round((Number(mc.smoothing) || 0) * 100));
    $('mouseSmoothVal').textContent = $('mouseSmoothRange').value + '%';
    $('mouseDzRange').value = String(Math.round((Number(mc.deadzone) || 0) * 100));
    $('mouseDzVal').textContent = $('mouseDzRange').value + '%';
    $('mouseInvertX').checked = !!mc.invertX;
    $('mouseInvertY').checked = !!mc.invertY;
    $('mousePreventCtx').checked = !!mc.preventContextMenu;
    $('mouseWheelUp').value = mc.wheelUpAction || 'none';
    $('mouseWheelDown').value = mc.wheelDownAction || 'none';
    $('lockKeyHint').textContent = xvcFormatKeyCode(kb.mouse_lock || 'Backquote');

    // Quick Menu sync
    $('qCtrlEnabled').checked = !!s.enabled;
    $('qCtrlVisible').checked = !!s.visible;
    $('qCtrlEditMode').checked = !!s.editMode;
    $('qCtrlKbm').checked = !!s.keyboardFallback;

    if (!listeningActionId) renderKeybindEditor(kb);
  }

  function patchCtrl(obj) {
    ctrlCurrent = xvcMergeSettings(Object.assign({}, ctrlCurrent, obj));
    renderCtrl(ctrlCurrent);
    chrome.runtime.sendMessage({ type: 'XVC_UPDATE_SETTINGS', tabId: 1, patch: obj });
  }

  function patchMouse(p) {
    patchCtrl({ mouseConfig: Object.assign({}, ctrlCurrent.mouseConfig, p) });
  }

  function bindCtrlControls() {
    populateWheelSelects();
    $('enabledToggle').addEventListener('change', () => patchCtrl({ enabled: $('enabledToggle').checked }));
    $('visibleToggle').addEventListener('change', () => patchCtrl({ visible: $('visibleToggle').checked, miniCollapsed: false }));
    $('zeroBlurToggle').addEventListener('change', () => patchCtrl({ zeroBlur: $('zeroBlurToggle').checked }));
    $('editModeBtn').addEventListener('click', () => patchCtrl({ editMode: !ctrlCurrent.editMode, visible: true, miniCollapsed: false }));
    document.querySelectorAll('#themeGrid .theme-chip').forEach((b) => b.addEventListener('click', () => patchCtrl({ theme: b.dataset.theme })));
    document.querySelectorAll('#stickLeftMode .seg-btn').forEach((b) => b.addEventListener('click', () => patchCtrl({ stickModeLeft: b.dataset.mode })));
    document.querySelectorAll('#stickRightMode .seg-btn').forEach((b) => b.addEventListener('click', () => patchCtrl({ stickModeRight: b.dataset.mode })));
    document.querySelectorAll('#layoutSwitch .seg-btn').forEach((b) => b.addEventListener('click', () => patchCtrl({ layout: b.dataset.layout })));
    $('adaptiveFollowToggle').addEventListener('change', () => patchCtrl({ adaptiveFollow: $('adaptiveFollowToggle').checked }));
    $('adaptiveWideToggle').addEventListener('change', () => patchCtrl({ adaptiveWideZone: $('adaptiveWideToggle').checked }));
    $('snapGridToggle').addEventListener('change', () => patchCtrl({ snapGrid: $('snapGridToggle').checked }));
    $('hapticsToggle').addEventListener('change', () => patchCtrl({ haptics: $('hapticsToggle').checked }));
    $('deadzoneRange').addEventListener('input', () => patchCtrl({ deadzone: Number($('deadzoneRange').value) / 100 }));
    $('sensRange').addEventListener('input', () => patchCtrl({ stickSensitivity: Number($('sensRange').value) / 100 }));
    $('opacityRange').addEventListener('input', () => patchCtrl({ opacity: Number($('opacityRange').value) / 100 }));
    $('scaleRange').addEventListener('input', () => patchCtrl({ scale: Number($('scaleRange').value) / 100 }));

    $('keyboardToggle').addEventListener('change', () => patchCtrl({ keyboardFallback: $('keyboardToggle').checked }));
    $('hideOverlayKbmToggle').addEventListener('change', () => patchCtrl({ hideOverlayWhenKbm: $('hideOverlayKbmToggle').checked }));
    $('preventScrollToggle').addEventListener('change', () => patchCtrl({ preventScrollKeys: $('preventScrollToggle').checked }));
    document.querySelectorAll('.kbm-preset-btn').forEach((b) => b.addEventListener('click', () => {
      const p = XVC_KBM_PRESETS[b.dataset.preset];
      if (!p) return;
      stopListening();
      patchCtrl({
        keyboardFallback: !!p.keyboardFallback, preventScrollKeys: !!p.preventScrollKeys,
        hideOverlayWhenKbm: !!p.hideOverlayWhenKbm, activeKbmPreset: b.dataset.preset,
        keybinds: xvcClone(p.keybinds), mouseConfig: xvcClone(p.mouseConfig)
      });
      showToast(`Preset ${p.label} aktif`);
    }));

    $('mouseEnabledToggle').addEventListener('change', () => patchMouse({ enabled: $('mouseEnabledToggle').checked }));
    $('mouseTargetStick').addEventListener('change', () => patchMouse({ targetStick: $('mouseTargetStick').value }));
    $('mouseLockMode').addEventListener('change', () => patchMouse({ lockMode: $('mouseLockMode').value }));
    $('mouseSensXRange').addEventListener('input', () => patchMouse({ sensitivityX: Number($('mouseSensXRange').value) }));
    $('mouseSensYRange').addEventListener('input', () => patchMouse({ sensitivityY: Number($('mouseSensYRange').value) }));
    $('mouseSmoothRange').addEventListener('input', () => patchMouse({ smoothing: Number($('mouseSmoothRange').value) / 100 }));
    $('mouseDzRange').addEventListener('input', () => patchMouse({ deadzone: Number($('mouseDzRange').value) / 100 }));
    $('mouseInvertX').addEventListener('change', () => patchMouse({ invertX: $('mouseInvertX').checked }));
    $('mouseInvertY').addEventListener('change', () => patchMouse({ invertY: $('mouseInvertY').checked }));
    $('mousePreventCtx').addEventListener('change', () => patchMouse({ preventContextMenu: $('mousePreventCtx').checked }));
    $('mouseWheelUp').addEventListener('change', () => patchMouse({ wheelUpAction: $('mouseWheelUp').value }));
    $('mouseWheelDown').addEventListener('change', () => patchMouse({ wheelDownAction: $('mouseWheelDown').value }));

    $('resetMouseBtn').addEventListener('click', () => chrome.runtime.sendMessage({ type: 'XVC_RESET_MOUSE', tabId: 1 }, (r) => { if (r && r.settings) { ctrlCurrent = xvcMergeSettings(r.settings); renderCtrl(ctrlCurrent); } }));
    $('resetKeybindsBtn').addEventListener('click', () => { stopListening(); chrome.runtime.sendMessage({ type: 'XVC_RESET_KEYBINDS', tabId: 1 }, (r) => { if (r && r.settings) { ctrlCurrent = xvcMergeSettings(r.settings); renderCtrl(ctrlCurrent); } }); });
    $('reconnectBtn').addEventListener('click', () => { chrome.runtime.sendMessage({ type: 'XVC_RECONNECT_PAD', tabId: 1 }); showToast('Virtual gamepad di-reconnect'); });
    $('resetLayoutBtn').addEventListener('click', () => chrome.runtime.sendMessage({ type: 'XVC_RESET_LAYOUT', tabId: 1, layout: ctrlCurrent.layout }, (r) => { if (r && r.settings) { ctrlCurrent = xvcMergeSettings(r.settings); renderCtrl(ctrlCurrent); } }));
    $('resetAllBtn').addEventListener('click', () => { stopListening(); chrome.runtime.sendMessage({ type: 'XVC_RESET_ALL', tabId: 1 }, (r) => { if (r && r.settings) { ctrlCurrent = xvcMergeSettings(r.settings); renderCtrl(ctrlCurrent); } }); });

    $('btnExportKbm').addEventListener('click', () => {
      const payload = { schema: 'xcloud-suite-kbm-v1', activeKbmPreset: ctrlCurrent.activeKbmPreset, keybinds: ctrlCurrent.keybinds, mouseConfig: ctrlCurrent.mouseConfig, preventScrollKeys: ctrlCurrent.preventScrollKeys, hideOverlayWhenKbm: ctrlCurrent.hideOverlayWhenKbm };
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }));
      a.download = 'xcloud-kbm-keybinds-v1.1.0.json';
      a.click();
      showToast('Keybind diekspor');
    });
    $('btnImportKbm').addEventListener('click', () => $('import-kbm-file').click());
    $('import-kbm-file').addEventListener('change', async (ev) => {
      const f = ev.target.files && ev.target.files[0];
      if (!f) return;
      try {
        const parsed = JSON.parse(await f.text());
        stopListening();
        const patch = { activeKbmPreset: typeof parsed.activeKbmPreset === 'string' ? parsed.activeKbmPreset : 'custom' };
        if (parsed.keybinds) patch.keybinds = xvcMergeKeybinds(parsed.keybinds);
        if (parsed.mouseConfig) patch.mouseConfig = xvcMergeMouseConfig(parsed.mouseConfig);
        if (typeof parsed.preventScrollKeys === 'boolean') patch.preventScrollKeys = parsed.preventScrollKeys;
        if (typeof parsed.hideOverlayWhenKbm === 'boolean') patch.hideOverlayWhenKbm = parsed.hideOverlayWhenKbm;
        patchCtrl(patch);
        showToast('Keybind diimpor');
      } catch (_) {
        showToast('JSON keybind tidak valid');
      }
      ev.target.value = '';
    });
  }

  // ==================== IN-GAME QUICK MENU ====================
  function bindQuickMenu() {
    const closeQuick = () => {
      $('quickOverlay').classList.add('hidden');
      document.body.classList.remove('quick-overlay-mode');
      if (bridge && typeof bridge.closeOverlayToGame === 'function') bridge.closeOverlayToGame();
    };
    $('btnCloseQuick').addEventListener('click', closeQuick);
    $('quickOverlay').addEventListener('click', (e) => { if (e.target === $('quickOverlay')) closeQuick(); });

    $('qCodecEnabled').addEventListener('change', () => saveXncPatch({ enabled: $('qCodecEnabled').checked }));
    document.querySelectorAll('.pill[data-qbr]').forEach((b) => {
      b.addEventListener('click', () => saveXncPatch({ maxBitrateMbps: Number(b.dataset.qbr) || 0 }, 'Bitrate diubah'));
    });
    $('qScalerMode').addEventListener('change', () => saveXncPatch({ scalerMode: $('qScalerMode').value, scalerEnabled: $('qScalerMode').value !== 'off' }));
    $('qColorProfile').addEventListener('change', () => saveXncPatch({ colorProfile: $('qColorProfile').value }));
    $('qSharpRange').addEventListener('input', () => { $('qSharpVal').textContent = $('qSharpRange').value + '%'; });
    $('qSharpRange').addEventListener('change', () => saveXncPatch({ sharpness: Number($('qSharpRange').value) / 100 }));
    $('qShowHud').addEventListener('change', () => saveXncPatch({ showHud: $('qShowHud').checked }));
    $('qZenMode').addEventListener('change', () => saveXncPatch({ zenMode: $('qZenMode').checked }));

    $('qCtrlEnabled').addEventListener('change', () => patchCtrl({ enabled: $('qCtrlEnabled').checked }));
    $('qCtrlVisible').addEventListener('change', () => patchCtrl({ visible: $('qCtrlVisible').checked, miniCollapsed: false }));
    $('qCtrlEditMode').addEventListener('change', () => {
      patchCtrl({ editMode: $('qCtrlEditMode').checked, visible: true, miniCollapsed: false });
      if ($('qCtrlEditMode').checked) closeQuick();
    });
    $('qCtrlKbm').addEventListener('change', () => patchCtrl({ keyboardFallback: $('qCtrlKbm').checked }));
    $('qBtnReconnectPad').addEventListener('click', () => {
      chrome.runtime.sendMessage({ type: 'XVC_RECONNECT_PAD', tabId: 1 });
      showToast('Pad di-reconnect');
    });
    $('qBtnOpenFullSettings').addEventListener('click', () => {
      $('quickOverlay').classList.add('hidden');
      document.body.classList.remove('quick-overlay-mode');
      if (bridge && typeof bridge.openSettingsTab === 'function') {
        bridge.openSettingsTab('codec');
      } else {
        showAppShell('settings');
      }
    });
    $('qBtnRefreshStream').addEventListener('click', () => {
      if (bridge && typeof bridge.refreshGameStream === 'function') bridge.refreshGameStream();
    });
    $('qBtnBackDash').addEventListener('click', () => {
      $('quickOverlay').classList.add('hidden');
      document.body.classList.remove('quick-overlay-mode');
      if (bridge && typeof bridge.returnToDashboard === 'function') bridge.returnToDashboard();
      else showAppShell('explore');
    });
  }

  // ==================== NATIVE CALLBACKS (window.XCSApp) ====================
  window.XCSApp = {
    onLoginSuccess(payload) {
      showAppShell('explore');
      showToast((payload && payload.message) || 'Login berhasil!');
    },
    onOAuthCancelled(payload) {
      showAuthScreen();
      setAuthStatus('msAuthStatus', (payload && payload.message) || 'Login dibatalkan.', 'warn');
    },
    onDeviceCodeEvent(ev) {
      if (!ev) return;
      const badge = $('dcStageBadge');
      const logBtn = $('btnCopyDcLog');
      if (ev.diagnosticLog) {
        lastDcDiagLog = ev.diagnosticLog;
        if (logBtn) logBtn.classList.remove('hidden');
      }
      if (ev.event === 'requesting') {
        if (badge) { badge.textContent = ev.stage || 'REQ'; badge.className = 'xnc-badge warn'; }
        setAuthStatus('dcStatusBox', ev.message || 'Meminta kode...', 'warn');
      } else if (ev.event === 'code_ready') {
        lastDcCode = ev.userCode || '';
        lastDcUri = ev.verificationUri || 'https://www.microsoft.com/link';
        $('dcCodeValue').textContent = lastDcCode;
        $('btnCopyDcCode').disabled = !lastDcCode;
        if (badge) { badge.textContent = 'POLLING'; badge.className = 'xnc-badge warn'; }
        startDeviceCodeCountdown(ev.expiresAt || (Date.now() + 900000));
        setAuthStatus('dcStatusBox', ev.message || 'Masukkan kode di microsoft.com/link', 'warn');
      } else if (ev.event === 'polling') {
        if (badge) { badge.textContent = 'POLLING'; badge.className = 'xnc-badge warn'; }
        setAuthStatus('dcStatusBox', ev.message || 'Menunggu persetujuan...', 'warn');
      } else if (ev.event === 'verifying') {
        if (badge) { badge.textContent = ev.stage || 'XBL'; badge.className = 'xnc-badge warn'; }
        setAuthStatus('dcStatusBox', ev.message || 'Memverifikasi Xbox Live...', 'warn');
      } else if (ev.event === 'success') {
        stopDeviceCodeCountdown();
        $('btnCancelDc').classList.add('hidden');
        if (ev.gssvOk === false) {
          if (badge) { badge.textContent = 'GSSV ' + (ev.gssvHttp || 'ERR'); badge.className = 'xnc-badge warn'; }
          const extra = ev.gssvWarning ? ` (${ev.gssvWarning})` : '';
          lastDcDiagLog = `${ev.diagnosticLog || ''}\ngssvOk=false http=${ev.gssvHttp || 0} bypass=${ev.gssvBypassIp || 'OFF'} ${ev.gssvWarning || ''}`.trim();
          if (logBtn) logBtn.classList.remove('hidden');
          setAuthStatus('dcStatusBox', (ev.message || 'Login Microsoft berhasil.') + extra, 'warn');
          showToast('Login Microsoft berhasil — cek bypass di Pengaturan');
          setTimeout(() => showAppShell('explore'), 1200);
        } else {
          if (badge) { badge.textContent = 'OK'; badge.className = 'xnc-badge ok'; }
          setAuthStatus('dcStatusBox', ev.message || 'Berhasil login!', 'ok');
          showToast(ev.message || 'Login Device Code berhasil!');
          setTimeout(() => showAppShell('explore'), 700);
        }
      } else if (ev.event === 'expired' || ev.event === 'error') {
        stopDeviceCodeCountdown();
        $('btnCancelDc').classList.add('hidden');
        if (badge) { badge.textContent = ev.stage ? `${ev.stage} ERR` : 'ERROR'; badge.className = 'xnc-badge err'; }
        setAuthStatus('dcStatusBox', ev.message || 'Terjadi kesalahan.', 'err');
      }
    },
    onCookieInjectResult(res) {
      if (!res) return;
      const badge = $('cookieStageBadge');
      const logBtn = $('btnCopyCookieLog');
      if (res.diagnosticLog) {
        lastCookieDiagLog = res.diagnosticLog;
        if (logBtn) logBtn.classList.remove('hidden');
      }
      if (res.ok) {
        const strong = !!(res.verifiedAccess || res.gssvOk || res.hasDirectTokenCookie);
        if (badge) {
          badge.textContent = res.gssvOk ? 'GSSV OK' : (res.verifiedAccess ? 'VERIFIED' : 'STORED');
          badge.className = 'xnc-badge ' + (strong ? 'ok' : 'warn');
        }
        setAuthStatus('cookieStatusBox', res.message || 'Cookie berhasil disimpan!', strong ? 'ok' : 'warn');
        showToast(strong ? 'Cookie Xbox terverifikasi!' : 'Cookie disimpan (periksa status token)');
        setTimeout(() => showAppShell('explore'), 900);
      } else {
        if (badge) { badge.textContent = res.stage || 'ERROR'; badge.className = 'xnc-badge err'; }
        setAuthStatus('cookieStatusBox', res.message || 'Format cookie tidak valid.', 'err');
      }
    },
    onGssvBypassTestResult(res) {
      const box = $('gssvTestResultBox');
      if (!box || !res) return;
      const lines = [res.summary || 'Selesai.'];
      if (Array.isArray(res.attempts) && res.attempts.length > 0) {
        res.attempts.forEach((a) => {
          lines.push(`• ${a.offeringId}: HTTP ${a.httpCode} (bypass=${a.bypassIp}) ${a.ok ? 'OK' : a.detail}`);
        });
      }
      box.textContent = lines.join('\n');
      box.className = 'auth-status-box compact ' + (res.ok ? 'ok' : 'err');
      refreshRuleStatus();
    },
    onLoggedOut(payload) {
      showAuthScreen();
      selectAuthMethod('microsoft');
      showToast((payload && payload.message) || 'Sesi keluar.');
    },
    onOpenQuickMenu(payload) {
      const open = !!(payload && payload.open);
      if (open) {
        document.body.classList.add('quick-overlay-mode');
        $('authScreen').classList.add('hidden');
        $('appShell').classList.add('hidden');
        $('quickOverlay').classList.remove('hidden');
        refreshLiveStats();
      } else {
        $('quickOverlay').classList.add('hidden');
        document.body.classList.remove('quick-overlay-mode');
      }
    },
    onReturnedToDashboard() {
      showAppShell('explore');
      refreshLiveStats();
    },
    onOpenSettingsTab(payload) {
      showAppShell('settings');
      if (payload && payload.tab) switchSettingsTab(payload.tab);
      if (payload && payload.xtab) switchXncSubTab(payload.xtab);
      refreshRuleStatus();
    },
    onDnrStatusUpdated(status) {
      renderRuleStatus(status);
    },
    onLiveCatalogLoaded(items) {
      if (Array.isArray(items) && items.length > 0) {
        catalog = items;
        if (activeGameIdx >= catalog.length) activeGameIdx = 0;
        renderCarousel();
        renderLibrary();
      }
    }
  };

  // ==================== BOOTSTRAP ====================
  document.addEventListener('DOMContentLoaded', async () => {
    try {
      bindAuthEvents();
      bindSearchAndNav();
      bindSettingsTabs();
      bindXncControls();
      bindCtrlControls();
      bindQuickMenu();
      renderCarousel();
      renderLibrary();
    } catch (e) {
      showJsErrorBanner('Init UI gagal: ' + (e && e.message ? e.message : String(e)));
    }

    // Pastikan authScreen atau appShell segera tampil sebelum async optional selesai
    try {
      const session = refreshAccountPanel();
      if (session.loggedIn) showAppShell('explore');
      else showAuthScreen();
    } catch (e) {
      showAuthScreen();
      showJsErrorBanner('Session check error: ' + (e && e.message ? e.message : String(e)));
    }

    if (bridge && typeof bridge.requestLiveCatalog === 'function') {
      try { bridge.requestLiveCatalog('boot_' + Date.now()); } catch (_) {}
    }

    try {
      if (window.XCSCredits && typeof window.XCSCredits.init === 'function') {
        await window.XCSCredits.init();
      }
    } catch (e) {
      console.warn('[xCS] credits init skipped:', e);
    }

    try {
      const data = await chrome.storage.local.get(XNC_STORAGE_KEY);
      xncConfig = mergeXnc(data && data[XNC_STORAGE_KEY]);
      populateXnc(xncConfig);
      refreshRuleStatus();
    } catch (e) {
      showJsErrorBanner('Gagal memuat konfigurasi: ' + (e && e.message ? e.message : String(e)));
    }

    try {
      chrome.runtime.sendMessage({ type: 'XVC_GET_SETTINGS' }, (res) => {
        if (res && res.settings) ctrlCurrent = xvcMergeSettings(res.settings);
        renderCtrl(ctrlCurrent);
      });
    } catch (e) {
      console.warn('[xCS] controller init fallback:', e);
      renderCtrl(ctrlCurrent);
    }

    chrome.storage.onChanged.addListener((changes, area) => {
      if (area !== 'local') return;
      if (changes[XNC_STORAGE_KEY]) {
        xncConfig = mergeXnc(changes[XNC_STORAGE_KEY].newValue);
        populateXnc(xncConfig);
        refreshRuleStatus();
      }
      if (changes.xvcSettings) {
        ctrlCurrent = xvcMergeSettings(changes.xvcSettings.newValue);
        renderCtrl(ctrlCurrent);
      }
    });

    setInterval(() => {
      if (!$('appShell').classList.contains('hidden') || !$('quickOverlay').classList.contains('hidden')) {
        refreshLiveStats();
      }
    }, 3500);
  });
})();
