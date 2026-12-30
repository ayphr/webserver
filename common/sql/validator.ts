import { tokenizeSqlCode, unquoteIdentifier, type SqlToken } from './lexer';
import { READINGS_TABLE } from './reference';

export type SqlBoostClause =
  | 'DISTINCT'
  | 'GROUP BY'
  | 'HAVING'
  | 'WINDOW'
  | 'JOIN'
  | 'WITH'
  | 'SUBQUERY'
  | 'SET_OP';

export interface SqlInspection {
  /** Normalized single-statement SQL without trailing semicolon. */
  normalized: string;
  /** Table names referenced in FROM/JOIN clauses (excluding declared CTEs). */
  tables: string[];
  /** CTE alias names declared in WITH. */
  ctes: string[];
  hasWhere: boolean;
  hasOrderBy: boolean;
  hasLimit: boolean;
  hasOffset: boolean;
  hasDistinct: boolean;
  hasGroupBy: boolean;
  hasHaving: boolean;
  hasJoin: boolean;
  hasWindow: boolean;
  hasCte: boolean;
  hasSubquery: boolean;
  hasSetOp: boolean;
  aggregateCount: number;
  whereTokenCount: number;
  boostClauses: SqlBoostClause[];
}

export interface SqlValidationResult {
  valid: boolean;
  error?: string;
}

const DISALLOWED_KEYWORDS = new Set([
  'INSERT',
  'UPDATE',
  'DELETE',
  'DROP',
  'ALTER',
  'CREATE',
  'REPLACE',
  'VACUUM',
  'REINDEX',
  'ATTACH',
  'DETACH',
  'PRAGMA',
  'BEGIN',
  'COMMIT',
  'ROLLBACK',
  'SAVEPOINT',
  'RELEASE',
  'ANALYZE',
  'EXPLAIN',
  'TRIGGER',
  'GRANT',
  'REVOKE',
]);

const DISALLOWED_FUNCTIONS = new Set([
  'LOAD_EXTENSION',
]);

const AGGREGATE_FUNCTIONS = new Set([
  'COUNT',
  'AVG',
  'MIN',
  'MAX',
  'SUM',
  'TOTAL',
  'GROUP_CONCAT',
]);

const SET_OP_KEYWORDS = new Set(['UNION', 'INTERSECT', 'EXCEPT']);
const JOIN_KEYWORDS = new Set(['JOIN']);

function isIdentToken(token: SqlToken | undefined): token is SqlToken {
  return Boolean(token && (token.type === 'word' || token.type === 'quoted_ident'));
}

function findBalancedParenEnd(tokens: SqlToken[], openIndex: number): number {
  let depth = 0;
  for (let i = openIndex; i < tokens.length; i += 1) {
    if (tokens[i]!.value === '(') depth += 1;
    else if (tokens[i]!.value === ')') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  throw new Error('Unmatched opening parenthesis');
}

function parseCteNames(tokens: SqlToken[]): Set<string> {
  const ctes = new Set<string>();
  if (tokens[0]?.upper !== 'WITH') return ctes;

  let i = 1;
  if (tokens[i]?.upper === 'RECURSIVE') {
    throw new Error('RECURSIVE CTEs are not allowed');
  }

  while (i < tokens.length) {
    const nameToken = tokens[i];
    if (!isIdentToken(nameToken)) {
      throw new Error('Expected CTE name after WITH');
    }
    const name = unquoteIdentifier(nameToken).toLowerCase();
    i += 1;

    // Optional column list: cte(a, b)
    if (tokens[i]?.value === '(') {
      i = findBalancedParenEnd(tokens, i) + 1;
    }

    if (tokens[i]?.upper !== 'AS') {
      throw new Error(`Expected AS after CTE name "${nameToken.value}"`);
    }
    i += 1;

    // Optional SQLite materialization hint: AS [NOT] MATERIALIZED (...)
    if (tokens[i]?.upper === 'NOT' && tokens[i + 1]?.upper === 'MATERIALIZED') {
      i += 2;
    } else if (tokens[i]?.upper === 'MATERIALIZED') {
      i += 1;
    }

    if (tokens[i]?.value !== '(') {
      throw new Error(`Expected "(" for CTE "${nameToken.value}" definition`);
    }
    const closeIndex = findBalancedParenEnd(tokens, i);
    ctes.add(name);
    i = closeIndex + 1;

    if (tokens[i]?.value === ',') {
      i += 1;
      continue;
    }
    break;
  }

  return ctes;
}

/**
 * Parses and validates a read-only SQLite SQL query against the `readings` table.
 * Throws a descriptive Error if the query is empty, malformed, multi-statement,
 * or attempts any write/DDL/PRAGMA/unauthorized table access.
 */
export function inspectSqlQuery(query: string): SqlInspection {
  const trimmed = query.trim();
  if (!trimmed) {
    throw new Error('SQL query is required');
  }

  const tokens = tokenizeSqlCode(trimmed);
  if (tokens.length === 0) {
    throw new Error('SQL query is required');
  }

  // Allow at most one trailing semicolon; reject multiple statements.
  let effectiveTokens = tokens;
  if (effectiveTokens[effectiveTokens.length - 1]?.value === ';') {
    effectiveTokens = effectiveTokens.slice(0, -1);
  }
  if (effectiveTokens.length === 0) {
    throw new Error('SQL query is required');
  }
  if (effectiveTokens.some((token) => token.value === ';')) {
    throw new Error('Only a single SQL statement is allowed');
  }

  const first = effectiveTokens[0]!;
  if (first.upper !== 'SELECT' && first.upper !== 'WITH') {
    throw new Error('Only read-only SELECT or WITH ... SELECT queries are allowed');
  }

  // Check balanced parens and disallowed keywords/functions anywhere in the query.
  let depth = 0;
  for (let i = 0; i < effectiveTokens.length; i += 1) {
    const token = effectiveTokens[i]!;
    if (token.value === '(') depth += 1;
    else if (token.value === ')') {
      depth -= 1;
      if (depth < 0) throw new Error('Unmatched closing parenthesis');
    }

    if (token.type === 'word') {
      if (DISALLOWED_KEYWORDS.has(token.upper)) {
        throw new Error(`Disallowed SQL keyword: ${token.upper}`);
      }
      if (DISALLOWED_FUNCTIONS.has(token.upper) && effectiveTokens[i + 1]?.value === '(') {
        throw new Error(`Disallowed SQL function: ${token.value}`);
      }
    }
  }
  if (depth !== 0) {
    throw new Error('Unmatched opening parenthesis');
  }

  const cteSet = parseCteNames(effectiveTokens);
  const tables: string[] = [];
  const tableSeen = new Set<string>();

  let hasWhere = false;
  let hasOrderBy = false;
  let hasLimit = false;
  let hasOffset = false;
  let hasDistinct = false;
  let hasGroupBy = false;
  let hasHaving = false;
  let hasJoin = false;
  let joinCount = 0;
  let hasWindow = false;
  const hasCte = cteSet.size > 0;
  let hasSubquery = false;
  let hasSetOp = false;
  let aggregateCount = 0;
  let whereTokenCount = 0;
  let inWhere = false;
  let selectCount = 0;
  let parenDepth = 0;

  for (let i = 0; i < effectiveTokens.length; i += 1) {
    const token = effectiveTokens[i]!;
    const prev = effectiveTokens[i - 1];
    const next = effectiveTokens[i + 1];

    if (token.value === '(') {
      parenDepth += 1;
      if (next?.upper === 'SELECT' || next?.upper === 'WITH') {
        // Ignore the CTE definition itself when flagging subqueries.
        const isCteBody = prev?.upper === 'AS' || prev?.upper === 'MATERIALIZED';
        if (!isCteBody) hasSubquery = true;
      }
      continue;
    }
    if (token.value === ')') {
      parenDepth -= 1;
      if (parenDepth === 0) inWhere = false;
      continue;
    }

    if (token.type !== 'word') {
      if (inWhere) whereTokenCount += 1;
      continue;
    }

    const upper = token.upper;

    if (upper === 'SELECT') {
      selectCount += 1;
      inWhere = false;
      continue;
    }

    if (upper === 'DISTINCT') {
      hasDistinct = true;
    } else if (upper === 'WHERE') {
      hasWhere = true;
      inWhere = true;
      continue;
    } else if (upper === 'GROUP' && next?.upper === 'BY') {
      hasGroupBy = true;
      inWhere = false;
    } else if (upper === 'HAVING') {
      hasHaving = true;
      inWhere = false;
    } else if (upper === 'ORDER' && next?.upper === 'BY') {
      hasOrderBy = true;
      inWhere = false;
    } else if (upper === 'LIMIT') {
      hasLimit = true;
      inWhere = false;
    } else if (upper === 'OFFSET') {
      hasOffset = true;
      inWhere = false;
    } else if (JOIN_KEYWORDS.has(upper)) {
      hasJoin = true;
      joinCount += 1;
      if (joinCount > 4) {
        throw new Error('At most 4 JOIN clauses are allowed per query');
      }
    } else if (upper === 'OVER' && next?.value === '(') {
      hasWindow = true;
    } else if (SET_OP_KEYWORDS.has(upper)) {
      hasSetOp = true;
      inWhere = false;
    }

    if (AGGREGATE_FUNCTIONS.has(upper) && next?.value === '(') {
      aggregateCount += 1;
    }

    if (inWhere) {
      whereTokenCount += 1;
    }

    // Validate FROM / JOIN table targets
    if ((upper === 'FROM' || upper === 'JOIN') && i + 1 < effectiveTokens.length) {
      // Skip `EXTRACT(... FROM ...)` or `SUBSTRING(... FROM ...)` style expressions
      if (upper === 'FROM' && parenDepth > 0) {
        let j = i - 1;
        let sawOpenParen = false;
        while (j >= 0 && effectiveTokens[j]!.value !== '(' && effectiveTokens[j]!.upper !== 'SELECT') {
          j -= 1;
        }
        if (effectiveTokens[j]?.value === '(') sawOpenParen = true;
        if (sawOpenParen && effectiveTokens[j - 1]?.type === 'word') {
          const fn = effectiveTokens[j - 1]!.upper;
          if (fn === 'TRIM' || fn === 'SUBSTRING' || fn === 'SUBSTR' || fn === 'EXTRACT') {
            continue;
          }
        }
      }

      const target = effectiveTokens[i + 1];
      if (!target || target.value === '(') continue;
      if (!isIdentToken(target)) {
        throw new Error(`Expected table name after ${upper}`);
      }

      const rawName = unquoteIdentifier(target);
      const lowerName = rawName.toLowerCase();

      // Reject schema-qualified references like main.readings or temp.readings
      if (effectiveTokens[i + 2]?.value === '.') {
        throw new Error(`Schema-qualified table references are not allowed: ${rawName}`);
      }

      if (lowerName !== READINGS_TABLE && !cteSet.has(lowerName)) {
        throw new Error(`Only the "${READINGS_TABLE}" table can be queried (found "${rawName}")`);
      }

      if (!tableSeen.has(lowerName)) {
        tableSeen.add(lowerName);
        tables.push(rawName);
      }
    }
  }

  if (selectCount === 0) {
    throw new Error('Query must contain a SELECT statement');
  }

  const boostClauses: SqlBoostClause[] = [];
  if (hasDistinct) boostClauses.push('DISTINCT');
  if (hasGroupBy) boostClauses.push('GROUP BY');
  if (hasHaving) boostClauses.push('HAVING');
  if (hasWindow) boostClauses.push('WINDOW');
  if (hasJoin) boostClauses.push('JOIN');
  if (hasCte) boostClauses.push('WITH');
  if (hasSubquery) boostClauses.push('SUBQUERY');
  if (hasSetOp) boostClauses.push('SET_OP');

  const normalized = trimmed.endsWith(';') ? trimmed.slice(0, -1).trim() : trimmed;

  return {
    normalized,
    tables,
    ctes: [...cteSet],
    hasWhere,
    hasOrderBy,
    hasLimit,
    hasOffset,
    hasDistinct,
    hasGroupBy,
    hasHaving,
    hasJoin,
    hasWindow,
    hasCte,
    hasSubquery,
    hasSetOp,
    aggregateCount,
    whereTokenCount,
    boostClauses,
  };
}

/** Validates a SQL query without throwing. */
export function validateSqlQuery(query: string): SqlValidationResult {
  try {
    inspectSqlQuery(query);
    return { valid: true };
  } catch (error) {
    return {
      valid: false,
      error: error instanceof Error ? error.message : 'Invalid SQL query',
    };
  }
}
