import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

let directory: string
let storage: { close(): Promise<void> }

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'mastra-index-'))
  process.env.MASTRA_STORAGE_URL = `file:${join(directory, 'mastra.db')}`
  process.env.MODEL_ID = 'gpt-4o-mini'
})

afterAll(async () => {
  await storage?.close()
  await rm(directory, { recursive: true, force: true })
  delete process.env.MASTRA_STORAGE_URL
  delete process.env.MODEL_ID
})

describe('Mastra singleton', () => {
  it('registers the v7 chat route, conversation routes, CORS, and Agent memory', async () => {
    const module = await import('./index')
    storage = module.storage
    const server = module.mastra.getServer()
    const paths = server?.apiRoutes?.map(route => route.path)

    expect(module.mastra.getAgent('personalAssistant')).toBe(
      module.personalAssistant,
    )
    expect(await module.personalAssistant.getMemory()).toBe(module.agentMemory)
    expect(paths).toEqual(
      expect.arrayContaining([
        '/chat/:agentId',
        '/conversations',
        '/conversations/:threadId',
        '/conversations/:threadId/messages',
        '/conversations/:threadId/title',
        '/context/usage',
        '/context/compact',
      ]),
    )
    const cors = server?.cors
    if (!cors) throw new Error('Expected CORS configuration')
    expect(cors.origin).toEqual(['http://localhost:3000'])
  })
})
