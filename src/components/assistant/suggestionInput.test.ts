import { describe, expect, test } from 'bun:test';
import { shouldAcceptSuggestionOnTab } from './suggestionInput';

describe('shouldAcceptSuggestionOnTab', () => {
  test('accepts only Tab while a suggestion is visible', () => {
    expect(shouldAcceptSuggestionOnTab('Tab', true)).toBe(true);
    expect(shouldAcceptSuggestionOnTab('Tab', false)).toBe(false);
    expect(shouldAcceptSuggestionOnTab('Enter', true)).toBe(false);
  });

  test('does not accept during IME composition', () => {
    expect(shouldAcceptSuggestionOnTab('Tab', true, true)).toBe(false);
  });
});
