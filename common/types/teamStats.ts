export type TeamStatsPeriod = '30d' | '90d' | 'year' | 'all';

export type TeamStatExtreme = {
  value: number;
  timestamp: string;
  deviceSerial: number;
  deviceName?: string;
  locationId?: string;
  locationName?: string;
};

export type TeamMetricSummary = {
  min: TeamStatExtreme | null;
  max: TeamStatExtreme | null;
  average: number | null;
};

export type TeamMetricAccumulator = {
  min: TeamStatExtreme | null;
  max: TeamStatExtreme | null;
  sum: number;
  count: number;
};

export type TeamDeviceRollupEntry = {
  serial: number;
  name?: string;
  locationId?: string;
  locationName?: string;
  count: number;
  tempSum: number;
  tempCount: number;
};

export type TeamBusiestDay = {
  date: string;
  count: number;
};

/**
 * Persisted monthly rollup snapshot per (teamId, year, month) so Year in Review
 * and Team Stats keep accurate extremes and totals even after old raw data
 * points are pruned by plan retention.
 */
export type TeamMonthlyRollup = {
  teamId: string;
  year: number;
  month: number; // 1-12
  timezone: string;
  totalPoints: number;
  activeDays: number;
  busiestDay: TeamBusiestDay | null;
  temperature: TeamMetricAccumulator;
  humidity: TeamMetricAccumulator;
  airPressure: TeamMetricAccumulator;
  devices: TeamDeviceRollupEntry[];
  creditsSpent?: number;
  firstAt: string | null;
  lastAt: string | null;
  updatedAt: Date;
};

export type TeamDeviceStat = {
  serial: number;
  name?: string;
  locationId?: string;
  locationName?: string;
  count: number;
  sharePct: number;
  registeredAt: string;
  lastUploadAt?: string;
};

export type TeamLocationStat = {
  id: string;
  name: string;
  count: number;
  sharePct: number;
  avgTemp: number | null;
};

export type TeamMonthlyCount = {
  month: string; // YYYY-MM
  count: number;
  avgTemp: number | null;
};

export type TeamPlatformActivity = {
  savedQueries: number;
  savedForecasts: number;
  alertsConfigured: number;
  alertsFiring: number;
  integrations: number;
  creditsSpent: number;
  membersCount: number;
  devicesCount: number;
  locationsCount: number;
};

export type TeamStatsCoverage = {
  from: string | null;
  to: string | null;
  monthsCovered: string[];
  hasRollups: boolean;
};

export type TeamStatsPayload = {
  teamId: string;
  teamName: string;
  period: TeamStatsPeriod;
  timezone: string;
  generatedAt: string;
  coverage: TeamStatsCoverage;
  totalDataPoints: number;
  activeDays: number;
  avgPerDay: number;
  busiestDay: TeamBusiestDay | null;
  metrics: {
    temperature: TeamMetricSummary;
    humidity: TeamMetricSummary;
    airPressure: TeamMetricSummary;
  };
  topDevice: TeamDeviceStat | null;
  longestRunningDevice: TeamDeviceStat | null;
  devices: TeamDeviceStat[];
  monthlyCounts: TeamMonthlyCount[];
  activity: TeamPlatformActivity;
};

export type TeamYearInReviewPayload = {
  teamId: string;
  teamName: string;
  year: number;
  timezone: string;
  generatedAt: string;
  availableYears: number[];
  coverage: {
    from: string | null;
    to: string | null;
    monthsCovered: string[];
    monthsActive: number;
  };
  totalDataPoints: number;
  activeDays: number;
  avgPerDay: number;
  busiestDay: TeamBusiestDay | null;
  metrics: {
    temperature: TeamMetricSummary;
    humidity: TeamMetricSummary;
    airPressure: TeamMetricSummary;
  };
  warmestMonth: { month: string; average: number } | null;
  coolestMonth: { month: string; average: number } | null;
  topDevice: TeamDeviceStat | null;
  topLocation: TeamLocationStat | null;
  monthlyCounts: TeamMonthlyCount[];
  activity: TeamPlatformActivity;
};
