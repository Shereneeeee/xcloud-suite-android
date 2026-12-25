// Always-On Xbox Controller v1.0.3 - Background Service Worker (MV3)
if (typeof xvcMergeSettings !== 'function') {
  importScripts('controller/defaults.js');
}

let lastToggleTs = 0;

function getSettings() {
  return new Promise((resolve) => {
    chrome.storage.local.get(['xvcSettings'], (res) => {
      resolve(xvcMergeSettings(res && res.xvcSettings));
    });
  });
}

function saveSettings(nextSettings) {
  return new Promise((resolve) => {
    chrome.storage.local.set({ xvcSettings: nextSettings }, () => resolve(nextSettings));
  });
}

async function broadcastToTab(tabId, message) {
  if (typeof tabId !== 'number') return;
  try {
    await chrome.tabs.sendMessage(tabId, message);
  } catch (_) {}
}

async function toggleOverlayVisibility(targetTabId) {
  const now = Date.now();
  if (now - lastToggleTs < 250) return null;
  lastToggleTs = now;

  const settings = await getSettings();
  const next = Object.assign({}, settings, {
    visible: !settings.visible,
    miniCollapsed: false,
    editMode: false
  });
  await saveSettings(next);

  const payload = { type: 'XVC_SETTINGS_PUSH', settings: next };
  if (typeof targetTabId === 'number') {
    await broadcastToTab(targetTabId, payload);
  } else {
    const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tabs[0] && typeof tabs[0].id === 'number') {
      await broadcastToTab(tabs[0].id, payload);
    }
  }
  return next;
}

chrome.runtime.onInstalled.addListener(async () => {
  const cur = await getSettings();
  await saveSettings(cur);
});

chrome.commands.onCommand.addListener(async (command) => {
  if (command === 'toggle-overlay') {
    await toggleOverlayVisibility();
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg !== 'object') return false;

  if (msg.type === 'XVC_GET_SETTINGS') {
    getSettings().then((settings) => sendResponse({ ok: true, settings }));
    return true;
  }

  if (msg.type === 'XVC_UPDATE_SETTINGS') {
    getSettings()
      .then((cur) => saveSettings(xvcMergeSettings(Object.assign({}, cur, msg.patch || {}))))
      .then(async (next) => {
        const targetId = typeof msg.tabId === 'number' ? msg.tabId : sender.tab && sender.tab.id;
        if (typeof targetId === 'number') {
          await broadcastToTab(targetId, { type: 'XVC_SETTINGS_PUSH', settings: next });
        }
        sendResponse({ ok: true, settings: next });
      });
    return true;
  }

  if (msg.type === 'XVC_RESET_LAYOUT') {
    getSettings()
      .then((cur) => {
        const targetLayout = msg.layout === 'classic' ? 'classic' : cur.layout;
        const nextPositions = xvcClone(cur.positions);
        nextPositions[targetLayout] = xvcClone(XVC_DEFAULT_LAYOUTS[targetLayout]);
        return saveSettings(Object.assign({}, cur, { positions: nextPositions }));
      })
      .then(async (next) => {
        const targetId = typeof msg.tabId === 'number' ? msg.tabId : sender.tab && sender.tab.id;
        if (typeof targetId === 'number') {
          await broadcastToTab(targetId, { type: 'XVC_SETTINGS_PUSH', settings: next });
        }
        sendResponse({ ok: true, settings: next });
      });
    return true;
  }

  if (msg.type === 'XVC_RESET_ALL') {
    saveSettings(xvcClone(XVC_DEFAULT_SETTINGS)).then(async (next) => {
      const targetId = typeof msg.tabId === 'number' ? msg.tabId : sender.tab && sender.tab.id;
      if (typeof targetId === 'number') {
        await broadcastToTab(targetId, { type: 'XVC_SETTINGS_PUSH', settings: next });
      }
      sendResponse({ ok: true, settings: next });
    });
    return true;
  }

  if (msg.type === 'XVC_TOGGLE_VISIBLE') {
    const tabId = sender.tab && sender.tab.id;
    toggleOverlayVisibility(tabId).then((next) => {
      sendResponse({ ok: true, settings: next });
    });
    return true;
  }

  if (msg.type === 'XVC_RECONNECT_PAD') {
    const targetId = typeof msg.tabId === 'number' ? msg.tabId : sender.tab && sender.tab.id;
    if (typeof targetId === 'number') {
      broadcastToTab(targetId, { type: 'XVC_RECONNECT_CMD' });
    }
    sendResponse({ ok: true });
    return false;
  }

  return false;
});
