export type FeatureFlagScope = 'global' | 'team' | 'user';

export type FeatureFlagCategory =
  | 'platform'
  | 'auth'
  | 'iris'
  | 'queries'
  | 'automations'
  | 'data'
  | 'mcp'
  | 'billing'
  | 'support'
  | 'ui';

export const FEATURE_FLAG_CATEGORY_LABELS: Readonly<Record<FeatureFlagCategory, string>> = {
  platform: 'Platform',
  auth: 'Authentication',
  iris: 'Iris Assistant',
  queries: 'Queries',
  automations: 'Automations & Alerts',
  data: 'Data & Devices',
  mcp: 'MCP Server',
  billing: 'Billing & Credits',
  support: 'Support',
  ui: 'UI & Announcements',
};

export type FeatureFlagValueType = 'boolean' | 'number' | 'string' | 'enum' | 'json';

export type FeatureFlagValue = boolean | number | string | Record<string, unknown> | unknown[] | null;

export type FeatureFlagConstraints = {
  min?: number;
  max?: number;
  step?: number;
  maxLength?: number;
  options?: readonly string[];
};

export type FeatureFlagDefinition<T extends FeatureFlagValue = FeatureFlagValue> = {
  key: string;
  category: FeatureFlagCategory;
  title: string;
  description: string;
  scope: FeatureFlagScope;
  valueType: FeatureFlagValueType;
  seedDefault: T;
  constraints?: FeatureFlagConstraints;
  /** Value considered high-impact / restricted for warning badges in the staff UI. */
  dangerWhen?: T;
  /** Whether mutating this flag on Base Policy or an active policy requires step-up verification. */
  requiresStepUp: boolean;
  /** Whether the resolved value is exposed to browser clients. */
  clientExposed: boolean;
  /** Whether staff accounts bypass restriction when this flag is active (e.g. service suspension). */
  staffBypass?: boolean;
};

export const FEATURE_FLAG_DEFINITIONS = [
  // Platform
  {
    key: 'service.suspended',
    category: 'platform',
    title: 'Service suspension',
    description: 'Blocks non-staff users from signing in and using the application during maintenance or incidents.',
    scope: 'global',
    valueType: 'boolean',
    seedDefault: false,
    dangerWhen: true,
    requiresStepUp: true,
    clientExposed: true,
    staffBypass: true,
  },
  {
    key: 'service.maintenanceBanner',
    category: 'platform',
    title: 'Maintenance banner',
    description: 'Optional message shown on auth and dashboard screens during maintenance windows.',
    scope: 'global',
    valueType: 'string',
    seedDefault: '',
    constraints: { maxLength: 500 },
    requiresStepUp: false,
    clientExposed: true,
  },
  {
    key: 'service.readOnlyMode',
    category: 'platform',
    title: 'Read-only mode',
    description: 'Allows reads while blocking write mutations across the platform.',
    scope: 'global',
    valueType: 'boolean',
    seedDefault: false,
    dangerWhen: true,
    requiresStepUp: true,
    clientExposed: true,
    staffBypass: true,
  },

  // Authentication
  {
    key: 'auth.signUpsEnabled',
    category: 'auth',
    title: 'New sign-ups',
    description: 'Controls whether new accounts can be registered.',
    scope: 'global',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: true,
    clientExposed: true,
  },
  {
    key: 'auth.passkeysEnabled',
    category: 'auth',
    title: 'Passkeys',
    description: 'Controls passkey registration and sign-in.',
    scope: 'global',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: true,
    clientExposed: true,
  },
  {
    key: 'auth.passwordLoginEnabled',
    category: 'auth',
    title: 'Password login',
    description: 'Controls whether password-based login is accepted.',
    scope: 'global',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: true,
    clientExposed: true,
  },
  {
    key: 'auth.oauthEnabled',
    category: 'auth',
    title: 'OAuth 2.0 flows',
    description: 'Controls third-party OAuth authorization and consent flows.',
    scope: 'global',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: true,
    clientExposed: true,
  },

  // Iris Assistant
  {
    key: 'iris.enabled',
    category: 'iris',
    title: 'Iris assistant',
    description: 'Controls whether Iris can be used by the team.',
    scope: 'team',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: false,
    clientExposed: true,
  },
  {
    key: 'iris.attachmentsEnabled',
    category: 'iris',
    title: 'Iris attachments',
    description: 'Allows uploading images and PDFs to Iris conversations.',
    scope: 'team',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: false,
    clientExposed: true,
  },
  {
    key: 'iris.maxVariant',
    category: 'iris',
    title: 'Iris max variant',
    description: 'Caps the highest Iris model variant available (still bounded by the team plan).',
    scope: 'team',
    valueType: 'enum',
    seedDefault: 'ultra',
    constraints: { options: ['lite', 'standard', 'ultra'] },
    requiresStepUp: false,
    clientExposed: true,
  },
  {
    key: 'iris.streamSuggestionsEnabled',
    category: 'iris',
    title: 'Iris suggestions',
    description: 'Enables proactive assistant suggestions on the dashboard.',
    scope: 'team',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: false,
    clientExposed: true,
  },
  {
    key: 'iris.defaultModelTier',
    category: 'iris',
    title: 'Iris default model tier',
    description: 'Selects the default model routing tier for Iris requests.',
    scope: 'team',
    valueType: 'enum',
    seedDefault: 'standard',
    constraints: { options: ['standard', 'fast', 'reasoning'] },
    requiresStepUp: false,
    clientExposed: false,
  },

  // Queries
  {
    key: 'queries.enabled',
    category: 'queries',
    title: 'Queries',
    description: 'Controls whether SQL queries can be executed.',
    scope: 'team',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: false,
    clientExposed: true,
  },
  {
    key: 'queries.assistEnabled',
    category: 'queries',
    title: 'Query AI assist',
    description: 'Enables Iris-powered SQL query generation and assistance.',
    scope: 'team',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: false,
    clientExposed: true,
  },
  {
    key: 'queries.maxRows',
    category: 'queries',
    title: 'Query max rows',
    description: 'Maximum number of rows returned from a single SQL query execution.',
    scope: 'team',
    valueType: 'number',
    seedDefault: 5000,
    constraints: { min: 10, max: 50000, step: 10 },
    requiresStepUp: false,
    clientExposed: true,
  },
  {
    key: 'queries.timeoutMs',
    category: 'queries',
    title: 'Query timeout (ms)',
    description: 'Execution deadline in milliseconds before a SQL query is aborted.',
    scope: 'team',
    valueType: 'number',
    seedDefault: 2000,
    constraints: { min: 100, max: 10000, step: 100 },
    requiresStepUp: false,
    clientExposed: true,
  },
  {
    key: 'queries.exportEnabled',
    category: 'queries',
    title: 'Query exports',
    description: 'Allows exporting SQL query results to CSV/JSON.',
    scope: 'team',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: false,
    clientExposed: true,
  },

  // Automations & Alerts
  {
    key: 'automations.enabled',
    category: 'automations',
    title: 'Automations',
    description: 'Master switch for Iris automations, alerts, and integrations.',
    scope: 'team',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: true,
    clientExposed: true,
  },
  {
    key: 'alerts.enabled',
    category: 'automations',
    title: 'Alerts firing',
    description: 'Controls whether threshold alerts evaluate and fire notifications.',
    scope: 'team',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: true,
    clientExposed: true,
  },
  {
    key: 'alerts.smsEnabled',
    category: 'automations',
    title: 'SMS alerts',
    description: 'Controls outbound high-priority SMS alert delivery.',
    scope: 'team',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: true,
    clientExposed: true,
  },
  {
    key: 'integrations.webhooksEnabled',
    category: 'automations',
    title: 'Outbound webhooks',
    description: 'Controls outbound webhook delivery for integrations and alerts.',
    scope: 'team',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: false,
    clientExposed: true,
  },
  {
    key: 'reports.automatedEnabled',
    category: 'automations',
    title: 'Automated reports',
    description: 'Controls creation and scheduled delivery of automated reports.',
    scope: 'team',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: false,
    clientExposed: true,
  },

  // Data & Devices
  {
    key: 'devices.pairingEnabled',
    category: 'data',
    title: 'Device pairing',
    description: 'Allows pairing new telemetry devices to teams.',
    scope: 'team',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: false,
    clientExposed: true,
  },
  {
    key: 'devices.exportEnabled',
    category: 'data',
    title: 'Data exports',
    description: 'Allows exporting historical device data points.',
    scope: 'team',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: false,
    clientExposed: true,
  },
  {
    key: 'forecasts.enabled',
    category: 'data',
    title: 'Forecasting & modelling',
    description: 'Controls access to modelling and saved forecasts.',
    scope: 'team',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: false,
    clientExposed: true,
  },
  {
    key: 'annotations.enabled',
    category: 'data',
    title: 'Graph annotations',
    description: 'Controls creating, editing, and deleting graph annotations.',
    scope: 'team',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: false,
    clientExposed: true,
  },
  {
    key: 'data.realtimeEnabled',
    category: 'data',
    title: 'Realtime telemetry stream',
    description: 'Streams live data updates to connected dashboard clients over WebSocket.',
    scope: 'team',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: false,
    clientExposed: true,
  },

  // MCP Server
  {
    key: 'mcp.serverEnabled',
    category: 'mcp',
    title: 'MCP server',
    description: 'Controls access to the hosted team MCP server.',
    scope: 'team',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: false,
    clientExposed: true,
  },
  {
    key: 'mcp.writeToolsEnabled',
    category: 'mcp',
    title: 'MCP write tools',
    description: 'Allows MCP tools that mutate team resources such as annotations and reports.',
    scope: 'team',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: false,
    clientExposed: false,
  },

  // Billing & Credits
  {
    key: 'billing.checkoutEnabled',
    category: 'billing',
    title: 'Subscription checkout',
    description: 'Allows starting new Stripe subscription checkout sessions.',
    scope: 'global',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: true,
    clientExposed: true,
  },
  {
    key: 'billing.creditPurchasesEnabled',
    category: 'billing',
    title: 'Additional credit purchases',
    description: 'Allows team managers to purchase additional credits via Stripe.',
    scope: 'team',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: false,
    clientExposed: true,
  },
  {
    key: 'billing.trialsEnabled',
    category: 'billing',
    title: 'Free trials',
    description: 'Controls whether eligible teams can start a free subscription trial.',
    scope: 'global',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: false,
    clientExposed: true,
  },

  // Support
  {
    key: 'support.ticketsEnabled',
    category: 'support',
    title: 'Support tickets',
    description: 'Controls whether users can create new support tickets.',
    scope: 'user',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: false,
    clientExposed: true,
  },
  {
    key: 'support.attachmentsEnabled',
    category: 'support',
    title: 'Support attachments',
    description: 'Allows attaching files and screenshots to support tickets.',
    scope: 'user',
    valueType: 'boolean',
    seedDefault: true,
    dangerWhen: false,
    requiresStepUp: false,
    clientExposed: true,
  },

  // UI & Announcements
  {
    key: 'ui.announcementText',
    category: 'ui',
    title: 'Announcement banner text',
    description: 'Optional non-blocking announcement shown in the dashboard shell.',
    scope: 'global',
    valueType: 'string',
    seedDefault: '',
    constraints: { maxLength: 500 },
    requiresStepUp: false,
    clientExposed: true,
  },
  {
    key: 'ui.announcementLevel',
    category: 'ui',
    title: 'Announcement banner level',
    description: 'Visual severity for the announcement banner.',
    scope: 'global',
    valueType: 'enum',
    seedDefault: 'info',
    constraints: { options: ['info', 'warning', 'critical'] },
    requiresStepUp: false,
    clientExposed: true,
  },
  {
    key: 'ui.betaFeaturesVisible',
    category: 'ui',
    title: 'Beta features visible',
    description: 'Shows preview and experimental UI features to the user.',
    scope: 'user',
    valueType: 'boolean',
    seedDefault: false,
    requiresStepUp: false,
    clientExposed: true,
  },
  {
    key: 'ui.commandPaletteEnabled',
    category: 'ui',
    title: 'Command palette',
    description: 'Enables the keyboard command palette and shortcuts modal.',
    scope: 'user',
    valueType: 'boolean',
    seedDefault: true,
    requiresStepUp: false,
    clientExposed: true,
  },
] as const satisfies readonly FeatureFlagDefinition[];

export type FeatureFlagKey = (typeof FEATURE_FLAG_DEFINITIONS)[number]['key'];

export type FeatureFlagValueMap = {
  [D in (typeof FEATURE_FLAG_DEFINITIONS)[number] as D['key']]: D['seedDefault'] extends boolean
    ? boolean
    : D['seedDefault'] extends number
      ? number
      : D['seedDefault'] extends string
        ? D extends { constraints: { options: readonly (infer O)[] } }
          ? O
          : string
        : FeatureFlagValue;
};

export type PartialFeatureFlagValues = Partial<FeatureFlagValueMap>;

export const FEATURE_FLAG_KEYS = FEATURE_FLAG_DEFINITIONS.map((def) => def.key) as readonly FeatureFlagKey[];

const DEFINITION_MAP = new Map<string, (typeof FEATURE_FLAG_DEFINITIONS)[number]>(
  FEATURE_FLAG_DEFINITIONS.map((def) => [def.key, def]),
);

export const FEATURE_FLAG_REGISTRY: Readonly<Record<FeatureFlagKey, (typeof FEATURE_FLAG_DEFINITIONS)[number]>> =
  Object.fromEntries(FEATURE_FLAG_DEFINITIONS.map((def) => [def.key, def])) as Record<
    FeatureFlagKey,
    (typeof FEATURE_FLAG_DEFINITIONS)[number]
  >;

export function isFeatureFlagKey(value: unknown): value is FeatureFlagKey {
  return typeof value === 'string' && DEFINITION_MAP.has(value);
}

export function getFeatureFlagDefinition(key: FeatureFlagKey): FeatureFlagDefinition {
  return FEATURE_FLAG_REGISTRY[key];
}

export function getSeedFlagValues(): FeatureFlagValueMap {
  const out = {} as Record<string, FeatureFlagValue>;
  for (const def of FEATURE_FLAG_DEFINITIONS) {
    out[def.key] = def.seedDefault;
  }
  return out as FeatureFlagValueMap;
}

export function getGlobalFlagKeys(): FeatureFlagKey[] {
  return FEATURE_FLAG_DEFINITIONS.filter((def) => def.scope === 'global').map((def) => def.key);
}

export function getClientExposedFlagKeys(): FeatureFlagKey[] {
  return FEATURE_FLAG_DEFINITIONS.filter((def) => def.clientExposed).map((def) => def.key);
}

export function getStepUpFlagKeys(): FeatureFlagKey[] {
  return FEATURE_FLAG_DEFINITIONS.filter((def) => def.requiresStepUp).map((def) => def.key);
}

export function isStepUpFlag(key: FeatureFlagKey): boolean {
  return Boolean(FEATURE_FLAG_REGISTRY[key]?.requiresStepUp);
}

export function validateFeatureFlagValue(
  key: FeatureFlagKey,
  value: unknown,
): { valid: true; normalized: FeatureFlagValue } | { valid: false; error: string } {
  const def: FeatureFlagDefinition = FEATURE_FLAG_REGISTRY[key];
  if (!def) return { valid: false, error: `Unknown feature flag: ${key}` };

  switch (def.valueType) {
    case 'boolean':
      if (typeof value !== 'boolean') {
        return { valid: false, error: `${key} must be a boolean.` };
      }
      return { valid: true, normalized: value };
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) {
        return { valid: false, error: `${key} must be a finite number.` };
      }
      const { min, max } = def.constraints ?? {};
      if (min !== undefined && value < min) {
        return { valid: false, error: `${key} must be at least ${min}.` };
      }
      if (max !== undefined && value > max) {
        return { valid: false, error: `${key} must be at most ${max}.` };
      }
      return { valid: true, normalized: value };
    }
    case 'string': {
      if (typeof value !== 'string') {
        return { valid: false, error: `${key} must be a string.` };
      }
      const maxLength = def.constraints?.maxLength;
      if (maxLength !== undefined && value.length > maxLength) {
        return { valid: false, error: `${key} must be at most ${maxLength} characters.` };
      }
      return { valid: true, normalized: value };
    }
    case 'enum': {
      const options = def.constraints?.options ?? [];
      if (typeof value !== 'string' || !options.includes(value)) {
        return { valid: false, error: `${key} must be one of: ${options.join(', ')}.` };
      }
      return { valid: true, normalized: value };
    }
    case 'json': {
      if (value !== null && typeof value !== 'object') {
        return { valid: false, error: `${key} must be a JSON object, array, or null.` };
      }
      return { valid: true, normalized: value as FeatureFlagValue };
    }
  }
}

export function validateFeatureFlagChanges(
  changes: unknown,
): { valid: true; normalized: PartialFeatureFlagValues } | { valid: false; error: string } {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) {
    return { valid: false, error: 'changes must be an object mapping flag keys to values.' };
  }
  const normalized: Record<string, FeatureFlagValue> = {};
  for (const [key, rawValue] of Object.entries(changes as Record<string, unknown>)) {
    if (!isFeatureFlagKey(key)) {
      return { valid: false, error: `Unknown feature flag key: ${key}` };
    }
    const result = validateFeatureFlagValue(key, rawValue);
    if (!result.valid) {
      return { valid: false, error: 'error' in result ? result.error : `Invalid value for ${key}.` };
    }
    normalized[key] = result.normalized;
  }
  return { valid: true, normalized: normalized as PartialFeatureFlagValues };
}
