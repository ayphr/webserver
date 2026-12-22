import { Storage, type Bucket } from '@google-cloud/storage';
import { JWT } from 'google-auth-library';
import { GCS_BUCKET, GCS_CLIENT_EMAIL, GCS_PRIVATE_KEY, GCS_PROJECT_ID } from '../env';
import { createLogger } from './logger';

const log = createLogger('object-storage');

const GCS_SCOPES = [
  'https://www.googleapis.com/auth/iam',
  'https://www.googleapis.com/auth/cloud-platform',
  'https://www.googleapis.com/auth/devstorage.full_control',
];

let storage: Storage | null = null;
let bucket: Bucket | null = null;

function isConfigured(): boolean {
  return Boolean(GCS_BUCKET && GCS_PROJECT_ID && GCS_CLIENT_EMAIL && GCS_PRIVATE_KEY);
}

function getBucket(): Bucket {
  if (!isConfigured()) {
    throw new Error('GCS object storage is not configured');
  }
  if (!bucket) {
    const authClient = new JWT({
      email: GCS_CLIENT_EMAIL,
      key: GCS_PRIVATE_KEY,
      scopes: GCS_SCOPES,
    });
    storage = new Storage({
      projectId: GCS_PROJECT_ID,
      authClient,
    });
    bucket = storage.bucket(GCS_BUCKET);
  }
  return bucket;
}

export type StoredObject = {
  data: Uint8Array;
  contentType?: string;
  size?: number;
};

function assertObjectName(name: string): string {
  const normalized = name.trim();
  if (!normalized) throw new Error('Object name is required');
  return normalized;
}

export async function putObject(
  name: string,
  data: Uint8Array,
  contentType: string,
): Promise<void> {
  const file = getBucket().file(assertObjectName(name));
  await file.save(Buffer.from(data), {
    resumable: false,
    contentType,
    metadata: {
      contentType,
      cacheControl: 'private, max-age=0, no-transform',
    },
  });
}

export async function getObject(name: string): Promise<StoredObject | null> {
  const normalized = name.trim();
  if (!normalized) return null;
  const file = getBucket().file(normalized);
  try {
    const [data] = await file.download();
    const [metadata] = await file.getMetadata();
    const contentType = typeof metadata.contentType === 'string' ? metadata.contentType : undefined;
    const size = metadata.size !== undefined ? Number(metadata.size) : undefined;
    return {
      data: new Uint8Array(data),
      ...(contentType ? { contentType } : {}),
      ...(Number.isFinite(size) ? { size } : {}),
    };
  } catch (error) {
    const code = (error as { code?: number | string } | null)?.code;
    if (code === 404 || code === '404') return null;
    throw error;
  }
}

export async function deleteObject(name: string): Promise<void> {
  const normalized = name.trim();
  if (!normalized) return;
  const file = getBucket().file(normalized);
  try {
    await file.delete({ ignoreNotFound: true });
  } catch (error) {
    const code = (error as { code?: number | string } | null)?.code;
    if (code === 404 || code === '404') return;
    throw error;
  }
}

export async function deleteObjectsByPrefix(prefix: string): Promise<void> {
  const bucket = getBucket();
  try {
    await bucket.deleteFiles({ prefix, force: true });
  } catch (error) {
    log.warn({ error, prefix }, 'failed to delete objects by prefix');
    throw error;
  }
}

export function objectStorageConfigured(): boolean {
  return isConfigured();
}
