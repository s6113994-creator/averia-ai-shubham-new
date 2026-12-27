import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import React from 'react';
import {
  agentActivityEvents,
  computeLineDiff,
  createLegacyActivitySnapshot,
  formatElapsedDuration,
  sanitizeActivityMessage,
} from '@/lib/agentActivityEvents';
import { AgentActivityFeed } from '@/components/ai/AgentActivityFeed';

describe('Shared AgentActivityEvents & AgentActivityFeed UI', () => {
  beforeEach(() => {
    agentActivityEvents.reset();
  });

  it('formats elapsed durations cleanly (seconds and minutes)', () => {
    expect(formatElapsedDuration(0)).toBe('0s');
    expect(formatElapsedDuration(18_400)).toBe('18s');
    expect(formatElapsedDuration(60_000)).toBe('1m');
    expect(formatElapsedDuration(105_000)).toBe('1m 45s');
  });

  it('computes accurate line diff counts for created and edited files', () => {
    const created = computeLineDiff(null, 'a\nb\nc');
    expect(created).toEqual({ added: 3, removed: 0 });

    const edited = computeLineDiff('line1\nline2\nline3', 'line1\nline2-updated\nline3\nline4');
    expect(edited).toEqual({ added: 2, removed: 1 });
  });

  it('strips raw fenced code blocks so raw source never leaks into the activity feed', () => {
    const sanitized = sanitizeActivityMessage('Updated component\n```tsx\nconst secret = 123;\n```');
    expect(sanitized).toBe('Updated component');
    expect(sanitized).not.toContain('const secret');
  });

  it('emits structured plan steps and file diff events across models and finishes cleanly', () => {
    const seen: number[] = [];
    const unsub = agentActivityEvents.subscribe(snap => seen.push(snap.events.length));

    agentActivityEvents.startRun({
      modelLabel: 'Aegis-14B',
      activeLabel: 'Building batch 1/2...',
      steps: [
        { id: 's1', label: 'src/types/index.ts', status: 'running' },
        { id: 's2', label: 'src/pages/OrderPage.tsx', status: 'pending' },
      ],
    });
    agentActivityEvents.emitFileChange('src/types/index.ts', null, 'export type A = 1;\nexport type B = 2;', 'created', 's1');
    agentActivityEvents.updateStepStatus('s1', 'completed');
    agentActivityEvents.updateStepStatus('s2', 'running');
    agentActivityEvents.emitEvent({
      type: 'continued',
      message: 'Auto-continued `src/pages/OrderPage.tsx` from truncated line',
      filePath: 'src/pages/OrderPage.tsx',
      stepId: 's2',
    });
    agentActivityEvents.emitFileChange(
      'src/pages/OrderPage.tsx',
      'const a = 1;\nconst b = 2;',
      'const a = 1;\nconst b = 99;\nconst c = 3;',
      'edited',
      's2'
    );
    const done = agentActivityEvents.finishRun();
    unsub();

    expect(seen.length).toBeGreaterThan(0);
    expect(done.isRunning).toBe(false);
    expect(done.steps.every(s => s.status === 'completed')).toBe(true);
    expect(done.events[0].message).toContain('Created');
    expect(done.events[0].added).toBe(2);
    expect(done.events[0].removed).toBe(0);
    expect(done.events[1].message).toContain('Auto-continued');
    expect(done.events[2].added).toBe(2);
    expect(done.events[2].removed).toBe(1);
    expect(done.activeLabel).toContain('Worked for');
  });

  it('auto-collapses into compact "Worked for ..." summary when done and expands on click', () => {
    const snap = createLegacyActivitySnapshot({
      modelLabel: 'Genesis',
      builtFiles: ['src/types/index.ts', 'src/pages/OrderPage.tsx'],
      repairAttempts: 1,
    });
    snap.totalDurationMs = 105_000;
    snap.activeLabel = 'Worked for 1m 45s';

    render(<AgentActivityFeed snapshot={snap} />);

    // Auto-collapsed by default on completed run
    expect(screen.getByText('Worked for 1m 45s')).toBeInTheDocument();
    expect(screen.queryByText(/src\/types\/index\.ts/)).not.toBeInTheDocument();

    // Expands on click to reveal 1-line activity items
    fireEvent.click(screen.getByRole('button', { name: /Worked for 1m 45s/i }));
    expect(screen.getByText('src/types/index.ts')).toBeInTheDocument();
    expect(screen.getByText('src/pages/OrderPage.tsx')).toBeInTheDocument();
    expect(screen.getByText(/QA Fix completed/)).toBeInTheDocument();
  });

  it('stays expanded while running and shows live 1-line events', () => {
    agentActivityEvents.startRun({
      modelLabel: 'Genesis',
      activeLabel: 'Building batch 3/12...',
      steps: [
        { id: '1', label: 'src/types/index.ts', status: 'completed' },
        { id: '2', label: 'src/pages/OrderPage.tsx', status: 'running' },
      ],
    });
    agentActivityEvents.emitEvent({
      type: 'check',
      message: 'Running TypeScript/Babel syntax check across all files...',
    });

    render(<AgentActivityFeed snapshot={agentActivityEvents.getSnapshot()} />);
    expect(screen.getByText(/Building batch 3\/12\.\.\./)).toBeInTheDocument();
    expect(screen.getByText('Running TypeScript/Babel syntax check across all files...')).toBeInTheDocument();
  });
});
