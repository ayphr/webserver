import { describe, expect, test } from 'bun:test';
import { flashLiveScope, initFluidMotion, withViewTransition } from './fluidMotion';

describe('fluidMotion SSR/headless safety', () => {
  test('withViewTransition invokes update directly when document is unavailable', () => {
    let called = 0;
    withViewTransition(() => {
      called += 1;
    });
    expect(called).toBe(1);
  });

  test('initFluidMotion and flashLiveScope are safe no-ops without a DOM', () => {
    const cleanup = initFluidMotion();
    expect(typeof cleanup).toBe('function');
    cleanup();
    expect(() => flashLiveScope('devices')).not.toThrow();
    expect(() => flashLiveScope('queries')).not.toThrow();
  });
});
