// Runs inside the Averia AI web app tab to forward stroke events from background.js -> CallContext
(() => {
  if (window.__averiaBridgeInstalled) return;
  window.__averiaBridgeInstalled = true;

  let callActive = false;

  window.addEventListener('message', (event) => {
    if (event.source !== window || !event.data) return;
    if (event.data.source === 'averia-call-host' && event.data.type === 'status') {
      callActive = Boolean(event.data.active);
      chrome.runtime.sendMessage({
        type: 'AVERIA_CALL_STATUS',
        active: callActive,
        sessionId: event.data.sessionId || null,
      }).catch(() => {});
    }
  });

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg) return;
    if (msg.type === 'AVERIA_PING_CALL') {
      window.postMessage({ source: 'averia-screen-annotator', type: 'ping' }, '*');
      setTimeout(() => sendResponse({ active: callActive }), 60);
      return true;
    }
    if (msg.type === 'AVERIA_FORWARD_STROKE') {
      window.postMessage(
        { source: 'averia-screen-annotator', type: 'stroke', segment: msg.segment },
        '*'
      );
      sendResponse({ ok: true });
    } else if (msg.type === 'AVERIA_FORWARD_CLEAR') {
      window.postMessage({ source: 'averia-screen-annotator', type: 'clear' }, '*');
      sendResponse({ ok: true });
    } else if (msg.type === 'AVERIA_FORWARD_OPEN') {
      window.postMessage({ source: 'averia-screen-annotator', type: 'open' }, '*');
      sendResponse({ ok: true });
    }
  });

  // Initial ping
  window.postMessage({ source: 'averia-screen-annotator', type: 'ping' }, '*');
})();
