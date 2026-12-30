import {
  handlePasskeyDelete,
  handlePasskeyLoginOptions,
  handlePasskeyLoginVerify,
  handlePasskeyRegistrationOptions,
  handlePasskeyRegistrationVerify,
  handlePasskeyRename,
  handlePasskeysList,
} from './routes/passkeys';
import {
  handleAcceptPolicies,
  handleChangePassword,
  handleDeleteAccount,
  handleLogin,
  handleVerifyLogin,
  handleLogout,
  handleLogoutAll,
  handleLogoutOthers,
  handleListAccounts,
  handleSwitchAccount,
  handleMe as handleAuthMe,
  handleRegister as handleAuthRegister,
} from './routes/auth';
import {
  handleRequestEmailCode,
  handleForgotPassword,
  handleResetPassword,
  handleEmailChangeRequest,
  handleEmailConfirm,
} from './routes/email';
import {
  handleApiNotFoundRoute,
  handleNotFoundRoute,
  handleOptionsRoute,
  handleReadinessRoute,
  handleStatusRoute,
} from './routes/util';
import { handlePunishment, handleMe as handlePunishmentsMe, handleAppealSubmit, handleAppealGet } from './routes/punishments';
import {
  handleStaffPunishmentLift,
  handleStaffAppeals,
  handleStaffAppealResolve,
  handleStaffAppealDelete,
  handleStaffPunishments,
  handleStaffPasswordUpdate,
  handleStaffRoleUpdate,
  handleStaffUserTeams,
  handleStaffTeamUpdate,
  handleStaffTeamGrantCredits,
  handleStaffTeamDelete,
  handleStaffTeamMemberRole,
  handleStaffTeamMemberRemove,
  handleStaffUserCredits,
  handleStaffUserDevices,
  handleStaffUserLocations,
  handleStaffUsers,
  handleStaffUserDelete,
  handleUsersSummary,
} from './routes/staff';
import {
  handleSupportTicketsList,
  handleSupportTicketCreate,
  handleSupportTicketGet,
  handleSupportTicketUploadAttachments,
  handleSupportTicketDownloadAttachment,
  handleSupportTicketReply,
  handleSupportTicketClose,
  handleStaffTicketsSummary,
  handleStaffTicketsList,
  handleStaffTicketGet,
  handleStaffTicketUpdate,
  handleStaffTicketUploadAttachments,
  handleStaffTicketMessageCreate,
  handleStaffTicketDelete,
} from './routes/support';
import {
  handleSystemFlagsStatus,
  handleClientFlagsGet,
} from './routes/featureFlags';
import {
  handleStaffFlagsGet,
  handleStaffFlagsBaseUpdate,
  handleStaffFlagsPolicyCreate,
  handleStaffFlagsPolicyUpdate,
  handleStaffFlagsPolicyAdvance,
  handleStaffFlagsPolicyArchive,
  handleStaffFlagsPolicyRestore,
  handleStaffFlagsReorder,
  handleStaffFlagsOverride,
  handleStaffFlagsSimulate,
  handleStaffFlagsAuditGet,
  handleStaffFlagsSendEmailCode,
  handleStaffFlagsPasskeyOptions,
} from './routes/staffFeatureFlags';
import {
  handleCreateVirtualDevice,
  handleDeviceDataFill,
  handleFetchPairingToken,
  handleGetBySerial,
  handleDeviceLogs,
  handleExportDeviceLogs,
  handleExportDeviceData,
  handleDeviceUptime,
  handleDeviceGetData,
  handleDeviceQuery,
  handleQueryDevices,
  handleDeviceDeleteDataPoints,
  handleDeviceUpdate,
  handleDeviceUnlink,
  handleIngest,
  handleLink,
  handleListMine,
  handleRotateVirtualDeviceKey,
  handleUploadActivity,
  handleRequestPairing,
  handleUpload,
  handleDeviceTokensList,
  handleDeviceTokenRevoke,
} from './routes/devices';
import {
  handleQueryAssist,
  handleSavedQueriesList,
  handleSavedQueryCreate,
  handleSavedQueryDelete,
} from './routes/queries';
import { handleLocationsListMine, handleLocationCreate, handleLocationGet, handleLocationUpdate, handleLocationDelete } from './routes/locations';
import {
  handleAnnotationsList,
  handleAnnotationCreate,
  handleAnnotationUpdate,
  handleAnnotationDelete,
} from './routes/annotations';
import {
  handleSavedForecastsListMine,
  handleSavedForecastGet,
  handleSavedForecastCreate,
  handleSavedForecastUpdate,
  handleSavedForecastDelete,
  handleForecastPresetsList,
  handleForecastPresetCreate,
  handleForecastPresetDelete,
  handleForecastRulesList,
  handleForecastRuleCreate,
  handleForecastRuleDelete,
} from './routes/forecasts';
import {
  handleAlertsList,
  handleAlertCreate,
  handleAlertUpdate,
  handleAlertDelete,
  handleTestDeviceAlert,
} from './routes/alerts';
import {
  handleIntegrationsListMine,
  handleIntegrationCreate,
  handleIntegrationGet,
  handleIntegrationUpdate,
  handleIntegrationDelete,
  handleIntegrationTest,
  handleSmsUsageGet,
  handleSmsSendCode,
  handleSmsVerifyCode,
} from './routes/integrations';
import { handleAvatarDelete, handleAvatarGet, handleAvatarUpload } from './routes/avatars';
import { handleUserByUuid, handleMe as handleUsersMe, handleUsernameChange } from './routes/users';
import { handleCreditsMe, handleCreditsTransactions, handleCreditsCheckout } from './routes/credits';
import {
  handleAssistantChatCreate,
  handleAssistantChatMove,
  handleAssistantChatRename,
  handleAssistantChatUndo,
  handleAssistantDeleteChat,
  handleAssistantFolderCreate,
  handleAssistantFolderDelete,
  handleAssistantFolderRename,
  handleAssistantFoldersReorder,
  handleAssistantMessageFeedback,
  handleAssistantPreferencesUpdate,
  handleAssistantSelectionUpdate,
  handleGetState as handleAssistantGetState,
} from './routes/assistant';
import { handleAssistantAttachmentUpload } from './routes/assistantAttachments';
import {
  handleAssistantMemoriesGet,
  handleAssistantMemoryCreate,
  handleAssistantMemoryDelete,
  handleAssistantMemoryUpdate,
} from './routes/assistantMemories';
import {
  handleAssistantAutomationCreate,
  handleAssistantAutomationDelete,
  handleAssistantAutomationsGet,
  handleAssistantAutomationRunNow,
  handleAssistantAutomationUpdate,
} from './routes/assistantAutomations';
import {
  handleReportsList,
  handleReportCreate,
  handleReportUpdate,
  handleReportDelete,
  handleReportSendNow,
  handleReportPreviewPdf,
} from './routes/reports';
import { handleAssistantSuggestionGet } from './routes/assistantSuggestion';
import { handleStripeWebhook } from './routes/subscriptions';
import { handleGetPolicies, handlePublishPolicies } from './routes/policies';
import {
  handleTeamStats,
  handleTeamMe,
  handleTeamUpdate,
  handleTeamDelete,
  handleTeamMembersList,
  handleTeamMemberAdd,
  handleTeamMemberRoleUpdate,
  handleTeamMemberRemove,
  handleTeamAuditLogs,
  handleTeamInvitesList,
  handleTeamInviteRevoke,
  handleTeamInviteAccept,
  handlePendingTeamInvites,
  handleListMyTeams,
  handleSwitchTeam,
  handleCreateTeam,
  handleTeamSubscription,
  handleTeamSubscriptionCheckout,
  handleTeamPlanFree,
  handleTeamSubscriptionPortal,
} from './routes/teams';
import { handleListMine as handleSessionsListMine, handleRevoke as handleSessionRevoke } from './routes/sessions';
import {
  handleList as handleNotificationsList,
  handleUnreadCount as handleNotificationsUnreadCount,
  handleMarkRead as handleNotificationMarkRead,
  handleMarkAllRead as handleNotificationsMarkAllRead,
  handleGetNotificationPreferences,
  handleUpdateNotificationPreferences,
  handleGetPushPublicKey,
  handleSubscribePush,
  handleUnsubscribePush,
  handleSendTestPush,
} from './routes/notifications';
import {
  handleCountries,
  handleCountryUpdate,
  handleMe as handleProfileMe,
  handleProfileEdit,
} from './routes/profile';
import { handleDomainChallenge, handleDomainVerify, handleDomainReverify } from './routes/profileDomain';
import {
  handleOAuthAuthorizationServerMetadata,
  handleOAuthProtectedResourceMetadata,
  handleOAuthRegister,
  handleOAuthAuthorize,
  handleOAuthConsentDetails,
  handleOAuthConsentApprove,
  handleOAuthToken,
  handleOAuthRevoke,
} from './routes/oauth';
import {
  handleMcpRequest,
  handleTeamMcpGet,
  handleTeamMcpUpdate,
  handleTeamMcpGrantRevoke,
  handleTeamMcpGrantsRevokeAll,
} from './routes/mcp';
import { buildOpenApiDocument } from './openapi';
import {
  API_VERSION_PREFIX,
  LEGACY_API_TEMPLATE,
  UNMATCHED_API_TEMPLATE,
} from './version';
import type { ResolvedRoute, RouteDefinition, RouteHandler, RouteParams } from './types';

type RouteMatch = {
  template: string;
  params: RouteParams;
  handle: RouteHandler;
};

const VERSION_PREFIX = API_VERSION_PREFIX;

const ROUTES: readonly RouteDefinition[] = [
  { method: 'GET', path: '/api/status', handle: handleStatusRoute },
  { method: 'GET', path: '/api/system/flags', handle: handleSystemFlagsStatus },
  { method: 'GET', path: '/api/flags', handle: handleClientFlagsGet },
  { method: 'GET', path: '/api/ready', handle: handleReadinessRoute },
  {
    method: 'GET',
    path: '/api/openapi.json',
    handle: () => Response.json(buildOpenApiDocument(ROUTES), { headers: { 'content-type': 'application/json; charset=utf-8' } }),
  },

  { method: 'POST', path: '/api/auth/register', handle: handleAuthRegister },
  { method: 'POST', path: '/api/auth/login', handle: handleLogin },
  { method: 'POST', path: '/api/auth/login/verify', handle: handleVerifyLogin },
  { method: 'GET', path: '/api/auth/me', handle: handleAuthMe },
  { method: 'POST', path: '/api/auth/logout', handle: handleLogout },
  { method: 'POST', path: '/api/auth/logout-all', handle: handleLogoutAll },
  { method: 'POST', path: '/api/auth/logout-others', handle: handleLogoutOthers },
  { method: 'GET', path: '/api/auth/accounts', handle: handleListAccounts },
  { method: 'POST', path: '/api/auth/accounts/switch', handle: handleSwitchAccount },
  { method: 'POST', path: '/api/auth/policies/accept', handle: handleAcceptPolicies },
  { method: 'POST', path: '/api/auth/password', handle: handleChangePassword },
  { method: 'DELETE', path: '/api/auth/account', handle: handleDeleteAccount },
  { method: 'GET', path: '/api/auth/passkeys', handle: handlePasskeysList },
  { method: 'POST', path: '/api/auth/passkeys/register/options', handle: handlePasskeyRegistrationOptions },
  { method: 'POST', path: '/api/auth/passkeys/register/verify', handle: handlePasskeyRegistrationVerify },
  { method: 'PATCH', path: '/api/auth/passkeys/:id', handle: handlePasskeyRename },
  { method: 'DELETE', path: '/api/auth/passkeys/:id', handle: handlePasskeyDelete },
  { method: 'POST', path: '/api/auth/passkeys/login/options', handle: handlePasskeyLoginOptions },
  { method: 'POST', path: '/api/auth/passkeys/login/verify', handle: handlePasskeyLoginVerify },

  { method: 'POST', path: '/api/auth/email/code', handle: handleRequestEmailCode },
  { method: 'POST', path: '/api/auth/password/forgot', handle: handleForgotPassword },
  { method: 'POST', path: '/api/auth/password/reset', handle: handleResetPassword },
  { method: 'POST', path: '/api/auth/email/change', handle: handleEmailChangeRequest },
  { method: 'POST', path: '/api/auth/email/confirm', handle: handleEmailConfirm },

  { method: 'GET', path: '/api/users/me', handle: handleUsersMe },
  { method: 'GET', path: '/api/credits/me', handle: handleCreditsMe },
  { method: 'GET', path: '/api/credits/transactions', handle: handleCreditsTransactions },
  { method: 'POST', path: '/api/credits/checkout', handle: handleCreditsCheckout },
  { method: 'GET', path: '/api/assistant', handle: handleAssistantGetState },
  { method: 'PATCH', path: '/api/assistant/preferences', handle: handleAssistantPreferencesUpdate },
  { method: 'PATCH', path: '/api/assistant/selection', handle: handleAssistantSelectionUpdate },
  { method: 'POST', path: '/api/assistant/folders', handle: handleAssistantFolderCreate },
  { method: 'POST', path: '/api/assistant/folders/reorder', handle: handleAssistantFoldersReorder },
  { method: 'PATCH', path: '/api/assistant/folders/:id', handle: handleAssistantFolderRename },
  { method: 'DELETE', path: '/api/assistant/folders/:id', handle: handleAssistantFolderDelete },
  { method: 'POST', path: '/api/assistant/chats', handle: handleAssistantChatCreate },
  { method: 'PATCH', path: '/api/assistant/chats/:id', handle: handleAssistantChatRename },
  { method: 'DELETE', path: '/api/assistant/chats/:id', handle: handleAssistantDeleteChat },
  { method: 'POST', path: '/api/assistant/chats/:id/move', handle: handleAssistantChatMove },
  { method: 'POST', path: '/api/assistant/chats/:id/undo', handle: handleAssistantChatUndo },
  { method: 'PATCH', path: '/api/assistant/chats/:id/messages/:messageId/feedback', handle: handleAssistantMessageFeedback },
  { method: 'POST', path: '/api/assistant/attachments', handle: handleAssistantAttachmentUpload },
  { method: 'GET', path: '/api/assistant/suggestion', handle: handleAssistantSuggestionGet },
  { method: 'GET', path: '/api/assistant/memories', handle: handleAssistantMemoriesGet },
  { method: 'POST', path: '/api/assistant/memories', handle: handleAssistantMemoryCreate },
  { method: 'PATCH', path: '/api/assistant/memories/:id', handle: handleAssistantMemoryUpdate },
  { method: 'DELETE', path: '/api/assistant/memories/:id', handle: handleAssistantMemoryDelete },
  { method: 'GET', path: '/api/assistant/automations', handle: handleAssistantAutomationsGet },
  { method: 'POST', path: '/api/assistant/automations', handle: handleAssistantAutomationCreate },
  { method: 'PATCH', path: '/api/assistant/automations/:id', handle: handleAssistantAutomationUpdate },
  { method: 'DELETE', path: '/api/assistant/automations/:id', handle: handleAssistantAutomationDelete },
  { method: 'POST', path: '/api/assistant/automations/:id/run', handle: handleAssistantAutomationRunNow },
  { method: 'GET', path: '/api/reports', handle: handleReportsList },
  { method: 'POST', path: '/api/reports', handle: handleReportCreate },
  { method: 'PATCH', path: '/api/reports/:id', handle: handleReportUpdate },
  { method: 'DELETE', path: '/api/reports/:id', handle: handleReportDelete },
  { method: 'POST', path: '/api/reports/:id/send-now', handle: handleReportSendNow },
  { method: 'GET', path: '/api/reports/:id/preview', handle: handleReportPreviewPdf },
  { method: 'GET', path: '/api/users/:uuid', handle: handleUserByUuid },
  { method: 'PATCH', path: '/api/users/me/username', handle: handleUsernameChange },

  { method: 'GET', path: '/api/avatars/:uuid', handle: handleAvatarGet },

  { method: 'POST', path: '/api/subscriptions/stripe/webhook', handle: handleStripeWebhook },
  { method: 'GET', path: '/api/policies', handle: handleGetPolicies },
  { method: 'POST', path: '/api/policies/publish', handle: handlePublishPolicies },

  { method: 'GET', path: '/api/team', handle: handleTeamMe },
  { method: 'GET', path: '/api/team/me', handle: handleTeamMe },
  { method: 'GET', path: '/api/teams', handle: handleTeamMe },
  { method: 'GET', path: '/api/teams/mine', handle: handleListMyTeams },
  { method: 'POST', path: '/api/teams/switch', handle: handleSwitchTeam },
  { method: 'POST', path: '/api/teams/create', handle: handleCreateTeam },
  { method: 'GET', path: '/api/team/subscription', handle: handleTeamSubscription },
  { method: 'POST', path: '/api/team/subscription/checkout', handle: handleTeamSubscriptionCheckout },
  { method: 'POST', path: '/api/team/subscription/free', handle: handleTeamPlanFree },
  { method: 'POST', path: '/api/team/subscription/portal', handle: handleTeamSubscriptionPortal },
  { method: 'GET', path: '/api/teams/me', handle: handleTeamMe },
  { method: 'PATCH', path: '/api/team', handle: handleTeamUpdate },
  { method: 'PATCH', path: '/api/teams', handle: handleTeamUpdate },
  { method: 'DELETE', path: '/api/teams', handle: handleTeamDelete },
  { method: 'GET', path: '/api/team/members', handle: handleTeamMembersList },
  { method: 'GET', path: '/api/teams/members', handle: handleTeamMembersList },
  { method: 'POST', path: '/api/team/members', handle: handleTeamMemberAdd },
  { method: 'POST', path: '/api/teams/members', handle: handleTeamMemberAdd },
  { method: 'PATCH', path: '/api/team/members/:uuid', handle: handleTeamMemberRoleUpdate },
  { method: 'PATCH', path: '/api/teams/members/:uuid', handle: handleTeamMemberRoleUpdate },
  { method: 'PATCH', path: '/api/team/members/:uuid/role', handle: handleTeamMemberRoleUpdate },
  { method: 'PATCH', path: '/api/teams/members/:uuid/role', handle: handleTeamMemberRoleUpdate },
  { method: 'DELETE', path: '/api/team/members/:uuid', handle: handleTeamMemberRemove },
  { method: 'DELETE', path: '/api/teams/members/:uuid', handle: handleTeamMemberRemove },
  { method: 'GET', path: '/api/team/stats', handle: handleTeamStats },
  { method: 'GET', path: '/api/teams/stats', handle: handleTeamStats },
  { method: 'GET', path: '/api/team/audit', handle: handleTeamAuditLogs },
  { method: 'GET', path: '/api/teams/audit', handle: handleTeamAuditLogs },
  { method: 'GET', path: '/api/team/audit-logs', handle: handleTeamAuditLogs },
  { method: 'GET', path: '/api/teams/audit-logs', handle: handleTeamAuditLogs },
  { method: 'GET', path: '/api/team/logs', handle: handleTeamAuditLogs },
  { method: 'GET', path: '/api/teams/logs', handle: handleTeamAuditLogs },

  { method: 'GET', path: '/api/team/invites', handle: handleTeamInvitesList },
  { method: 'GET', path: '/api/teams/invites', handle: handleTeamInvitesList },
  { method: 'DELETE', path: '/api/team/invites/:id', handle: handleTeamInviteRevoke },
  { method: 'DELETE', path: '/api/teams/invites/:id', handle: handleTeamInviteRevoke },
  { method: 'POST', path: '/api/team/invites/accept', handle: handleTeamInviteAccept },
  { method: 'POST', path: '/api/teams/invites/accept', handle: handleTeamInviteAccept },
  { method: 'GET', path: '/api/team/invites/pending', handle: handlePendingTeamInvites },
  { method: 'GET', path: '/api/teams/invites/pending', handle: handlePendingTeamInvites },

  { method: 'GET', path: '/api/sessions', handle: handleSessionsListMine },
  { method: 'DELETE', path: '/api/sessions/:id', handle: handleSessionRevoke },

  { method: 'GET', path: '/api/notifications', handle: handleNotificationsList },
  { method: 'GET', path: '/api/notifications/unread-count', handle: handleNotificationsUnreadCount },
  { method: 'POST', path: '/api/notifications/read-all', handle: handleNotificationsMarkAllRead },
  { method: 'GET', path: '/api/notifications/preferences', handle: handleGetNotificationPreferences },
  { method: 'PATCH', path: '/api/notifications/preferences', handle: handleUpdateNotificationPreferences },
  { method: 'GET', path: '/api/notifications/push/public-key', handle: handleGetPushPublicKey },
  { method: 'POST', path: '/api/notifications/push/subscribe', handle: handleSubscribePush },
  { method: 'DELETE', path: '/api/notifications/push/subscribe', handle: handleUnsubscribePush },
  { method: 'POST', path: '/api/notifications/push/test', handle: handleSendTestPush },
  { method: 'POST', path: '/api/notifications/:id/read', handle: handleNotificationMarkRead },

  { method: 'GET', path: '/api/punishments/me', handle: handlePunishmentsMe },
  { method: 'GET', path: '/api/punishments/:id', handle: handlePunishment },
  { method: 'GET', path: '/api/punishments/:id/appeal', handle: handleAppealGet },
  { method: 'POST', path: '/api/punishments/:id/appeal', handle: handleAppealSubmit },

  { method: 'POST', path: '/api/devices/pair', handle: handleRequestPairing },
  { method: 'GET', path: '/api/devices/pair/:code', handle: handleFetchPairingToken },
  { method: 'POST', path: '/api/devices/link', handle: handleLink },
  { method: 'POST', path: '/api/devices/virtual', handle: handleCreateVirtualDevice },
  { method: 'POST', path: '/api/devices/:serial/virtual/rotate-key', handle: handleRotateVirtualDeviceKey },
  { method: 'POST', path: '/api/ingest', handle: handleIngest },
  { method: 'POST', path: '/api/devices/data', handle: handleUpload },
  { method: 'GET', path: '/api/devices', handle: handleListMine },
  { method: 'GET', path: '/api/devices/mine', handle: handleListMine },
  { method: 'GET', path: '/api/devices/activity', handle: handleUploadActivity },
  { method: 'POST', path: '/api/devices/query', handle: handleQueryDevices },
  { method: 'POST', path: '/api/queries/assist', handle: handleQueryAssist },
  { method: 'GET', path: '/api/queries/saved', handle: handleSavedQueriesList },
  { method: 'POST', path: '/api/queries/saved', handle: handleSavedQueryCreate },
  { method: 'DELETE', path: '/api/queries/saved/:id', handle: handleSavedQueryDelete },
  { method: 'GET', path: '/api/devices/:serial/data', handle: handleDeviceGetData },
  { method: 'GET', path: '/api/devices/:serial/data/export', handle: handleExportDeviceData },
  { method: 'POST', path: '/api/devices/:serial/data/fill', handle: handleDeviceDataFill },
  { method: 'POST', path: '/api/devices/:serial/query', handle: handleDeviceQuery },
  { method: 'GET', path: '/api/devices/:serial/alerts', handle: handleAlertsList },
  { method: 'POST', path: '/api/devices/:serial/alerts', handle: handleAlertCreate },
  { method: 'PATCH', path: '/api/devices/:serial/alerts/:id', handle: handleAlertUpdate },
  { method: 'DELETE', path: '/api/devices/:serial/alerts/:id', handle: handleAlertDelete },
  { method: 'POST', path: '/api/devices/:serial/alerts/:id/test', handle: handleTestDeviceAlert },
  { method: 'DELETE', path: '/api/devices/:serial/data', handle: handleDeviceDeleteDataPoints },
  { method: 'GET', path: '/api/devices/:serial/tokens', handle: handleDeviceTokensList },
  { method: 'GET', path: '/api/devices/:serial/upload-tokens', handle: handleDeviceTokensList },
  { method: 'DELETE', path: '/api/devices/:serial/tokens/:id', handle: handleDeviceTokenRevoke },
  { method: 'DELETE', path: '/api/devices/:serial/upload-tokens/:id', handle: handleDeviceTokenRevoke },
  { method: 'GET', path: '/api/devices/:serial', handle: handleGetBySerial },
  { method: 'GET', path: '/api/devices/:serial/uptime', handle: handleDeviceUptime },
  { method: 'GET', path: '/api/devices/:serial/logs', handle: handleDeviceLogs },
  { method: 'GET', path: '/api/devices/:serial/logs/export', handle: handleExportDeviceLogs },
  { method: 'PATCH', path: '/api/devices/:serial', handle: handleDeviceUpdate },
  { method: 'PUT', path: '/api/devices/:serial', handle: handleDeviceUpdate },
  { method: 'DELETE', path: '/api/devices/:serial', handle: handleDeviceUnlink },
  { method: 'POST', path: '/api/devices/:serial/unlink', handle: handleDeviceUnlink },

  { method: 'GET', path: '/api/locations', handle: handleLocationsListMine },
  { method: 'POST', path: '/api/locations', handle: handleLocationCreate },
  { method: 'GET', path: '/api/locations/:id', handle: handleLocationGet },
  { method: 'PATCH', path: '/api/locations/:id', handle: handleLocationUpdate },
  { method: 'DELETE', path: '/api/locations/:id', handle: handleLocationDelete },

  { method: 'GET', path: '/api/annotations', handle: handleAnnotationsList },
  { method: 'POST', path: '/api/annotations', handle: handleAnnotationCreate },
  { method: 'PATCH', path: '/api/annotations/:id', handle: handleAnnotationUpdate },
  { method: 'DELETE', path: '/api/annotations/:id', handle: handleAnnotationDelete },

  { method: 'GET', path: '/api/forecasts', handle: handleSavedForecastsListMine },
  { method: 'POST', path: '/api/forecasts', handle: handleSavedForecastCreate },
  { method: 'GET', path: '/api/forecasts/presets', handle: handleForecastPresetsList },
  { method: 'POST', path: '/api/forecasts/presets', handle: handleForecastPresetCreate },
  { method: 'DELETE', path: '/api/forecasts/presets/:id', handle: handleForecastPresetDelete },
  { method: 'GET', path: '/api/forecasts/rules', handle: handleForecastRulesList },
  { method: 'POST', path: '/api/forecasts/rules', handle: handleForecastRuleCreate },
  { method: 'DELETE', path: '/api/forecasts/rules/:id', handle: handleForecastRuleDelete },
  { method: 'GET', path: '/api/forecasts/:id', handle: handleSavedForecastGet },
  { method: 'PATCH', path: '/api/forecasts/:id', handle: handleSavedForecastUpdate },
  { method: 'DELETE', path: '/api/forecasts/:id', handle: handleSavedForecastDelete },

  { method: 'GET', path: '/api/integrations', handle: handleIntegrationsListMine },
  { method: 'POST', path: '/api/integrations', handle: handleIntegrationCreate },
  { method: 'GET', path: '/api/integrations/sms/usage', handle: handleSmsUsageGet },
  { method: 'GET', path: '/api/integrations/:id', handle: handleIntegrationGet },
  { method: 'PATCH', path: '/api/integrations/:id', handle: handleIntegrationUpdate },
  { method: 'DELETE', path: '/api/integrations/:id', handle: handleIntegrationDelete },
  { method: 'POST', path: '/api/integrations/:id/test', handle: handleIntegrationTest },
  { method: 'POST', path: '/api/integrations/:id/sms/send-code', handle: handleSmsSendCode },
  { method: 'POST', path: '/api/integrations/:id/sms/verify', handle: handleSmsVerifyCode },

  { method: 'GET', path: '/api/profile/me', handle: handleProfileMe },
  { method: 'GET', path: '/api/profile/countries', handle: handleCountries },
  { method: 'PATCH', path: '/api/profile/country', handle: handleCountryUpdate },
  { method: 'PATCH', path: '/api/profile/:uuid', handle: handleProfileEdit },
  { method: 'POST', path: '/api/profile/avatar', handle: handleAvatarUpload },
  { method: 'DELETE', path: '/api/profile/avatar', handle: handleAvatarDelete },

  { method: 'POST', path: '/api/profile/domain-challenge', handle: handleDomainChallenge },
  { method: 'POST', path: '/api/profile/domain-verify', handle: handleDomainVerify },
  { method: 'POST', path: '/api/profile/domain-reverify', handle: handleDomainReverify },

  { method: 'GET', path: '/api/staff/summary', handle: handleUsersSummary },
  { method: 'GET', path: '/api/staff/users', handle: handleStaffUsers },
  { method: 'DELETE', path: '/api/staff/users/:uuid', handle: handleStaffUserDelete },
  { method: 'GET', path: '/api/staff/users/:uuid/teams', handle: handleStaffUserTeams },
  { method: 'GET', path: '/api/staff/users/:uuid/credits', handle: handleStaffUserCredits },
  { method: 'GET', path: '/api/staff/users/:uuid/devices', handle: handleStaffUserDevices },
  { method: 'GET', path: '/api/staff/users/:uuid/locations', handle: handleStaffUserLocations },
  { method: 'PATCH', path: '/api/staff/teams/:id', handle: handleStaffTeamUpdate },
  { method: 'POST', path: '/api/staff/teams/:id/credits/grant', handle: handleStaffTeamGrantCredits },
  { method: 'DELETE', path: '/api/staff/teams/:id', handle: handleStaffTeamDelete },
  { method: 'PATCH', path: '/api/staff/teams/:id/members/:uuid/role', handle: handleStaffTeamMemberRole },
  { method: 'DELETE', path: '/api/staff/teams/:id/members/:uuid', handle: handleStaffTeamMemberRemove },
  { method: 'POST', path: '/api/staff/role/:uuid', handle: handleStaffRoleUpdate },
  { method: 'POST', path: '/api/staff/password/:uuid', handle: handleStaffPasswordUpdate },
  { method: 'POST', path: '/api/staff/punishments/:id/lift', handle: handleStaffPunishmentLift },
  { method: 'GET', path: '/api/staff/punishments', handle: handleStaffPunishments },
  { method: 'POST', path: '/api/staff/punishments', handle: handleStaffPunishments },
  { method: 'GET', path: '/api/staff/appeals', handle: handleStaffAppeals },
  { method: 'POST', path: '/api/staff/appeals/:id/resolve', handle: handleStaffAppealResolve },
  { method: 'DELETE', path: '/api/staff/appeals/:id', handle: handleStaffAppealDelete },
  { method: 'GET', path: '/api/support/tickets', handle: handleSupportTicketsList },
  { method: 'POST', path: '/api/support/tickets', handle: handleSupportTicketCreate },
  { method: 'GET', path: '/api/support/tickets/:id', handle: handleSupportTicketGet },
  { method: 'POST', path: '/api/support/tickets/:id/messages', handle: handleSupportTicketReply },
  { method: 'POST', path: '/api/support/tickets/:id/close', handle: handleSupportTicketClose },
  { method: 'POST', path: '/api/support/tickets/:id/attachments', handle: handleSupportTicketUploadAttachments },
  { method: 'GET', path: '/api/support/tickets/:id/attachments/:attachmentId', handle: handleSupportTicketDownloadAttachment },
  { method: 'GET', path: '/api/staff/tickets/summary', handle: handleStaffTicketsSummary },
  { method: 'GET', path: '/api/staff/tickets', handle: handleStaffTicketsList },
  { method: 'GET', path: '/api/staff/tickets/:id', handle: handleStaffTicketGet },
  { method: 'PATCH', path: '/api/staff/tickets/:id', handle: handleStaffTicketUpdate },
  { method: 'POST', path: '/api/staff/tickets/:id/messages', handle: handleStaffTicketMessageCreate },
  { method: 'POST', path: '/api/staff/tickets/:id/attachments', handle: handleStaffTicketUploadAttachments },
  { method: 'DELETE', path: '/api/staff/tickets/:id', handle: handleStaffTicketDelete },
  { method: 'GET', path: '/api/staff/flags', handle: handleStaffFlagsGet },
  { method: 'PATCH', path: '/api/staff/flags/base', handle: handleStaffFlagsBaseUpdate },
  { method: 'POST', path: '/api/staff/flags/policies', handle: handleStaffFlagsPolicyCreate },
  { method: 'POST', path: '/api/staff/flags/policies/reorder', handle: handleStaffFlagsReorder },
  { method: 'PATCH', path: '/api/staff/flags/policies/:id', handle: handleStaffFlagsPolicyUpdate },
  { method: 'POST', path: '/api/staff/flags/policies/:id/advance', handle: handleStaffFlagsPolicyAdvance },
  { method: 'POST', path: '/api/staff/flags/policies/:id/archive', handle: handleStaffFlagsPolicyArchive },
  { method: 'POST', path: '/api/staff/flags/policies/:id/restore', handle: handleStaffFlagsPolicyRestore },
  { method: 'POST', path: '/api/staff/flags/override', handle: handleStaffFlagsOverride },
  { method: 'POST', path: '/api/staff/flags/simulate', handle: handleStaffFlagsSimulate },
  { method: 'GET', path: '/api/staff/flags/audit', handle: handleStaffFlagsAuditGet },
  { method: 'POST', path: '/api/staff/flags/verify/email', handle: handleStaffFlagsSendEmailCode },
  { method: 'POST', path: '/api/staff/flags/verify/passkey/options', handle: handleStaffFlagsPasskeyOptions },
  { method: 'GET', path: '/api/oauth/consent', handle: handleOAuthConsentDetails },
  { method: 'POST', path: '/api/oauth/consent', handle: handleOAuthConsentApprove },
  { method: 'GET', path: '/api/team/mcp', handle: handleTeamMcpGet },
  { method: 'PATCH', path: '/api/team/mcp', handle: handleTeamMcpUpdate },
  { method: 'DELETE', path: '/api/team/mcp/grants', handle: handleTeamMcpGrantsRevokeAll },
  { method: 'DELETE', path: '/api/team/mcp/grants/:id', handle: handleTeamMcpGrantRevoke },
  { method: 'POST', path: '/mcp/:urlKey', handle: handleMcpRequest },
  { method: 'GET', path: '/mcp/:urlKey', handle: handleMcpRequest },
  { method: 'DELETE', path: '/mcp/:urlKey', handle: handleMcpRequest },
  { method: 'POST', path: '/oauth/register', handle: handleOAuthRegister },
  { method: 'GET', path: '/oauth/authorize', handle: handleOAuthAuthorize },
  { method: 'POST', path: '/oauth/token', handle: handleOAuthToken },
  { method: 'POST', path: '/oauth/revoke', handle: handleOAuthRevoke },
  { method: 'GET', path: '/.well-known/oauth-authorization-server', handle: handleOAuthAuthorizationServerMetadata },
  { method: 'GET', path: '/.well-known/oauth-protected-resource', handle: handleOAuthProtectedResourceMetadata },
  { method: 'GET', path: '/.well-known/oauth-protected-resource/mcp/:urlKey', handle: handleOAuthProtectedResourceMetadata },
];

const UNMATCHED_ROOT_TEMPLATE = '/other';

export function cleanPathname(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith('/')) {
    return pathname.slice(0, -1);
  }
  return pathname;
}

/** True for paths under the only supported API version. */
export function isVersionedApiPath(pathname: string): boolean {
  const clean = cleanPathname(pathname);
  return clean === VERSION_PREFIX || clean.startsWith(`${VERSION_PREFIX}/`);
}

/** True for any /api path, including removed versions and unversioned aliases. */
export function isLegacyApiPath(pathname: string): boolean {
  const clean = cleanPathname(pathname);
  return clean === '/api' || clean.startsWith('/api/');
}

/** Maps /api/v1/... onto the internal route templates. Unversioned paths are
 * deliberately left unchanged so they cannot match any registered route. */
export function normalizeApiPath(pathname: string): string {
  const clean = cleanPathname(pathname);
  if (clean === VERSION_PREFIX) return '/api';
  if (clean.startsWith(`${VERSION_PREFIX}/`)) return `/api${clean.slice(VERSION_PREFIX.length)}`;
  return clean;
}

function countParams(path: string): number {
  return path.split('/').filter((segment) => segment.startsWith(':')).length;
}

type CompiledRoute = RouteDefinition & {
  segments: readonly string[];
  params: number;
  declarationOrder: number;
};

const COMPILED_ROUTES: readonly CompiledRoute[] = ROUTES.map((route, declarationOrder) => ({
  ...route,
  segments: route.path.split('/'),
  params: countParams(route.path),
  declarationOrder,
}));

// Dynamic routes are checked from most specific to least specific. This keeps
// literal routes such as `/notifications/unread-count` ahead of parameterized
// routes such as `/notifications/:id`, without maintaining separate indexes.
const SORTED_ROUTES = [...COMPILED_ROUTES].sort((a, b) => {
  if (a.params !== b.params) return a.params - b.params;

  const aLiterals = a.segments.filter((segment) => !segment.startsWith(':')).length;
  const bLiterals = b.segments.filter((segment) => !segment.startsWith(':')).length;
  if (aLiterals !== bLiterals) return bLiterals - aLiterals;

  return a.declarationOrder - b.declarationOrder;
});

function matchPath(patternSegments: readonly string[], pathSegments: string[]): RouteParams | null {
  const params: RouteParams = {};

  for (let index = 0; index < patternSegments.length; index += 1) {
    const patternSegment = patternSegments[index] ?? '';
    const pathSegment = pathSegments[index] ?? '';

    if (patternSegment.startsWith(':')) {
      if (!pathSegment) {
        return null;
      }
      params[patternSegment.slice(1)] = pathSegment;
    } else if (patternSegment !== pathSegment) {
      return null;
    }
  }

  return params;
}

function matchCanonicalRoute(method: string, pathname: string): RouteMatch | null {
  const pathSegments = pathname.split('/');

  for (const route of SORTED_ROUTES) {
    if (route.method !== method) continue;
    if (route.segments.length !== pathSegments.length) continue;

    const params = matchPath(route.segments, pathSegments);
    if (params) {
      return { template: route.path, params, handle: route.handle };
    }
  }

  return null;
}

export function matchRoute(method: string, pathname: string): RouteMatch | null {
  if (isLegacyApiPath(pathname) && !isVersionedApiPath(pathname)) return null;
  return matchCanonicalRoute(method, normalizeApiPath(pathname));
}

export function resolveRoute(request: Request): ResolvedRoute {
  const pathname = cleanPathname(new URL(request.url).pathname);
  const legacyApi = isLegacyApiPath(pathname);
  const versionedApi = isVersionedApiPath(pathname);
  const oauthOrMcp =
    pathname.startsWith('/.well-known/oauth-') ||
    pathname.startsWith('/oauth/') ||
    pathname.startsWith('/mcp/');

  if (request.method === 'OPTIONS' && (versionedApi || legacyApi || oauthOrMcp)) {
    return { template: UNMATCHED_API_TEMPLATE, dispatch: () => handleOptionsRoute(request) };
  }

  // Removed unversioned aliases and unknown versions get a JSON 404 so API
  // clients get a useful signal instead of the SPA's plain-text not-found.
  if (legacyApi && !versionedApi) {
    return { template: LEGACY_API_TEMPLATE, dispatch: () => handleApiNotFoundRoute(request) };
  }

  const match = matchCanonicalRoute(request.method, normalizeApiPath(pathname));

  if (match) {
    return { template: match.template, dispatch: () => match.handle(request, match.params) };
  }

  return {
    template: versionedApi ? UNMATCHED_API_TEMPLATE : UNMATCHED_ROOT_TEMPLATE,
    dispatch: () => (versionedApi ? handleApiNotFoundRoute(request) : handleNotFoundRoute(request)),
  };
}
