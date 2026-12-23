export const SYSTEM_CONTROL_KEYS = [
  'globalSignUpsEnabled',
  'irisEnabled',
  'queriesEnabled',
  'automationsEnabled',
  'globalServiceSuspension',
] as const;

export type SystemControlKey = (typeof SYSTEM_CONTROL_KEYS)[number];

export type SystemControlVerificationMethod = 'email' | 'passkey';

export type SystemControls = {
  globalSignUpsEnabled: boolean;
  irisEnabled: boolean;
  queriesEnabled: boolean;
  automationsEnabled: boolean;
  globalServiceSuspension: boolean;
  updatedAt?: string;
  updatedByUuid?: string;
  updatedByUsername?: string;
};

export type SystemControlDefinition = {
  key: SystemControlKey;
  title: string;
  description: string;
  defaultValue: boolean;
  /** Value that puts the control into a high-impact / restricted state. */
  dangerWhen: boolean;
};

export const DEFAULT_SYSTEM_CONTROLS: Readonly<Pick<SystemControls, SystemControlKey>> = {
  globalSignUpsEnabled: true,
  irisEnabled: true,
  queriesEnabled: true,
  automationsEnabled: true,
  globalServiceSuspension: false,
};

export const SYSTEM_CONTROL_DEFINITIONS: readonly SystemControlDefinition[] = [
  {
    key: 'globalSignUpsEnabled',
    title: 'Global sign-ups',
    description: 'Controls whether signing up for new accounts is enabled.',
    defaultValue: true,
    dangerWhen: false,
  },
  {
    key: 'irisEnabled',
    title: 'Iris usage',
    description: 'Controls whether Iris is able to be used.',
    defaultValue: true,
    dangerWhen: false,
  },
  {
    key: 'queriesEnabled',
    title: 'Queries usage',
    description: 'Controls whether Queries are able to be used.',
    defaultValue: true,
    dangerWhen: false,
  },
  {
    key: 'automationsEnabled',
    title: 'Automations usage',
    description: 'Controls whether Alerts, Iris Automations, and Integrations are able to be used. Turning this off also stops all alerts from firing for everyone.',
    defaultValue: true,
    dangerWhen: false,
  },
  {
    key: 'globalServiceSuspension',
    title: 'Global service suspension',
    description: 'Controls whether non-staff users are able to sign in and use the application.',
    defaultValue: false,
    dangerWhen: true,
  },
] as const;

export type PublicSystemControls = Pick<SystemControls, SystemControlKey> & {
  updatedAt?: string;
};

export type PublicSystemControlsPayload = {
  controls: PublicSystemControls;
};

export type SystemControlsPayload = {
  controls: SystemControls;
  hasPasskeys: boolean;
};

export type UpdateSystemControlRequest = {
  key: SystemControlKey;
  enabled: boolean;
  verificationMethod: SystemControlVerificationMethod;
  code?: string;
  challengeId?: string;
  response?: unknown;
};

export type SystemControlsUpdatedEvent = {
  type: 'system_controls.updated';
  controls: PublicSystemControls;
};
