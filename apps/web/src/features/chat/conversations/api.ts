import type {
  ContextCompactResult,
  ContextUsage,
  ConversationDTO,
  ConversationModelConfigInput,
  ConversationMessagesOptions,
  ConversationMessagesPage,
  ForkConversationResponse,
} from '@feynman-learn-partner/contracts'

import { request } from '@/lib/http/request'
import type { Scope } from '@/lib/workspace'
import { workspaceFetch } from '@/lib/http/workspace-fetch'

export { ConversationApiError, request } from '@/lib/http/request'

export const CONVERSATION_MESSAGES_PAGE_SIZE = 50

async function chatRequest<T>(
  scope: Scope,
  path: string,
  init: RequestInit,
  fetchImpl?: typeof fetch,
): Promise<T> {
  const result = await request<T>(
    path,
    init,
    workspaceFetch(scope, fetchImpl),
    scope.origin,
  )
  scope.signal.throwIfAborted()
  return result
}

export type WelcomeSuggestionsOptions = {
  threadId?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}

export async function getWelcomeSuggestions(
  scope: Scope,
  options: WelcomeSuggestionsOptions = {},
): Promise<string[]> {
  const result = await chatRequest<{ suggestions: unknown }>(
    scope,
    '/suggestions/welcome',
    {
      method: 'POST',
      body: JSON.stringify(
        options.threadId ? { threadId: options.threadId } : {},
      ),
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

function conversationPath(threadId: string): string {
  return `/conversations/${encodeURIComponent(threadId)}`
}

export async function listConversations(
  scope: Scope,
  fetchImpl?: typeof fetch,
): Promise<ConversationDTO[]> {
  const result = await chatRequest<{ conversations: ConversationDTO[] }>(
    scope,
    '/conversations',
    { method: 'GET' },
    fetchImpl,
  )
  return result.conversations
}

export async function createConversation(
  scope: Scope,
  modelConfig?: ConversationModelConfigInput,
  fetchImpl?: typeof fetch,
): Promise<ConversationDTO> {
  const result = await chatRequest<{ conversation: ConversationDTO }>(
    scope,
    '/conversations',
    { method: 'POST', body: JSON.stringify({ modelConfig }) },
    fetchImpl,
  )
  return result.conversation
}

export async function updateConversationModelConfig(
  scope: Scope,
  threadId: string,
  input: ConversationModelConfigInput,
  fetchImpl?: typeof fetch,
): Promise<ConversationDTO> {
  const result = await chatRequest<{ conversation: ConversationDTO }>(
    scope,
    `${conversationPath(threadId)}/model-config`,
    { method: 'PUT', body: JSON.stringify(input) },
    fetchImpl,
  )
  return result.conversation
}

export async function getConversation(
  scope: Scope,
  threadId: string,
  fetchImpl?: typeof fetch,
): Promise<ConversationDTO> {
  const result = await chatRequest<{ conversation: ConversationDTO }>(
    scope,
    conversationPath(threadId),
    { method: 'GET' },
    fetchImpl,
  )
  return result.conversation
}

export async function getConversationMessages(
  scope: Scope,
  threadId: string,
  options: ConversationMessagesOptions = {},
  fetchImpl?: typeof fetch,
): Promise<ConversationMessagesPage> {
  const params = new URLSearchParams()
  if (options.limit !== undefined) params.set('limit', String(options.limit))
  if (options.before !== undefined) params.set('before', options.before)
  return chatRequest<ConversationMessagesPage>(
    scope,
    `${conversationPath(threadId)}/messages${params.size ? `?${params}` : ''}`,
    { method: 'GET' },
    fetchImpl,
  )
}

export async function forkConversation(
  scope: Scope,
  threadId: string,
  messageId: string,
  fetchImpl?: typeof fetch,
): Promise<ForkConversationResponse> {
  return chatRequest<ForkConversationResponse>(
    scope,
    `${conversationPath(threadId)}/forks`,
    { method: 'POST', body: JSON.stringify({ messageId }) },
    fetchImpl,
  )
}

export async function renameConversation(
  scope: Scope,
  threadId: string,
  title: string,
  fetchImpl?: typeof fetch,
): Promise<ConversationDTO> {
  const result = await chatRequest<{ conversation: ConversationDTO }>(
    scope,
    conversationPath(threadId),
    { method: 'PATCH', body: JSON.stringify({ title }) },
    fetchImpl,
  )
  return result.conversation
}

export async function deleteConversation(
  scope: Scope,
  threadId: string,
  fetchImpl?: typeof fetch,
): Promise<void> {
  await chatRequest<void>(
    scope,
    conversationPath(threadId),
    { method: 'DELETE' },
    fetchImpl,
  )
}

export async function getContextUsage(
  scope: Scope,
  threadId: string,
  fetchImpl?: typeof fetch,
  signal?: AbortSignal,
): Promise<ContextUsage> {
  return chatRequest<ContextUsage>(
    scope,
    `/context/usage?${new URLSearchParams({ threadId })}`,
    { method: 'GET', signal },
    fetchImpl,
  )
}

export async function compactContext(
  scope: Scope,
  threadId: string,
  fetchImpl?: typeof fetch,
): Promise<ContextCompactResult> {
  return chatRequest<ContextCompactResult>(
    scope,
    '/context/compact',
    { method: 'POST', body: JSON.stringify({ threadId }) },
    fetchImpl,
  )
}
