import { describe, expect, it } from 'bun:test';
import { ASSISTANT_TOOL_DEFINITIONS, ASSISTANT_TOOL_NAMES } from '../types';
import { groupAssistantTools, normalizeAssistantToolInput } from './assistantTools';

describe('assistant tool input normalization', () => {
  it('groups sequential calls together even when their text offsets differ', () => {
    const tools = [
      { id: 'first', name: 'devices.list', status: 'done' as const, contentOffset: 12 },
      { id: 'second', name: 'locations.list', status: 'done' as const, contentOffset: 42 },
    ];

    expect(groupAssistantTools(tools)).toEqual([tools]);
  });

  it('applies safe defaults to read tools', () => {
    const input = normalizeAssistantToolInput('devices.data', {});
    expect(input.name).toBe('devices.data');
    expect(input.hours).toBe(24);
    expect(input.limit).toBe(20);
    expect(input.metric).toBe('all');
  });

  it('bounds numeric arguments', () => {
    const input = normalizeAssistantToolInput('team.members', { limit: 999 });
    expect(input.limit).toBe(100);
  });

  it('validates interactive question steps', () => {
    const input = normalizeAssistantToolInput('user.question', {
      prompt: 'Which signal matters?',
      steps: [
        {
          id: 'metric',
          prompt: 'Pick one',
          suggestedAnswers: ['Temperature', 'Humidity'],
          recommendedAnswer: 'Humidity',
        },
      ],
    });
    expect(input.question?.steps[0]?.recommendedAnswer).toBe('Humidity');
    expect(input.question?.customAnswerAllowed).toBe(true);
  });

  it('rejects invalid questions', () => {
    expect(() => normalizeAssistantToolInput('user.question', { prompt: 'Pick' })).toThrow();
    expect(() =>
      normalizeAssistantToolInput('user.question', {
        prompt: 'Pick',
        steps: [{ id: 'one', prompt: 'Pick one', suggestedAnswers: ['Only one'] }],
      }),
    ).toThrow();
  });

  it('validates alert rule arguments', () => {
    const input = normalizeAssistantToolInput('alerts.create', {
      name: 'Too warm',
      logic: 'or',
      conditions: [{ metric: 'temperature', operator: 'gt', value: 28 }],
      integrationIds: ['one', 'two'],
      repeatIntervalMinutes: 99999,
    });
    expect(input.logic).toBe('or');
    expect(input.conditions?.[0]).toEqual({ metric: 'temperature', operator: 'gt', value: 28 });
    expect(input.integrationIds).toEqual(['one', 'two']);
    expect(input.repeatIntervalMinutes).toBe(10080);
    expect(() => normalizeAssistantToolInput('alerts.create', { name: 'Bad' })).toThrow();
    expect(() =>
      normalizeAssistantToolInput('alerts.create', {
        name: 'Bad',
        conditions: [{ metric: ' Radiation ', operator: 'gt', value: 1 }],
      }),
    ).toThrow();
  });

  it('rejects unknown tools', () => {
    expect(() => normalizeAssistantToolInput('system.delete', {})).toThrow();
  });

  it('normalizes explicit analysis windows and bounded analysis arguments', () => {
    const input = normalizeAssistantToolInput('devices.summary', {
      from: '2026-11-01T00:00:00Z',
      to: '2026-11-02T00:00:00+00:00',
      period: 'nonsense',
      gapMinutes: 99999,
      compareDeviceId: '  sensor-b  ',
    });
    expect(input.period).toBe('24h');
    expect(input.from).toBe('2026-11-01T00:00:00Z');
    expect(input.to).toBe('2026-11-02T00:00:00+00:00');
    expect(input.gapMinutes).toBe(10080);
    expect(input.compareDeviceId).toBe('sensor-b');
  });

  it('rejects loose timestamps and inverted ranges', () => {
    expect(() => normalizeAssistantToolInput('devices.summary', { from: 'yesterday' })).toThrow();
    expect(() =>
      normalizeAssistantToolInput('devices.summary', {
        from: '2026-11-02T00:00:00Z',
        to: '2026-11-01T00:00:00Z',
      }),
    ).toThrow();
  });

  it('validates automation schedules and notification deliveries', () => {
    const automation = normalizeAssistantToolInput('automations.create', {
      prompt: 'Summarize yesterday’s device readings.',
      intervalMinutes: 1_440,
    });
    expect(automation).toMatchObject({
      automationPrompt: 'Summarize yesterday’s device readings.',
      intervalMinutes: 1_440,
      delivery: 'push',
    });
    expect(() =>
      normalizeAssistantToolInput('automations.create', {
        prompt: 'Run too often',
        intervalMinutes: 5,
      }),
    ).toThrow('supported interval');
    expect(() =>
      normalizeAssistantToolInput('automations.update', { enabled: false }),
    ).toThrow('automation id');

    const notification = normalizeAssistantToolInput('notifications.send', {
      channel: 'email',
      title: '  Daily\nsummary ',
      body: '  Everything is normal. ',
    });
    expect(notification.notificationTitle).toBe('Daily summary');
    expect(notification.body).toBe('Everything is normal.');
    expect(() =>
      normalizeAssistantToolInput('notifications.send', {
        channel: 'sms',
        title: 'Summary',
        body: 'Text',
      }),
    ).toThrow('delivery channel');
  });

  it('normalizes bounded checklist updates and rejects malformed items', () => {
    const input = normalizeAssistantToolInput('assistant.checklist.set', {
      title: 'Release plan',
      items: [
        { id: 'build', text: 'Build the release', completed: true },
        { text: 'Verify the deployment' },
      ],
    });

    expect(input.checklistTitle).toBe('Release plan');
    expect(input.checklistItems).toEqual([
      { id: 'build', text: 'Build the release', completed: true },
      { text: 'Verify the deployment', completed: false },
    ]);
    expect(() =>
      normalizeAssistantToolInput('assistant.checklist.set', {
        title: 'Release plan',
        items: [{ text: '' }],
      }),
    ).toThrow('checklist item needs text');
    expect(() =>
      normalizeAssistantToolInput('assistant.checklist.set', {
        title: 'Release plan',
        items: Array.from({ length: 31 }, (_, index) => ({ text: `Item ${index}` })),
      }),
    ).toThrow('at most 30 items');
  });

  it('validates dashboard overview edits before they can be executed', () => {
    const normalized = normalizeAssistantToolInput('dashboard.overview.set', {
      layout: {
        version: 1,
        components: [{ id: 'fleet', type: 'fleet', title: 'Fleet health', width: 'wide' }],
      },
    });
    expect(normalized.overviewLayout?.components[0]).toEqual({
      id: 'fleet',
      type: 'fleet',
      title: 'Fleet health',
      width: 'wide',
    });
    expect(() =>
      normalizeAssistantToolInput('dashboard.overview.set', {
        layout: { version: 1, components: [{ id: 'unknown', type: 'custom' }] },
      }),
    ).toThrow('unsupported component type');
  });

  it('allows 500 points only for devices.data', () => {
    expect(normalizeAssistantToolInput('devices.data', { limit: 999 }).limit).toBe(500);
    expect(normalizeAssistantToolInput('devices.summary', { limit: 999 }).limit).toBe(100);
  });

  it('has a definition for every analysis tool name', () => {
    for (const name of [
      'devices.summary', 'devices.overview', 'devices.range',
      'devices.compare', 'devices.anomalies', 'devices.gaps',
    ] as const) {
      expect(ASSISTANT_TOOL_DEFINITIONS[name]?.name).toBe(name);
    }
  });

  it('registers the device analysis tools with exact-range schemas', () => {
    for (const name of [
      'devices.summary', 'devices.overview', 'devices.range',
      'devices.compare', 'devices.anomalies', 'devices.gaps',
    ] as const) {
      expect(ASSISTANT_TOOL_NAMES).toContain(name);
      expect(ASSISTANT_TOOL_DEFINITIONS[name].sensitive).toBe(true);
      expect(ASSISTANT_TOOL_DEFINITIONS[name].description).toMatch(/Use when/);
      expect(ASSISTANT_TOOL_DEFINITIONS[name].description).toMatch(/Returns/);
    }
    const data = ASSISTANT_TOOL_DEFINITIONS['devices.data'];
    const properties = data.parameters?.properties as Record<string, unknown>;
    expect(Object.keys(properties)).toEqual(
      expect.arrayContaining(['deviceId', 'metric', 'hours', 'period', 'from', 'to', 'limit']),
    );
    expect((properties.limit as { maximum: number }).maximum).toBe(500);

    for (const name of [
      'devices.data', 'devices.summary', 'devices.range',
      'devices.compare', 'devices.anomalies', 'devices.gaps',
    ] as const) {
      const toolProperties = ASSISTANT_TOOL_DEFINITIONS[name].parameters?.properties as
        | Record<string, { description?: string }>
        | undefined;
      expect(toolProperties?.from?.description).toContain('ISO timestamp');
      expect(toolProperties?.to?.description).toContain('ISO timestamp');
    }
  });

  it('gives every tool a situation, payload, and limit in its description', () => {
    for (const definition of Object.values(ASSISTANT_TOOL_DEFINITIONS)) {
      expect(definition.description).toMatch(/^Use when .+\. Returns .+\. Limits: .+\.$/);
    }
  });
});
