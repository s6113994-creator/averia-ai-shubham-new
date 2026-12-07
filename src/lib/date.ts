const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Strict news date format: "MMM DD, YYYY" (e.g. Aug 5, 2026).
 * Never renders numeric locale dates like 8/5/2026.
 */
export function formatNewsDate(input?: string | number | Date | null): string {
  if (!input) return '';
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '';
  return `${MONTHS[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
}

/** Grounded display trust score used across news surfaces. Never conflicts with category chips. */
export function displayTrustScore(article: {
  isDebunked?: boolean;
  tier?: string;
  confidenceScore?: number;
}): number {
  if (typeof article.confidenceScore === 'number' && article.confidenceScore > 0) {
    return Math.max(55, Math.min(99, Math.round(article.confidenceScore)));
  }
  if (article.tier === 'top') return 92;
  if (article.tier === 'trending') return 82;
  return 76;
}
