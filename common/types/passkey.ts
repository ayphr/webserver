export const MAX_PASSKEYS_PER_USER = 10;
export const PASSKEY_NAME_MAX_LENGTH = 50;

export type PasskeySummary = {
  id: string;
  name: string;
  createdAt: Date;
  lastUsedAt?: Date;
  deviceType: 'singleDevice' | 'multiDevice';
  backedUp: boolean;
};

export type PasskeyListPayload = {
  passkeys: PasskeySummary[];
};

export type PasskeyOptionsPayload = {
  challengeId: string;
  options: unknown;
};

export type PasskeyRegistrationOptionsRequest = {
  password: string;
};

export type PasskeyRegistrationRequest = {
  challengeId: string;
  response: unknown;
  name?: string;
};

export type PasskeyRegistrationPayload = {
  passkey: PasskeySummary;
};

export type PasskeyAuthenticationOptionsRequest = {
  identifier?: string;
};

export type PasskeyAuthenticationRequest = {
  challengeId: string;
  response: unknown;
  timezone?: string;
  locale?: string;
  deviceType?: string;
};

export type PasskeyRenameRequest = {
  name: string;
};
