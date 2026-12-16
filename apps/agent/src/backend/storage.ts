import type { ApiRoute } from '@mastra/core/server'
import { Mastra } from '@mastra/core/mastra'
import { z } from 'zod'
import type { createDatabasePools } from '../db/pools'
import { createAgentMemory } from '../mastra/memory'
import { createPersonalAssistant } from '../mastra/agents/personal-assistant'
import type { RuntimeModelResolver } from '../mastra/model-registry'
import { createPostgresStorage, initStudioStorage } from '../pg-validation/storage'
import { createBackendObservability } from '../pg-validation/service'
import { executionFor } from './execution'
import { runtimeFor, type BackendRuntime } from './runtime'
import type { createCredentials } from './credentials'

export type BackendPools = ReturnType<typeof createDatabasePools>

export type BackendStorageOptions = {
  credentials: ReturnType<typeof createCredentials>
  fetchImpl?: typeof fetch
}

export async function createBackendStorage(
  pools: BackendPools,
  apiRoutes: ApiRoute[] = [],
  options?: BackendStorageOptions,
) {
  const store = createPostgresStorage(pools)
  const lifecycle = await initStudioStorage(store)
  const observability = createBackendObservability(lifecycle)
  const workflows = await store.getStore('workflows')
  const memoryStore = await store.getStore('memory')
  if (!workflows || !memoryStore) throw new Error('Backend stores unavailable')
  let runtime: BackendRuntime | undefined
  const resolveMemoryModel: RuntimeModelResolver = async ({ requestContext }) => {
    if (!runtime) throw new Error('Conversation model runtime is not configured')
    return runtime.resolveRequestModel(requestContext)
  }
  const memory = createAgentMemory(store, resolveMemoryModel, {
    enabled: true,
    scope: 'resource',
    schema: z.object({
      name: z.string().optional(),
      preferences: z.string().optional(),
      goals: z.string().optional(),
    }).passthrough(),
  })
  if (options) runtime = runtimeFor({ db: pools.db, credentials: options.credentials, memory, ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}) })
  const execution = executionFor(pools, workflows, memoryStore)
  const personalAssistant = runtime ? createPersonalAssistant({ memory, model: resolveMemoryModel, getWebSearchApiKey: runtime.getRequestWebSearchApiKey, ...(options?.fetchImpl ? { fetchImpl: options.fetchImpl } : {}) }) : undefined
  const mastra = new Mastra({ storage: store, observability, logger: false, server: { apiRoutes }, ...(personalAssistant ? { agents: { personalAssistant } } : {}) })
  return {
    mastra,
    store,
    memory,
    execution,
    runtime,
    async close() {
      await memory.settled()
      await observability.shutdown()
    },
  }
}
