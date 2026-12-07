import { Shield } from 'lucide-react';

interface TrustScoreBadgeProps {
  score: number;
  className?: string;
}

export function TrustScoreBadge({ score, className = '' }: TrustScoreBadgeProps) {
  const normalized = Math.max(50, Math.min(99, Math.round(score || 75)));
  const tone =
    normalized >= 80
      ? 'bg-emerald-500/15 text-emerald-300'
      : 'bg-white/[0.08] text-foreground/90';

  return (
    <span className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium rounded-full ${tone} ${className}`}>
      <Shield className="h-3 w-3" />
      {normalized}%
    </span>
  );
}
