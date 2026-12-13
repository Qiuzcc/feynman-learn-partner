import { Mastra } from '@mastra/core'
import { LibSQLStore } from '@mastra/libsql'

import { createConversationRoutes } from '../server/conversation-routes'
import { runConversationTitleMigration } from '../server/conversation-title-migration'
import { createContextRoutes } from '../server/context-routes'
import { createKnowledgeDocRoutes } from '../server/knowledge-doc-routes'
import { createKnowledgeDocumentRoutes } from '../server/knowledge-document-routes'
import { KnowledgeDocumentRepository } from '../server/knowledge-document-repository'
import { SettingsRepository } from '../server/settings-repository'
import { createSettingsRoutes } from '../server/settings-routes'
import { createSuggestionRoutes } from '../server/suggestions-routes'
import { SettingsService } from '../server/settings-service'
import { createPersonalAssistant } from './agents/personal-assistant'
import { createChatRoute } from './chat-route'
import { resolveCorsOrigins } from './cors'
import { createAgentMemory } from './memory'
import {
  createDefaultRuntimeModelFallback,
  createRuntimeModel,
  createRuntimeModelResolver,
} from './model-registry'
import { createObservability } from './observability'
import {
  parseObservabilityMaxTraces,
  startObservabilityMaintenance,
} from './observability-maintenance'
import { resolveStorageUrl } from './storage-url'
import { createKnowledgeDocGenerator } from './workflows/knowledge-doc-generator'
import { createKnowledgeDocWorkflow } from './workflows/knowledge-doc'

const DEFAULT_STORAGE_URL = 'file:./data/mastra.db'

const storageUrl = resolveStorageUrl(
  process.env.MASTRA_STORAGE_URL ?? DEFAULT_STORAGE_URL,
)

export const storage = new LibSQLStore({
  id: 'mastra-storage',
  url: storageUrl,
})
export const observability = createObservability()
const observabilityMaxTraces = parseObservabilityMaxTraces(
  process.env.MASTRA_OBSERVABILITY_MAX_TRACES,
)
startObservabilityMaintenance(storage, { maxTraces: observabilityMaxTraces })
export const knowledgeDocumentRepository: KnowledgeDocumentRepository =
  new KnowledgeDocumentRepository(storageUrl)
export const settingsRepository = new SettingsRepository({ url: storageUrl })
export const settingsService = new SettingsService(settingsRepository)

// Requests outside a conversation (Mastra's agent list route, Studio playground)
// carry no runtime snapshot, so they fall back to the configured default model.
const agentModel = createRuntimeModelResolver(
  createDefaultRuntimeModelFallback(settingsService),
)

export const agentMemory = createAgentMemory(storage, agentModel)
export const personalAssistant = createPersonalAssistant({
  memory: agentMemory,
  model: agentModel,
  getWebSearchApiKey: () => settingsService.getWebSearchApiKey(),
})

let memoryReady: Promise<void> | null = null

const getMemory = async () => {
  memoryReady ??= runConversationTitleMigration(agentMemory)
  await memoryReady
  const memory = await personalAssistant.getMemory()
  if (!memory) throw new Error('Agent memory is not configured')
  return memory
}

export const knowledgeDocWorkflow = createKnowledgeDocWorkflow({
  getMemory,
  generator: createKnowledgeDocGenerator({
    createModel: async config => {
      const apiKey = await settingsService.getConnectionApiKey(
        config.connectionId,
      )
      if (!apiKey) throw new Error('Runtime API key is missing')
      return createRuntimeModel(config, apiKey)
    },
  }),
  saveDocument: input =>
    knowledgeDocumentRepository.saveGeneratedDocument(input),
})

export const mastra = new Mastra({
  agents: { personalAssistant },
  workflows: { knowledgeDoc: knowledgeDocWorkflow },
  storage,
  observability,
  server: {
    cors: { origin: resolveCorsOrigins(process.env.CORS_ORIGINS) },
    apiRoutes: [
      createChatRoute(getMemory, settingsService),
      ...createConversationRoutes(getMemory, () => settingsService),
      ...createContextRoutes(getMemory, settingsService),
      ...createKnowledgeDocRoutes({
        getMemory,
        getWorkflow: () => knowledgeDocWorkflow,
      }),
      ...createKnowledgeDocumentRoutes(knowledgeDocumentRepository),
      ...createSettingsRoutes(settingsService),
      ...createSuggestionRoutes({ getMemory, getSettings: settingsService }),
    ],
  },
})
