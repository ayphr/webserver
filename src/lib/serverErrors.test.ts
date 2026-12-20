import { beforeEach, describe, expect, test } from 'bun:test';
import {
  clearServerErrors,
  dismissServerError,
  getActiveServerError,
  isAbortError,
  reportServerError,
  subscribeServerErrors,
} from './serverErrors';

beforeEach(() => {
  clearServerErrors();
});

describe('serverErrors', () => {
  test('reports, notifies, and dismisses an active error', () => {
    const seen: Array<string | null> = [];
    const unsubscribe = subscribeServerErrors((error) => {
      seen.push(error?.message ?? null);
    });

    const id = reportServerError({ title: 'Server error', message: 'Database unavailable' });
    expect(getActiveServerError()).toMatchObject({
      id,
      title: 'Server error',
      message: 'Database unavailable',
    });

    dismissServerError('wrong-id');
    expect(getActiveServerError()).not.toBeNull();

    dismissServerError(id);
    expect(getActiveServerError()).toBeNull();
    expect(seen).toEqual([null, 'Database unavailable', null]);

    unsubscribe();
  });

  test('deduplicates identical active errors', () => {
    const first = reportServerError({ title: 'Server error', message: 'Timeout' });
    const second = reportServerError({ title: 'Server error', message: 'Timeout' });
    expect(second).toBe(first);
  });

  test('recognizes AbortError cleanly', () => {
    const err = new Error('aborted');
    err.name = 'AbortError';
    expect(isAbortError(err)).toBe(true);
    expect(isAbortError(new Error('network'))).toBe(false);
    expect(isAbortError(null)).toBe(false);
  });
});
