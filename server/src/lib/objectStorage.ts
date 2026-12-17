import { Storage, type Bucket } from '@google-cloud/storage';
import { GCS_BUCKET, GCS_CLIENT_EMAIL, GCS_PRIVATE_KEY, GCS_PROJECT_ID } from '../env';
import { createLogger } from './logger';
import { objectStorageDuration, objectStorageOperationsTotal } from './metrics';

const log = createLogger('object-storage');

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
    storage = new Storage({
      projectId: GCS_PROJECT_ID,
      credentials: {
        client_email: GCS_CLIENT_EMAIL,
        private_key: GCS_PRIVATE_KEY,
      },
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
  const startedAt = performance.now();
  const file = getBucket().file(assertObjectName(name));
  try {
    await file.save(Buffer.from(data), {
      resumable: false,
      contentType,
      metadata: {
        contentType,
        cacheControl: 'private, max-age=0, no-transform',
      },
    });
    objectStorageOperationsTotal.labels('put', 'ok').inc();
  } catch (error) {
    objectStorageOperationsTotal.labels('put', 'error').inc();
    throw error;
  } finally {
    objectStorageDuration.labels('put').observe((performance.now() - startedAt) / 1000);
  }
}

export async function getObject(name: string): Promise<StoredObject | null> {
  const normalized = name.trim();
  if (!normalized) return null;
  const startedAt = performance.now();
  const file = getBucket().file(normalized);
  try {
    const [data] = await file.download();
    const [metadata] = await file.getMetadata();
    const contentType = typeof metadata.contentType === 'string' ? metadata.contentType : undefined;
    const size = metadata.size !== undefined ? Number(metadata.size) : undefined;
    objectStorageOperationsTotal.labels('get', 'ok').inc();
    return {
      data: new Uint8Array(data),
      ...(contentType ? { contentType } : {}),
      ...(Number.isFinite(size) ? { size } : {}),
    };
  } catch (error) {
    const code = (error as { code?: number | string } | null)?.code;
    if (code === 404 || code === '404') {
      objectStorageOperationsTotal.labels('get', 'not_found').inc();
      return null;
    }
    objectStorageOperationsTotal.labels('get', 'error').inc();
    throw error;
  } finally {
    objectStorageDuration.labels('get').observe((performance.now() - startedAt) / 1000);
  }
}

export async function deleteObject(name: string): Promise<void> {
  const normalized = name.trim();
  if (!normalized) return;
  const startedAt = performance.now();
  const file = getBucket().file(normalized);
  try {
    await file.delete({ ignoreNotFound: true });
    objectStorageOperationsTotal.labels('delete', 'ok').inc();
  } catch (error) {
    const code = (error as { code?: number | string } | null)?.code;
    if (code === 404 || code === '404') {
      objectStorageOperationsTotal.labels('delete', 'not_found').inc();
      return;
    }
    objectStorageOperationsTotal.labels('delete', 'error').inc();
    throw error;
  } finally {
    objectStorageDuration.labels('delete').observe((performance.now() - startedAt) / 1000);
  }
}

export async function deleteObjectsByPrefix(prefix: string): Promise<void> {
  const startedAt = performance.now();
  const bucket = getBucket();
  try {
    await bucket.deleteFiles({ prefix, force: true });
    objectStorageOperationsTotal.labels('delete_prefix', 'ok').inc();
  } catch (error) {
    objectStorageOperationsTotal.labels('delete_prefix', 'error').inc();
    log.warn({ error, prefix }, 'failed to delete objects by prefix');
    throw error;
  } finally {
    objectStorageDuration.labels('delete_prefix').observe((performance.now() - startedAt) / 1000);
  }
}

export function objectStorageConfigured(): boolean {
  return isConfigured();
}
