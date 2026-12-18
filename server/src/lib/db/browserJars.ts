import { randomBytes } from 'node:crypto';
import {
  BROWSER_JARS_COLLECTION,
  getCollection,
  normalizeDateValues,
  trackMongoOperation,
  type BrowserJar,
} from './internal';

const MAX_JAR_ACCOUNTS = 10;

export async function getBrowserJar(jarId: string): Promise<BrowserJar | null> {
  const jars = await getCollection('browserJars');
  trackMongoOperation('findOne', BROWSER_JARS_COLLECTION);
  return jars.findOne({ id: jarId }, { projection: { _id: 0 } });
}

export async function addSessionToBrowserJar(
  existingJarId: string | null,
  entry: { sessionId: string; userUuid: string },
): Promise<string> {
  const jars = await getCollection('browserJars');
  const now = new Date();
  const existing = existingJarId ? await getBrowserJar(existingJarId) : null;

  if (!existing) {
    const jarId = randomBytes(32).toString('hex');
    const doc: BrowserJar = {
      id: jarId,
      entries: [{ sessionId: entry.sessionId, userUuid: entry.userUuid, addedAt: now }],
      updatedAt: now,
    };
    trackMongoOperation('insertOne', BROWSER_JARS_COLLECTION);
    await jars.insertOne(normalizeDateValues(doc));
    return jarId;
  }

  const filtered = existing.entries.filter((item) => item.userUuid !== entry.userUuid);
  const nextEntries = [
    { sessionId: entry.sessionId, userUuid: entry.userUuid, addedAt: now },
    ...filtered,
  ].slice(0, MAX_JAR_ACCOUNTS);

  trackMongoOperation('updateOne', BROWSER_JARS_COLLECTION);
  await jars.updateOne(
    { id: existing.id },
    { $set: { entries: normalizeDateValues(nextEntries), updatedAt: now } },
  );
  return existing.id;
}

export async function removeUserFromBrowserJar(jarId: string, userUuid: string): Promise<void> {
  const jars = await getCollection('browserJars');
  trackMongoOperation('updateOne', BROWSER_JARS_COLLECTION);
  await jars.updateOne(
    { id: jarId },
    {
      $pull: { entries: { userUuid } },
      $set: { updatedAt: new Date() },
    },
  );
}

export async function removeSessionFromBrowserJar(jarId: string, sessionId: string): Promise<void> {
  const jars = await getCollection('browserJars');
  trackMongoOperation('updateOne', BROWSER_JARS_COLLECTION);
  await jars.updateOne(
    { id: jarId },
    {
      $pull: { entries: { sessionId } },
      $set: { updatedAt: new Date() },
    },
  );
}

export async function clearBrowserJar(jarId: string): Promise<void> {
  const jars = await getCollection('browserJars');
  trackMongoOperation('deleteOne', BROWSER_JARS_COLLECTION);
  await jars.deleteOne({ id: jarId });
}
