export type AgentPlanStepStatus = 'pending' | 'running' | 'completed' | 'failed';

export interface AgentPlanStep {
  id: string;
  label: string;
  status: AgentPlanStepStatus;
}

export type AgentActivityEventType =
  | 'created'
  | 'edited'
  | 'continued'
  | 'analyzed'
  | 'check'
  | 'fix'
  | 'plan'
  | 'info'
  | 'error';

export interface AgentActivityEvent {
  id: string;
  type: AgentActivityEventType;
  message: string;
  filePath?: string;
  added?: number;
  removed?: number;
  stepId?: string;
  timestamp: number;
}

export interface AgentActivitySnapshot {
  runId: string;
  modelLabel: string;
  steps: AgentPlanStep[];
  events: AgentActivityEvent[];
  activeLabel: string;
  startedAt: number;
  completedAt: number | null;
  isRunning: boolean;
  totalDurationMs: number | null;
}

type Listener = (snapshot: AgentActivitySnapshot) => void;

const MAX_EVENTS = 120;

/**
 * Formats an elapsed duration in milliseconds cleanly (e.g. "8s", "1m 45s").
 */
export function formatElapsedDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  if (totalSeconds < 60) {
    return `${totalSeconds}s`;
  }
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return secs > 0 ? `${mins}m ${secs}s` : `${mins}m`;
}

/**
 * Computes a fast line-based diff count `{ added, removed }` for concise activity lines
 * like `Created src/types/index.ts (+42 -0)` or `Edited src/pages/OrderPage.tsx (+18 -6)`.
 */
export function computeLineDiff(prevCode: string | null | undefined, nextCode: string): {
  added: number;
  removed: number;
} {
  const nextLines = (nextCode || '').replace(/\r\n/g, '\n').split('\n');
  if (!prevCode) {
    return { added: nextCode ? nextLines.length : 0, removed: 0 };
  }
  const prevLines = prevCode.replace(/\r\n/g, '\n').split('\n');
  const prevCounts = new Map<string, number>();
  for (const line of prevLines) {
    prevCounts.set(line, (prevCounts.get(line) || 0) + 1);
  }
  let unchanged = 0;
  for (const line of nextLines) {
    const c = prevCounts.get(line) || 0;
    if (c > 0) {
      prevCounts.set(line, c - 1);
      unchanged++;
    }
  }
  return {
    added: Math.max(0, nextLines.length - unchanged),
    removed: Math.max(0, prevLines.length - unchanged),
  };
}

/**
 * Ensures raw source code or fenced blocks NEVER leak into the concise 1-line activity feed.
 */
export function sanitizeActivityMessage(raw: string): string {
  if (!raw) return '';
  let text = raw.replace(/```[\s\S]*?```/g, '').trim();
  const firstLine = text.split(/\r?\n/)[0]?.trim() || '';
  if (firstLine.length > 160) {
    return `${firstLine.slice(0, 157)}…`;
  }
  return firstLine;
}

class AgentActivityEmitter {
  private snapshot: AgentActivitySnapshot = this.createEmptySnapshot();
  private listeners = new Set<Listener>();
  private seq = 0;

  private createEmptySnapshot(): AgentActivitySnapshot {
    return {
      runId: '',
      modelLabel: 'Averia AI',
      steps: [],
      events: [],
      activeLabel: '',
      startedAt: 0,
      completedAt: null,
      isRunning: false,
      totalDurationMs: null,
    };
  }

  private nextId(prefix: string): string {
    this.seq += 1;
    return `${prefix}_${Date.now()}_${this.seq}`;
  }

  private notify(): void {
    const copy = this.getSnapshot();
    for (const listener of this.listeners) {
      try {
        listener(copy);
      } catch {
        // Ignore subscriber errors
      }
    }
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  getSnapshot(): AgentActivitySnapshot {
    return {
      ...this.snapshot,
      steps: this.snapshot.steps.map(s => ({ ...s })),
      events: this.snapshot.events.map(e => ({ ...e })),
    };
  }

  reset(): void {
    this.snapshot = this.createEmptySnapshot();
    this.notify();
  }

  startRun(params: {
    modelLabel: string;
    steps?: AgentPlanStep[];
    activeLabel?: string;
  }): string {
    const runId = this.nextId('run');
    this.snapshot = {
      runId,
      modelLabel: params.modelLabel,
      steps: (params.steps || []).map(s => ({ ...s })),
      events: [],
      activeLabel: sanitizeActivityMessage(params.activeLabel || 'Planning tasks...'),
      startedAt: Date.now(),
      completedAt: null,
      isRunning: true,
      totalDurationMs: null,
    };
    this.notify();
    return runId;
  }

  setPlanSteps(steps: AgentPlanStep[]): void {
    this.snapshot.steps = steps.map(s => ({
      id: s.id,
      label: sanitizeActivityMessage(s.label),
      status: s.status,
    }));
    this.notify();
  }

  upsertStep(step: AgentPlanStep): void {
    const idx = this.snapshot.steps.findIndex(s => s.id === step.id);
    const cleaned = {
      id: step.id,
      label: sanitizeActivityMessage(step.label),
      status: step.status,
    };
    if (idx !== -1) {
      this.snapshot.steps[idx] = cleaned;
    } else {
      this.snapshot.steps.push(cleaned);
    }
    this.notify();
  }

  updateStepStatus(stepId: string, status: AgentPlanStepStatus, label?: string): void {
    const target = this.snapshot.steps.find(s => s.id === stepId);
    if (!target) return;
    target.status = status;
    if (label) {
      target.label = sanitizeActivityMessage(label);
    }
    this.notify();
  }

  setActiveLabel(label: string): void {
    this.snapshot.activeLabel = sanitizeActivityMessage(label);
    this.notify();
  }

  emitEvent(params: {
    type: AgentActivityEventType;
    message: string;
    filePath?: string;
    added?: number;
    removed?: number;
    stepId?: string;
  }): void {
    const cleanedMessage = sanitizeActivityMessage(params.message);
    if (!cleanedMessage) return;

    this.snapshot.events.push({
      id: this.nextId('evt'),
      type: params.type,
      message: cleanedMessage,
      filePath: params.filePath,
      added: params.added,
      removed: params.removed,
      stepId: params.stepId,
      timestamp: Date.now(),
    });

    if (this.snapshot.events.length > MAX_EVENTS) {
      this.snapshot.events = this.snapshot.events.slice(-MAX_EVENTS);
    }

    this.notify();
  }

  emitFileChange(
    filePath: string,
    prevContent: string | null | undefined,
    nextContent: string,
    mode: 'created' | 'edited' | 'fix' = prevContent ? 'edited' : 'created',
    stepId?: string
  ): void {
    const { added, removed } = computeLineDiff(prevContent, nextContent);
    const verb =
      mode === 'fix'
        ? `QA Fix applied to \`${filePath}\``
        : mode === 'edited'
          ? `Edited \`${filePath}\``
          : `Created \`${filePath}\``;
    this.emitEvent({
      type: mode,
      message: verb,
      filePath,
      added,
      removed,
      stepId,
    });
  }

  finishRun(params?: { activeLabel?: string; failed?: boolean }): AgentActivitySnapshot {
    const now = Date.now();
    this.snapshot.isRunning = false;
    this.snapshot.completedAt = now;
    this.snapshot.totalDurationMs = this.snapshot.startedAt > 0 ? now - this.snapshot.startedAt : 0;

    if (!params?.failed) {
      this.snapshot.steps = this.snapshot.steps.map(s =>
        s.status === 'running' || s.status === 'pending' ? { ...s, status: 'completed' } : s
      );
    } else {
      this.snapshot.steps = this.snapshot.steps.map(s =>
        s.status === 'running' ? { ...s, status: 'failed' } : s
      );
    }

    const durationLabel = formatElapsedDuration(this.snapshot.totalDurationMs);
    this.snapshot.activeLabel = params?.activeLabel
      ? sanitizeActivityMessage(params.activeLabel)
      : `Worked for ${durationLabel}`;

    this.notify();
    return this.getSnapshot();
  }
}

/**
 * Shared live activity emitter used across ALL agentic models (Genesis, Aegis-14B, and future models).
 */
export const agentActivityEvents = new AgentActivityEmitter();

/**
 * Builds a compact fallback snapshot for older persisted messages that only contain file lists.
 */
export function createLegacyActivitySnapshot(params: {
  modelLabel?: string;
  builtFiles?: string[];
  label?: string;
  repairAttempts?: number;
}): AgentActivitySnapshot {
  const files = params.builtFiles || [];
  const events: AgentActivityEvent[] = files.map((fp, idx) => ({
    id: `legacy_${idx}`,
    type: 'created',
    message: `Created \`${fp}\``,
    filePath: fp,
    timestamp: Date.now(),
  }));
  if ((params.repairAttempts || 0) > 0) {
    events.push({
      id: 'legacy_qa',
      type: 'fix',
      message: `QA Fix completed (${params.repairAttempts} pass${params.repairAttempts === 1 ? '' : 'es'})`,
      timestamp: Date.now(),
    });
  }
  return {
    runId: 'legacy',
    modelLabel: params.modelLabel || 'Averia AI',
    steps: files.length > 0
      ? [{ id: 'legacy_step', label: params.label || `Updated ${files.length} file(s)`, status: 'completed' }]
      : [],
    events,
    activeLabel: params.label || `Updated ${files.length} file(s)`,
    startedAt: 0,
    completedAt: Date.now(),
    isRunning: false,
    totalDurationMs: null,
  };
}
