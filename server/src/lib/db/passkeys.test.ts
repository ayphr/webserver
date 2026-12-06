import { beforeAll, beforeEach, describe, expect, mock, test } from 'bun:test';
import { normalizeDateValues } from './serialization';

type Call = { method: string; args: unknown[] };
const calls: Call[] = [];
const results = {
  count: 0,
  list: [] as unknown[],
  findOne: null as unknown,
  modifiedCount: 1,
  deletedCount: 1,
  findOneAndDelete: null as unknown,
};

function fakeCollection() {
  const collection = {
    countDocuments: mock(async (...args: unknown[]) => { calls.push({ method: 'countDocuments', args }); return results.count ?? 0; }),
    find: mock((...args: unknown[]) => {
      calls.push({ method: 'find', args });
      return { sort: () => ({ toArray: async () => results.list ?? [] }) };
    }),
    findOne: mock(async (...args: unknown[]) => { calls.push({ method: 'findOne', args }); return results.findOne ?? null; }),
    insertOne: mock(async (...args: unknown[]) => { calls.push({ method: 'insertOne', args }); }),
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
  };
  return collection;
}

mock.module('./internal', () => ({
  getCollection: async () => fakeCollection(),
  normalizeDateValues,
  trackMongoOperation: () => {},
  PASSKEYS_COLLECTION: 'passkeys',
  WEBAUTHN_CHALLENGES_COLLECTION: 'webauthn_challenges',
}));

let db: typeof import('./passkeys');
beforeAll(async () => {
  db = await import('./passkeys');
});

beforeEach(() => {
  calls.length = 0;
  results.count = 0;
  results.list = [];
  results.findOne = null;
  results.modifiedCount = 1;
  results.deletedCount = 1;
  results.findOneAndDelete = null;
});

describe('passkey persistence', () => {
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
