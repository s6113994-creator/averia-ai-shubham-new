import { useCallback, useEffect, useRef, useState } from 'react';

export interface UseSmartChromeOptions {
  /** When true, chrome auto-hides and reveals on edge proximity / tap / swipe. */
  enabled: boolean;
  /** Cursor distance (px) from left or top edge to reveal chrome on desktop. */
  edgeThresholdPx?: number;
  /** Delay (ms) before chrome hides again after cursor leaves edge or tap reveal. */
  autoHideDelayMs?: number;
  /** Initial visibility when enabled becomes true (defaults to false). */
  initialVisible?: boolean;
}

export interface UseSmartChromeResult {
  visible: boolean;
  reveal: () => void;
  hide: () => void;
  toggle: () => void;
  handleTouchStart: (e: React.TouchEvent | TouchEvent) => void;
}

/**
 * Context-aware auto-hide / reveal hook for floating sidebar triggers and
 * secondary chrome controls during focused Mobile Preview or full-screen Task views.
 */
export function useSmartChrome({
  enabled,
  edgeThresholdPx = 28,
  autoHideDelayMs = 2600,
  initialVisible = false,
}: UseSmartChromeOptions): UseSmartChromeResult {
  const [visible, setVisible] = useState<boolean>(!enabled || initialVisible);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const scheduleHide = useCallback(() => {
    clearTimer();
    if (!enabled) return;
    timerRef.current = setTimeout(() => {
      setVisible(false);
    }, autoHideDelayMs);
  }, [enabled, autoHideDelayMs, clearTimer]);

  const reveal = useCallback(() => {
    setVisible(true);
    scheduleHide();
  }, [scheduleHide]);

  const hide = useCallback(() => {
    clearTimer();
    if (enabled) setVisible(false);
  }, [enabled, clearTimer]);

  const toggle = useCallback(() => {
    setVisible(prev => {
      const next = !prev;
      if (next && enabled) {
        scheduleHide();
      } else {
        clearTimer();
      }
      return next;
    });
  }, [enabled, scheduleHide, clearTimer]);

  // Sync state when enabled flag changes
  useEffect(() => {
    clearTimer();
    setVisible(!enabled || initialVisible);
  }, [enabled, initialVisible, clearTimer]);

  // Desktop cursor proximity reveal (left-edge or top-edge)
  useEffect(() => {
    if (!enabled || typeof window === 'undefined') return;

    const onPointerMove = (e: MouseEvent) => {
      if (e.clientX <= edgeThresholdPx || e.clientY <= edgeThresholdPx) {
        setVisible(true);
        clearTimer();
      } else {
        scheduleHide();
      }
    };

    const onTouchStartGlobal = (e: TouchEvent) => {
      const touch = e.touches?.[0];
      if (!touch) return;
      if (touch.clientX <= edgeThresholdPx + 12 || touch.clientY <= edgeThresholdPx + 16) {
        reveal();
      }
    };

    window.addEventListener('mousemove', onPointerMove, { passive: true });
    window.addEventListener('touchstart', onTouchStartGlobal, { passive: true });
    return () => {
      clearTimer();
      window.removeEventListener('mousemove', onPointerMove);
      window.removeEventListener('touchstart', onTouchStartGlobal);
    };
  }, [enabled, edgeThresholdPx, clearTimer, scheduleHide, reveal]);

  const handleTouchStart = useCallback(
    (e: React.TouchEvent | TouchEvent) => {
      if (!enabled) return;
      const touch = e.touches?.[0];
      if (!touch) return;
      if (touch.clientX <= edgeThresholdPx + 16 || touch.clientY <= edgeThresholdPx + 16) {
        reveal();
      }
    },
    [enabled, edgeThresholdPx, reveal]
  );

  return {
    visible: !enabled ? true : visible,
    reveal,
    hide,
    toggle,
    handleTouchStart,
  };
}
