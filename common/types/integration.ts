export type IntegrationProvider = 'discord' | 'slack' | 'webhook' | 'sms';

export type Integration = {
  id: string;
  teamId: string;
  name: string;
  provider: IntegrationProvider;
  webhookUrl?: string;
  /** Normalized Australian mobile number (e.g. 61412345678) for SMS integrations. */
  phoneNumber?: string;
  smsVerified?: boolean;
  smsVerifiedAt?: Date;
  enabled: boolean;
  createdAt: Date;
  updatedAt: Date;
};

export type SmsUsageSummary = {
  used: number;
  limit: number;
  maxNumbers: number;
  usedNumbers: number;
  periodKey: string;
  periodStart: string;
  periodEnd: string;
};

export type IntegrationListPayload = {
  integrations: Integration[];
  smsUsage?: SmsUsageSummary;
};

export type IntegrationPayload = {
  integration: Integration;
};

export type IntegrationCreateRequest = {
  name: string;
  provider: IntegrationProvider;
  webhookUrl?: string;
  phoneNumber?: string;
};

export type IntegrationUpdateRequest = {
  name?: string;
  provider?: IntegrationProvider;
  webhookUrl?: string;
  phoneNumber?: string;
  enabled?: boolean;
};

export type IntegrationTestPayload = {
  ok: boolean;
  status?: number;
  error?: string;
};

export type SmsSendCodePayload = {
  sent: boolean;
  expiresAt: string;
  smsUsage: SmsUsageSummary;
};

export type SmsVerifyCodeRequest = {
  code: string;
};
