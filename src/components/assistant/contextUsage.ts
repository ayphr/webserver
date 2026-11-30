import {
  ASSISTANT_CONTEXT_RECENT_MESSAGES,
  planAssistantContext,
  type AssistantChat,
  type AssistantContextUsage,
  type AssistantMessage,
  type AssistantVariant,
} from '@common';

type FallbackContextUsageInput = {
  chat?: AssistantChat;
  messages: readonly AssistantMessage[];
  chatId: string | null;
  variant: AssistantVariant;
};

export function buildFallbackContextUsage({
  chat,
  messages,
  chatId,
  variant,
}: FallbackContextUsageInput): AssistantContextUsage | undefined {
  let chatForPlan: AssistantChat | undefined;

  if (chat) {
    chatForPlan = { ...chat, messages: [...messages] };
  } else if (chatId !== null || messages.length > 0) {
    chatForPlan = {
      id: chatId ?? 'new',
      title: '',
      folderId: null,
      mode: 'chat',
      messages: [...messages],
      createdAt: 0,
      updatedAt: 0,
    };
  }

  if (!chatForPlan) return undefined;

  return planAssistantContext({ chat: chatForPlan, variant }).usage;
}

type CompactAvailabilityInput = {
  chat?: AssistantChat;
  messages: readonly AssistantMessage[];
};

export function getCompactDisabledReason({
  chat,
  messages,
}: CompactAvailabilityInput): string | null {
  const compactedThrough = chat?.compactedThroughMessageId ?? 0;
  const activeMessages = messages.filter((message) => message.id > compactedThrough);
  return activeMessages.length > ASSISTANT_CONTEXT_RECENT_MESSAGES ? null : 'Nothing to compact yet';
}
