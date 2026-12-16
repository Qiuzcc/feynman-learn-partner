import type { ApiRoute } from '@mastra/core/server'
import { Mastra } from '@mastra/core/mastra'
import type { MastraModelConfig } from '@mastra/core/llm'
import type { DynamicArgument } from '@mastra/core/types'
import { z } from 'zod'
import type { createDatabasePools } from '../db/pools'
import { createAgentMemory } from '../mastra/memory'
import { createPostgresStorage, initStudioStorage } from '../pg-validation/storage'
import { createBackendObservability } from '../pg-validation/service'
import { executionFor } from './execution'

export type BackendPools = ReturnType<typeof createDatabasePools>

const unavailableModel: DynamicArgument<MastraModelConfig> = async () => {
  throw new Error('Conversation model runtime is not configured')
}

export async function createBackendStorage(
  pools: BackendPools,
  apiRoutes: ApiRoute[] = [],
  memoryModel: DynamicArgument<MastraModelConfig> = unavailableModel,
) {
  const store = createPostgresStorage(pools)
  const lifecycle = await initStudioStorage(store)
  const observability = createBackendObservability(lifecycle)
  const workflows = await store.getStore('workflows')
  const memoryStore = await store.getStore('memory')
  if (!workflows || !memoryStore) throw new Error('Backend stores unavailable')
  const memory = createAgentMemory(store, memoryModel, {
    enabled: true,
    scope: 'resource',
    schema: z.object({
      name: z.string().optional(),
      preferences: z.string().optional(),
      goals: z.string().optional(),
    }).passthrough(),
  })
  const execution = executionFor(pools, workflows, memoryStore)
  const mastra = new Mastra({ storage: store, observability, logger: false, server: { apiRoutes } })
  return {
    mastra,
    store,
    memory,
    execution,
    async close() {
      await memory.settled()
      await observability.shutdown()
    },
  }
}
