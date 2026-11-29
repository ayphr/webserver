import { describe, expect, test } from 'bun:test';
import type { PolicyStatus, SelfUser, UserMePayload } from '@common';
import { API_PATHS, apiPath } from './generated/routes';
import { createAuthApi } from './auth';
import type { RequestClient } from './client';
import { createUsersApi } from './users';

const pendingStatus: PolicyStatus = {
  upToDate: false,
  pending: ['tos'],
  current: { tos: 2, privacy: 1 },
  updatedDates: { tos: '2026-11-28' },
  accepted: { tos: 1, privacy: 1 },
};

const acceptedStatus: PolicyStatus = {
  upToDate: true,
  pending: [],
  current: { tos: 2, privacy: 1 },
  updatedDates: { tos: '2026-11-28' },
  accepted: { tos: 2, privacy: 1 },
};

const selfUser = {
  uuid: 'u-1',
  username: 'alice',
  role: 'user',
  bio: '',
  socialLinks: {},
  policyAgreements: { tos: 1, privacy: 1 },
  createdAt: new Date('2026-01-01T00:00:00.000Z'),
  lastActive: new Date('2026-11-29T00:00:00.000Z'),
  email: 'alice@example.com',
  emailVerifiedAt: new Date('2026-01-01T00:00:00.000Z'),
  badges: [],
  subscription: null,
} satisfies SelfUser;

describe('acceptPolicies', () => {
  test('clears the cached /users/me status so the next read shows acceptance', async () => {
    let accepted = false;
    const client = {
      getAuthToken: () => 'token',
      setAuthToken: () => {},
      clearAuthToken: () => {},
      requestJson: async (path: string) => {
        if (path === apiPath(API_PATHS.getUsersMe)) {
          return {
            user: selfUser,
            activeSuspension: null,
            policyStatus: accepted ? acceptedStatus : pendingStatus,
            credits: {
              plan: 'free',
              timezone: 'UTC',
              monthlyAllowance: 0,
              monthlyUsed: 0,
              monthlyRemaining: 0,
              monthlyResetsAt: new Date('2026-12-01T00:00:00.000Z'),
              additional: 0,
              additionalLimit: 0,
              additionalCapacity: 0,
              onHold: 0,
              total: 0,
              available: 0,
            },
          } satisfies UserMePayload;
        }
        if (path === apiPath(API_PATHS.postAuthPoliciesAccept)) {
          accepted = true;
          return { user: selfUser, policyStatus: acceptedStatus };
        }
        throw new Error(`unexpected request: ${path}`);
      },
    } as unknown as RequestClient;

    const users = createUsersApi(client);
    const auth = createAuthApi(client, () => users.invalidateMe());

    expect((await users.me()).policyStatus?.upToDate).toBe(false);

    await auth.acceptPolicies();

    expect((await users.me()).policyStatus?.upToDate).toBe(true);
  });
});
