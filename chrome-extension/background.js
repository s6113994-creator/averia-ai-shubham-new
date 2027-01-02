// Bridges annotation strokes from external tabs to open Averia AI call tabs
const AVERIA_URL_PATTERNS = [
  'https://averia-ai.vercel.app/*',
  'http://localhost/*',
];

async function findAveriaTabs() {
  try {
    return await chrome.tabs.query({ url: AVERIA_URL_PATTERNS });
  } catch {
    return [];
  }
}

async function forwardToAveriaTabs(payload) {
  const tabs = await findAveriaTabs();
  for (const tab of tabs) {
    if (!tab.id) continue;
    chrome.tabs.sendMessage(tab.id, payload).catch(() => {});
  }
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return;

  if (msg.type === 'ANNOTATOR_STROKE') {
    void forwardToAveriaTabs({ type: 'AVERIA_FORWARD_STROKE', segment: msg.segment });
    sendResponse({ ok: true });
    return;
  }

  if (msg.type === 'ANNOTATOR_CLEAR') {
    void forwardToAveriaTabs({ type: 'AVERIA_FORWARD_CLEAR' });
    sendResponse({ ok: true });
    return;
  }

  if (msg.type === 'ANNOTATOR_OPEN') {
    void forwardToAveriaTabs({ type: 'AVERIA_FORWARD_OPEN' });
    sendResponse({ ok: true });
    return;
  }

  if (msg.type === 'CHECK_AVERIA_CONNECTION') {
    (async () => {
      const tabs = await findAveriaTabs();
      if (tabs.length === 0) {
        sendResponse({ connected: false, callActive: false, tabCount: 0 });
        return;
      }
      let callActive = false;
      for (const tab of tabs) {
        if (!tab.id) continue;
        try {
          const res = await chrome.tabs.sendMessage(tab.id, { type: 'AVERIA_PING_CALL' });
          if (res?.active) {
            callActive = true;
            break;
          }
        } catch {}
      }
      sendResponse({ connected: true, callActive, tabCount: tabs.length });
    })();
    return true;
  }

  if (msg.type === 'TOGGLE_ANNOTATOR_ON_TAB') {
    const tabId = msg.tabId ?? sender?.tab?.id;
    if (!tabId) {
      sendResponse({ ok: false, error: 'No active tab' });
      return;
    }
    (async () => {
      try {
        await chrome.scripting.executeScript({
          target: { tabId },
          files: ['content.js'],
        });
        const res = await chrome.tabs.sendMessage(tabId, {
          type: 'AVERIA_TOGGLE_OVERLAY',
          forceState: msg.forceState,
        });
        sendResponse({ ok: true, active: Boolean(res?.active) });
      } catch (err) {
        sendResponse({ ok: false, error: err?.message || 'Cannot annotate this tab' });
      }
    })();
    return true;
  }

  if (msg.type === 'GET_TAB_OVERLAY_STATE') {
    const tabId = msg.tabId;
    if (!tabId) {
      sendResponse({ active: false });
      return;
    }
    chrome.tabs.sendMessage(tabId, { type: 'AVERIA_GET_STATE' })
      .then((res) => sendResponse({ active: Boolean(res?.active) }))
      .catch(() => sendResponse({ active: false }));
    return true;
  }
});
