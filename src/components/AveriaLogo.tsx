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
 * Exact 1:1 vector trace of the original Averia AI brand logo
 * (curved swooping 'A' mark, rounded apex, crescent inner arch, sharp inner triangular cutout).
 * Transparent background, geometricPrecision rendering — razor-sharp at every size.
 */
export const AVERIA_LOGO_OUTER_PATH =
  'M 49.2 7.8 ' +
  'C 50.6 7.8, 51.3 8.8, 51.9 10.6 ' +
  'C 55.8 22.8, 60.4 34.4, 66.2 45.0 ' +
  'C 72.0 55.5, 78.6 64.0, 85.6 69.5 ' +
  'C 87.2 70.8, 86.7 73.1, 84.5 73.7 ' +
  'C 77.6 75.6, 68.5 75.0, 61.0 71.5 ' +
  'C 56.2 69.2, 52.4 67.6, 48.0 67.6 ' +
  'C 42.6 67.6, 37.4 69.8, 31.8 73.7 ' +
  'C 25.0 78.5, 19.6 85.6, 15.8 91.9 ' +
  'C 15.0 93.1, 13.5 92.6, 13.6 90.6 ' +
  'C 13.8 81.8, 16.0 72.2, 19.6 65.0 ' +
  'C 23.2 57.8, 29.8 51.2, 34.6 43.2 ' +
  'C 38.0 37.5, 40.4 29.4, 43.4 20.6 ' +
  'C 44.8 16.4, 46.2 12.2, 47.0 10.0 ' +
  'C 47.5 8.6, 48.2 7.8, 49.2 7.8 Z';

export const AVERIA_LOGO_INNER_PATH =
  'M 49.0 38.2 ' +
  'C 51.8 45.6, 55.6 52.2, 60.0 57.4 ' +
  'C 53.2 55.8, 46.2 55.8, 39.6 57.5 ' +
  'C 43.4 52.2, 46.4 45.6, 49.0 38.2 Z';

export const AVERIA_LOGO_PATH = `${AVERIA_LOGO_OUTER_PATH} ${AVERIA_LOGO_INNER_PATH}`;

export function AveriaLogo({ size = 'md', className = '', animate = false, style }: AveriaLogoProps) {
  const dim = sizeMap[size];
  const mergedStyle: CSSProperties = { ...PREMIUM_STYLE, ...style };
  const gradId = `averia-brand-grad-${dim}`;

  return (
    <svg
      width={dim}
      height={dim}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label="Averia AI"
      shapeRendering="geometricPrecision"
      className={`${animate ? 'animate-neural-pulse' : ''} ${className}`}
      style={mergedStyle}
    >
      <defs>
        <linearGradient id={gradId} x1="50" y1="8" x2="50" y2="92" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#A855F7" />
          <stop offset="55%" stopColor="#944ADF" />
          <stop offset="100%" stopColor="#8B5CF6" />
        </linearGradient>
      </defs>
      <path
        d={AVERIA_LOGO_PATH}
        fill={`url(#${gradId})`}
        fillRule="evenodd"
        clipRule="evenodd"
      />
    </svg>
  );
}

export { PREMIUM_STYLE };
