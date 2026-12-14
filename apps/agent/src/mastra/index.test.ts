import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { resolveCorsOrigins } from './cors'

let directory: string
let storage: { close(): Promise<void> }

beforeAll(async () => {
  directory = await mkdtemp(join(tmpdir(), 'mastra-index-'))
  process.env.MASTRA_STORAGE_URL = `file:${join(directory, 'mastra.db')}`
})

afterAll(async () => {
  await storage?.close()
  await rm(directory, { recursive: true, force: true })
  delete process.env.MASTRA_STORAGE_URL
})

describe('Mastra singleton', () => {
  it('registers the v7 chat route, conversation routes, CORS, and Agent memory', async () => {
    const module = await import('./index')
    storage = module.storage
    const server = module.mastra.getServer()
    const paths = server?.apiRoutes?.map(route => route.path)

    expect(module.observability).toBeDefined()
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
        '/context/compact',
        '/knowledge-docs/runs',
        '/knowledge-docs/runs/:runId',
        '/knowledge-docs/runs/:runId/resume',
        '/knowledge-docs/runs/:runId/draft',
        '/knowledge-docs',
        '/knowledge-docs/:documentId',
        '/knowledge-docs/:documentId/visit',
        '/knowledge-docs/:documentId/favorite',
        '/settings',
        '/settings/models',
        '/settings/models/:id',
        '/settings/web-search',
        '/settings/conversation-defaults',
      ]),
    )
    expect(paths).not.toContain('/knowledge-docs/runs/:runId/reveal')
    const cors = server?.cors
    if (!cors) throw new Error('Expected CORS configuration')
    // 白名单的具体取值由 resolveCorsOrigins 的用例负责，这里只验证接线。
    expect(cors.origin).toEqual(resolveCorsOrigins(process.env.CORS_ORIGINS))
  })

  it('does not fall back to an environment model without runtime context', async () => {
    const module = await import('./index')

    await expect(module.personalAssistant.getModel()).rejects.toThrow(
      /runtime config/i,
    )
  })

  it('returns 409 when creating a conversation without a default model', async () => {
    const module = await import('./index')
    const server = module.mastra.getServer()
    const route = server?.apiRoutes?.find(
      route => route.path === '/conversations' && route.method === 'POST',
    )
    if (!route || !('handler' in route)) {
      throw new Error('Expected the conversation POST handler')
    }
    const { Hono } = await import('hono')
    const app = new Hono()
    app.on(['POST'], route.path, route.handler)

    const response = await app.request('/conversations', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ resourceId: 'resource-a' }),
    })

    expect(response.status).toBe(409)
    expect(await response.json()).toEqual({
      error: '请先在设置页配置默认模型',
    })
  })

  it('exports the knowledge document repository', async () => {
    const module = await import('./index')
    expect(module.knowledgeDocumentRepository).toBeDefined()
  })

  it('registers the knowledge doc workflow', async () => {
    const module = await import('./index')
    const workflow = module.mastra.getWorkflow('knowledgeDoc')
    expect(workflow).toBe(module.knowledgeDocWorkflow)
    expect(workflow.id).toBe('knowledge-doc')
  })
})
