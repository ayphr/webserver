import { beforeEach, describe, expect, mock, test } from 'bun:test';
import type { ChillSave, ChillSaveDocument } from './internal';

const documents = new Map<string, ChillSaveDocument>();

const saves = {
  async findOneAndUpdate(
    filter: { userUuid: string; revision: number },
    update: { $set: { save: ChillSave; updatedAt: Date }; $inc: { revision: number } },
    options: { upsert: boolean },
  ) {
    const current = documents.get(filter.userUuid);
    if (!current) {
      if (!options.upsert) return null;
      if (filter.revision !== 0) throw Object.assign(new Error('duplicate key'), { code: 11000 });
      const created = {
        userUuid: filter.userUuid,
        revision: update.$inc.revision,
        ...update.$set,
      };
      documents.set(filter.userUuid, created);
      return created;
    }

    if (current.revision !== filter.revision) {
      if (options.upsert) throw Object.assign(new Error('duplicate key'), { code: 11000 });
      return null;
    }

    const updated = {
      ...current,
      ...update.$set,
      revision: current.revision + update.$inc.revision,
    };
    documents.set(filter.userUuid, updated);
    return updated;
  },
  async findOne(filter: { userUuid: string }) {
    return documents.get(filter.userUuid) ?? null;
  },
};

mock.module('./internal', () => ({
  getCollection: async () => saves,
  trackMongoOperation: () => {},
  CHILL_OAUTH_GRANTS_COLLECTION: 'chill_oauth_grants',
  CHILL_SAVES_COLLECTION: 'chill_saves',
}));

const { writeChillSave } = await import('./chill');

function save(revision: number): ChillSave {
  return {
    schemaVersion: 1,
    droplets: revision,
    runEarned: revision,
    lifetimeEarned: revision,
    upgrades: { gutters: 0, cisterns: 0, moonwells: 0 },
    moonseeds: 0,
    lastSimulatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('writeChillSave', () => {
  beforeEach(() => documents.clear());

  test('atomically accepts one initial write and returns the latest envelope on a stale create', async () => {
    const updatedAt = new Date('2026-01-01T00:00:00.000Z');
    const writes = await Promise.all([
      writeChillSave('user-1', 0, save(1), updatedAt),
      writeChillSave('user-1', 0, save(2), updatedAt),
    ]);

    expect(writes.filter((write) => write.status === 'saved')).toHaveLength(1);
    expect(writes.filter((write) => write.status === 'conflict')).toHaveLength(1);
    expect(documents.get('user-1')?.revision).toBe(1);
    expect(writes.find((write) => write.status === 'conflict')?.document?.revision).toBe(1);
  });

  test('increments only when the expected revision matches', async () => {
    const updatedAt = new Date('2026-01-01T00:00:00.000Z');
    expect((await writeChillSave('user-1', 0, save(1), updatedAt)).status).toBe('saved');
    expect((await writeChillSave('user-1', 1, save(2), updatedAt)).status).toBe('saved');
    const stale = await writeChillSave('user-1', 1, save(3), updatedAt);

    expect(stale.status).toBe('conflict');
    expect(stale.document?.revision).toBe(2);
    expect(stale.document?.save.droplets).toBe(2);
  });
});
