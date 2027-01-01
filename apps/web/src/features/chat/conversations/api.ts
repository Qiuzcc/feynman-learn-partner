import { workspaceClient, readJson, readEmpty } from '@/lib/http/rpc'
import type { ContextCompactResult, ContextUsage } from '@/lib/http/rpc-types'
import type {
  ConversationDTO,
  ConversationModelConfigInput,
  ConversationMessagesOptions,
  ConversationMessagesPage,
  ForkConversationResponse,
} from '@/lib/http/rpc-types'

import type { Scope } from '@/lib/workspace'

export { ConversationApiError, request } from '@/lib/http/request'

export const CONVERSATION_MESSAGES_PAGE_SIZE = 50

export type WelcomeSuggestionsOptions = {
  threadId?: string
  signal?: AbortSignal
  fetchImpl?: typeof fetch
}

export async function getWelcomeSuggestions(
  scope: Scope,
  options: WelcomeSuggestionsOptions = {},
): Promise<string[]> {
  const result = await readJson(
    await workspaceClient(scope, options.fetchImpl).suggestions.welcome.$post(
      { json: options.threadId ? { threadId: options.threadId } : {} },
      { init: options.signal ? { signal: options.signal } : {} },
    ),
    scope.signal,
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
  options: ConversationMessagesOptions & { signal?: AbortSignal } = {},
  fetchImpl?: typeof fetch,
): Promise<ConversationMessagesPage> {
  return await readJson(
    await api(scope, fetchImpl)[':threadId'].messages.$get(
      {
        param: param(threadId),
        query: { limit: options.limit?.toString(), before: options.before },
      },
      { init: options.signal ? { signal: options.signal } : {} },
    ),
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
  return readJson(
    await workspaceClient(scope, fetchImpl).context.usage.$get(
      { query: { threadId } },
      { init: signal ? { signal } : {} },
    ),
    scope.signal,
  )
}

export async function compactContext(
  scope: Scope,
  threadId: string,
  fetchImpl?: typeof fetch,
): Promise<ContextCompactResult> {
  return readJson(
    await workspaceClient(scope, fetchImpl).context.compact.$post({
      json: { threadId },
    }),
    scope.signal,
  )
}
