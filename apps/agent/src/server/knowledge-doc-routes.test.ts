import { randomUUID } from 'node:crypto'
import { Mastra } from '@mastra/core'
import { LibSQLStore } from '@mastra/libsql'
import { Hono } from 'hono'
import { afterEach, describe, expect, it } from 'vitest'

import type { MastraDBMessage } from '@mastra/core/agent'
import type { StorageThreadType } from '@mastra/core/memory'

import type { KnowledgeDocRun } from '@feynman-learn-partner/contracts'
import type { ConversationMemory } from './conversation-service'
import type { ConversationRuntimeConfig } from './settings-types'
import { createKnowledgeDocRoutes } from './knowledge-doc-routes'
import { createKnowledgeDocWorkflow } from '../mastra/workflows/knowledge-doc'
import type { KnowledgeDocGenerator } from '../mastra/workflows/knowledge-doc-generator'

const RESOURCE_ID = 'resource-a'
const THREAD_ID = 'thread-a'
const RUNTIME_CONFIG: ConversationRuntimeConfig = {
  modelEntryId: 'model-a',
  connectionId: 'connection-a',
  providerId: 'deepseek',
  providerName: 'DeepSeek',
  baseUrl: 'https://api.deepseek.com/v1',
  modelId: 'deepseek-chat',
  contextUsageLimit: 200_000,
}

function makeThread(): StorageThreadType {
  return {
    id: THREAD_ID,
    resourceId: RESOURCE_ID,
    title: '会话标题',
    metadata: { titleSource: 'auto', runtimeConfig: RUNTIME_CONFIG },
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  }
}

class FakeMemory implements ConversationMemory {
  thread: StorageThreadType | null = makeThread()

  async listThreads() {
    return { threads: this.thread ? [this.thread] : [] }
  }
  async createThread(): Promise<StorageThreadType> {
    throw new Error('not used')
  }
  async getThreadById() {
    return this.thread
  }
  async updateThread(input: {
    id: string
    title?: string
    metadata?: Record<string, unknown>
  }) {
    if (!this.thread) throw new Error('missing thread')
    this.thread = { ...this.thread, ...input }
    return this.thread
  }
  async deleteThread() {}
  async cloneThread(): Promise<never> {
    throw new Error('not used')
  }
  async saveMessages() {}
  async deleteMessages() {}
  async recall() {
    const message = {
      id: 'm1',
      role: 'user',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      threadId: THREAD_ID,
      resourceId: RESOURCE_ID,
      content: { format: 2, parts: [{ type: 'text', text: '问题' }] },
    } as MastraDBMessage
    return { messages: [message], hasMore: false }
  }
}

const generator: KnowledgeDocGenerator = {
  async generateOutline() {
    return '# 生成标题\n## 章节'
  },
  async generateDocument() {
    return '# 生成标题\n生成正文'
  },
}

const stores: LibSQLStore[] = []

afterEach(async () => {
  for (const store of stores.splice(0)) {
    await store.close()
  }
})

function createApp() {
  const memory = new FakeMemory()
  const workflow = createKnowledgeDocWorkflow({
    getMemory: async () => memory,
    generator,
    saveDocument: async input => ({
      documentId: input.runId,
      savedAt: '2026-01-02T03:04:05.000Z',
    }),
  })
  const storage = new LibSQLStore({
    id: `kd-routes-${randomUUID()}`,
    url: ':memory:',
  })
  stores.push(storage)
  const mastra = new Mastra({ storage, workflows: { knowledgeDoc: workflow } })
  const registered = mastra.getWorkflow('knowledgeDoc')

  const app = new Hono()
  for (const route of createKnowledgeDocRoutes({
    getMemory: async () => memory,
    getWorkflow: () => registered,
  })) {
    if (!('handler' in route)) throw new Error('Expected a Hono route handler')
    app.on([route.method], route.path, route.handler)
  }
  return { app }
}

function post(app: Hono, path: string, body: unknown) {
  return app.request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

async function startRun(app: Hono): Promise<string> {
  const response = await post(app, '/knowledge-docs/runs', {
    resourceId: RESOURCE_ID,
    threadId: THREAD_ID,
  })
  expect(response.status).toBe(201)
  const { runId } = (await response.json()) as { runId: string }
  return runId
}

async function getRun(app: Hono, runId: string): Promise<KnowledgeDocRun> {
  const response = await app.request(
    `/knowledge-docs/runs/${runId}?resourceId=${RESOURCE_ID}`,
  )
  expect(response.status).toBe(200)
  const { run } = (await response.json()) as { run: KnowledgeDocRun }
  return run
}

async function waitForStage(app: Hono, runId: string, stage: string) {
  const deadline = Date.now() + 3000
  for (;;) {
    const run = await getRun(app, runId)
    if (run.status === 'suspended' && run.stage === stage) return run
    if (Date.now() > deadline) throw new Error(`stage ${stage} not reached`)
    await new Promise(resolve => setTimeout(resolve, 10))
  }
}

describe('knowledge doc routes', () => {
  it('creates a run and exposes the suspended outline', async () => {
    const { app } = createApp()
    const runId = await startRun(app)
    const run = await waitForStage(app, runId, 'outline')

    expect(run.status).toBe('suspended')
    expect(run.outline).toBe('# 生成标题\n## 章节')
  })

  it('validates the create body and thread ownership', async () => {
    const { app } = createApp()
    const missing = await post(app, '/knowledge-docs/runs', {
      resourceId: RESOURCE_ID,
    })
    expect(missing.status).toBe(400)

    const foreign = await post(app, '/knowledge-docs/runs', {
      resourceId: 'resource-b',
      threadId: THREAD_ID,
    })
    expect(foreign.status).toBe(404)
  })

  it('rejects invalid JSON bodies', async () => {
    const { app } = createApp()
    const response = await app.request('/knowledge-docs/runs', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: '{oops',
    })
    expect(response.status).toBe(400)
  })

  it('guards run access by resource and existence', async () => {
    const { app } = createApp()
    const runId = await startRun(app)

    const foreign = await app.request(
      `/knowledge-docs/runs/${runId}?resourceId=resource-b`,
    )
    expect(foreign.status).toBe(404)

    const missing = await app.request(
      `/knowledge-docs/runs/missing?resourceId=${RESOURCE_ID}`,
    )
    expect(missing.status).toBe(404)
  })

  it('lists runs for a thread', async () => {
    const { app } = createApp()
    const runId = await startRun(app)
    await waitForStage(app, runId, 'outline')

    const response = await app.request(
      `/knowledge-docs/runs?resourceId=${RESOURCE_ID}&threadId=${THREAD_ID}`,
    )
    expect(response.status).toBe(200)
    const { runs } = (await response.json()) as { runs: KnowledgeDocRun[] }
    expect(runs.map(run => run.runId)).toContain(runId)
  })

  it('resumes through both stages and saves the document', async () => {
    const { app } = createApp()
    const runId = await startRun(app)
    await waitForStage(app, runId, 'outline')

    const first = await post(app, `/knowledge-docs/runs/${runId}/resume`, {
      resourceId: RESOURCE_ID,
      outline: '# 新标题\n## A',
    })
    expect(first.status).toBe(202)
    await waitForStage(app, runId, 'document')

    const second = await post(app, `/knowledge-docs/runs/${runId}/resume`, {
      resourceId: RESOURCE_ID,
      document: '# 最终标题\n正文',
    })
    expect(second.status).toBe(202)

    const deadline = Date.now() + 3000
    let run = await getRun(app, runId)
    while (run.status !== 'success' && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 10))
      run = await getRun(app, runId)
    }
    expect(run.status).toBe('success')
    expect(run.result).toEqual({ documentId: runId })
  })

  it('rejects resume with mismatched payload or wrong state', async () => {
    const { app } = createApp()
    const runId = await startRun(app)
    await waitForStage(app, runId, 'outline')

    const wrongKey = await post(app, `/knowledge-docs/runs/${runId}/resume`, {
      resourceId: RESOURCE_ID,
      document: 'x',
    })
    expect(wrongKey.status).toBe(400)

    const empty = await post(app, `/knowledge-docs/runs/${runId}/resume`, {
      resourceId: RESOURCE_ID,
      outline: '',
    })
    expect(empty.status).toBe(400)

    await post(app, `/knowledge-docs/runs/${runId}/resume`, {
      resourceId: RESOURCE_ID,
      outline: '# 新标题',
    })
    await waitForStage(app, runId, 'document')
    await post(app, `/knowledge-docs/runs/${runId}/resume`, {
      resourceId: RESOURCE_ID,
      document: '# 最终标题\n正文',
    })
    const deadline = Date.now() + 3000
    let run = await getRun(app, runId)
    while (run.status !== 'success' && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 10))
      run = await getRun(app, runId)
    }

    const conflict = await post(app, `/knowledge-docs/runs/${runId}/resume`, {
      resourceId: RESOURCE_ID,
      document: 'again',
    })
    expect(conflict.status).toBe(409)
  })

  it('persists drafts and rejects them when not suspended', async () => {
    const { app } = createApp()
    const runId = await startRun(app)
    await waitForStage(app, runId, 'outline')

    const draft = await app.request(`/knowledge-docs/runs/${runId}/draft`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ resourceId: RESOURCE_ID, content: '草稿' }),
    })
    expect(draft.status).toBe(204)
    expect((await getRun(app, runId)).draft).toBe('草稿')

    await post(app, `/knowledge-docs/runs/${runId}/resume`, {
      resourceId: RESOURCE_ID,
      outline: '# 新标题',
    })
    await waitForStage(app, runId, 'document')
    await post(app, `/knowledge-docs/runs/${runId}/resume`, {
      resourceId: RESOURCE_ID,
      document: '# 最终标题\n正文',
    })
    const deadline = Date.now() + 3000
    let run = await getRun(app, runId)
    while (run.status !== 'success' && Date.now() < deadline) {
      await new Promise(resolve => setTimeout(resolve, 10))
      run = await getRun(app, runId)
    }

    const conflict = await app.request(`/knowledge-docs/runs/${runId}/draft`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ resourceId: RESOURCE_ID, content: 'x' }),
    })
    expect(conflict.status).toBe(409)
  })
})
