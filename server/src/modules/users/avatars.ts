import type { User } from '@common';
import { API_VERSION_PREFIX } from '../../api/version';

export const AVATAR_MAX_BYTES = 4 * 1024 * 1024;

export const ALLOWED_AVATAR_CONTENT_TYPES = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
] as const;

export type AvatarContentType = (typeof ALLOWED_AVATAR_CONTENT_TYPES)[number];

export function isAllowedAvatarContentType(value: string): value is AvatarContentType {
  return (ALLOWED_AVATAR_CONTENT_TYPES as readonly string[]).includes(value);
}

/** Sniffs image magic bytes so spoofed MIME types cannot be stored or served. */
export function detectAvatarContentType(bytes: Uint8Array): AvatarContentType | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    bytes.length >= 6 &&
    bytes[0] === 0x47 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x38 &&
    (bytes[4] === 0x37 || bytes[4] === 0x39) &&
    bytes[5] === 0x61
  ) {
    return 'image/gif';
  }
  if (
    bytes.length >= 12 &&
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

/** Builds a cache-busted, client-resolvable URL for a user's avatar. */
export function buildAvatarUrl(user: Pick<User, 'uuid' | 'avatar'>): string | undefined {
  if (!user.avatar) return undefined;

  const updatedAt = user.avatar.updatedAt instanceof Date
    ? user.avatar.updatedAt
    : new Date(user.avatar.updatedAt);
  const version = Number.isNaN(updatedAt.getTime()) ? 0 : updatedAt.getTime();

  return `${API_VERSION_PREFIX}/avatars/${encodeURIComponent(user.uuid)}?v=${version}`;
}
