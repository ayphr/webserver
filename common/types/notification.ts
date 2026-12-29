import type { PaginationMeta, PaginationQuery } from './pagination';

export type NotificationFilter = 'unread' | 'all';

export type NotificationType =
  | 'login'
  | 'team_invite'
  | 'team'
  | 'security'
  | 'punishment'
  | 'appeal'
  | 'subscription'
  | 'assistant_task'
  | 'system'
  | 'support';

/** Notification types users can mute. Mandatory types are always sent. */
export const CONFIGURABLE_NOTIFICATION_TYPES = [
  'team_invite',
  'team',
  'assistant_task',
  'system',
] as const satisfies readonly NotificationType[];

export type ConfigurableNotificationType = (typeof CONFIGURABLE_NOTIFICATION_TYPES)[number];

export const MANDATORY_NOTIFICATION_TYPES = [
  'login',
  'security',
  'punishment',
  'appeal',
  'subscription',
  'support',
] as const satisfies readonly NotificationType[];

/** All notification types, for validation and display. */
export const NOTIFICATION_TYPES = [
  ...CONFIGURABLE_NOTIFICATION_TYPES,
  ...MANDATORY_NOTIFICATION_TYPES,
] as const satisfies readonly NotificationType[];

/**
 * Delivery settings for one account. Channels are independent switches;
 * `types` mutes configurable notification types across enabled channels.
 * Mandatory types are always sent and cannot be configured.
 */
export type NotificationPreferences = {
  inApp: boolean;
  email: boolean;
  push: boolean;
  types: Partial<Record<ConfigurableNotificationType, boolean>>;
};

export type NotificationPreferencesUpdate = Partial<Omit<NotificationPreferences, 'types'>> & {
  types?: Partial<Record<ConfigurableNotificationType, boolean>>;
};

/** Defaults used when an account has no stored preferences document. */
export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  inApp: true,
  email: true,
  push: true,
  types: {},
};

export type PushSubscriptionKeys = {
  p256dh: string;
  auth: string;
};

export type PushSubscriptionInput = {
  endpoint: string;
  keys: PushSubscriptionKeys;
};

export type PushPublicKeyPayload = {
  publicKey: string | null;
};

export type UserNotification = {
  id: string;
  userUuid: string;
  type: NotificationType;
  title: string;
  message: string;
  /** Dashboard link to open when the notification is selected. */
  link?: string;
  read: boolean;
  createdAt: Date;
  readAt?: Date;
};

export type RealtimeNotification = Pick<UserNotification, 'id' | 'type' | 'title' | 'message' | 'link'> & {
  createdAt: string;
};

export type NotificationListQuery = PaginationQuery & {
  filter?: NotificationFilter;
};

export type NotificationListPayload = {
  notifications: UserNotification[];
  unreadCount: number;
} & PaginationMeta;

export type NotificationUnreadCountPayload = {
  unreadCount: number;
};
