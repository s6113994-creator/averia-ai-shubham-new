(() => {
  const ROOT_ID = 'averia-screen-annotator-root';

  if (window.__averiaAnnotatorLoaded) {
    // Already injected — message listener handles toggle
    return;
  }
  window.__averiaAnnotatorLoaded = true;

  let overlayVisible = false;
  let paused = false; // Click-through when paused
  let color = '#22d3ee';
  let brushSize = 4;
  let strokes = [];
  let activeStroke = null;
  let drawing = false;
  let localStrokeId = null;

  let rootEl = null;
  let canvasEl = null;
  let toolbarEl = null;
  let pauseBtnEl = null;

  function renderStroke(ctx, w, h, stroke) {
    if (!stroke.points.length) return;
    ctx.save();
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    ctx.lineWidth = stroke.size;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (stroke.points.length === 1) {
      const p = stroke.points[0];
      ctx.beginPath();
      ctx.arc(p.x * w, p.y * h, Math.max(1, stroke.size / 2), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x * w, stroke.points[0].y * h);
    for (let i = 1; i < stroke.points.length - 1; i++) {
      const mx = ((stroke.points[i].x + stroke.points[i + 1].x) / 2) * w;
      const my = ((stroke.points[i].y + stroke.points[i + 1].y) / 2) * h;
      ctx.quadraticCurveTo(stroke.points[i].x * w, stroke.points[i].y * h, mx, my);
    }
    const last = stroke.points[stroke.points.length - 1];
    ctx.lineTo(last.x * w, last.y * h);
    ctx.stroke();
    ctx.restore();
  }

  function redraw() {
    if (!canvasEl) return;
    const ctx = canvasEl.getContext('2d');
    if (!ctx) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    ctx.clearRect(0, 0, w, h);
    for (const s of strokes) renderStroke(ctx, w, h, s);
    if (activeStroke) renderStroke(ctx, w, h, activeStroke);
  }

  function resizeCanvas() {
    if (!canvasEl) return;
    const dpr = Math.max(window.devicePixelRatio || 1, 1);
    const w = window.innerWidth;
    const h = window.innerHeight;
    canvasEl.width = Math.round(w * dpr);
    canvasEl.height = Math.round(h * dpr);
    canvasEl.style.width = `${w}px`;
    canvasEl.style.height = `${h}px`;
    const ctx = canvasEl.getContext('2d');
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    redraw();
  }

  function updatePauseState(nextPaused) {
    paused = nextPaused;
    if (canvasEl) {
      canvasEl.style.pointerEvents = paused ? 'none' : 'auto';
      canvasEl.style.cursor = paused ? 'default' : 'crosshair';
    }
    if (pauseBtnEl) {
      pauseBtnEl.textContent = paused ? 'Resume Draw' : 'Pause (Click-through)';
      pauseBtnEl.style.background = paused ? '#22d3ee' : 'rgba(255,255,255,0.12)';
      pauseBtnEl.style.color = paused ? '#000' : '#fff';
    }
  }

  function ensureOverlay() {
    if (rootEl) return;
    rootEl = document.createElement('div');
    rootEl.id = ROOT_ID;
    rootEl.style.cssText =
      'position:fixed;inset:0;z-index:2147483646;pointer-events:none;font-family:system-ui,-apple-system,sans-serif;';

    canvasEl = document.createElement('canvas');
    canvasEl.style.cssText =
      'position:fixed;inset:0;width:100vw;height:100vh;touch-action:none;pointer-events:auto;cursor:crosshair;background:transparent;';

    toolbarEl = document.createElement('div');
    toolbarEl.style.cssText =
      'position:fixed;top:14px;left:50%;transform:translateX(-50%);z-index:2147483647;pointer-events:auto;display:flex;align-items:center;gap:8px;padding:7px 12px;border-radius:9999px;background:rgba(13,14,17,0.92);border:1px solid rgba(255,255,255,0.16);box-shadow:0 12px 32px rgba(0,0,0,0.45);backdrop-filter:blur(12px);color:#fff;font-size:12px;user-select:none;';

    // Drag handle
    const handle = document.createElement('span');
    handle.textContent = '⋮⋮';
    handle.title = 'Drag toolbar';
    handle.style.cssText = 'cursor:grab;opacity:0.6;padding:0 4px;font-weight:bold;';
    let draggingToolbar = false;
    let dragOffset = { x: 0, y: 0 };
    handle.addEventListener('pointerdown', (e) => {
      draggingToolbar = true;
      const rect = toolbarEl.getBoundingClientRect();
      toolbarEl.style.transform = 'none';
      toolbarEl.style.left = `${rect.left}px`;
      toolbarEl.style.top = `${rect.top}px`;
      dragOffset = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      handle.setPointerCapture(e.pointerId);
    });
    handle.addEventListener('pointermove', (e) => {
      if (!draggingToolbar) return;
      toolbarEl.style.left = `${Math.max(8, e.clientX - dragOffset.x)}px`;
      toolbarEl.style.top = `${Math.max(8, e.clientY - dragOffset.y)}px`;
    });
    handle.addEventListener('pointerup', () => { draggingToolbar = false; });
    toolbarEl.appendChild(handle);

    // Colors
    const colors = ['#22d3ee', '#10b981', '#facc15', '#f43f5e', '#ffffff'];
    const colorBtns = [];
    for (const hex of colors) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.title = `Pen color ${hex}`;
      btn.style.cssText = `width:18px;height:18px;border-radius:9999px;border:2px solid ${
        hex === color ? '#fff' : 'transparent'
      };background:${hex};cursor:pointer;padding:0;`;
      btn.addEventListener('click', () => {
        color = hex;
        updatePauseState(false);
        colorBtns.forEach((b, idx) => {
          b.style.borderColor = colors[idx] === color ? '#fff' : 'transparent';
        });
      });
      colorBtns.push(btn);
      toolbarEl.appendChild(btn);
    }

    // Thickness selector
    const sizes = [
      { label: 'S', size: 2.5 },
      { label: 'M', size: 5 },
      { label: 'L', size: 9 },
    ];
    const sizeBtns = [];
    for (const s of sizes) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = s.label;
      btn.style.cssText = `height:24px;min-width:24px;border-radius:9999px;border:none;font-size:11px;font-weight:600;cursor:pointer;padding:0 6px;background:${
        brushSize === s.size ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.08)'
      };color:#fff;`;
      btn.addEventListener('click', () => {
        brushSize = s.size;
        updatePauseState(false);
        sizeBtns.forEach((b, idx) => {
          b.style.background =
            sizes[idx].size === brushSize ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.08)';
        });
      });
      sizeBtns.push(btn);
      toolbarEl.appendChild(btn);
    }

    // Undo
    const undoBtn = document.createElement('button');
    undoBtn.type = 'button';
    undoBtn.textContent = 'Undo';
    undoBtn.style.cssText =
      'height:24px;border-radius:9999px;border:none;padding:0 9px;background:rgba(255,255,255,0.12);color:#fff;font-size:11px;cursor:pointer;';
    undoBtn.addEventListener('click', () => {
      strokes.pop();
      redraw();
    });
    toolbarEl.appendChild(undoBtn);

    // Clear
    const clearBtn = document.createElement('button');
    clearBtn.type = 'button';
    clearBtn.textContent = 'Clear';
    clearBtn.style.cssText =
      'height:24px;border-radius:9999px;border:none;padding:0 9px;background:rgba(255,255,255,0.12);color:#fff;font-size:11px;cursor:pointer;';
    clearBtn.addEventListener('click', () => {
      strokes = [];
      activeStroke = null;
      redraw();
      chrome.runtime.sendMessage({ type: 'ANNOTATOR_CLEAR' }).catch(() => {});
    });
    toolbarEl.appendChild(clearBtn);

    // Pause / Resume Pointer
    pauseBtnEl = document.createElement('button');
    pauseBtnEl.type = 'button';
    pauseBtnEl.textContent = 'Pause (Click-through)';
    pauseBtnEl.style.cssText =
      'height:24px;border-radius:9999px;border:none;padding:0 10px;background:rgba(255,255,255,0.12);color:#fff;font-size:11px;cursor:pointer;font-weight:500;';
    pauseBtnEl.addEventListener('click', () => {
      updatePauseState(!paused);
    });
    toolbarEl.appendChild(pauseBtnEl);

    // Close
    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.textContent = '✕';
    closeBtn.title = 'Close Averia Annotator';
    closeBtn.style.cssText =
      'height:24px;width:24px;border-radius:9999px;border:none;background:rgba(239,68,68,0.85);color:#fff;font-size:12px;cursor:pointer;display:flex;align-items:center;justify-content:center;';
    closeBtn.addEventListener('click', () => hideOverlay());
    toolbarEl.appendChild(closeBtn);

    // Canvas drawing handlers
    const getNorm = (e) => ({
      x: Math.min(1, Math.max(0, e.clientX / Math.max(window.innerWidth, 1))),
      y: Math.min(1, Math.max(0, e.clientY / Math.max(window.innerHeight, 1))),
    });

    canvasEl.addEventListener('pointerdown', (e) => {
      if (paused) return;
      e.preventDefault();
      try { canvasEl.setPointerCapture(e.pointerId); } catch {}
      const pt = getNorm(e);
      localStrokeId = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      drawing = true;
      activeStroke = { id: localStrokeId, color, size: brushSize, points: [pt] };
      redraw();
      chrome.runtime.sendMessage({
        type: 'ANNOTATOR_STROKE',
        segment: {
          strokeId: localStrokeId,
          isStart: true,
          x0: pt.x,
          y0: pt.y,
          x1: pt.x,
          y1: pt.y,
          color,
          size: brushSize,
        },
      }).catch(() => {});
    });

    canvasEl.addEventListener('pointermove', (e) => {
      if (!drawing || !activeStroke || !localStrokeId || paused) return;
      e.preventDefault();
      const prev = activeStroke.points[activeStroke.points.length - 1];
      const next = getNorm(e);
      activeStroke.points.push(next);
      redraw();
      chrome.runtime.sendMessage({
        type: 'ANNOTATOR_STROKE',
        segment: {
          strokeId: localStrokeId,
          x0: prev.x,
          y0: prev.y,
          x1: next.x,
          y1: next.y,
          color,
          size: brushSize,
        },
      }).catch(() => {});
    });

    const finishStroke = () => {
      if (drawing && activeStroke && localStrokeId) {
        const last = activeStroke.points[activeStroke.points.length - 1];
        strokes.push(activeStroke);
        chrome.runtime.sendMessage({
          type: 'ANNOTATOR_STROKE',
          segment: {
            strokeId: localStrokeId,
            isEnd: true,
            x0: last.x,
            y0: last.y,
            x1: last.x,
            y1: last.y,
            color,
            size: brushSize,
          },
        }).catch(() => {});
      }
      drawing = false;
      activeStroke = null;
      localStrokeId = null;
    };

    canvasEl.addEventListener('pointerup', finishStroke);
    canvasEl.addEventListener('pointercancel', finishStroke);

    rootEl.appendChild(canvasEl);
    rootEl.appendChild(toolbarEl);
    document.documentElement.appendChild(rootEl);
    window.addEventListener('resize', resizeCanvas);
    resizeCanvas();
  }

  function showOverlay() {
    ensureOverlay();
    overlayVisible = true;
    rootEl.style.display = 'block';
    updatePauseState(false);
    resizeCanvas();
    chrome.runtime.sendMessage({ type: 'ANNOTATOR_OPEN' }).catch(() => {});
  }

  function hideOverlay() {
    overlayVisible = false;
    if (rootEl) rootEl.style.display = 'none';
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg) return;
    if (msg.type === 'AVERIA_TOGGLE_OVERLAY') {
      const next = typeof msg.forceState === 'boolean' ? msg.forceState : !overlayVisible;
      if (next) showOverlay();
      else hideOverlay();
      sendResponse({ active: overlayVisible });
    } else if (msg.type === 'AVERIA_GET_STATE') {
      sendResponse({ active: overlayVisible });
    }
  });
})();
