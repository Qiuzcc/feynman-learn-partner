import { Mastra } from '@mastra/core'
import { LibSQLStore } from '@mastra/libsql'

import { createConversationRoutes } from '../server/conversation-routes'
import { createContextRoutes } from '../server/context-routes'
import { createPersonalAssistant } from './agents/personal-assistant'
import { createChatRoute } from './chat-route'
import { createAgentMemory } from './memory'
import { createModelFromEnvironment } from './model'
import { resolveStorageUrl } from './storage-url'

const DEFAULT_STORAGE_URL = 'file:./data/mastra.db'
const WEB_ORIGIN = 'http://localhost:3000'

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

export const mastra = new Mastra({
  agents: { personalAssistant },
  storage,
  server: {
    cors: { origin: [WEB_ORIGIN] },
    apiRoutes: [
      createChatRoute(),
      ...createConversationRoutes(getMemory),
      ...createContextRoutes(async () => agentMemory),
    ],
  },
})
