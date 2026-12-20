import { workspaceClient, readJson, readEmpty } from '@/lib/http/rpc'
import type {
  ContextCompactResult,
  ContextUsage,
} from '@feynman-learn-partner/contracts'
import type {
  ConversationDTO,
  ConversationModelConfigInput,
  ConversationMessagesOptions,
  ConversationMessagesPage,
  ForkConversationResponse,
} from '@/lib/http/rpc-types'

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

const param = (threadId: string) => ({ threadId: encodeURIComponent(threadId) })
const api = (scope: Scope, fetchImpl?: typeof fetch) =>
  workspaceClient(scope, fetchImpl).conversations
export async function listConversations(
  scope: Scope,
  fetchImpl?: typeof fetch,
): Promise<ConversationDTO[]> {
  return (await readJson(await api(scope, fetchImpl).$get(), scope.signal))
    .conversations
}

export async function createConversation(
  scope: Scope,
  modelConfig?: ConversationModelConfigInput,
  fetchImpl?: typeof fetch,
): Promise<ConversationDTO> {
  return (
    await readJson(
      await api(scope, fetchImpl).$post({ json: { modelConfig } }),
      scope.signal,
    )
  ).conversation
}

export async function updateConversationModelConfig(
  scope: Scope,
  threadId: string,
  input: ConversationModelConfigInput,
  fetchImpl?: typeof fetch,
): Promise<ConversationDTO> {
  return (
    await readJson(
      await api(scope, fetchImpl)[':threadId']['model-config'].$put({
        param: param(threadId),
        json: input,
      }),
      scope.signal,
    )
  ).conversation
}

export async function getConversation(
  scope: Scope,
  threadId: string,
  fetchImpl?: typeof fetch,
): Promise<ConversationDTO> {
  return (
    await readJson(
      await api(scope, fetchImpl)[':threadId'].$get({ param: param(threadId) }),
      scope.signal,
    )
  ).conversation
}

export async function getConversationMessages(
  scope: Scope,
  threadId: string,
  options: ConversationMessagesOptions = {},
  fetchImpl?: typeof fetch,
): Promise<ConversationMessagesPage> {
  return await readJson(
    await api(scope, fetchImpl)[':threadId'].messages.$get({
      param: param(threadId),
      query: { limit: options.limit?.toString(), before: options.before },
    }),
    scope.signal,
  )
}

export async function forkConversation(
  scope: Scope,
  threadId: string,
  messageId: string,
  fetchImpl?: typeof fetch,
): Promise<ForkConversationResponse> {
  return await readJson(
    await api(scope, fetchImpl)[':threadId'].forks.$post({
      param: param(threadId),
      json: { messageId },
    }),
    scope.signal,
  )
}

export async function renameConversation(
  scope: Scope,
  threadId: string,
  title: string,
  fetchImpl?: typeof fetch,
): Promise<ConversationDTO> {
  return (
    await readJson(
      await api(scope, fetchImpl)[':threadId'].$patch({
        param: param(threadId),
        json: { title },
      }),
      scope.signal,
    )
  ).conversation
}

export async function deleteConversation(
  scope: Scope,
  threadId: string,
  fetchImpl?: typeof fetch,
): Promise<void> {
  return await readEmpty(
    await api(scope, fetchImpl)[':threadId'].$delete({
      param: param(threadId),
    }),
    scope.signal,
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
