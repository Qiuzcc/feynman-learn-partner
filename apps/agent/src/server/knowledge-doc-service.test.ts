import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { Mastra } from '@mastra/core'
import { LibSQLStore } from '@mastra/libsql'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { MastraDBMessage } from '@mastra/core/agent'
import type { StorageThreadType } from '@mastra/core/memory'

import type { ConversationMemory } from './conversation-service'
import {
  KnowledgeDocConflictError,
  KnowledgeDocService,
  type KnowledgeDocRun,
} from './knowledge-doc-service'
import { createKnowledgeDocWorkflow } from '../mastra/workflows/knowledge-doc'
import type { KnowledgeDocGenerator } from '../mastra/workflows/knowledge-doc-generator'

const RESOURCE_ID = 'resource-a'
const THREAD_ID = 'thread-a'

function makeThread(id = THREAD_ID): StorageThreadType {
  return {
    id,
    resourceId: RESOURCE_ID,
    title: '会话标题',
    metadata: { titleSource: 'auto' },
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
  }
}

function dbMessage(id: string, threadId: string): MastraDBMessage {
  return {
    id,
    role: 'user',
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    threadId,
    resourceId: RESOURCE_ID,
    content: { format: 2, parts: [{ type: 'text', text: '问题' }] },
  } as MastraDBMessage
}

class FakeMemory implements ConversationMemory {
  threads = new Map<string, StorageThreadType>([[THREAD_ID, makeThread()]])
  messages: MastraDBMessage[] = [dbMessage('m1', THREAD_ID)]

  async listThreads() {
    return { threads: [...this.threads.values()] }
  }
  async createThread(): Promise<StorageThreadType> {
    throw new Error('not used')
  }
  async getThreadById({ threadId }: { threadId: string }) {
    return this.threads.get(threadId) ?? null
  }
  async updateThread(input: {
    id: string
    title?: string
    metadata?: Record<string, unknown>
  }) {
    const current = this.threads.get(input.id)
    if (!current) throw new Error('missing thread')
    const updated = { ...current, ...input }
    this.threads.set(input.id, updated)
    return updated
  }
  async deleteThread() {}
  async recall(args: { threadId: string }) {
    return {
      messages: this.messages.filter(item => item.threadId === args.threadId),
      hasMore: false,
    }
  }
}

function createFakeGenerator() {
  let releaseOutline: (() => void) | null = null
  const outlineGate = new Promise<void>(resolve => {
    releaseOutline = resolve
  })
  const generator: KnowledgeDocGenerator = {
    async generateOutline() {
      await outlineGate
      return '# 生成标题\n## 章节'
    },
    async generateDocument() {
      return '# 生成标题\n生成正文'
    },
  }
  return { generator, releaseOutline: () => releaseOutline?.() }
}

const stores: LibSQLStore[] = []

afterEach(async () => {
  for (const store of stores.splice(0)) {
    await store.close()
  }
})

function setup() {
  const memory = new FakeMemory()
  const { generator, releaseOutline } = createFakeGenerator()
  const docsDir = mkdtempSync(join(tmpdir(), 'kd-svc-'))
  const workflow = createKnowledgeDocWorkflow({
    getMemory: async () => memory,
    generator,
    docsDir,
  })
  const storage = new LibSQLStore({
    id: `kd-svc-${randomUUID()}`,
    url: ':memory:',
  })
  stores.push(storage)
  const mastra = new Mastra({ storage, workflows: { knowledgeDoc: workflow } })
  const registered = mastra.getWorkflow('knowledgeDoc')
  const revealPath = vi.fn()
  const service = new KnowledgeDocService({
    getMemory: async () => memory,
    getWorkflow: () => registered,
    revealPath,
  })
  return {
    memory,
    service,
    docsDir,
    workflow: registered,
    revealPath,
    releaseOutline,
  }
}

async function waitForRun(
  service: KnowledgeDocService,
  runId: string,
  predicate: (run: KnowledgeDocRun) => boolean,
): Promise<KnowledgeDocRun> {
  const deadline = Date.now() + 3000
  for (;;) {
    const run = await service.get(RESOURCE_ID, runId)
    if (predicate(run)) return run
    if (Date.now() > deadline) {
      throw new Error(
        `run did not reach expected state: ${JSON.stringify(run)}`,
      )
    }
    await new Promise(resolve => setTimeout(resolve, 10))
  }
}

async function startSuspendedOutline(service: KnowledgeDocService) {
  const { runId } = await service.start(RESOURCE_ID, THREAD_ID)
  return waitForRun(service, runId, run => run.status === 'suspended')
}

describe('KnowledgeDocService', () => {
  it('maps a suspended outline run to the DTO', async () => {
    const { service, releaseOutline } = setup()
    releaseOutline()
    const run = await startSuspendedOutline(service)

    expect(run).toMatchObject({
      threadId: THREAD_ID,
      status: 'suspended',
      stage: 'outline',
      outline: '# 生成标题\n## 章节',
      document: null,
      draft: null,
      result: null,
      error: null,
    })
  })

  it('captures the last message id as the anchor', async () => {
    const { service, releaseOutline } = setup()
    releaseOutline()
    const run = await startSuspendedOutline(service)

    expect(run.anchorMessageId).toBe('m1')
    expect(run.hasAnchor).toBe(true)
    expect(run.stats).toEqual({ messageCount: 1, sourceCount: 0 })
  })

  it('marks runs without anchor info as legacy', async () => {
    const { service, workflow, releaseOutline } = setup()
    releaseOutline()
    const created = await workflow.createRun({ resourceId: RESOURCE_ID })
    await created.startAsync({
      inputData: { resourceId: RESOURCE_ID, threadId: THREAD_ID },
    })

    const run = await waitForRun(
      service,
      created.runId,
      item => item.status === 'suspended',
    )
    expect(run.anchorMessageId).toBeNull()
    expect(run.hasAnchor).toBe(false)
  })

  it('keeps an explicit null anchor for an empty conversation', async () => {
    const { service, memory, releaseOutline } = setup()
    releaseOutline()
    memory.messages = []

    const { runId } = await service.start(RESOURCE_ID, THREAD_ID)
    const run = await waitForRun(
      service,
      runId,
      item => item.status === 'failed',
    )
    expect(run.anchorMessageId).toBeNull()
    expect(run.hasAnchor).toBe(true)
  })

  it('maps the six-step timeline across stages', async () => {
    const { service, releaseOutline } = setup()
    releaseOutline()
    const outlineRun = await startSuspendedOutline(service)
    expect(outlineRun.steps).toEqual([
      { id: 'extract-history', status: 'done' },
      { id: 'generate-outline', status: 'done' },
      { id: 'review-outline', status: 'waiting_user' },
      { id: 'generate-document', status: 'pending' },
      { id: 'review-document', status: 'pending' },
      { id: 'save-document', status: 'pending' },
    ])

    await service.resume(RESOURCE_ID, outlineRun.runId, {
      outline: '# 新标题\n## A',
    })
    const documentRun = await waitForRun(
      service,
      outlineRun.runId,
      item => item.status === 'suspended' && item.stage === 'document',
    )
    expect(documentRun.steps).toEqual([
      { id: 'extract-history', status: 'done' },
      { id: 'generate-outline', status: 'done' },
      { id: 'review-outline', status: 'done' },
      { id: 'generate-document', status: 'done' },
      { id: 'review-document', status: 'waiting_user' },
      { id: 'save-document', status: 'pending' },
    ])
  })

  it('marks the failing step and leaves later steps pending', async () => {
    const { service, memory } = setup()
    memory.messages = []
    const { runId } = await service.start(RESOURCE_ID, THREAD_ID)
    const run = await waitForRun(
      service,
      runId,
      item => item.status === 'failed',
    )

    expect(run.steps.map(step => step.status)).toEqual([
      'failed',
      'pending',
      'pending',
      'pending',
      'pending',
      'pending',
    ])
  })

  it('maps a suspended document run with edited outline', async () => {
    const { service, releaseOutline } = setup()
    releaseOutline()
    const outlineRun = await startSuspendedOutline(service)

    await service.resume(RESOURCE_ID, outlineRun.runId, {
      outline: '# 新标题\n## A',
    })
    const run = await waitForRun(
      service,
      outlineRun.runId,
      item => item.status === 'suspended' && item.stage === 'document',
    )

    expect(run.outline).toBe('# 新标题\n## A')
    expect(run.document).toBe('# 生成标题\n生成正文')
    expect(run.title).toBe('新标题')
  })

  it('maps a saved run with result', async () => {
    const { service, releaseOutline, docsDir } = setup()
    releaseOutline()
    const outlineRun = await startSuspendedOutline(service)
    await service.resume(RESOURCE_ID, outlineRun.runId, {
      outline: '# 新标题\n## A',
    })
    await waitForRun(
      service,
      outlineRun.runId,
      item => item.stage === 'document',
    )
    await service.resume(RESOURCE_ID, outlineRun.runId, {
      document: '# 最终标题\n正文',
    })
    const run = await waitForRun(
      service,
      outlineRun.runId,
      item => item.status === 'success',
    )

    expect(run.stage).toBe('saved')
    expect(run.result).toEqual({
      filePath: join(docsDir, '最终标题.md'),
      fileName: '最终标题.md',
    })
  })

  it('reveals the saved document in the file manager', async () => {
    const { service, releaseOutline, docsDir, revealPath } = setup()
    releaseOutline()
    const outlineRun = await startSuspendedOutline(service)
    await service.resume(RESOURCE_ID, outlineRun.runId, {
      outline: '# 新标题\n## A',
    })
    await waitForRun(
      service,
      outlineRun.runId,
      item => item.stage === 'document',
    )
    await service.resume(RESOURCE_ID, outlineRun.runId, {
      document: '# 最终标题\n正文',
    })
    await waitForRun(
      service,
      outlineRun.runId,
      item => item.status === 'success',
    )

    await service.reveal(RESOURCE_ID, outlineRun.runId)

    expect(revealPath).toHaveBeenCalledWith(join(docsDir, '最终标题.md'))
  })

  it('rejects revealing a run that is not saved yet', async () => {
    const { service, releaseOutline, revealPath } = setup()
    releaseOutline()
    const run = await startSuspendedOutline(service)

    await expect(
      service.reveal(RESOURCE_ID, run.runId),
    ).rejects.toBeInstanceOf(KnowledgeDocConflictError)
    expect(revealPath).not.toHaveBeenCalled()
  })

  it('persists drafts per run and clears them on resume', async () => {
    const { service, releaseOutline } = setup()
    releaseOutline()
    const run = await startSuspendedOutline(service)

    await service.saveDraft(RESOURCE_ID, run.runId, '草稿内容')
    const withDraft = await service.get(RESOURCE_ID, run.runId)
    expect(withDraft.draft).toBe('草稿内容')

    await service.resume(RESOURCE_ID, run.runId, { outline: '# 新标题' })
    const resumed = await waitForRun(
      service,
      run.runId,
      item => item.stage === 'document',
    )
    expect(resumed.draft).toBeNull()

    const second = await service.start(RESOURCE_ID, THREAD_ID)
    await service.saveDraft(RESOURCE_ID, run.runId, '旧草稿')
    const secondRun = await waitForRun(
      service,
      second.runId,
      item => item.status === 'suspended',
    )
    expect(secondRun.draft).toBeNull()
  })

  it('rejects access from another resource', async () => {
    const { service, releaseOutline } = setup()
    releaseOutline()
    const run = await startSuspendedOutline(service)

    await expect(service.get('resource-b', run.runId)).rejects.toMatchObject({
      status: 404,
    })
    await expect(service.start('resource-b', THREAD_ID)).rejects.toMatchObject({
      status: 404,
    })
    await expect(service.get(RESOURCE_ID, 'missing-run')).rejects.toMatchObject(
      {
        status: 404,
      },
    )
  })

  it('rejects resume when not suspended or payload mismatches the stage', async () => {
    const { service, releaseOutline } = setup()
    releaseOutline()
    const run = await startSuspendedOutline(service)

    await expect(
      service.resume(RESOURCE_ID, run.runId, { document: 'x' }),
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      service.resume(RESOURCE_ID, run.runId, {}),
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      service.resume(RESOURCE_ID, run.runId, { outline: '' }),
    ).rejects.toMatchObject({ status: 400 })
    await expect(
      service.resume(RESOURCE_ID, run.runId, { outline: '长'.repeat(200_001) }),
    ).rejects.toMatchObject({ status: 400 })

    await service.resume(RESOURCE_ID, run.runId, { outline: '# 新标题' })
    await waitForRun(service, run.runId, item => item.stage === 'document')
    await service.resume(RESOURCE_ID, run.runId, {
      document: '# 最终标题\n正文',
    })
    const saved = await waitForRun(
      service,
      run.runId,
      item => item.status === 'success',
    )

    await expect(
      service.resume(RESOURCE_ID, saved.runId, { document: 'again' }),
    ).rejects.toBeInstanceOf(KnowledgeDocConflictError)
  })

  it('lists runs for the thread newest first and excludes other threads', async () => {
    const { service, memory, releaseOutline } = setup()
    releaseOutline()
    const first = await startSuspendedOutline(service)
    const second = await service.start(RESOURCE_ID, THREAD_ID)
    await waitForRun(service, second.runId, item => item.status === 'suspended')

    memory.threads.set('thread-b', makeThread('thread-b'))
    memory.messages.push(dbMessage('m2', 'thread-b'))
    const other = await service.start(RESOURCE_ID, 'thread-b')
    await waitForRun(service, other.runId, item => item.status === 'suspended')

    const runs = await service.list(RESOURCE_ID, THREAD_ID)
    expect(runs.map(item => item.runId)).toEqual([second.runId, first.runId])
  })

  it('reports running stage outline while generation is in flight', async () => {
    const { service, releaseOutline } = setup()
    const { runId } = await service.start(RESOURCE_ID, THREAD_ID)

    const running = await service.get(RESOURCE_ID, runId)
    expect(running.status).toBe('running')
    expect(running.stage).toBe('outline')

    releaseOutline()
    await waitForRun(service, runId, item => item.status === 'suspended')
  })
})
