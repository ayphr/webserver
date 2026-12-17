import type { CSSProperties } from 'react';
import './Skeleton.css';

type SkeletonProps = {
  width?: string | number;
  height?: string | number;
  radius?: string | number;
  className?: string;
  style?: CSSProperties;
};

export const Skeleton = ({ width, height, radius, className = '', style }: SkeletonProps) => (
  <span
    aria-hidden="true"
    className={`ui-skeleton ${className}`.trim()}
    style={{
      width,
      height,
      borderRadius: radius,
      ...style,
    }}
  />
);

export const SkeletonRows = ({ count = 4, height = 56 }: { count?: number; height?: number }) => (
  <div className="ui-skeleton-rows" aria-busy="true">
    {Array.from({ length: count }).map((_, i) => (
      <Skeleton key={i} height={height} radius={12} className="ui-skeleton-rows__item" />
    ))}
  </div>
);

export const SkeletonCards = ({ count = 3, height = 104 }: { count?: number; height?: number }) => (
  <div className="ui-skeleton-cards" aria-busy="true">
    {Array.from({ length: count }).map((_, i) => (
      <Skeleton key={i} height={height} radius={14} className="ui-skeleton-cards__item" />
    ))}
  </div>
);
