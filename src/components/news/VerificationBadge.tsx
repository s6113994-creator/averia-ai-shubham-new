import { ShieldCheck, Cpu } from 'lucide-react';

interface VerificationBadgeProps {
  score: number;
  isAi?: boolean;
  debunked?: boolean;
  className?: string;
}

/**
 * Consistent monochrome/category chip for news cards & viewer headers:
 * - AI category -> "AI Assist"
 * - Trusted category -> "Trusted"
 */
export function VerificationBadge({ score, isAi, className = '' }: VerificationBadgeProps) {
  if (score < 40 && !isAi) return null;

  if (isAi) {
    return (
      <span
        className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-full bg-sky-500/15 text-sky-300 ${className}`}
        title="Verified AI Assist Content"
      >
        <Cpu className="h-3 w-3" />
        AI Assist
      </span>
    );
  }

  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-full bg-white/[0.08] text-foreground ${className}`}
      title="Verified Trusted Reporting"
    >
      <ShieldCheck className="h-3 w-3" />
      Trusted
    </span>
  );
}
