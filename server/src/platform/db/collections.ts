import type { Collection, Db, Document } from 'mongodb';
import { ensureRequiredIndexes, type IndexSpec } from '../../lib/db/internal';
import { getDatabase } from '../../lib/db/mongoLifecycle';

type RegisteredCollection = {
  name: string;
  ensureIndexes?: (collection: Collection<Document>, db: Db) => Promise<unknown>;
};

const registry = new Map<string, RegisteredCollection>();

export type DefinedCollection<TDoc extends Document> = {
  readonly name: string;
  get(): Promise<Collection<TDoc>>;
};

/**
 * Register a MongoDB collection and its index setup inside the owning domain
 * module instead of adding to a central god-file.
 */
export function defineCollection<TDoc extends Document>(
  name: string,
  ensureIndexes?: (collection: Collection<TDoc>, db: Db) => Promise<unknown>,
): DefinedCollection<TDoc> {
  registry.set(name, {
    name,
    ensureIndexes: ensureIndexes as RegisteredCollection['ensureIndexes'],
  });

  return {
    name,
    async get(): Promise<Collection<TDoc>> {
      const db = await getDatabase();
      return db.collection<TDoc>(name);
    },
  };
}

export function listRegisteredCollections(): readonly string[] {
  return Array.from(registry.keys());
}

export async function ensureRegisteredIndexes(db: Db): Promise<void> {
  const specs: IndexSpec[] = [];
  for (const entry of registry.values()) {
    if (!entry.ensureIndexes) continue;
    const collection = db.collection<Document>(entry.name);
    const fn = entry.ensureIndexes;
    specs.push({
      collection: entry.name,
      label: `${entry.name}:indexes`,
      create: () => fn(collection, db),
    });
  }
  if (specs.length > 0) {
    await ensureRequiredIndexes(specs);
  }
}
