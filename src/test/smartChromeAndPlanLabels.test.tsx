import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useSmartChrome } from '@/hooks/useSmartChrome';
import { toHumanReadableStepLabel } from '@/lib/agentActivityEvents';

describe('useSmartChrome hook & Human-Readable Plan Labels', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('stays always visible when smart auto-hide is disabled', () => {
    const { result } = renderHook(() => useSmartChrome({ enabled: false }));
    expect(result.current.visible).toBe(true);
  });

  it('auto-hides when enabled and reveals smoothly on desktop left/top edge proximity', () => {
    const { result } = renderHook(() =>
      useSmartChrome({ enabled: true, edgeThresholdPx: 28, autoHideDelayMs: 1000 })
    );
    expect(result.current.visible).toBe(false);

    act(() => {
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 10, clientY: 200 }));
    });
    expect(result.current.visible).toBe(true);

    act(() => {
      window.dispatchEvent(new MouseEvent('mousemove', { clientX: 400, clientY: 200 }));
    });
    expect(result.current.visible).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current.visible).toBe(false);
  });

  it('reveals on mobile reveal() / edge touch and auto-hides after delay', () => {
    const { result } = renderHook(() =>
      useSmartChrome({ enabled: true, edgeThresholdPx: 28, autoHideDelayMs: 1500 })
    );
    expect(result.current.visible).toBe(false);

    act(() => {
      result.current.reveal();
    });
    expect(result.current.visible).toBe(true);

    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(result.current.visible).toBe(false);
  });

  it('converts raw file paths into concise human-readable English plan bullets', () => {
    expect(toHumanReadableStepLabel('src/App.tsx')).toBe('Wire main app layout, state, and routing');
    expect(toHumanReadableStepLabel('src/pages/OrderPage.tsx')).toBe('Build Order page view');
    expect(toHumanReadableStepLabel('src/components/Navbar.tsx')).toBe('Build Navbar component');
    expect(toHumanReadableStepLabel('src/types/order.ts')).toBe('Define Order data types');
    expect(toHumanReadableStepLabel('src/index.css')).toBe('Configure global theme and Tailwind styles');
    expect(toHumanReadableStepLabel('Build responsive navbar and routing')).toBe(
      'Build responsive navbar and routing'
    );
  });
});
