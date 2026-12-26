/* xCloud Suite Android — Credits Module (Locked strictly to @Shereneeeee)
 * Mendukung ETag caching aman & offline fallback tanpa error.
 */
(function () {
  'use strict';

  const LOCKED_USER = 'Shereneeeee';
  const PROFILE_URL = 'https://api.github.com/users/' + LOCKED_USER;
  const REPOS_URL = 'https://api.github.com/users/' + LOCKED_USER + '/repos?sort=updated&per_page=6';
  const CACHE_KEY = 'xcs_credits_cache_shereneeeee_v1';
  const AUTOSYNC_KEY = 'xcs_credits_autosync_v1';

  const DEFAULT_PROFILE = {
    login: LOCKED_USER,
    name: LOCKED_USER,
    bio: 'Kreator & pengembang xCloud Suite Android (Native Codec v1.4.2-exp2 · Xbox Controller v1.1.0).',
    html_url: 'https://github.com/' + LOCKED_USER,
    public_repos: 0,
    followers: 0,
    following: 0,
    location: 'Indonesia',
    updated_at: ''
  };

  let state = {
    profile: Object.assign({}, DEFAULT_PROFILE),
    repos: [],
    etag: '',
    lastSyncAt: 0,
    diffLog: []
  };
  let initialized = false;
  let syncing = false;

  const $ = (id) => document.getElementById(id);

  function loadCache() {
    try {
      const raw = localStorage.getItem(CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.profile && parsed.profile.login === LOCKED_USER) {
          state = Object.assign(state, parsed);
        }
      }
    } catch (_) {}
  }

  function saveCache() {
    try {
      localStorage.setItem(CACHE_KEY, JSON.stringify(state));
    } catch (_) {}
  }

  function isAutoSyncEnabled() {
    try {
      const v = localStorage.getItem(AUTOSYNC_KEY);
      return v === null ? true : v === 'true';
    } catch (_) {
      return true;
    }
  }

  function setAutoSync(val) {
    try { localStorage.setItem(AUTOSYNC_KEY, val ? 'true' : 'false'); } catch (_) {}
  }

  function setBadge(text, cls) {
    const badge = $('gh-sync-badge');
    if (!badge) return;
    badge.textContent = text;
    badge.className = 'xnc-badge' + (cls ? ' ' + cls : '');
  }

  function setStatus(text) {
    const el = $('gh-sync-status');
    if (el) el.textContent = text;
  }

  function clearAndEl(parent, tag, cls, text) {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    parent.appendChild(el);
    return el;
  }

  function renderProfile() {
    const p = state.profile || DEFAULT_PROFILE;
    const body = $('gh-profile-body');
    if (body) {
      body.textContent = '';
      const head = clearAndEl(body, 'div', 'gh-prof-head');
      if (p.avatar_url) {
        const img = clearAndEl(head, 'img', 'gh-avatar');
        img.src = p.avatar_url;
        img.alt = '@' + LOCKED_USER;
        img.addEventListener('error', () => {
          const fb = document.createElement('div');
          fb.className = 'gh-avatar-fallback';
          fb.textContent = 'SH';
          img.replaceWith(fb);
        });
      } else {
        clearAndEl(head, 'div', 'gh-avatar-fallback', 'SH');
      }

      const info = clearAndEl(head, 'div', 'gh-prof-info');
      const nameRow = clearAndEl(info, 'div', 'gh-name-row');
      clearAndEl(nameRow, 'span', 'gh-name', p.name || LOCKED_USER);
      clearAndEl(nameRow, 'span', 'gh-tag', 'CREATOR · LOCKED');
      clearAndEl(info, 'div', 'gh-handle', '@' + LOCKED_USER);
      clearAndEl(info, 'div', 'gh-bio' + (p.bio ? '' : ' muted'), p.bio || DEFAULT_PROFILE.bio);

      const stats = clearAndEl(body, 'div', 'gh-stats');
      [
        ['Repos', p.public_repos ?? '—'],
        ['Followers', p.followers ?? '—'],
        ['Following', p.following ?? '—'],
        ['Modul', '2']
      ].forEach(([lbl, val]) => {
        const cell = clearAndEl(stats, 'div', 'gh-stat');
        clearAndEl(cell, 'strong', '', String(val));
        clearAndEl(cell, 'span', '', lbl);
      });
    }

    const meta = $('gh-meta-list');
    if (meta) {
      meta.textContent = '';
      const rows = [
        ['GitHub', 'github.com/' + LOCKED_USER],
        ['Lokasi', p.location || 'Indonesia'],
        ['Native Codec', 'v1.4.2-exp2'],
        ['Xbox Controller', 'v1.1.0']
      ];
      rows.forEach(([k, v]) => {
        const r = clearAndEl(meta, 'div', 'gh-meta-row');
        clearAndEl(r, 'span', 'gh-meta-k', k);
        clearAndEl(r, 'span', 'gh-meta-v', v);
      });
    }

    const diffBox = $('gh-diff-box');
    if (diffBox) {
      diffBox.textContent = '';
      if (!state.diffLog || state.diffLog.length === 0) {
        clearAndEl(diffBox, 'div', 'hint', 'Belum ada perubahan profil sejak sinkronisasi pertama.');
      } else {
        state.diffLog.slice(0, 5).forEach((entry) => {
          const d = clearAndEl(diffBox, 'div', 'gh-diff-entry');
          clearAndEl(d, 'div', 'gh-diff-ts', entry.ts || '—');
          clearAndEl(d, 'div', 'gh-diff-item', entry.note || 'Profil disinkronkan.');
        });
      }
    }

    const readme = $('gh-readme-box');
    if (readme) {
      readme.textContent = '';
      clearAndEl(readme, 'div', 'gh-md-h gh-md-h2', 'xCloud Suite Android');
      clearAndEl(readme, 'div', 'hint', 'Integrasi Direct xCloud WebRTC Engine, Region Bypass (X-Forwarded-For), Native Codec v1.4.2-exp2, dan Xbox Controller v1.1.0. Credits dikunci permanen ke @' + LOCKED_USER + '.');
    }

    const reposBox = $('gh-repos-box');
    if (reposBox) {
      reposBox.textContent = '';
      const list = Array.isArray(state.repos) ? state.repos : [];
      if (list.length === 0) {
        clearAndEl(reposBox, 'div', 'hint', 'Hubungkan internet lalu tekan Sync untuk melihat repositori terbaru @' + LOCKED_USER + '.');
      } else {
        list.forEach((repo) => {
          const a = document.createElement('a');
          a.className = 'gh-repo-item';
          a.href = repo.html_url || ('https://github.com/' + LOCKED_USER);
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          const top = clearAndEl(a, 'div', 'gh-repo-top');
          clearAndEl(top, 'strong', 'gh-repo-name', repo.name || 'repo');
          if (repo.description) clearAndEl(a, 'div', 'gh-repo-desc', repo.description);
          const foot = clearAndEl(a, 'div', 'gh-repo-foot');
          if (repo.language) clearAndEl(foot, 'span', '', repo.language);
          clearAndEl(foot, 'span', '', '★ ' + (repo.stargazers_count || 0));
          reposBox.appendChild(a);
        });
      }
    }
  }

  async function syncProfile(force) {
    if (syncing) return;
    if (typeof fetch !== 'function') {
      setBadge('OFFLINE', 'warn');
      setStatus('Mode offline — menampilkan data lokal @' + LOCKED_USER + '.');
      return;
    }
    syncing = true;
    setBadge('SYNC...', 'warn');
    setStatus('Menghubungi GitHub API (@' + LOCKED_USER + ')...');

    try {
      const headers = { Accept: 'application/vnd.github+json' };
      if (!force && state.etag) headers['If-None-Match'] = state.etag;

      const resp = await fetch(PROFILE_URL, { headers });
      if (resp.status === 304) {
        state.lastSyncAt = Date.now();
        saveCache();
        setBadge('UP-TO-DATE', 'ok');
        setStatus('ETag cocok (304 Not Modified) — profil terbaru.');
        return;
      }
      if (!resp.ok) {
        setBadge('OFFLINE', 'warn');
        setStatus('GitHub API HTTP ' + resp.status + ' — menampilkan cache lokal @' + LOCKED_USER + '.');
        return;
      }

      const data = await resp.json();
      if (data && data.login && data.login.toLowerCase() === LOCKED_USER.toLowerCase()) {
        const nextEtag = resp.headers && resp.headers.get ? (resp.headers.get('etag') || '') : '';
        const prevBio = state.profile && state.profile.bio;
        const prevRepos = state.profile && state.profile.public_repos;
        state.profile = data;
        state.etag = nextEtag;
        state.lastSyncAt = Date.now();

        if (prevBio !== data.bio || prevRepos !== data.public_repos) {
          state.diffLog = [{
            ts: new Date().toLocaleString('id-ID'),
            note: 'Profil @' + LOCKED_USER + ' diperbarui (' + (data.public_repos || 0) + ' repo publik).'
          }].concat(state.diffLog || []).slice(0, 10);
        }

        try {
          const rResp = await fetch(REPOS_URL, { headers: { Accept: 'application/vnd.github+json' } });
          if (rResp.ok) {
            const repos = await rResp.json();
            if (Array.isArray(repos)) state.repos = repos.slice(0, 6);
          }
        } catch (_) {}

        saveCache();
        renderProfile();
        setBadge('TERSYNC', 'ok');
        setStatus('Tersinkron @' + LOCKED_USER + ' · ' + new Date(state.lastSyncAt).toLocaleTimeString('id-ID'));
      }
    } catch (_) {
      setBadge('OFFLINE', 'warn');
      setStatus('Offline — menampilkan data lokal @' + LOCKED_USER + '.');
    } finally {
      syncing = false;
    }
  }

  function init() {
    if (initialized) return;
    initialized = true;
    loadCache();
    renderProfile();

    const syncBtn = $('gh-sync-btn');
    if (syncBtn) syncBtn.addEventListener('click', () => syncProfile(true));

    const autoToggle = $('gh-autosync-toggle');
    if (autoToggle) {
      autoToggle.checked = isAutoSyncEnabled();
      autoToggle.addEventListener('change', () => setAutoSync(autoToggle.checked));
    }

    const branchEl = $('gh-readme-branch');
    if (branchEl) branchEl.textContent = 'LOCKED · @' + LOCKED_USER;

    setBadge(state.lastSyncAt ? 'CACHE' : 'LOKAL', state.lastSyncAt ? 'ok' : '');
    setStatus(state.lastSyncAt
      ? 'Cache tersimpan · ' + new Date(state.lastSyncAt).toLocaleString('id-ID')
      : 'Siap sinkronisasi @' + LOCKED_USER + ' (offline-safe).');
  }

  function onTabOpened() {
    init();
    if (isAutoSyncEnabled() && (Date.now() - (state.lastSyncAt || 0) > 10 * 60 * 1000)) {
      syncProfile(false);
    }
  }

  window.XCSCredits = {
    OWNER: LOCKED_USER,
    init,
    onTabOpened,
    syncProfile
  };
})();
