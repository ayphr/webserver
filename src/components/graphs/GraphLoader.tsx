import { useEffect, useMemo, useState } from 'react';
import { LineGraph } from './LineGraph';
import type { LineGraphConfig, LineGraphData } from './types';

const TOTAL_POINTS = 60;
const STEP_MS = 40;
const PAUSE_TICKS = 10;

function generateWave(count: number): number[] {
  const freq1 = 0.14 + Math.random() * 0.12;
  const freq2 = 0.32 + Math.random() * 0.22;
  const phase1 = Math.random() * Math.PI * 2;
  const phase2 = Math.random() * Math.PI * 2;
  const amp1 = 22 + Math.random() * 14;
  const amp2 = 8 + Math.random() * 10;
  let drift = 0;

  return Array.from({ length: count }, (_, i) => {
    drift += (Math.random() - 0.5) * 4;
    drift *= 0.92;
    const base = 50 + Math.sin(i * freq1 + phase1) * amp1 + Math.cos(i * freq2 + phase2) * amp2;
    const noise = (Math.random() - 0.5) * 6;
    return Math.max(8, Math.min(92, base + drift + noise));
  });
}

type GraphLoaderProps = {
  height?: number | string;
};

export function GraphLoader({ height = 280 }: Readonly<GraphLoaderProps>) {
  const [wave, setWave] = useState<number[]>(() => generateWave(TOTAL_POINTS));
  const [tick, setTick] = useState(() => {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return TOTAL_POINTS;
    }
    return 1;
  });

  useEffect(() => {
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return undefined;
    }

    const id = window.setInterval(() => {
      setTick((current) => {
        if (current >= TOTAL_POINTS + PAUSE_TICKS) {
          setWave(generateWave(TOTAL_POINTS));
          return 1;
        }
        return current + 1;
      });
    }, STEP_MS);

    return () => window.clearInterval(id);
  }, []);

  const visibleCount = Math.min(tick, TOTAL_POINTS);

  const data = useMemo<LineGraphData>(
    () => ({
      datasets: [
        {
          label: 'Loading',
          data: wave.slice(0, visibleCount).map((y, x) => ({ x, y })),
          parsing: false,
          borderColor: '#ededed',
          backgroundColor: 'transparent',
          borderWidth: 2,
          borderDash: [6, 5],
          tension: 0.35,
          fill: false,
          pointRadius: 0,
          pointHoverRadius: 0,
          pointHitRadius: 0,
        },
      ],
    }),
    [wave, visibleCount],
  );

  const config = useMemo<LineGraphConfig>(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'nearest', intersect: false },
      plugins: {
        legend: {
          display: true,
          onClick: () => {},
          labels: {
            color: '#a1a1a6',
            boxWidth: 24,
            boxHeight: 2,
            usePointStyle: false,
            font: { size: 12, weight: 500 },
          },
        },
        tooltip: { enabled: false },
        zoom: {
          zoom: { wheel: { enabled: false }, pinch: { enabled: false } },
          pan: { enabled: false },
        },
      },
      scales: {
        x: {
          type: 'linear',
          display: false,
          min: 0,
          max: TOTAL_POINTS - 1,
        },
        y: {
          type: 'linear',
          display: false,
          min: 0,
          max: 100,
        },
      },
    }),
    [],
  );

  return (
    <div
      style={{ width: '100%', height, position: 'relative', pointerEvents: 'none' }}
      aria-busy="true"
      aria-label="Loading graph"
    >
      <LineGraph
        data={data}
        config={config}
        ariaLabel="Loading graph"
        summary="Animated placeholder line drawing while telemetry loads."
      />
    </div>
  );
}

export default GraphLoader;
