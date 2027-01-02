document.addEventListener('DOMContentLoaded', async () => {
  const badge = document.getElementById('conn-badge');
  const toggleBtn = document.getElementById('toggle-btn');
  const errEl = document.getElementById('err-msg');

  let activeTabId = null;

  function setButtonState(isOn) {
    if (isOn) {
      toggleBtn.textContent = 'Turn Annotation OFF';
      toggleBtn.classList.add('active');
    } else {
      toggleBtn.textContent = 'Turn Annotation ON';
      toggleBtn.classList.remove('active');
    }
  }

  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    activeTabId = tab?.id ?? null;

    if (activeTabId) {
      chrome.runtime.sendMessage({ type: 'GET_TAB_OVERLAY_STATE', tabId: activeTabId }, (res) => {
        setButtonState(Boolean(res?.active));
      });
    }
  } catch {}

  chrome.runtime.sendMessage({ type: 'CHECK_AVERIA_CONNECTION' }, (res) => {
    if (res?.callActive) {
      badge.textContent = 'Call Connected';
      badge.className = 'badge live';
    } else if (res?.connected) {
      badge.textContent = 'Averia Open';
      badge.className = 'badge ready';
    } else {
      badge.textContent = 'No Call Tab';
      badge.className = 'badge';
    }
  });

  toggleBtn.addEventListener('click', () => {
    errEl.style.display = 'none';
    if (!activeTabId) {
      errEl.textContent = 'No active tab found.';
      errEl.style.display = 'block';
      return;
    }
    chrome.runtime.sendMessage({ type: 'TOGGLE_ANNOTATOR_ON_TAB', tabId: activeTabId }, (res) => {
      if (!res?.ok) {
        errEl.textContent = res?.error || 'Cannot annotate Chrome internal pages.';
        errEl.style.display = 'block';
        return;
      }
      setButtonState(Boolean(res.active));
    });
  });
});
