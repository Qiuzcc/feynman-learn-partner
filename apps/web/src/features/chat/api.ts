import type {
  ContextCompactResult,
  ContextUsage,
  ConversationDTO,
  ConversationMessagesOptions,
  ConversationMessagesPage,
} from '@mastra-demo/contracts'

import { request } from '@/lib/request'

export { ConversationApiError, request } from '@/lib/request'

export const CONVERSATION_MESSAGES_PAGE_SIZE = 50

function conversationPath(resourceId: string, threadId?: string): string {
  const resource = `resourceId=${encodeURIComponent(resourceId)}`
  return threadId === undefined
    ? `/conversations?${resource}`
    : `/conversations/${encodeURIComponent(threadId)}?${resource}`
}

export async function listConversations(
  resourceId: string,
  fetchImpl?: typeof fetch,
): Promise<ConversationDTO[]> {
  const result = await request<{ conversations: ConversationDTO[] }>(
    conversationPath(resourceId),
    { method: 'GET' },
    fetchImpl,
  )
  return result.conversations
}

export async function createConversation(
  resourceId: string,
  fetchImpl?: typeof fetch,
): Promise<ConversationDTO> {
  const result = await request<{ conversation: ConversationDTO }>(
    '/conversations',
    { method: 'POST', body: JSON.stringify({ resourceId }) },
    fetchImpl,
  )
  return result.conversation
}

export async function getConversation(
  resourceId: string,
  threadId: string,
  fetchImpl?: typeof fetch,
): Promise<ConversationDTO> {
  const result = await request<{ conversation: ConversationDTO }>(
    conversationPath(resourceId, threadId),
    { method: 'GET' },
    fetchImpl,
  )
  return result.conversation
}

export async function getConversationMessages(
  resourceId: string,
  threadId: string,
  options: ConversationMessagesOptions = {},
  fetchImpl?: typeof fetch,
): Promise<ConversationMessagesPage> {
  const params = new URLSearchParams({ resourceId })
  if (options.limit !== undefined) params.set('limit', String(options.limit))
  if (options.before !== undefined) params.set('before', options.before)

  return request<ConversationMessagesPage>(
    `/conversations/${encodeURIComponent(threadId)}/messages?${params}`,
    { method: 'GET' },
    fetchImpl,
  )
}

export async function renameConversation(
  resourceId: string,
  threadId: string,
  title: string,
  fetchImpl?: typeof fetch,
): Promise<ConversationDTO> {
  const result = await request<{ conversation: ConversationDTO }>(
    `/conversations/${encodeURIComponent(threadId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify({ resourceId, title }),
    },
    fetchImpl,
  )
  return result.conversation
}

export async function ensureAutoTitle(
  resourceId: string,
  threadId: string,
  firstUserText: string,
  fetchImpl?: typeof fetch,
): Promise<ConversationDTO> {
  const result = await request<{ conversation: ConversationDTO }>(
    `/conversations/${encodeURIComponent(threadId)}/title`,
    {
      method: 'POST',
      body: JSON.stringify({ resourceId, firstUserText }),
    },
    fetchImpl,
  )
  return result.conversation
}

export async function deleteConversation(
  resourceId: string,
  threadId: string,
  fetchImpl?: typeof fetch,
): Promise<void> {
  await request<void>(
    conversationPath(resourceId, threadId),
    { method: 'DELETE' },
    fetchImpl,
  )
}

export async function getContextUsage(
  resourceId: string,
  threadId: string,
  fetchImpl?: typeof fetch,
): Promise<ContextUsage> {
  const result = await request<{ usage: ContextUsage }>(
    `/context/usage?resourceId=${encodeURIComponent(resourceId)}&threadId=${encodeURIComponent(threadId)}`,
    { method: 'GET' },
    fetchImpl,
  )
  return result.usage
}

export async function compactContext(
  resourceId: string,
  threadId: string,
  fetchImpl?: typeof fetch,
): Promise<ContextCompactResult> {
  return request<ContextCompactResult>(
    '/context/compact',
    { method: 'POST', body: JSON.stringify({ resourceId, threadId }) },
    fetchImpl,
  )
}
