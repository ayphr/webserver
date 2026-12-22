export type SqlTokenType =
  | 'word'
  | 'quoted_ident'
  | 'string'
  | 'number'
  | 'operator'
  | 'punctuation'
  | 'whitespace'
  | 'comment';

export interface SqlToken {
  type: SqlTokenType;
  value: string;
  upper: string;
  start: number;
  end: number;
}

const MULTI_CHAR_OPERATORS = new Set(['!=', '<>', '<=', '>=', '||', '==']);

/**
 * Lightweight, browser-safe SQL tokenizer for SQLite-flavored SELECT queries.
 * Preserves whitespace and comments so callers can inspect or rewrite safely.
 */
export function tokenizeSql(input: string): SqlToken[] {
  const tokens: SqlToken[] = [];
  let i = 0;
  const len = input.length;

  while (i < len) {
    const ch = input[i]!;
    const next = input[i + 1];

    // Whitespace
    if (/\s/.test(ch)) {
      const start = i;
      while (i < len && /\s/.test(input[i]!)) i += 1;
      const value = input.slice(start, i);
      tokens.push({ type: 'whitespace', value, upper: value, start, end: i });
      continue;
    }

    // Line comment: -- ...
    if (ch === '-' && next === '-') {
      const start = i;
      i += 2;
      while (i < len && input[i] !== '\n') i += 1;
      const value = input.slice(start, i);
      tokens.push({ type: 'comment', value, upper: value, start, end: i });
      continue;
    }

    // Block comment: /* ... */
    if (ch === '/' && next === '*') {
      const start = i;
      i += 2;
      while (i < len && !(input[i] === '*' && input[i + 1] === '/')) i += 1;
      if (i >= len) {
        throw new Error(`Unterminated block comment at position ${start}`);
      }
      i += 2;
      const value = input.slice(start, i);
      tokens.push({ type: 'comment', value, upper: value, start, end: i });
      continue;
    }

    // Single-quoted string literal ('...' with '' escape)
    if (ch === "'") {
      const start = i;
      i += 1;
      let closed = false;
      while (i < len) {
        if (input[i] === "'") {
          if (input[i + 1] === "'") {
            i += 2;
            continue;
          }
          i += 1;
          closed = true;
          break;
        }
        i += 1;
      }
      if (!closed) {
        throw new Error(`Unterminated string literal at position ${start}`);
      }
      const value = input.slice(start, i);
      tokens.push({ type: 'string', value, upper: value, start, end: i });
      continue;
    }

    // Double-quoted identifier ("..." with "" escape)
    if (ch === '"') {
      const start = i;
      i += 1;
      let closed = false;
      while (i < len) {
        if (input[i] === '"') {
          if (input[i + 1] === '"') {
            i += 2;
            continue;
          }
          i += 1;
          closed = true;
          break;
        }
        i += 1;
      }
      if (!closed) {
        throw new Error(`Unterminated quoted identifier at position ${start}`);
      }
      const value = input.slice(start, i);
      tokens.push({ type: 'quoted_ident', value, upper: value.toUpperCase(), start, end: i });
      continue;
    }

    // Number literal
    if (/[0-9]/.test(ch) || (ch === '.' && next !== undefined && /[0-9]/.test(next))) {
      const start = i;
      while (i < len && /[0-9]/.test(input[i]!)) i += 1;
      if (input[i] === '.' && i + 1 < len && /[0-9]/.test(input[i + 1]!)) {
        i += 1;
        while (i < len && /[0-9]/.test(input[i]!)) i += 1;
      }
      if ((input[i] === 'e' || input[i] === 'E') && i + 1 < len) {
        const expStart = i;
        i += 1;
        if (input[i] === '+' || input[i] === '-') i += 1;
        if (i < len && /[0-9]/.test(input[i]!)) {
          while (i < len && /[0-9]/.test(input[i]!)) i += 1;
        } else {
          i = expStart;
        }
      }
      const value = input.slice(start, i);
      tokens.push({ type: 'number', value, upper: value, start, end: i });
      continue;
    }

    // Word (keyword or identifier)
    if (/[A-Za-z_]/.test(ch)) {
      const start = i;
      i += 1;
      while (i < len && /[A-Za-z0-9_$]/.test(input[i]!)) i += 1;
      const value = input.slice(start, i);
      tokens.push({ type: 'word', value, upper: value.toUpperCase(), start, end: i });
      continue;
    }

    // Multi-char operator
    if (next !== undefined && MULTI_CHAR_OPERATORS.has(ch + next)) {
      const value = ch + next;
      tokens.push({ type: 'operator', value, upper: value, start: i, end: i + 2 });
      i += 2;
      continue;
    }

    // Punctuation
    if ('(),.;*'.includes(ch)) {
      tokens.push({ type: 'punctuation', value: ch, upper: ch, start: i, end: i + 1 });
      i += 1;
      continue;
    }

    // Single-char operator
    if ('=<>+-/%~&|^!'.includes(ch)) {
      tokens.push({ type: 'operator', value: ch, upper: ch, start: i, end: i + 1 });
      i += 1;
      continue;
    }

    throw new Error(`Unexpected character "${ch}" at position ${i}`);
  }

  return tokens;
}

/** Returns only meaningful (non-whitespace, non-comment) SQL tokens. */
export function tokenizeSqlCode(input: string): SqlToken[] {
  return tokenizeSql(input).filter(
    (token) => token.type !== 'whitespace' && token.type !== 'comment',
  );
}

export function unquoteIdentifier(token: SqlToken): string {
  if (token.type === 'quoted_ident') {
    return token.value.slice(1, -1).replace(/""/g, '"');
  }
  return token.value;
}
