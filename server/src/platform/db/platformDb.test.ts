import { describe, expect, test } from 'bun:test';
import {
  defineCollection,
  listRegisteredCollections,
  listRegisteredUserCleanups,
  registerUserCleanup,
  runUserCleanup,
} from './index';

describe('platform/db', () => {
  test('registers module collections without touching internal.ts', () => {
    const col = defineCollection<{ id: string }>('test_module_items');
    expect(col.name).toBe('test_module_items');
    expect(listRegisteredCollections()).toContain('test_module_items');
  });

  test('runs registered user cleanup hooks in parallel', async () => {
    const cleaned: string[] = [];
    registerUserCleanup('test-a', async (uuid) => {
      cleaned.push(`a:${uuid}`);
    });
    registerUserCleanup('test-b', async (uuid) => {
      cleaned.push(`b:${uuid}`);
    });

    expect(listRegisteredUserCleanups()).toEqual(expect.arrayContaining(['test-a', 'test-b']));
    await runUserCleanup('u-123');
    expect(cleaned).toEqual(expect.arrayContaining(['a:u-123', 'b:u-123']));
  });
});
