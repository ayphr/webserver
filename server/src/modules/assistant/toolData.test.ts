import { describe, expect, it, mock } from 'bun:test';

const actualUsers = await import('../users/repository');
mock.module('../users/repository', () => ({
  ...actualUsers,
  getUserFromUuid: async () => ({ uuid: 'user-1' }),
}));
const actualDevices = await import('../devices/repository');
mock.module('../devices/repository', () => ({
  ...actualDevices,
  getDevicesForTeamId: async () => [
    { serial: 1, name: 'Kitchen', teamId: 'team-1' },
    { serial: 2, name: 'Garage', teamId: 'team-1' },
  ],
}));
const actualDataPoints = await import('../devices/dataPointsRepository');
mock.module('../devices/dataPointsRepository', () => ({
  ...actualDataPoints,
  getDataPointRangeSummary: async () => ({
    count: 0,
    first: null,
    last: null,
    metrics: { temperature: null, humidity: null, airPressure: null },
  }),
}));

const actualTeams = await import('../teams/repository');
mock.module('../teams/repository', () => ({
  ...actualTeams,
  getTeamScopeUuid: async () => 'team-1',
}));

describe('scoped device analysis providers', () => {
  it('requires a name when several devices are linked', async () => {
    const { resolveAssistantDevice } = await import('./toolData');
    await expect(resolveAssistantDevice('user-1')).rejects.toThrow('Kitchen, Garage');
    await expect(resolveAssistantDevice('user-1', 'Garage')).resolves.toMatchObject({
      device: { serial: 2 },
    });
  });

  it('rejects comparing a device with itself', async () => {
    const { extendedAssistantToolData } = await import('./toolData');
    await expect(extendedAssistantToolData.compareDevices('user-1', {
      deviceId: 'Kitchen',
      compareDeviceId: 'Kitchen',
      period: '24h',
      hours: 24,
    })).rejects.toThrow('two different devices');
  });
});
