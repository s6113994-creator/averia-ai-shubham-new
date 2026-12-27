import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Check,
  ChevronDown,
  ChevronRight,
  FastForward,
  FileCode2,
  FileEdit,
  FilePlus2,
  Search,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import {
  formatElapsedDuration,
  type AgentActivityEvent,
  type AgentActivitySnapshot,
} from '@/lib/agentActivityEvents';

interface AgentActivityFeedProps {
  snapshot: AgentActivitySnapshot;
  onRetry?: () => void;
  className?: string;
}

function renderEventIcon(type: AgentActivityEvent['type']) {
  switch (type) {
    case 'created':
      return <FilePlus2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />;
    case 'edited':
      return <FileEdit className="h-3.5 w-3.5 text-sky-400 shrink-0" />;
    case 'continued':
      return <FastForward className="h-3.5 w-3.5 text-amber-400 shrink-0" />;
    case 'analyzed':
      return <Search className="h-3.5 w-3.5 text-zinc-400 shrink-0" />;
    case 'check':
      return <ShieldCheck className="h-3.5 w-3.5 text-indigo-400 shrink-0" />;
    case 'fix':
      return <Wrench className="h-3.5 w-3.5 text-emerald-400 shrink-0" />;
    case 'error':
      return <AlertCircle className="h-3.5 w-3.5 text-rose-400 shrink-0" />;
    default:
      return <FileCode2 className="h-3.5 w-3.5 text-zinc-400 shrink-0" />;
  }
}

function renderInlineCodeText(message: string) {
  const parts = message.split(/(`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length >= 2) {
      return (
        <code
          key={idx}
          className="px-1 py-0.5 rounded bg-white/[0.06] border border-white/[0.07] font-mono text-[11px] text-zinc-200 break-all"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

export function AgentActivityFeed({ snapshot, onRetry, className = '' }: AgentActivityFeedProps) {
  const [expanded, setExpanded] = useState<boolean>(snapshot.isRunning);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Auto-open while running; auto-collapse immediately when a run finishes
  useEffect(() => {
    if (snapshot.isRunning) {
      setExpanded(true);
    } else if (snapshot.completedAt !== null) {
      setExpanded(false);
    }
  }, [snapshot.isRunning, snapshot.completedAt, snapshot.runId]);

  // Live 1s elapsed timer while active
  useEffect(() => {
    if (!snapshot.isRunning || snapshot.startedAt <= 0) return;
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [snapshot.isRunning, snapshot.startedAt]);

  const hasSteps = snapshot.steps.length > 0;
  const hasEvents = snapshot.events.length > 0;
  if (!snapshot.isRunning && !hasSteps && !hasEvents) return null;

  const elapsedMs = snapshot.isRunning
    ? Math.max(0, nowMs - (snapshot.startedAt || nowMs))
    : snapshot.totalDurationMs ?? 0;
  const formattedElapsed = formatElapsedDuration(elapsedMs);
  const hasFailedStep = snapshot.steps.some(s => s.status === 'failed');

  const headerLabel = snapshot.isRunning
    ? `${snapshot.activeLabel || 'Working...'} ${formattedElapsed}`
    : snapshot.totalDurationMs !== null
      ? `Worked for ${formattedElapsed}`
      : snapshot.activeLabel || 'Completed';

  return (
    <div
      className={`my-2 min-w-0 max-w-full rounded-xl border border-white/[0.08] bg-zinc-950/60 backdrop-blur-sm px-3 py-2.5 text-[12.5px] leading-relaxed not-prose overflow-hidden ${className}`}
    >
      {/* Dynamic Plan Checklist (Top) */}
      {hasSteps && (
        <ul className="space-y-1.5 min-w-0 max-w-full list-none p-0 m-0 mb-2">
          {snapshot.steps.map(step => {
            const isDone = step.status === 'completed';
            const isRunning = step.status === 'running';
            const isFailed = step.status === 'failed';
            return (
              <li key={step.id} className="flex items-start gap-2 min-w-0 max-w-full">
                <span className="mt-0.5 shrink-0 flex items-center justify-center">
                  {isDone ? (
                    <span className="h-4 w-4 rounded-full bg-emerald-500/15 text-emerald-400 flex items-center justify-center">
                      <Check className="h-2.5 w-2.5 stroke-[2.75]" />
                    </span>
                  ) : isRunning ? (
                    <span className="h-4 w-4 rounded-full border-[1.75px] border-sky-400 border-t-transparent animate-spin" />
                  ) : isFailed ? (
                    <span className="h-4 w-4 rounded-full bg-rose-500/15 text-rose-400 flex items-center justify-center">
                      <AlertCircle className="h-2.5 w-2.5" />
                    </span>
                  ) : (
                    <span className="h-4 w-4 rounded-full border border-white/20" />
                  )}
                </span>
                <span
                  className={`min-w-0 flex-1 break-words ${
                    isDone
                      ? 'text-zinc-300'
                      : isRunning
                        ? 'text-zinc-100 font-medium'
                        : isFailed
                          ? 'text-rose-300'
                          : 'text-zinc-500'
                  }`}
                >
                  {step.label}
                </span>
              </li>
            );
          })}
        </ul>
      )}

      {/* Collapsible Header (Auto-collapses to "Worked for 1m 45s ▸" when done) */}
      <div className="flex items-center gap-2 min-w-0 max-w-full">
        <button
          type="button"
          onClick={() => setExpanded(v => !v)}
          className="group inline-flex items-center gap-1.5 min-w-0 flex-1 text-left text-xs text-zinc-400 hover:text-zinc-200 transition-colors py-0.5"
          aria-expanded={expanded}
        >
          {snapshot.isRunning ? (
            <span className="h-1.5 w-1.5 rounded-full bg-sky-400 animate-pulse shrink-0" />
          ) : hasFailedStep ? (
            <span className="h-1.5 w-1.5 rounded-full bg-rose-400 shrink-0" />
          ) : (
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400/80 shrink-0" />
          )}
          <span className="truncate font-medium text-zinc-300 group-hover:text-white">
            {headerLabel}
          </span>
          {hasEvents && (
            <span className="shrink-0 text-zinc-500 group-hover:text-zinc-300 inline-flex items-center">
              {expanded ? (
                <ChevronDown className="h-3.5 w-3.5" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5" />
              )}
            </span>
          )}
        </button>

        {!snapshot.isRunning && hasFailedStep && onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="text-[11px] font-medium text-sky-400 hover:text-sky-300 hover:underline shrink-0"
          >
            Retry
          </button>
        )}
      </div>

      {/* Collapsible 1-Line Live Activity Feed (Strictly NO raw code) */}
      {expanded && hasEvents && (
        <div className="mt-2 pt-2 border-t border-white/[0.06] space-y-1 max-h-56 overflow-y-auto pr-1">
          {snapshot.events.map(evt => (
            <div
              key={evt.id}
              className="flex items-start justify-between gap-2 text-[11.5px] leading-snug text-zinc-400 min-w-0"
            >
              <div className="flex items-start gap-2 min-w-0 flex-1">
                <span className="mt-0.5 shrink-0">{renderEventIcon(evt.type)}</span>
                <span className="min-w-0 flex-1 break-words text-zinc-300/90">
                  {renderInlineCodeText(evt.message)}
                </span>
              </div>
              {(typeof evt.added === 'number' || typeof evt.removed === 'number') && (
                <span className="shrink-0 font-mono text-[10.5px] inline-flex items-center gap-1 whitespace-nowrap">
                  {typeof evt.added === 'number' && evt.added > 0 && (
                    <span className="text-emerald-400">+{evt.added}</span>
                  )}
                  {typeof evt.removed === 'number' && (
                    <span className={evt.removed > 0 ? 'text-rose-400' : 'text-zinc-500'}>
                      -{evt.removed}
                    </span>
                  )}
                </span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
