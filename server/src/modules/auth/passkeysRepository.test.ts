import { beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test';
import { normalizeDateValues } from '../../lib/db/serialization';

type Call = { method: string; args: unknown[] };
const calls: Call[] = [];
const results = {
  count: 0,
  list: [] as unknown[],
  findOne: null as unknown,
  modifiedCount: 1,
  deletedCount: 1,
  findOneAndDelete: null as unknown,
  occupiedSlots: new Set<number>(),
  storedCredentialIds: new Set<string>(),
  unassignedPasskeys: [] as Array<{ id: string; userUuid: string }>,
};

function fakeCollection() {
  const collection = {
    countDocuments: mock(async (...args: unknown[]) => {
      calls.push({ method: 'countDocuments', args });
      const filter = args[0] as { slot?: { $exists?: boolean } };
      return filter.slot?.$exists === false ? results.unassignedPasskeys.length : results.count;
    }),
    find: mock((...args: unknown[]) => {
      calls.push({ method: 'find', args });
      return { sort: () => ({ toArray: async () => results.list ?? [] }) };
    }),
    findOne: mock(async (...args: unknown[]) => {
      calls.push({ method: 'findOne', args });
      const filter = args[0] as { id?: string };
      if (filter.id && results.storedCredentialIds.has(filter.id)) return { id: filter.id };
      return results.findOne ?? null;
    }),
    insertOne: mock(async (...args: unknown[]) => {
      calls.push({ method: 'insertOne', args });
      const credential = args[0] as { id: string; slot?: number };
      if (results.storedCredentialIds.has(credential.id) ||
        (credential.slot !== undefined && results.occupiedSlots.has(credential.slot))) {
        throw Object.assign(new Error('duplicate key'), { code: 11000 });
      }
      if (credential.slot !== undefined) results.occupiedSlots.add(credential.slot);
      results.storedCredentialIds.add(credential.id);
      results.count += 1;
    }),
    updateOne: mock(async (...args: unknown[]) => {
      calls.push({ method: 'updateOne', args });
      return { matchedCount: results.modifiedCount, modifiedCount: results.modifiedCount };
    }),
    deleteOne: mock(async (...args: unknown[]) => { calls.push({ method: 'deleteOne', args }); return { deletedCount: results.deletedCount ?? 1 }; }),
    deleteMany: mock(async (...args: unknown[]) => { calls.push({ method: 'deleteMany', args }); }),
    findOneAndDelete: mock(async (...args: unknown[]) => {
      calls.push({ method: 'findOneAndDelete', args });
      return results.findOneAndDelete ?? null;
    }),
    findOneAndUpdate: mock(async (...args: unknown[]) => {
      calls.push({ method: 'findOneAndUpdate', args });
      const update = args[1] as { $set?: { slot?: number } };
      const slot = update.$set?.slot;
      if (slot === undefined || results.unassignedPasskeys.length === 0) return null;
      if (results.occupiedSlots.has(slot)) throw Object.assign(new Error('duplicate key'), { code: 11000 });
      const credential = results.unassignedPasskeys.shift()!;
      results.occupiedSlots.add(slot);
      return { ...credential, slot };
    }),
  };
  return collection;
}

mock.module('../../lib/db/internal', () => ({
  getCollection: async () => fakeCollection(),
  normalizeDateValues,
  trackMongoOperation: () => {},
  PASSKEYS_COLLECTION: 'passkeys',
  WEBAUTHN_CHALLENGES_COLLECTION: 'webauthn_challenges',
}));

let db: typeof import('./passkeysRepository');
beforeAll(async () => {
  db = await import('./passkeysRepository');
});

beforeEach(() => {
  calls.length = 0;
  results.count = 0;
  results.list = [];
  results.findOne = null;
  results.modifiedCount = 1;
  results.deletedCount = 1;
  results.findOneAndDelete = null;
  results.occupiedSlots.clear();
  results.storedCredentialIds.clear();
  results.unassignedPasskeys.length = 0;
});

describe('passkey persistence', () => {
  test('atomically rejects concurrent inserts when only one slot remains', async () => {
    results.count = 9;
    for (let slot = 0; slot < 9; slot += 1) results.occupiedSlots.add(slot);
    const credential = (id: string) => ({
      id,
      userUuid: 'user-1',
      publicKey: 'AQID',
      counter: 0,
      deviceType: 'multiDevice' as const,
      backedUp: true,
      name: 'Key',
      createdAt: new Date(),
    });

    const created = await Promise.all([
      db.createPasskey(credential('cred-10')),
      db.createPasskey(credential('cred-11')),
    ]);

    expect(created.sort()).toEqual([false, true]);
    expect(results.count).toBe(10);
    expect(results.occupiedSlots.has(9)).toBe(true);
  });

  test('assigns slots to legacy credentials before adding another passkey', async () => {
    results.count = 9;
    for (let slot = 0; slot < 8; slot += 1) results.occupiedSlots.add(slot);
    results.unassignedPasskeys.push({ id: 'legacy-credential', userUuid: 'user-1' });

    const created = await db.createPasskey({
      id: 'new-credential',
      userUuid: 'user-1',
      publicKey: 'AQID',
      counter: 0,
      deviceType: 'multiDevice',
      backedUp: true,
      name: 'Key',
      createdAt: new Date(),
    });

    expect(created).toBe(true);
    expect(results.count).toBe(10);
    expect(results.occupiedSlots.has(8)).toBe(true);
    expect(results.occupiedSlots.has(9)).toBe(true);
    expect(results.unassignedPasskeys).toHaveLength(0);
  });

  test('rename and delete include the owner uuid', async () => {
    await db.renamePasskey('cred-1', 'user-1', 'Laptop');
    await db.deletePasskey('cred-1', 'user-1');

    expect(calls[0]).toEqual({
      method: 'updateOne',
      args: [{ id: 'cred-1', userUuid: 'user-1' }, { $set: { name: 'Laptop' } }],
    });
    expect(calls[1]).toEqual({
      method: 'deleteOne',
      args: [{ id: 'cred-1', userUuid: 'user-1' }],
    });
  });

  test('consume deletes only an unexpired challenge of the requested kind', async () => {
    const challenge = {
      id: 'challenge-1',
      challenge: 'challenge-value',
      kind: 'registration' as const,
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    };
    results.findOneAndDelete = challenge;

    const consumed = await db.consumeWebAuthnChallenge('challenge-1', 'registration');

    expect(consumed).toEqual(challenge);
    expect(calls[0]).toEqual({
      method: 'findOneAndDelete',
      args: [{
        id: 'challenge-1',
        kind: 'registration',
        expiresAt: { $gt: expect.any(Date) },
      }],
    });
  });

  test('account cleanup deletes every credential for the user', async () => {
    await db.deletePasskeysForUser('user-1');
    expect(calls[0]).toEqual({ method: 'deleteMany', args: [{ userUuid: 'user-1' }] });
  });

  test('account cleanup deletes the user challenges', async () => {
    await db.deleteWebAuthnChallengesForUser('user-1');
    expect(calls[0]).toEqual({ method: 'deleteMany', args: [{ userUuid: 'user-1' }] });
  });
});
