import type { ConversationRuntimeConfig as ModelConfigForCapability } from '../services/settings/settings-types'
import type { LanguageModel } from 'ai'
import { RequestContext } from '@mastra/core/request-context'
import type { MastraModelConfig } from '@mastra/core/llm'
import type { Memory } from '@mastra/memory'
import { and, eq } from 'drizzle-orm'
import type { ReasoningLevel } from '@feynman-learn-partner/contracts'
import type { WorkflowStageModel } from '../schemas/settings'
import { modelEntries, threadExecutions, userSettings } from '../db/schema'
import {
  createRuntimeModel,
  toMemoryOptions,
  toReasoningProviderOptions,
} from '../mastra/models/model-registry'
import type { SearchClient } from '../mastra/tools/search-client'
import {
  modelReasoning,
  PROVIDER_PRESETS,
} from '../services/settings/provider-presets'
import { getAvailableContextLimits } from '../services/settings/settings-types'
import type { ConversationRuntimeConfig } from '../services/settings/settings-types'
import { generateWelcomeSuggestions } from '../services/conversation/suggestions-service'
import type { createCredentials } from '../services/settings/credentials'
import { settingsFor, type Ref } from '../services/settings/settings'
import type { BackendPools } from '../db/pools'
import type { Owner } from '../auth/identity'

export const BACKEND_RUNTIME_CONTEXT_KEY = 'backend-runtime-context'
import type { Binding } from '../services/settings/settings-types'
export type { Binding }
import { publicFetch } from '../services/guest/metered-fetch'
import { createUsage } from '../services/guest/usage'
import { PublicServiceError } from '../services/guest/errors'
import { readPublicServices } from '../config/public-services'
import {
  ensurePublicBinding,
  publicModel,
  publicSearch,
} from '../services/settings/public-services'
export type BindingInput = {
  reasoningLevel?: ReasoningLevel
  contextUsageLimit?: number | null
}
import type { Reservation } from '../services/guest/usage'
import { publicError } from '../services/guest/errors'
export type GuestOperation = {
  first: Reservation[]
  blocked?: PublicServiceError
  disableSearch?: boolean
}
export type RuntimeRequest = {
  guest?: GuestOperation | undefined
  owner: Owner
  binding: Binding
  threadId: string
  generation: number
}
export type RuntimeDeps = {
  db: BackendPools['db']
  credentials: ReturnType<typeof createCredentials>
  memory: Memory
  publicServices?:
    import('../config/public-services').PublicServices | undefined
  publicFetchImpl?: typeof fetch | undefined
  fetchImpl?: typeof fetch
}

export class RuntimeError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

export function requireModelCapability(
  config: Pick<ModelConfigForCapability, 'providerId' | 'modelId'>,
  capability: 'tools' | 'structuredOutput',
) {
  const model = PROVIDER_PRESETS.find(
    p => p.id === config.providerId,
  )?.models.find(m => m.id === config.modelId)
  if (model?.[capability] === false)
    throw new RuntimeError(
      409,
      capability === 'tools'
        ? '此模型不支持工具调用，请切换模型。'
        : '此模型不支持结构化输出，请更换会话默认模型后再评估。',
    )
}
export function runtimeFor(deps: RuntimeDeps) {
  const services = deps.publicServices ?? readPublicServices({})
  const usage = createUsage(deps.db, services)
  const transport = deps.publicFetchImpl ?? fetch
  function resolveConfig(owner: Owner, ref: Ref, level?: ReasoningLevel) {
    return owner.kind === 'anonymous'
      ? publicModel(deps.db, owner, ref, services)
      : settingsFor(owner, deps).runtimeModel(ref, level)
  }
  function modelFetch(
    owner: Owner,
    guest?: GuestOperation,
  ): typeof fetch | undefined {
    if (owner.kind !== 'anonymous') return deps.fetchImpl
    const send = publicFetch(owner, 'model', usage, transport, guest?.first)
    return async (input, init) => {
      if (guest?.blocked) throw guest.blocked
      try {
        if (typeof init?.body === 'string') {
          const body = JSON.parse(init.body)
          const remaining =
            Math.min(services.model?.contextWindow ?? 0, 200000) -
            Buffer.byteLength(init.body)
          if (remaining <= 0) throw new RuntimeError(400, 'Context too large')
          const limit = Math.min(remaining, 8192)
          if ('max_completion_tokens' in body)
            body.max_completion_tokens = Math.min(
              body.max_completion_tokens,
              limit,
            )
          else body.max_tokens = Math.min(body.max_tokens ?? limit, limit)
          init = { ...init, body: JSON.stringify(body) }
        }
        return await send(input, init)
      } catch (error) {
        const issue = publicError(error)
        if (guest && issue) guest.blocked = issue
        throw error
      }
    }
  }
  function bindingFromEntry(
    row: typeof modelEntries.$inferSelect,
    input: BindingInput = {},
  ): Binding {
    const { reasoningLevels, defaultReasoningLevel } = modelReasoning(
      row.providerId,
      row.modelId,
      JSON.parse(row.reasoningLevels),
    )
    const reasoningLevel = input.reasoningLevel ?? defaultReasoningLevel
    if (
      reasoningLevel !== undefined &&
      !reasoningLevels.includes(reasoningLevel)
    )
      throw new RuntimeError(400, 'Invalid reasoning level')
    if (
      input.contextUsageLimit !== undefined &&
      input.contextUsageLimit !== null &&
      !getAvailableContextLimits(row.contextWindow).includes(
        input.contextUsageLimit,
      )
    )
      throw new RuntimeError(400, 'Unsupported context usage limit')
    return {
      modelEntryId: row.id,
      connectionId: row.connectionId,
      ...(reasoningLevel && { reasoningLevel }),
      contextUsageLimit: input.contextUsageLimit ?? null,
    }
  }

  async function bindModel(
    owner: Owner,
    threadId: string,
    modelEntryId?: string,
    input: BindingInput = {},
  ): Promise<Binding> {
    if (owner.kind === 'anonymous') {
      const { binding } = await bindDefaultModel(owner)
      if (
        (modelEntryId && modelEntryId !== binding.modelEntryId) ||
        (input.contextUsageLimit != null &&
          input.contextUsageLimit !== binding.contextUsageLimit) ||
        (input.reasoningLevel &&
          input.reasoningLevel !== binding.reasoningLevel)
      )
        throw new RuntimeError(403, 'Read-only public model')
      return binding
    }
    if (modelEntryId) {
      const rows = await deps.db
        .select()
        .from(modelEntries)
        .where(
          and(
            eq(modelEntries.id, modelEntryId),
            eq(modelEntries.userId, owner.userId),
          ),
        )
        .limit(1)
      if (!rows[0]) throw new RuntimeError(404, 'Model not found')
      return bindingFromEntry(rows[0], input)
    }
    const thread = await deps.memory.getThreadById({ threadId })
    if (thread) {
      if (thread.resourceId !== owner.resourceId)
        throw new RuntimeError(404, 'Conversation not found')
      const existing = thread.metadata?.runtimeConfig as Binding | undefined
      if (existing) return existing
    }
    return (await bindDefaultModel(owner)).binding
  }

  async function bindDefaultModel(owner: Owner) {
    if (owner.kind === 'anonymous') {
      const binding = await deps.db.transaction(tx =>
        ensurePublicBinding(tx, owner.userId, services),
      )
      return { binding, contextLimit: binding.contextUsageLimit }
    }
    const [saved] = await deps.db
      .select({
        modelEntryId: userSettings.defaultModelEntryId,
        reasoningLevel: userSettings.defaultReasoningLevel,
        contextUsageLimit: userSettings.contextUsageLimit,
      })
      .from(userSettings)
      .where(eq(userSettings.userId, owner.userId))
      .limit(1)
    const defaults = saved?.modelEntryId
      ? saved
      : (await settingsFor(owner, deps).getSettings()).conversationDefaults
    if (!defaults.modelEntryId)
      throw new RuntimeError(409, 'Default model is not configured')
    const rows = await deps.db
      .select()
      .from(modelEntries)
      .where(
        and(
          eq(modelEntries.id, defaults.modelEntryId),
          eq(modelEntries.userId, owner.userId),
        ),
      )
      .limit(1)
    const row = rows[0]
    if (!row) throw new RuntimeError(409, 'Default model is no longer valid')
    const binding = bindingFromEntry(row, {
      ...(defaults.reasoningLevel && {
        reasoningLevel: defaults.reasoningLevel,
      }),
      contextUsageLimit: defaults.contextUsageLimit,
    })
    return {
      binding,
      contextLimit: binding.contextUsageLimit ?? row.contextWindow,
    }
  }

  async function bindWorkflowModels(owner: Owner, threadId: string) {
    if (owner.kind === 'anonymous') {
      const { binding } = await bindDefaultModel(owner)
      return { outline: binding, document: binding }
    }
    const [settings] = await deps.db
      .select({ models: userSettings.workflowModels })
      .from(userSettings)
      .where(eq(userSettings.userId, owner.userId))
      .limit(1)
    const models = settings?.models
    const store = settingsFor(owner, deps)
    if (!models) {
      const binding = await bindModel(owner, threadId)
      await store.runtimeModel(binding, binding.reasoningLevel)
      return { outline: binding, document: binding }
    }
    async function bindStage(stage: WorkflowStageModel) {
      const binding = await bindModel(
        owner,
        threadId,
        stage.modelEntryId,
        stage,
      )
      await store.runtimeModel(binding, binding.reasoningLevel)
      return binding
    }
    const [outline, document] = await Promise.all([
      bindStage(models.outline),
      bindStage(models.document),
    ])
    return { outline, document }
  }

  function requestContext(input: RuntimeRequest): RequestContext {
    const requestContext = new RequestContext()
    requestContext.set(BACKEND_RUNTIME_CONTEXT_KEY, input)
    return requestContext
  }

  function readRequest(requestContext: RequestContext): RuntimeRequest {
    return requestContext.get(BACKEND_RUNTIME_CONTEXT_KEY) as RuntimeRequest
  }

  async function assertRequest(
    requestContext: RequestContext,
  ): Promise<RuntimeRequest> {
    const request = readRequest(requestContext)
    const rows = await deps.db
      .select({ generation: threadExecutions.generation })
      .from(threadExecutions)
      .where(
        and(
          eq(threadExecutions.threadId, request.threadId),
          eq(threadExecutions.userId, request.owner.userId),
          eq(threadExecutions.generation, BigInt(request.generation)),
        ),
      )
      .limit(1)
    if (!rows[0]) throw new RuntimeError(409, 'Execution superseded')
    return request
  }

  async function resolveModel(
    owner: Owner,
    ref: Ref,
    capability?: 'tools',
  ): Promise<LanguageModel> {
    const { config, apiKey } = await resolveConfig(owner, ref)
    if (capability) requireModelCapability(config, capability)
    return createRuntimeModel(
      config,
      apiKey,
      modelFetch(owner),
    ) as LanguageModel
  }

  async function resolveGeneration(
    requestContext: RequestContext,
    background = false,
  ) {
    const { owner, binding, guest } = await assertRequest(requestContext)
    return generationFor(owner, binding, false, background ? undefined : guest)
  }

  async function resolveDefaultGeneration(owner: Owner) {
    const { binding, contextLimit } = await bindDefaultModel(owner)
    const { model, providerOptions } = await generationFor(owner, binding, true)
    return { model: model as LanguageModel, providerOptions, contextLimit }
  }

  async function generationFor(
    owner: Owner,
    binding: Binding,
    assessment = false,
    guest?: GuestOperation,
  ) {
    const { config, apiKey } = await resolveConfig(
      owner,
      binding,
      binding.reasoningLevel,
    )
    if (assessment) requireModelCapability(config, 'structuredOutput')
    const { reasoningLevel } = binding
    return {
      model: createRuntimeModel(config, apiKey, modelFetch(owner, guest)),
      providerOptions: toReasoningProviderOptions({
        providerId: config.providerId,
        modelId: config.modelId,
        ...(reasoningLevel && { reasoningLevel }),
      }),
    }
  }

  async function resolveRequestModel(
    requestContext: RequestContext,
  ): Promise<MastraModelConfig> {
    return (await resolveGeneration(requestContext, true)).model
  }

  function searchClient(owner: Owner) {
    if (owner.kind === 'anonymous')
      return publicSearch(owner, services, usage, transport)
    return settingsFor(owner, {
      db: deps.db,
      credentials: deps.credentials,
    }).searchClient(deps.fetchImpl)
  }
  async function search(owner: Owner, query: string, signal?: AbortSignal) {
    const client = await searchClient(owner)
    if (!client) throw new RuntimeError(409, 'Web search is not configured')
    return client.search({ query, count: 5 }, signal)
  }
  async function getRequestSearchClient(
    requestContext?: RequestContext,
  ): Promise<SearchClient | null> {
    if (!requestContext)
      throw new RuntimeError(409, 'Request runtime is missing')
    const { owner, guest } = await assertRequest(requestContext)
    const client = await searchClient(owner)
    if (!guest) return client
    async function run<T>(work: (c: SearchClient) => Promise<T>) {
      try {
        if (guest?.disableSearch || !client)
          throw new PublicServiceError('search')
        return await work(client)
      } catch (error) {
        const issue = publicError(error)
        if (guest && issue) guest.blocked = issue
        throw error
      }
    }
    return {
      search: (input, signal) => run(c => c.search(input, signal)),
      fetchPage: (input, signal) => run(c => c.fetchPage(input, signal)),
    }
  }

  async function reasoningProviderOptions(
    requestContext: RequestContext,
  ): Promise<Record<string, unknown> | undefined> {
    const request = await assertRequest(requestContext)
    const rows = await deps.db
      .select({
        providerId: modelEntries.providerId,
        modelId: modelEntries.modelId,
      })
      .from(modelEntries)
      .where(
        and(
          eq(modelEntries.id, request.binding.modelEntryId),
          eq(modelEntries.connectionId, request.binding.connectionId),
          eq(modelEntries.userId, request.owner.userId),
        ),
      )
      .limit(1)
    if (!rows[0])
      throw new RuntimeError(409, 'Model reference is no longer valid')
    const { reasoningLevel } = request.binding
    return toReasoningProviderOptions({
      providerId: rows[0].providerId,
      modelId: rows[0].modelId,
      ...(reasoningLevel && { reasoningLevel }),
    })
  }

  async function generateSuggestions(
    requestContext: RequestContext,
    signal?: AbortSignal,
  ): Promise<string[]> {
    const request = await assertRequest(requestContext)
    if (request.owner.kind === 'anonymous')
      throw new PublicServiceError('model')
    const { config, apiKey } = await settingsFor(request.owner, {
      db: deps.db,
      credentials: deps.credentials,
    }).runtimeModel(request.binding)
    const workingMemory = await deps.memory.getWorkingMemory({
      threadId: request.threadId.startsWith('welcome-suggestions:')
        ? 'welcome-suggestions'
        : request.threadId,
      resourceId: request.owner.resourceId,
    })
    return generateWelcomeSuggestions({
      runtimeConfig: config,
      ...(deps.fetchImpl ? { fetchImpl: deps.fetchImpl } : {}),
      apiKey,
      workingMemory,
      ...(signal ? { signal } : {}),
    })
  }

  function memoryOptions(requestContext: RequestContext) {
    const request = readRequest(requestContext)
    return toMemoryOptions({
      contextUsageLimit: request.binding.contextUsageLimit,
    } as Parameters<typeof toMemoryOptions>[0])
  }

  return {
    usage,
    searchUnits: services.search?.provider === 'bailian' ? 2 : 1,
    bindModel,
    bindWorkflowModels,
    resolveModel,
    resolveRequestModel,
    resolveGeneration,
    resolveDefaultGeneration,
    requestContext,
    assertRequest,
    search,
    getRequestSearchClient,
    reasoningProviderOptions,
    generateSuggestions,
    memoryOptions,
  }
}

export type BackendRuntime = ReturnType<typeof runtimeFor>
