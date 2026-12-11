import type { UIMessage } from 'ai'

import { MASTRA_URL } from './config'

export type Conversation = {
  id: string
  resourceId: string
  title: string
  createdAt: string
  updatedAt: string
}

export type ConversationMessagesPage = {
  messages: UIMessage[]
  hasMore: boolean
  nextCursor: string | null
}

export type ConversationMessagesOptions = {
  limit?: number
  before?: string
}

export const CONVERSATION_MESSAGES_PAGE_SIZE = 50

export class ConversationApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message)
    this.name = 'ConversationApiError'
  }
}

const MAX_ERROR_LENGTH = 500

export async function request<T>(
  path: string,
  init: RequestInit,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const headers = new Headers(init.headers)
  if (init.body !== undefined && !headers.has('content-type')) {
    headers.set('content-type', 'application/json')
  }

  const response = await fetchImpl(`${MASTRA_URL}${path}`, { ...init, headers })

  if (!response.ok) {
    let message = `Mastra request failed (${response.status})`
    try {
      const payload: unknown = await response.json()
      if (
        typeof payload === 'object' &&
        payload !== null &&
        'error' in payload &&
        typeof payload.error === 'string'
      ) {
        message = payload.error.slice(0, MAX_ERROR_LENGTH)
      }
    } catch {
      // Keep the status-based message when the error body is not JSON.
    }
    throw new ConversationApiError(message, response.status)
  }

  if (response.status === 204) return undefined as T

  try {
    return (await response.json()) as T
  } catch {
    throw new Error('Mastra returned an invalid response')
  }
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
): Promise<Conversation[]> {
  const result = await request<{ conversations: Conversation[] }>(
    conversationPath(resourceId),
    { method: 'GET' },
    fetchImpl,
  )
  return result.conversations
}

export async function createConversation(
  resourceId: string,
  fetchImpl?: typeof fetch,
): Promise<Conversation> {
  const result = await request<{ conversation: Conversation }>(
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
): Promise<Conversation> {
  const result = await request<{ conversation: Conversation }>(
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
): Promise<Conversation> {
  const result = await request<{ conversation: Conversation }>(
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
): Promise<Conversation> {
  const result = await request<{ conversation: Conversation }>(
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

export type ContextUsage = {
  enabled: boolean
  messageTokens: number
  messageThreshold: number
  observationTokens: number
  observationThreshold: number
  isCompacting: boolean
  canCompact: boolean
  lastObservedAt: string | null
  generationCount: number
}

export type ContextCompactResult = {
  usage: ContextUsage
  observed: boolean
  reflected: boolean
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
