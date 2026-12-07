import { ShieldCheck, Sparkles } from 'lucide-react';

/** Compact verification chip matching Non-AI / AI category labeling. */
export function VerifiedBadge({ isAi = false, className = '' }: { isAi?: boolean; className?: string }) {
  if (isAi) {
    return (
      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-full bg-sky-500/20 text-sky-300 backdrop-blur-md ${className}`}
        title="AI Content"
      >
        <Sparkles className="h-3 w-3" />
        AI
      </span>
    );
  }
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-full bg-black/55 text-foreground backdrop-blur-md ${className}`}
      title="Non-AI Verified"
    >
      <ShieldCheck className="h-3 w-3" />
      Non-AI
    </span>
  );
}
