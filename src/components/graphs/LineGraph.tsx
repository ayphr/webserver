import { forwardRef, useId, useMemo, useRef } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
  Decimation,
  type Chart,
  type ChartOptions,
  type ChartData,
  type TooltipModel,
} from 'chart.js';
import type { LineGraphProps } from './types';
import ZoomPlugin from 'chartjs-plugin-zoom';
import { Line } from 'react-chartjs-2';
import './LineGraph.css';

ChartJS.register(ZoomPlugin);
ChartJS.register(Decimation);
ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Title,
  Tooltip,
  Legend,
  Filler,
);

type AccessibleLineGraphProps = LineGraphProps & {
  /** Short name announced for the canvas. */
  ariaLabel?: string;
  /** Longer text alternative describing the trend or key values. */
  summary?: string;
};

function describeDatasets(data: LineGraphProps['data']): string {
  const datasets = (data as { datasets?: Array<{ label?: string; data?: unknown[] }> }).datasets ?? [];
  const labels = datasets
    .map((dataset) => dataset.label)
    .filter((label): label is string => Boolean(label && label.trim()));
  const pointCount = datasets.reduce((total, dataset) => total + (dataset.data?.length ?? 0), 0);
  return labels.length > 0
    ? `Line chart with ${labels.join(', ')}. ${pointCount} plotted values.`
    : `Line chart with ${datasets.length} data series and ${pointCount} plotted values.`;
}

function updateExternalTooltip(
  el: HTMLDivElement | null,
  chart: Chart<'line'>,
  tooltip: TooltipModel<'line'>,
) {
  if (!el) return;

  if (tooltip.opacity === 0) {
    el.classList.remove('is-visible');
    return;
  }

  const titleLines = tooltip.title ?? [];
  const bodyLines = tooltip.body ?? [];
  const labelColors = tooltip.labelColors ?? [];

  el.textContent = '';

  if (titleLines.length > 0) {
    const titleEl = document.createElement('div');
    titleEl.className = 'line-graph__tooltip-title';
    titleEl.textContent = titleLines.join(' ');
    el.appendChild(titleEl);
  }

  if (bodyLines.length > 0) {
    const bodyEl = document.createElement('div');
    bodyEl.className = 'line-graph__tooltip-body';

    bodyLines.forEach((entry, i) => {
      const row = document.createElement('div');
      row.className = 'line-graph__tooltip-row';

      const color = labelColors[i];
      if (color) {
        const swatch = document.createElement('span');
        swatch.className = 'line-graph__tooltip-swatch';
        const borderColor = typeof color.borderColor === 'string' ? color.borderColor : '';
        const bgColor = typeof color.backgroundColor === 'string' ? color.backgroundColor : '';
        swatch.style.background =
          bgColor && bgColor !== 'transparent' ? bgColor : borderColor || 'currentColor';
        if (borderColor) {
          swatch.style.borderColor = borderColor;
        }
        row.appendChild(swatch);
      }

      const text = document.createElement('span');
      text.className = 'line-graph__tooltip-text';
      text.textContent = entry.lines.join(' ');
      row.appendChild(text);

      bodyEl.appendChild(row);
    });

    el.appendChild(bodyEl);
  }

  const containerWidth = chart.canvas.offsetWidth || chart.width;
  const containerHeight = chart.canvas.offsetHeight || chart.height;
  const tooltipWidth = el.offsetWidth || 160;
  const tooltipHeight = el.offsetHeight || 56;
  const offset = 12;

  let left = tooltip.caretX + offset;
  if (left + tooltipWidth > containerWidth - 6) {
    left = tooltip.caretX - tooltipWidth - offset;
  }
  left = Math.max(6, Math.min(containerWidth - tooltipWidth - 6, left));

  let top = tooltip.caretY - tooltipHeight / 2;
  top = Math.max(6, Math.min(containerHeight - tooltipHeight - 6, top));

  el.style.transform = `translate3d(${Math.round(left)}px, ${Math.round(top)}px, 0)`;
  el.classList.add('is-visible');
}

export const LineGraph = forwardRef<Chart<'line'> | undefined, AccessibleLineGraphProps>(function LineGraph(
  { data, config, ariaLabel, summary },
  ref,
) {
  const descriptionId = useId();
  const tooltipRef = useRef<HTMLDivElement | null>(null);
  const fallbackDescription = describeDatasets(data);
  const label = ariaLabel ?? fallbackDescription;
  const description = summary ?? fallbackDescription;

  const mergedConfig = useMemo(() => {
    const base = config as ChartOptions<'line'>;
    const baseTooltip = base?.plugins?.tooltip;
    const tooltipDisabled = baseTooltip?.enabled === false;
    if (tooltipDisabled) {
      tooltipRef.current?.classList.remove('is-visible');
    }
    return {
      ...base,
      plugins: {
        ...base?.plugins,
        tooltip: {
          ...baseTooltip,
          enabled: false,
          external: tooltipDisabled
            ? undefined
            : (context: { chart: Chart<'line'>; tooltip: TooltipModel<'line'> }) => {
                updateExternalTooltip(tooltipRef.current, context.chart, context.tooltip);
              },
        },
      },
    } as ChartOptions<'line'>;
  }, [config]);

  return (
    <div className="line-graph" role="group" aria-label={label} aria-describedby={descriptionId}>
      <Line
        ref={ref}
        options={mergedConfig}
        data={data as ChartData<'line'>}
        role="img"
        aria-label={label}
        aria-describedby={descriptionId}
      />
      <div ref={tooltipRef} className="line-graph__tooltip" aria-hidden="true" />
      <p id={descriptionId} className="sr-only">{description}</p>
    </div>
  );
});
