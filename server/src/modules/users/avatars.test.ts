import { describe, expect, test } from 'bun:test';
import { ALLOWED_AVATAR_CONTENT_TYPES, AVATAR_MAX_BYTES, buildAvatarUrl, detectAvatarContentType, isAllowedAvatarContentType } from './avatars';

describe('avatars', () => {
  test('isAllowedAvatarContentType accepts allowed types', () => {
    for (const type of ALLOWED_AVATAR_CONTENT_TYPES) {
      expect(isAllowedAvatarContentType(type)).toBe(true);
    }
  });

  test('isAllowedAvatarContentType rejects unknown types', () => {
    expect(isAllowedAvatarContentType('image/bmp')).toBe(false);
    expect(isAllowedAvatarContentType('')).toBe(false);
  });

  test('AVATAR_MAX_BYTES is 4MB', () => {
    expect(AVATAR_MAX_BYTES).toBe(4 * 1024 * 1024);
  });

  test('buildAvatarUrl returns undefined without avatar', () => {
    expect(buildAvatarUrl({ uuid: 'u1', avatar: undefined } as never)).toBeUndefined();
  });

  test('buildAvatarUrl includes uuid and version', () => {
    const url = buildAvatarUrl({ uuid: 'u1', avatar: { updatedAt: new Date('2026-01-01T00:00:00Z') } } as never);
    expect(url).toContain('/api/v1/avatars/u1?');
    expect(url).toContain('v=');
  });

  test('detectAvatarContentType validates image magic bytes', () => {
    expect(detectAvatarContentType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe('image/png');
    expect(detectAvatarContentType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(detectAvatarContentType(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]))).toBe('image/gif');
    expect(detectAvatarContentType(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50]))).toBe('image/webp');
    expect(detectAvatarContentType(new TextEncoder().encode('<svg></svg>'))).toBeNull();
  });
});