export const ASSISTANT_PERIODS = ['1h', '24h', '2d', '3d', '7d', '2w', '30d', '2mo', 'all'] as const;

export const ASSISTANT_TOOL_NAMES = [
  'devices.list',
  'devices.data',
  'devices.summary',
  'devices.overview',
  'devices.range',
  'devices.compare',
  'devices.anomalies',
  'devices.gaps',
  'devices.uptime',
  'devices.logs',
  'devices.tokens',
  'devices.forecast',
  'locations.list',
  'locations.detail',
  'alerts.list',
  'alerts.create',
  'alerts.update',
  'alerts.delete',
  'alerts.test',
  'alerts.mute',
  'integrations.list',
  'team.settings',
  'team.members',
  'team.audit',
  'team.invites',
  'credits.balance',
  'notifications.list',
  'notifications.read',
  'notifications.send',
  'sessions.list',
  'user.profile',
  'assistant.chats',
  'memories.list',
  'memories.create',
  'memories.update',
  'memories.delete',
  'automations.list',
  'automations.create',
  'automations.update',
  'automations.delete',
  'assistant.checklist.get',
  'assistant.checklist.set',
  'dashboard.overview.get',
  'dashboard.overview.set',
  'help.search',
  'location.create',
  'device.rename',
  'user.question',
] as const;

export type AssistantToolName = (typeof ASSISTANT_TOOL_NAMES)[number];

export type AssistantQuestionStep = {
  id: string;
  prompt: string;
  suggestedAnswers: string[];
  recommendedAnswer?: string;
};

export type AssistantToolInput = Record<string, unknown>;

export type AssistantUserQuestion = {
  prompt: string;
  steps: AssistantQuestionStep[];
  customAnswerAllowed: boolean;
};

export type AssistantToolResult = {
  toolId: string;
  name: string;
  status: 'ok' | 'error';
  /** Short text shown inline in the chat. */
  summary: string;
  /** Structured payload for richer rendering. */
  data?: unknown;
  error?: string;
  /** Present for user.question tool calls. */
  question?: AssistantUserQuestion;
  answers?: Record<string, string>;
};

export type AssistantToolDefinition = {
  name: AssistantToolName;
  label: string;
  description: string;
  /** Shown in the permission prompt and the tool card. */
  permissionLabel: string;
  /** Needs approval under "Sometimes ask". */
  sensitive?: boolean;
  /** user.question waits for a reply before the assistant continues. */
  interactive?: boolean;
  /** JSON Schema describing the arguments the model may pass. */
  parameters?: Record<string, unknown>;
};

const DEVICE_ARG = {
  deviceId: {
    type: 'string',
    description: 'A device name or serial. Omit only when exactly one device is linked.',
  },
};

const ISO_TIMESTAMP_ARG = {
  type: 'string',
  description: 'ISO timestamp with timezone, e.g. 2026-11-01T00:00:00Z',
};

const ALERT_CONDITION_SCHEMA = {
  type: 'object',
  properties: {
    metric: { type: 'string', enum: ['temperature', 'humidity', 'airPressure'] },
    operator: { type: 'string', enum: ['lt', 'gt'] },
    value: { type: 'number' },
  },
  required: ['metric', 'operator', 'value'],
  additionalProperties: false,
};

export const ASSISTANT_TOOL_DEFINITIONS: Record<AssistantToolName, AssistantToolDefinition> = {
  'devices.list': {
    name: 'devices.list',
    label: 'List devices',
    description: 'Use when you need the device list or device names. Returns devices with serials, point counts, and latest readings. Limits: at most 100 devices.',
    permissionLabel: 'read your device list',
    parameters: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } },
      additionalProperties: false,
    },
  },
  'devices.data': {
    name: 'devices.data',
    label: 'Read device data',
    description: 'Use when exact recent readings are needed. Returns exact newest readings with a truncation flag, total count, and the resolved window. Limits: at most 500 readings; never sampled.',
    permissionLabel: 'read your device data',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: {
        deviceId: DEVICE_ARG.deviceId,
        metric: { type: 'string', enum: ['temperature', 'humidity', 'airPressure', 'all'] },
        hours: { type: 'integer', minimum: 1, maximum: 720 },
        period: { type: 'string', enum: ASSISTANT_PERIODS },
        from: ISO_TIMESTAMP_ARG,
        to: ISO_TIMESTAMP_ARG,
        limit: { type: 'integer', minimum: 1, maximum: 500 },
      },
      additionalProperties: false,
    },
  },
  'devices.summary': {
    name: 'devices.summary',
    label: 'Summarize device data',
    description: 'Use when one device needs exact statistics over a range. Returns count, bounds, per-metric min, max, average, first, last, and change. Limits: exact aggregation; name a device when several exist.',
    permissionLabel: 'summarize your device data',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: {
        ...DEVICE_ARG,
        period: { type: 'string', enum: ASSISTANT_PERIODS },
        from: ISO_TIMESTAMP_ARG,
        to: ISO_TIMESTAMP_ARG,
      },
      additionalProperties: false,
    },
  },
  'devices.overview': {
    name: 'devices.overview',
    label: 'Overview all devices',
    description: 'Use when no device is named or you need a fleet overview. Returns device names, serials, point counts, latest readings, and online state. Limits: at most 25 devices.',
    permissionLabel: 'read your device overview',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 25 } },
      additionalProperties: false,
    },
  },
  'devices.range': {
    name: 'devices.range',
    label: 'Check device data ranges',
    description: 'Use when you need to find a range that contains readings. Returns per-device reading counts and observed bounds for the resolved window. Limits: at most 25 devices.',
    permissionLabel: 'check your device data ranges',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: {
        period: { type: 'string', enum: ASSISTANT_PERIODS },
        from: ISO_TIMESTAMP_ARG,
        to: ISO_TIMESTAMP_ARG,
        limit: { type: 'integer', minimum: 1, maximum: 25 },
      },
      additionalProperties: false,
    },
  },
  'devices.compare': {
    name: 'devices.compare',
    label: 'Compare two devices',
    description: 'Use when two named devices must be compared. Returns per-metric summaries and A minus B differences with percentages. Limits: both devices must be named.',
    permissionLabel: 'compare your devices',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: {
        ...DEVICE_ARG,
        compareDeviceId: { type: 'string' },
        period: { type: 'string', enum: ASSISTANT_PERIODS },
        from: ISO_TIMESTAMP_ARG,
        to: ISO_TIMESTAMP_ARG,
      },
      additionalProperties: false,
    },
  },
  'devices.anomalies': {
    name: 'devices.anomalies',
    label: 'Find unusual readings',
    description: 'Use when readings may be unusual. Returns heuristic anomalies scored against a rolling baseline. Limits: up to 5000 sampled readings; results are heuristic.',
    permissionLabel: 'analyse your device readings',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: {
        ...DEVICE_ARG,
        period: { type: 'string', enum: ASSISTANT_PERIODS },
        from: ISO_TIMESTAMP_ARG,
        to: ISO_TIMESTAMP_ARG,
      },
      additionalProperties: false,
    },
  },
  'devices.gaps': {
    name: 'devices.gaps',
    label: 'Find reporting gaps',
    description: 'Use when reporting continuity matters. Returns gaps, longest gap, and coverage percentage. Limits: up to 5000 sampled readings; gap threshold 1 to 10080 minutes.',
    permissionLabel: 'analyse your device reporting gaps',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: {
        ...DEVICE_ARG,
        period: { type: 'string', enum: ASSISTANT_PERIODS },
        from: ISO_TIMESTAMP_ARG,
        to: ISO_TIMESTAMP_ARG,
        gapMinutes: { type: 'integer', minimum: 1, maximum: 10080 },
      },
      additionalProperties: false,
    },
  },
  'devices.uptime': {
    name: 'devices.uptime',
    label: 'Check device availability',
    description:
      'Use when current device availability matters. Returns online state, streak start, and streak duration. Limits: one named device.',
    permissionLabel: 'check your device availability',
    sensitive: true,
    parameters: { type: 'object', properties: DEVICE_ARG, additionalProperties: false },
  },
  'devices.logs': {
    name: 'devices.logs',
    label: 'Read device logs',
    description: 'Use when device activity or errors need review. Returns recent log events with level and message. Limits: at most 100 logs; one named device.',
    permissionLabel: 'read your device logs',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: {
        ...DEVICE_ARG,
        level: { type: 'string', enum: ['all', 'info', 'warning', 'error'] },
        event: {
          type: 'string',
          enum: [
            'all',
            'upload_success',
            'upload_error',
            'auth_error',
            'malformed_data',
            'rate_limited',
            'token_revoked',
          ],
        },
        query: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
      additionalProperties: false,
    },
  },
  'devices.tokens': {
    name: 'devices.tokens',
    label: 'List device upload tokens',
    description: 'Use when upload token status matters. Returns token metadata without secret hashes. Limits: at most 100 tokens; one named device.',
    permissionLabel: 'read your device upload tokens',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: { ...DEVICE_ARG, limit: { type: 'integer', minimum: 1, maximum: 100 } },
      additionalProperties: false,
    },
  },
  'devices.forecast': {
    name: 'devices.forecast',
    label: 'Forecast device readings',
    description: 'Use when future readings must be estimated. Returns horizon forecasts with uncertainty bands. Limits: at most 168 hours ahead; needs recent history.',
    permissionLabel: 'forecast your device readings',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: {
        ...DEVICE_ARG,
        hours: { type: 'integer', minimum: 1, maximum: 168 },
      },
      additionalProperties: false,
    },
  },
  'locations.list': {
    name: 'locations.list',
    label: 'List locations',
    description: 'Use when you need the list of locations. Returns locations in your workspace. Limits: at most 100 locations.',
    permissionLabel: 'read your location list',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } },
      additionalProperties: false,
    },
  },
  'locations.detail': {
    name: 'locations.detail',
    label: 'Read location details',
    description: 'Use when one location needs details. Returns its device count and metadata. Limits: one location.',
    permissionLabel: 'read your location details',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: { locationId: { type: 'string' } },
      additionalProperties: false,
    },
  },
  'alerts.list': {
    name: 'alerts.list',
    label: 'List alerts',
    description: 'Use when alert rules need review. Returns alert rules for one device or the workspace. Limits: at most 100 rules.',
    permissionLabel: 'read your alert rules',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: {
        ...DEVICE_ARG,
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
      additionalProperties: false,
    },
  },
  'alerts.create': {
    name: 'alerts.create',
    label: 'Create an alert',
    description: 'Use when a new alert rule is requested. Returns the created rule. Limits: at most 6 conditions; requires Plus or team plan.',
    permissionLabel: 'create an alert rule',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: {
        ...DEVICE_ARG,
        name: { type: 'string' },
        logic: { type: 'string', enum: ['and', 'or'] },
        conditions: { type: 'array', items: ALERT_CONDITION_SCHEMA, minItems: 1, maxItems: 6 },
        integrationIds: { type: 'array', items: { type: 'string' } },
        repeatIntervalMinutes: { type: 'integer', minimum: 1, maximum: 10080 },
        enabled: { type: 'boolean' },
      },
      required: ['name', 'conditions'],
      additionalProperties: false,
    },
  },
  'alerts.update': {
    name: 'alerts.update',
    label: 'Edit an alert',
    description: 'Use when an alert rule must change. Returns the updated rule. Limits: at most 6 conditions; requires Plus or team plan.',
    permissionLabel: 'change an alert rule',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        name: { type: 'string' },
        logic: { type: 'string', enum: ['and', 'or'] },
        conditions: { type: 'array', items: ALERT_CONDITION_SCHEMA, minItems: 1, maxItems: 6 },
        integrationIds: { type: 'array', items: { type: 'string' } },
        repeatIntervalMinutes: { type: 'integer', minimum: 1, maximum: 10080 },
        enabled: { type: 'boolean' },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
  'alerts.delete': {
    name: 'alerts.delete',
    label: 'Delete an alert',
    description: 'Use when an alert rule must be removed. Returns the deletion result. Limits: irreversible; one rule.',
    permissionLabel: 'delete an alert rule',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
      additionalProperties: false,
    },
  },
  'alerts.test': {
    name: 'alerts.test',
    label: 'Test an alert',
    description: 'Use when an alert destination needs a test. Returns delivery results. Limits: one rule; requires Plus or team plan.',
    permissionLabel: 'test an alert rule',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
      additionalProperties: false,
    },
  },
  'integrations.list': {
    name: 'integrations.list',
    label: 'List integrations',
    description: 'Use when notification destinations need review. Returns integrations without webhook URLs. Limits: workspace only.',
    permissionLabel: 'read your integrations',
    sensitive: true,
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  'team.settings': {
    name: 'team.settings',
    label: 'Read team settings',
    description: 'Use when team settings or plan details matter. Returns role, plan, and subscription details. Limits: workspace only.',
    permissionLabel: 'read your team settings',
    sensitive: true,
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  'team.members': {
    name: 'team.members',
    label: 'Read team members',
    description: 'Use when you need team membership. Returns members with roles and join dates. Limits: at most 100 members.',
    permissionLabel: 'read your team members',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } },
      additionalProperties: false,
    },
  },
  'team.audit': {
    name: 'team.audit',
    label: 'Read team activity',
    description: 'Use when recent workspace changes matter. Returns significant activity entries. Limits: at most 100 entries.',
    permissionLabel: 'read your team activity',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } },
      additionalProperties: false,
    },
  },
  'team.invites': {
    name: 'team.invites',
    label: 'Read pending invitations',
    description: 'Use when pending invitations matter. Returns pending invitations. Limits: at most 100 invitations.',
    permissionLabel: 'read your pending invitations',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } },
      additionalProperties: false,
    },
  },
  'credits.balance': {
    name: 'credits.balance',
    label: 'Check credit balance',
    description: 'Use when remaining credits matter. Returns the available credit balance. Limits: current plan only.',
    permissionLabel: 'read your credit balance',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  'notifications.list': {
    name: 'notifications.list',
    label: 'Read notifications',
    description: 'Use when notifications need review. Returns recent notifications, optionally unread only. Limits: at most 100 notifications.',
    permissionLabel: 'read your notifications',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: {
        filter: { type: 'string', enum: ['all', 'unread'] },
        limit: { type: 'integer', minimum: 1, maximum: 100 },
      },
      additionalProperties: false,
    },
  },
  'notifications.read': {
    name: 'notifications.read',
    label: 'Mark notifications read',
    description: 'Use when notifications must be marked read. Returns the update result. Limits: one notification or all.',
    permissionLabel: 'mark your notifications as read',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: { id: { type: 'string' }, all: { type: 'boolean' } },
      additionalProperties: false,
    },
  },
  'notifications.send': {
    name: 'notifications.send',
    label: 'Send yourself a notification',
    description: 'Use when the user asks to notify them. Returns the delivery result for a message sent to their own account. Limits: push or verified-email only; email is limited to 3 assistant sends per day.',
    permissionLabel: 'send you a notification',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: {
        channel: { type: 'string', enum: ['push', 'email', 'both'] },
        title: { type: 'string', maxLength: 100 },
        body: { type: 'string', maxLength: 1_000 },
      },
      required: ['channel', 'title', 'body'],
      additionalProperties: false,
    },
  },
  'sessions.list': {
    name: 'sessions.list',
    label: 'List active sessions',
    description: 'Use when active sign-ins matter. Returns session locations and times. Limits: at most 100 sessions.',
    permissionLabel: 'read your active sessions',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } },
      additionalProperties: false,
    },
  },
  'user.profile': {
    name: 'user.profile',
    label: 'Read your profile',
    description: 'Use when account or plan details matter. Returns your profile and plan. Limits: your account only.',
    permissionLabel: 'read your profile',
    sensitive: true,
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  'assistant.chats': {
    name: 'assistant.chats',
    label: 'List assistant chats',
    description: 'Use when assistant chat history needs review. Returns chat titles and recent activity. Limits: at most 100 chats.',
    permissionLabel: 'read your assistant conversations',
    parameters: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } },
      additionalProperties: false,
    },
  },
  'memories.list': {
    name: 'memories.list',
    label: 'List memories',
    description: 'Use when saved memories need review. Returns persistent memories. Limits: at most 100 memories.',
    permissionLabel: 'read your memories',
    parameters: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 100 } },
      additionalProperties: false,
    },
  },
  'memories.create': {
    name: 'memories.create',
    label: 'Create memory',
    description: 'Use when a fact must be remembered. Returns the created memory. Limits: one short memory.',
    permissionLabel: 'create a memory',
    parameters: {
      type: 'object',
      properties: { content: { type: 'string' } },
      required: ['content'],
      additionalProperties: false,
    },
  },
  'memories.update': {
    name: 'memories.update',
    label: 'Update memory',
    description: 'Use when a saved memory must change. Returns the updated memory. Limits: one memory.',
    permissionLabel: 'update a memory',
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        content: { type: 'string' },
      },
      required: ['id', 'content'],
      additionalProperties: false,
    },
  },
  'memories.delete': {
    name: 'memories.delete',
    label: 'Delete memory',
    description: 'Use when a saved memory must be removed. Returns the deletion result. Limits: irreversible; one memory.',
    permissionLabel: 'delete a memory',
    parameters: {
      type: 'object',
      properties: { id: { type: 'string' } },
      required: ['id'],
      additionalProperties: false,
    },
  },
    'automations.list': {
      name: 'automations.list',
      label: 'List automations',
      description: 'Use when the user asks about scheduled tasks. Returns their automations and run status. Limits: at most 20 automations.',
      permissionLabel: 'read your automations',
      parameters: { type: 'object', properties: {}, additionalProperties: false },
    },
    'automations.create': {
      name: 'automations.create',
      label: 'Create automation',
      description: 'Use when the user explicitly asks for a recurring background task. Returns the created automation. Limits: runs hourly, every 6 hours, every 12 hours, daily, or weekly; background tasks use read-only workspace tools.',
      permissionLabel: 'create a scheduled automation',
      sensitive: true,
      parameters: {
        type: 'object',
        properties: {
          title: { type: 'string', maxLength: 100 },
          prompt: { type: 'string', maxLength: 2_000 },
          intervalMinutes: { type: 'integer', enum: [60, 360, 720, 1440, 10080] },
          delivery: { type: 'string', enum: ['push', 'email', 'both'] },
        },
        required: ['prompt', 'intervalMinutes'],
        additionalProperties: false,
      },
    },
    'automations.update': {
      name: 'automations.update',
      description: 'Use when the user asks to change or pause a scheduled task. Returns the updated automation. Limits: only the user’s automations can be changed.',
      label: 'Update automation',
      permissionLabel: 'change a scheduled automation',
      sensitive: true,
      parameters: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          title: { type: 'string', maxLength: 100 },
          prompt: { type: 'string', maxLength: 2_000 },
          intervalMinutes: { type: 'integer', enum: [60, 360, 720, 1440, 10080] },
          delivery: { type: 'string', enum: ['push', 'email', 'both'] },
          enabled: { type: 'boolean' },
        },
        required: ['id'],
        additionalProperties: false,
      },
    },
    'automations.delete': {
      name: 'automations.delete',
      description: 'Use when the user asks to permanently remove a scheduled task. Returns whether the automation was deleted. Limits: only one of the user’s automations.',
      label: 'Delete automation',
      permissionLabel: 'delete a scheduled automation',
      sensitive: true,
      parameters: {
        type: 'object',
        properties: { id: { type: 'string' } },
        required: ['id'],
        additionalProperties: false,
      },
    },
  'assistant.checklist.get': {
    name: 'assistant.checklist.get',
    label: 'Read the session checklist',
    description: 'Use when starting or updating the checklist for the current chat or task. Returns its current title and items, or an empty checklist if none exists. Limits: one checklist per chat or task.',
    permissionLabel: 'read the session checklist',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  'assistant.checklist.set': {
    name: 'assistant.checklist.set',
    label: 'Update the session checklist',
    description: 'Use when creating or replacing the checklist for the current chat or task. Returns the saved checklist with stable item identifiers. Limits: at most 30 items, titles 120 characters, item text 240 characters; read first and preserve ids when keeping items.',
    permissionLabel: 'update the session checklist',
    parameters: {
      type: 'object',
      properties: {
        title: { type: 'string', minLength: 1, maxLength: 120 },
        items: {
          type: 'array',
          maxItems: 30,
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', maxLength: 120 },
              text: { type: 'string', minLength: 1, maxLength: 240 },
              completed: { type: 'boolean' },
            },
            required: ['text'],
            additionalProperties: false,
          },
        },
      },
      required: ['title', 'items'],
      additionalProperties: false,
    },
  },
  'dashboard.overview.get': {
    name: 'dashboard.overview.get',
    label: 'Read the overview layout',
    description: 'Use when you need the current dashboard layout before editing. Returns the validated component list. Limits: one saved overview per account.',
    permissionLabel: 'read your overview layout',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
  },
  'dashboard.overview.set': {
    name: 'dashboard.overview.set',
    label: 'Update the overview layout',
    description: 'Use when the user requests changes to their dashboard overview. Returns the saved layout after replacing its component list. Limits: 1 to 12 supported components; read the current layout first and preserve components the user did not ask to change.',
    permissionLabel: 'update your dashboard overview',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: {
        layout: {
          type: 'object',
          properties: {
            version: { type: 'integer', enum: [1] },
            components: {
              type: 'array',
              minItems: 1,
              maxItems: 12,
              items: {
                type: 'object',
                properties: {
                  id: { type: 'string', minLength: 1, maxLength: 80 },
                  type: { type: 'string', enum: ['summary', 'fleet', 'activity', 'devices', 'credits', 'plan', 'locations', 'invites'] },
                  title: { type: 'string', minLength: 1, maxLength: 60 },
                  width: { type: 'string', enum: ['standard', 'wide'] },
                },
                required: ['id', 'type'],
                additionalProperties: false,
              },
            },
          },
          required: ['version', 'components'],
          additionalProperties: false,
        },
      },
      required: ['layout'],
      additionalProperties: false,
    },
  },
  'help.search': {
    name: 'help.search',
    label: 'Look up app help',
    description: 'Use when app guidance is needed without live account data. Returns relevant help articles. Limits: at most 10 articles.',
    permissionLabel: 'look up app guidance',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        limit: { type: 'integer', minimum: 1, maximum: 10 },
      },
      required: ['query'],
      additionalProperties: false,
    },
  },
  'alerts.mute': {
    name: 'alerts.mute',
    label: 'Mute an alert',
    description: 'Use when alert notifications must pause or resume. Returns the mute state. Limits: 0 to 10080 minutes; one rule.',
    permissionLabel: 'change your alert rules',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        minutes: { type: 'integer', minimum: 0, maximum: 10_080 },
      },
      required: ['id'],
      additionalProperties: false,
    },
  },
  'location.create': {
    name: 'location.create',
    label: 'Create a location',
    description: 'Use when a new location is requested. Returns the created location. Limits: one display name.',
    permissionLabel: 'add a location',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
      additionalProperties: false,
    },
  },
  'device.rename': {
    name: 'device.rename',
    label: 'Rename a device',
    description: 'Use when a device display name must change. Returns the renamed device. Limits: one named device.',
    permissionLabel: 'rename a device',
    sensitive: true,
    parameters: {
      type: 'object',
      properties: { ...DEVICE_ARG, name: { type: 'string' } },
      required: ['name'],
      additionalProperties: false,
    },
  },
  'user.question': {
    name: 'user.question',
    label: 'Ask you a question',
    description: 'Use when a choice must come from you. Returns your answers. Limits: waits for a reply.',
    permissionLabel: 'ask you a question',
    interactive: true,
    parameters: {
      type: 'object',
      properties: {
        prompt: { type: 'string' },
        steps: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string' },
              prompt: { type: 'string' },
              suggestedAnswers: { type: 'array', items: { type: 'string' } },
              recommendedAnswer: { type: 'string' },
            },
            required: ['prompt'],
          },
        },
        customAnswerAllowed: { type: 'boolean' },
      },
      required: ['prompt', 'steps'],
      additionalProperties: false,
    },
  },
};

export function isAssistantToolName(value: unknown): value is AssistantToolName {
  return typeof value === 'string' && ASSISTANT_TOOL_NAMES.includes(value as AssistantToolName);
}
