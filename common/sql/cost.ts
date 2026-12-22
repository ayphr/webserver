import { inspectSqlQuery, type SqlInspection } from './validator';

export interface ComputeCostPart {
  label: string;
  units: number;
}

export interface ComputeEstimate {
  units: number;
  parts: ComputeCostPart[];
}

const SCAN_BASELINE = 0.5;

function roundUnits(value: number): number {
  return Math.round(value * 100) / 100;
}

/**
 * Estimates the compute units implied by an inspected SQL query, scaled by
 * `dataPointCount` (per 1,000 points; defaults to a 1,000-point baseline).
 */
export function estimateSqlComputeUnitsFromInspection(
  inspection: SqlInspection,
  dataPointCount?: number,
): ComputeEstimate {
  const points = typeof dataPointCount === 'number' && Number.isFinite(dataPointCount) && dataPointCount > 0
    ? dataPointCount
    : 1000;
  const scale = points / 1000;

  const parts: ComputeCostPart[] = [
    { label: 'Scan readings', units: SCAN_BASELINE * scale },
  ];

  if (inspection.hasWhere) {
    parts.push({
      label: 'Filter (WHERE)',
      units: (0.1 + Math.min(2, inspection.whereTokenCount * 0.02)) * scale,
    });
  }
  if (inspection.aggregateCount > 0) {
    parts.push({
      label: 'Aggregations',
      units: inspection.aggregateCount * 0.2 * scale,
    });
  }
  if (inspection.hasDistinct) {
    parts.push({ label: 'DISTINCT', units: 0.5 * scale });
  }
  if (inspection.hasGroupBy) {
    parts.push({ label: 'GROUP BY', units: 0.6 * scale });
  }
  if (inspection.hasHaving) {
    parts.push({ label: 'HAVING', units: 0.2 * scale });
  }
  if (inspection.hasJoin) {
    parts.push({ label: 'JOIN', units: 1.0 * scale });
  }
  if (inspection.hasWindow) {
    parts.push({ label: 'Window function', units: 0.8 * scale });
  }
  if (inspection.hasCte) {
    parts.push({ label: 'CTE (WITH)', units: 0.4 * scale });
  }
  if (inspection.hasSubquery) {
    parts.push({ label: 'Subquery', units: 0.5 * scale });
  }
  if (inspection.hasSetOp) {
    parts.push({ label: 'Set operation', units: 0.6 * scale });
  }
  if (inspection.hasOrderBy) {
    parts.push({ label: 'ORDER BY', units: 0.8 * scale });
  }
  if (inspection.hasLimit || inspection.hasOffset) {
    parts.push({ label: 'Pagination', units: 0.05 * scale });
  }

  const rounded = parts.map((part) => ({ ...part, units: roundUnits(part.units) }));
  const total = rounded.reduce((sum, part) => sum + part.units, 0);
  return {
    units: Math.max(0.1, roundUnits(total)),
    parts: rounded,
  };
}

export function estimateSqlComputeUnits(query: string, dataPointCount?: number): ComputeEstimate {
  return estimateSqlComputeUnitsFromInspection(inspectSqlQuery(query), dataPointCount);
}
