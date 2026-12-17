import type { ChartData, ChartOptions } from 'chart.js';

export type LineGraphPoint = {
  x: number;
  y: number | null;
};

export type LineGraphAxisData = {
  label: string;
  data: number[] | LineGraphPoint[];
  parsing?: boolean;
  normalized?: boolean;
  spanGaps?: boolean | number;
  borderColor: string;
  backgroundColor: string;
  yAxisID?: string;
  tension?: number;
  fill?: boolean | string;
  pointRadius?: number;
  pointHitRadius?: number;
  pointHoverRadius?: number;
  borderWidth?: number;
  borderDash?: number[];
  pointStyle?: 'circle' | 'cross' | 'crossRot' | 'dash' | 'line' | 'rect' | 'rectRounded' | 'rectRot' | 'star' | 'triangle';
};

export type LineGraphScale = {
  type?: 'linear';
  display?: boolean;
  position?: 'right' | 'left';
  grid?: {
    display?: boolean;
    drawOnChartArea?: boolean;
    color?: string;
  };
  ticks?: {
    display?: boolean;
    color?: string;
    maxTicksLimit?: number;
    stepSize?: number;
    callback?: (value: number | string) => string;
  };
  title?: {
    display?: boolean;
    text?: string;
    color?: string;
  };
  border?: {
    display?: boolean;
    color?: string;
    width?: number;
  };
  min?: number;
  max?: number;
};

export type LineGraphConfig = ChartOptions<'line'> | {
  responsive?: boolean;
  maintainAspectRatio?: boolean;
  interaction?: {
    mode?: 'index' | 'nearest' | 'point' | 'dataset' | 'x' | 'y';
    intersect?: boolean;
  };
  stacked?: boolean;
  plugins?: {
    title?: {
      display?: boolean;
      text?: string;
      color?: string;
    };
    legend?: {
      display?: boolean;
      position?: 'top' | 'bottom' | 'left' | 'right';
      onClick?: () => void;
      labels?: {
        color?: string;
        boxWidth?: number;
      };
    };
    tooltip?: Record<string, unknown>;
  };
  scales?: Record<string, LineGraphScale>;
};

export type LineGraphData = ChartData<'line'> | {
  labels?: string[];
  datasets: LineGraphAxisData[];
};

export type LineGraphProps = {
  data: LineGraphData;
  config: LineGraphConfig;
};
