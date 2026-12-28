import { CSSProperties } from 'react';

interface AveriaLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl' | 'hero';
  className?: string;
  animate?: boolean;
  style?: CSSProperties;
}

const sizeMap = {
  xs: 16,
  sm: 22,
  md: 32,
  lg: 44,
  xl: 64,
  hero: 128,
};

const PREMIUM_STYLE: CSSProperties = {
  flexShrink: 0,
};

/**
 * Razor-sharp geometric vector SVG logo for Averia AI.
 * Crisp at every DPR and scale with zero raster blur.
 */
export function AveriaLogo({ size = 'md', className = '', animate = false, style }: AveriaLogoProps) {
  const dim = sizeMap[size];
  const mergedStyle: CSSProperties = { ...PREMIUM_STYLE, ...style };
  const gradId = `averia-svg-grad-${dim}`;

  return (
    <svg
      width={dim}
      height={dim}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Averia AI"
      className={`${animate ? 'animate-neural-pulse' : ''} ${className}`}
      style={mergedStyle}
    >
      <defs>
        <linearGradient id={gradId} x1="10" y1="6" x2="54" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#C084FC" />
          <stop offset="50%" stopColor="#8B3DFF" />
          <stop offset="100%" stopColor="#6366F1" />
        </linearGradient>
      </defs>
      {/* Crisp outer shield / A-frame */}
      <path
        d="M32 6L55 54H45.2L32 25.5L18.8 54H9L32 6Z"
        fill={`url(#${gradId})`}
      />
      {/* Inner precision bridge diamond */}
      <path
        d="M32 33L39.5 46L32 52L24.5 46L32 33Z"
        fill="#FFFFFF"
        fillOpacity="0.95"
      />
      {/* Subtle apex spark accent */}
      <circle cx="32" cy="19.5" r="2.2" fill="#FFFFFF" fillOpacity="0.85" />
    </svg>
  );
}

export { PREMIUM_STYLE };
