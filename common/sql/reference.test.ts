import { describe, expect, test } from 'bun:test';
import { SQL_REFERENCE } from './reference';
import { validateSqlQuery } from './validator';

function extractExamples(reference: string): string[] {
  const lines = reference.split('\n');
  const start = lines.findIndex((line) => line.trim() === 'EXAMPLES');
  const end = lines.findIndex((line, index) => index > start && line.trim() === 'RULES');
  return lines
    .slice(start + 1, end)
    .map((line) => line.trim())
    .filter(Boolean);
}

describe('SQL_REFERENCE', () => {
  test('documents valid example queries', () => {
    const examples = extractExamples(SQL_REFERENCE);
    expect(examples.length).toBeGreaterThan(0);

    for (const query of examples) {
      expect(validateSqlQuery(query), query).toEqual({ valid: true });
    }
  });
});
