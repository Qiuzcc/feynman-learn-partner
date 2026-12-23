import type { ApiRoute } from '@mastra/core/server'
import { Mastra } from '@mastra/core/mastra'
import { z } from 'zod'
import type { BackendPools } from '../db/pools'
import { createAgentMemory } from '../mastra/memory/memory'
import { createPersonalAssistant } from '../mastra/agents/personal-assistant'
import { createKnowledgeDocGenerator } from '../mastra/workflows/knowledge-doc-generator'
import {
  createKnowledgeDocWorkflow,
  KNOWLEDGE_DOC_WORKFLOW_ID,
} from '../mastra/workflows/knowledge-doc'
import type { RuntimeModelResolver } from '../mastra/models/model-registry'
import { createPostgresStorage } from '../mastra/storage/postgres'
import { initStorageWithObservability } from '../observability/lifecycle'
import { createBackendObservability } from '../observability/exporter'
import { capacityConfig, startCapacityCleanup } from '../observability/capacity'
import { executionFor } from '../services/execution/execution'
import { runtimeFor, type BackendRuntime } from './runtime'
import { documentsFor } from '../services/document/documents'
import type { createCredentials } from '../services/settings/credentials'

export type BackendStorageOptions = {
  documents?:
    import('../observability/document-operation').DocumentObserver | undefined
  observabilityEnabled?: boolean
  credentials: ReturnType<typeof createCredentials>
  publicServices?:
    import('../config/public-services').PublicServices | undefined
  publicFetchImpl?: typeof fetch | undefined
  fetchImpl?: typeof fetch
}

export async function createBackendStorage(
  pools: BackendPools,
  apiRoutes: ApiRoute[] = [],
  options?: BackendStorageOptions,
) {
  const store = createPostgresStorage(pools)
  let observability: ReturnType<typeof createBackendObservability> | undefined
  if (options?.observabilityEnabled === false) {
    delete store.stores.observability
    await store.init()
  } else {
    const capacity = capacityConfig()
    const lifecycle = await initStorageWithObservability(store, undefined, () =>
      startCapacityCleanup(
        { schema: 'mastra', pool: pools.observabilityPool },
        capacity,
      ),
    )
    observability = createBackendObservability(lifecycle)
  }
  const workflows = await store.getStore('workflows')
  const memoryStore = await store.getStore('memory')
  if (!workflows || !memoryStore) throw new Error('Backend stores unavailable')
  let runtime: BackendRuntime | undefined
  const resolveMemoryModel: RuntimeModelResolver = async ({
    requestContext,
  }) => {
    if (!runtime)
      throw new Error('Conversation model runtime is not configured')
    return runtime.resolveRequestModel(requestContext)
  }
  const memory = createAgentMemory(store, resolveMemoryModel)
  if (options)
    runtime = runtimeFor({
      publicServices: options.publicServices,
      publicFetchImpl: options.publicFetchImpl,
      db: pools.db,
      credentials: options.credentials,
      memory,
      ...(options.fetchImpl ? { fetchImpl: options.fetchImpl } : {}),
    })
  const execution = executionFor(pools, workflows, memoryStore)
  const personalAssistant = runtime
    ? createPersonalAssistant({
        memory,
        model: async ({ requestContext }) =>
          (await runtime!.resolveGeneration(requestContext)).model,
        getSearchClient: runtime.getRequestSearchClient,
      })
    : undefined
  const knowledgeDocWorkflow = runtime
    ? createKnowledgeDocWorkflow({
        getMemory: async () => memory,
        generator: createKnowledgeDocGenerator({
          createModel: async (_config, context) => {
            if (!runtime || !context?.requestContext)
              throw new Error('Workflow request runtime is missing')
            return runtime.resolveGeneration(context.requestContext)
          },
        }),
        saveDocument: async (input, context) => {
          if (!runtime || !context?.requestContext)
            throw new Error('Workflow request runtime is missing')
          const request = await runtime.assertRequest(context.requestContext)
          if (request.threadId !== input.threadId)
            throw new Error('Workflow thread mismatch')
          return documentsFor(request.owner, pools.db, options?.documents).save(
            input.runId,
            input.title,
            input.content,
            request.generation,
          )
        },
      })
    : undefined
  const mastra = new Mastra({
    storage: store,
    ...(observability && { observability }),
    logger: false,
    server: { apiRoutes },
    ...(personalAssistant ? { agents: { personalAssistant } } : {}),
    ...(knowledgeDocWorkflow
      ? { workflows: { [KNOWLEDGE_DOC_WORKFLOW_ID]: knowledgeDocWorkflow } }
      : {}),
  })
  return {
    mastra,
    store,
    workflows,
    workflow: knowledgeDocWorkflow,
    memory,
    memoryStore,
    execution,
    runtime,
    async close() {
      await memory.settled()
      await observability?.shutdown()
    },
  }
}
