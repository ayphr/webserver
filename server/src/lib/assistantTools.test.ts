import { describe, expect, it } from 'bun:test';
import {
  executeAssistantTool,
  registerAssistantDataProviders,
} from './assistantTools';

const baseContext = {
  userUuid: 'user-1',
  chatId: 'chat-1',
  requestId: 'request-1',
  toolId: 'tool-1',
  askUser: async () => ({}),
};

describe('assistant tool execution', () => {
  it('executes read tools against registered providers', async () => {
    registerAssistantDataProviders({
      async listDevices() {
        return { devices: [{ serial: 1 }] };
      },
      async readDeviceData() {
        throw new Error('not used');
      },
      async listLocations() {
        throw new Error('not used');
      },
      async getTeamSettings() {
        throw new Error('not used');
      },
      async listTeamMembers() {
        throw new Error('not used');
      },
    });

    const result = await executeAssistantTool('devices.list', {
      ...baseContext,
      input: { limit: 5 },
    });
    expect(result.status).toBe('ok');
    expect(result.name).toBe('devices.list');
    expect(result.summary).toContain('serial');
  });

  it('executes the full alert lifecycle against registered providers', async () => {
    const calls: string[] = [];
    registerAssistantDataProviders({
      async createAlert(_userUuid, input) {
        calls.push(`create:${input.displayName}`);
        return { alert: { id: 'alert-1', name: input.displayName } } as never;
      },
      async updateAlert(_userUuid, input) {
        calls.push(`update:${input.id}`);
        return { alert: { id: input.id, name: 'Updated' } } as never;
      },
      async deleteAlert(_userUuid, id) {
        calls.push(`delete:${id}`);
        return { deleted: true } as never;
      },
      async testAlert(_userUuid, id) {
        calls.push(`test:${id}`);
        return { results: [] } as never;
      },
      async muteAlert(_userUuid, input) {
        calls.push(`mute:${input.id}`);
        return { muted: true } as never;
      },
    });

    const condition = { metric: 'temperature', operator: 'gt', value: 30 };
    const created = await executeAssistantTool('alerts.create', {
      ...baseContext,
      input: { name: 'Too hot', conditions: [condition] },
    });
    expect(created.status).toBe('ok');

    for (const name of ['alerts.update', 'alerts.delete', 'alerts.test', 'alerts.mute'] as const) {
      const result = await executeAssistantTool(name, {
        ...baseContext,
        input: { id: 'alert-1' },
      });
      expect(result.status).toBe('ok');
    }
    expect(calls).toEqual([
      'create:Too hot',
      'update:alert-1',
      'delete:alert-1',
      'test:alert-1',
      'mute:alert-1',
    ]);
  });

  it('waits for an interactive answer', async () => {
    const result = await executeAssistantTool('user.question', {
      ...baseContext,
      input: {
        prompt: 'Choose one',
        steps: [
          {
            id: 'choice',
            prompt: 'Pick a color',
            suggestedAnswers: ['Blue', 'Green'],
            recommendedAnswer: 'Blue',
          },
        ],
      },
      askUser: async () => ({ choice: 'Green' }),
    });
    expect(result.status).toBe('ok');
    expect(result.answers).toEqual({ choice: 'Green' });
  });

  it('reports unknown tools without throwing', async () => {
    const result = await executeAssistantTool('unknown.tool', {
      ...baseContext,
      input: {},
    });
    expect(result.status).toBe('error');
    expect(result.error).toContain('Unknown tool');
  });

  it('executes analysis tools against registered providers', async () => {
    const calls: string[] = [];
    registerAssistantDataProviders({
      async summarizeDevice() {
        calls.push('summary');
        return { serial: 1, count: 12 };
      },
      async listDeviceOverview() {
        calls.push('overview');
        return { devices: [], totalDevices: 0, omitted: 0 };
      },
      async analyzeDeviceRange() {
        calls.push('range');
        return { devices: [] };
      },
      async compareDevices() {
        calls.push('compare');
        return { devices: [] };
      },
      async analyzeAnomalies() {
        calls.push('anomalies');
        return { anomalies: [], sampled: false };
      },
      async analyzeDeviceGaps() {
        calls.push('gaps');
        return { gaps: [], coveragePercent: 100 };
      },
    });

    for (const name of [
      'devices.summary', 'devices.overview', 'devices.range',
      'devices.compare', 'devices.anomalies', 'devices.gaps',
    ] as const) {
      const result = await executeAssistantTool(name, {
        ...baseContext,
        toolId: name,
        input: { deviceId: '1', compareDeviceId: '2' },
      });
      expect(result.status).toBe('ok');
      expect(result.name).toBe(name);
    }
    expect(calls).toEqual(['summary', 'overview', 'range', 'compare', 'anomalies', 'gaps']);
  });

  it('executes assistant automation and owner-notification tools through providers', async () => {
    const calls: unknown[] = [];
    registerAssistantDataProviders({
      async listAssistantAutomations() {
        return { automations: [{ id: 'automation-1' }] };
      },
      async createAssistantAutomation(_userUuid, input) {
        calls.push(['create', input]);
        return { automation: { id: 'automation-1', ...input } };
      },
      async updateAssistantAutomation(_userUuid, input) {
        calls.push(['update', input]);
        return { automation: { id: input.id, enabled: input.enabled } };
      },
      async deleteAssistantAutomation(_userUuid, id) {
        calls.push(['delete', id]);
        return { deleted: true };
      },
      async sendAssistantNotification(_userUuid, input) {
        calls.push(['notify', input]);
        return { sent: [input.channel] };
      },
    });

    const listed = await executeAssistantTool('automations.list', { ...baseContext, input: {} });
    const created = await executeAssistantTool('automations.create', {
      ...baseContext,
      input: { prompt: 'Summarize device readings', intervalMinutes: 360, delivery: 'push' },
    });
    const updated = await executeAssistantTool('automations.update', {
      ...baseContext,
      input: { id: 'automation-1', enabled: false },
    });
    const deleted = await executeAssistantTool('automations.delete', {
      ...baseContext,
      input: { id: 'automation-1' },
    });
    const notified = await executeAssistantTool('notifications.send', {
      ...baseContext,
      input: { channel: 'email', title: 'Daily report', body: 'No issues found.' },
    });

    expect(listed.status).toBe('ok');
    expect(created.status).toBe('ok');
    expect(updated.status).toBe('ok');
    expect(deleted.status).toBe('ok');
    expect(notified.status).toBe('ok');
    expect(calls).toEqual([
      ['create', {
        title: undefined,
        prompt: 'Summarize device readings',
        intervalMinutes: 360,
        delivery: 'push',
      }],
      ['update', { id: 'automation-1', enabled: false }],
      ['delete', 'automation-1'],
      ['notify', { channel: 'email', title: 'Daily report', body: 'No issues found.' }],
    ]);
  });

  it('reads and updates the checklist scoped to the current chat', async () => {
    const saved: unknown[] = [];
    registerAssistantDataProviders({
      async getAssistantChecklist(userUuid, chatId) {
        expect(userUuid).toBe('user-1');
        expect(chatId).toBe('chat-1');
        return { checklist: { title: 'Plan', items: [], updatedAt: 123 } };
      },
      async setAssistantChecklist(userUuid, chatId, checklist) {
        saved.push({ userUuid, chatId, checklist });
        return { checklist: { ...checklist, updatedAt: 123 } };
      },
    });

    const read = await executeAssistantTool('assistant.checklist.get', {
      ...baseContext,
      input: {},
    });
    const update = await executeAssistantTool('assistant.checklist.set', {
      ...baseContext,
      input: {
        title: 'Plan',
        items: [{ text: 'Ship it', completed: true }],
      },
    });

    expect(read.status).toBe('ok');
    expect(read.data).toEqual({
      checklist: { title: 'Plan', items: [], updatedAt: 123 },
    });
    expect(update.status).toBe('ok');
    expect(saved).toEqual([
      {
        userUuid: 'user-1',
        chatId: 'chat-1',
        checklist: {
          title: 'Plan',
          items: [{ id: expect.any(String), text: 'Ship it', completed: true }],
        },
      },
    ]);
  });

  it('reads and persists the requested overview layout through the user provider', async () => {
    const saved: unknown[] = [];
    registerAssistantDataProviders({
      async getOverviewLayout() {
        return { version: 1, components: [{ id: 'summary', type: 'summary' }] };
      },
      async saveOverviewLayout(_userUuid, layout) {
        saved.push(layout);
        return { layout };
      },
    });

    const layout = {
      version: 1,
      components: [{ id: 'fleet', type: 'fleet', width: 'wide' }],
    };
    const read = await executeAssistantTool('dashboard.overview.get', {
      ...baseContext,
      input: {},
    });
    const update = await executeAssistantTool('dashboard.overview.set', {
      ...baseContext,
      input: { layout },
    });

    expect(read.status).toBe('ok');
    expect(update.status).toBe('ok');
    expect(saved).toEqual([layout]);
  });

  it('passes an explicit window and exact read flags through devices.data', async () => {
    let received: Record<string, unknown> | undefined;
    registerAssistantDataProviders({
      async readDeviceData(_userUuid, input) {
        received = input as Record<string, unknown>;
        return {
          serial: 1,
          window: { since: '2026-11-01T00:00:00Z' },
          totalCount: 900,
          truncated: true,
          dataPoints: [{ timestamp: '2026-11-01T00:00:01Z' }],
        };
      },
    });

    const result = await executeAssistantTool('devices.data', {
      ...baseContext,
      input: {
        period: '24h',
        from: '2026-11-01T00:00:00Z',
        to: '2026-11-02T00:00:00Z',
      },
    });
    expect(result.status).toBe('ok');
    expect(received).toMatchObject({
      period: '24h',
      from: '2026-11-01T00:00:00Z',
      to: '2026-11-02T00:00:00Z',
    });
    expect(result.data).toMatchObject({ truncated: true, totalCount: 900 });
  });

  it('treats every registered tool as executable', async () => {
    const { ASSISTANT_TOOL_NAMES } = await import('@common');
    registerAssistantDataProviders({
      async listIntegrations() {
        return { integrations: [] };
      },
      async getTeamSettings() {
        return { team: {} };
      },
      async getCreditBalance() {
        throw new Error('not used');
      },
      async getUserProfile() {
        throw new Error('not used');
      },
      async listAssistantAutomations() {
        return { automations: [] };
      },
      async createAssistantAutomation(_userUuid, input) {
        return { automation: input };
      },
      async updateAssistantAutomation(_userUuid, input) {
        return { automation: input };
      },
      async deleteAssistantAutomation() {
        return { deleted: true };
      },
      async sendAssistantNotification() {
        return { sent: ['push'] };
      },
      async getAssistantChecklist() {
        return { checklist: null };
      },
      async setAssistantChecklist(_userUuid, _chatId, checklist) {
        return { checklist: { ...checklist, updatedAt: 1 } };
      },
      async getOverviewLayout() {
        return { version: 1, components: [{ id: 'summary', type: 'summary' }] };
      },
      async saveOverviewLayout(_userUuid, layout) {
        return { layout };
      },
    });
    for (const name of ASSISTANT_TOOL_NAMES) {
      const result = await executeAssistantTool(name, {
        ...baseContext,
        toolId: name,
        input: { from: 'not-a-timestamp' },
      });
      expect(result.name).toBe(name);
      expect(['ok', 'error']).toContain(result.status);
      expect(result.error ?? '').not.toContain('Unknown tool');
    }
  });
});
