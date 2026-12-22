import { tokenizeSql } from './lexer';

const SQL_KEYWORDS = new Set([
  'ALL', 'AND', 'AS', 'ASC', 'BETWEEN', 'BY', 'CASE', 'CAST', 'CROSS', 'DESC',
  'DISTINCT', 'ELSE', 'END', 'EXCEPT', 'EXISTS', 'FROM', 'FULL', 'GROUP',
  'HAVING', 'IN', 'INNER', 'INTERSECT', 'IS', 'JOIN', 'LEFT', 'LIKE', 'LIMIT',
  'NOT', 'NULL', 'OFFSET', 'ON', 'OR', 'ORDER', 'OUTER', 'OVER', 'PARTITION',
  'RECURSIVE', 'RIGHT', 'ROWS', 'SELECT', 'THEN', 'UNION', 'USING', 'WHEN',
  'WHERE', 'WITH',
]);

const NEWLINE_BEFORE_KEYWORDS = new Set([
  'SELECT', 'FROM', 'WHERE', 'GROUP', 'HAVING', 'ORDER', 'LIMIT', 'OFFSET',
  'UNION', 'INTERSECT', 'EXCEPT', 'JOIN', 'LEFT', 'RIGHT', 'INNER', 'CROSS',
  'FULL',
]);

/**
 * Lightweight, idempotent SQL formatter for the Queries editor and Iris drafts.
 * Uppercases keywords and breaks top-level clauses onto their own lines.
 */
export function formatSql(query: string): string {
  const trimmed = query.trim();
  if (!trimmed) return '';

  const tokens = tokenizeSql(trimmed);
  const parts: string[] = [];
  let depth = 0;

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    if (token.type === 'whitespace') continue;

    const prevNonWs = parts.length > 0 ? parts[parts.length - 1] : undefined;
    const isKeyword = token.type === 'word' && SQL_KEYWORDS.has(token.upper);
    const value = isKeyword ? token.upper : token.value;

    if (token.value === '(') {
      if (prevNonWs && !/[\s(]$/.test(prevNonWs) && !SQL_KEYWORDS.has(prevNonWs.trim().toUpperCase())) {
        // Function call: COUNT( -> no space
      } else if (prevNonWs && !/[\s(]$/.test(prevNonWs)) {
        parts.push(' ');
      }
      parts.push('(');
      depth += 1;
      continue;
    }

    if (token.value === ')') {
      depth = Math.max(0, depth - 1);
      parts.push(')');
      continue;
    }

    if (token.value === ',' || token.value === ';' || token.value === '.') {
      parts.push(token.value);
      continue;
    }

    // Break top-level major clauses onto a new line
    const isOuterJoinModifier =
      (token.upper === 'LEFT' || token.upper === 'RIGHT' || token.upper === 'INNER' || token.upper === 'CROSS' || token.upper === 'FULL');
    const prevWord = (() => {
      for (let j = i - 1; j >= 0; j -= 1) {
        if (tokens[j]!.type !== 'whitespace' && tokens[j]!.type !== 'comment') return tokens[j]!.upper;
      }
      return '';
    })();
    const shouldNewline =
      depth === 0
      && parts.length > 0
      && isKeyword
      && NEWLINE_BEFORE_KEYWORDS.has(token.upper)
      && !(token.upper === 'JOIN' && (prevWord === 'LEFT' || prevWord === 'RIGHT' || prevWord === 'INNER' || prevWord === 'CROSS' || prevWord === 'FULL' || prevWord === 'OUTER'))
      && !(isOuterJoinModifier && token.upper === prevWord);

    if (shouldNewline) {
      parts.push('\n');
    } else if (prevNonWs && prevNonWs !== '(' && prevNonWs !== '.' && !prevNonWs.endsWith('\n')) {
      parts.push(' ');
    }

    parts.push(value);
  }

  return parts
    .join('')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{2,}/g, '\n')
    .trim();
}
