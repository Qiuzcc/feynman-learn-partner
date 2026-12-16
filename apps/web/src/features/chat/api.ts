import type {
  ContextCompactResult,
  ConversationDTO,
  ConversationModelConfigInput,
  ConversationMessagesOptions,
  ConversationMessagesPage,
  ForkConversationResponse,
} from '@feynman-learn-partner/contracts'

import { request } from '@/lib/request'

export { ConversationApiError, request } from '@/lib/request'

export const CONVERSATION_MESSAGES_PAGE_SIZE = 50

export type WelcomeSuggestionsOptions = {
  threadId?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}

export async function getWelcomeSuggestions(
  resourceId: string,
  options: WelcomeSuggestionsOptions = {},
): Promise<string[]> {
  const result = await request<{ suggestions: unknown }>(
    '/suggestions/welcome',
    {
      method: 'POST',
      body: JSON.stringify({
        resourceId,
        ...(options.threadId ? { threadId: options.threadId } : {}),
      }),
      ...(options.signal ? { signal: options.signal } : {}),
    },
    options.fetchImpl,
  )
  if (
    !Array.isArray(result.suggestions) ||
    result.suggestions.some(suggestion => typeof suggestion !== 'string')
  ) {
    throw new Error('Mastra returned invalid suggestions')
  }
  return result.suggestions
}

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
  modelConfig?: ConversationModelConfigInput,
  fetchImpl?: typeof fetch,
): Promise<ConversationDTO> {
  const result = await request<{ conversation: ConversationDTO }>(
    '/conversations',
    { method: 'POST', body: JSON.stringify({ resourceId, ...(modelConfig ? { modelConfig } : {}) }) },
    fetchImpl,
  )
  return result.conversation
}

export async function updateConversationModelConfig(
  resourceId: string,
  threadId: string,
  input: ConversationModelConfigInput,
  fetchImpl?: typeof fetch,
): Promise<ConversationDTO> {
  const result = await request<{ conversation: ConversationDTO }>(
    `/conversations/${encodeURIComponent(threadId)}/model-config?resourceId=${encodeURIComponent(resourceId)}`,
    { method: 'PUT', body: JSON.stringify({ resourceId, ...input }) },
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

export async function forkConversation(
  resourceId: string,
  threadId: string,
  messageId: string,
  fetchImpl?: typeof fetch,
): Promise<ForkConversationResponse> {
  return request<ForkConversationResponse>(
    `/conversations/${encodeURIComponent(threadId)}/forks?resourceId=${encodeURIComponent(resourceId)}`,
    {
      method: 'POST',
      body: JSON.stringify({ resourceId, messageId }),
    },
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
