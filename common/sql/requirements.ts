import { inspectSqlQuery, type SqlBoostClause, type SqlInspection } from './validator';

export const BOOST_CLAUSE_LABELS: Record<SqlBoostClause, string> = {
  DISTINCT: 'DISTINCT',
  'GROUP BY': 'GROUP BY',
  HAVING: 'HAVING',
  WINDOW: 'window functions (OVER)',
  JOIN: 'JOIN',
  WITH: 'CTEs (WITH)',
  SUBQUERY: 'subqueries',
  SET_OP: 'set operations (UNION/INTERSECT/EXCEPT)',
};

export const BOOST_ONLY_SQL_CLAUSES = new Set<SqlBoostClause>([
  'DISTINCT',
  'GROUP BY',
  'HAVING',
  'WINDOW',
  'JOIN',
  'WITH',
  'SUBQUERY',
  'SET_OP',
]);

/** Names of the Boost-only clauses in an inspected SQL query, in order. */
export function getBoostRequiredClauses(inspection: SqlInspection): string[] {
  return inspection.boostClauses.map((clause) => BOOST_CLAUSE_LABELS[clause]);
}

/** Parses a SQL string and returns any Boost-only clause labels it uses. */
export function getSqlBoostRequiredClauses(query: string): string[] {
  return getBoostRequiredClauses(inspectSqlQuery(query));
}

/** Shared wording for the Standard-to-Boost prompt in the UI and API errors. */
export function formatBoostRequiredMessage(clauses: string[]): string {
  return `This query uses boost-only features: ${clauses.join(', ')}. Switch Query Type to Boost to continue.`;
}
