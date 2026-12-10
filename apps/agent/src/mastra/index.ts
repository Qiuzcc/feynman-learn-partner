import { Mastra } from '@mastra/core'
import { LibSQLStore } from '@mastra/libsql'

import { createConversationRoutes } from '../server/conversation-routes'
import { createContextRoutes } from '../server/context-routes'
import { createKnowledgeDocRoutes } from '../server/knowledge-doc-routes'
import { revealInFileManager } from '../server/file-reveal'
import { createPersonalAssistant } from './agents/personal-assistant'
import { createChatRoute } from './chat-route'
import { resolveCorsOrigins } from './cors'
import { createAgentMemory } from './memory'
import { createModelFromEnvironment } from './model'
import { resolveStorageUrl } from './storage-url'
import { resolveKnowledgeDocsDir } from './workflows/knowledge-doc-file'
import { createKnowledgeDocGenerator } from './workflows/knowledge-doc-generator'
import { createKnowledgeDocWorkflow } from './workflows/knowledge-doc'

const DEFAULT_STORAGE_URL = 'file:./data/mastra.db'

const storageUrl = resolveStorageUrl(
  process.env.MASTRA_STORAGE_URL ?? DEFAULT_STORAGE_URL,
)

const model = createModelFromEnvironment()

export const storage = new LibSQLStore({
  id: 'mastra-storage',
  url: storageUrl,
})
export const agentMemory = createAgentMemory(storage, model)
export const personalAssistant = createPersonalAssistant({
  memory: agentMemory,
  model,
})

const getMemory = async () => {
  const memory = await personalAssistant.getMemory()
  if (!memory) throw new Error('Agent memory is not configured')
  return memory
}

export const knowledgeDocWorkflow = createKnowledgeDocWorkflow({
  getMemory,
  generator: createKnowledgeDocGenerator({ model }),
  docsDir: resolveKnowledgeDocsDir(process.env.KNOWLEDGE_DOCS_DIR),
})

export const mastra = new Mastra({
  agents: { personalAssistant },
  workflows: { knowledgeDoc: knowledgeDocWorkflow },
  storage,
  server: {
    cors: { origin: resolveCorsOrigins(process.env.CORS_ORIGINS) },
    apiRoutes: [
      createChatRoute(),
      ...createConversationRoutes(getMemory),
      ...createContextRoutes(getMemory),
      ...createKnowledgeDocRoutes({
        getMemory,
        getWorkflow: () => knowledgeDocWorkflow,
        revealPath: revealInFileManager,
      }),
    ],
  },
})
