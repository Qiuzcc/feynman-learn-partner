import { randomUUID } from 'node:crypto'
import { Mastra } from '@mastra/core'
import { InMemoryStore } from '@mastra/core/storage'
import { createWorkflowStateReader } from '@mastra/core/workflows'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { MastraDBMessage } from '@mastra/core/agent'
import type { StorageThreadType } from '@mastra/core/memory'

import type { ConversationMemory } from '../../services/conversation/conversation-service'
import type { ConversationRuntimeConfig } from '../../services/settings/settings-types'
import {
  createKnowledgeDocWorkflow,
  type SaveKnowledgeDocument,
} from './knowledge-doc'
import type { KnowledgeDocGenerator } from './knowledge-doc-generator'

const RESOURCE_ID = 'resource-a'
const THREAD_ID = 'thread-a'
const RUNTIME_CONFIG: ConversationRuntimeConfig = {
  modelEntryId: 'model-a',
  connectionId: 'connection-a',
  providerId: 'deepseek',
  providerName: 'DeepSeek',
  baseUrl: 'https://api.deepseek.com/v1',
  modelId: 'deepseek-chat',
  reasoningLevel: 'standard',
  contextUsageLimit: 400_000,
}

function makeThread(
  overrides: Partial<StorageThreadType> = {},
): StorageThreadType {
  return {
    id: THREAD_ID,
    resourceId: RESOURCE_ID,
    title: '会话标题',
    metadata: { titleSource: 'auto', runtimeConfig: RUNTIME_CONFIG },
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    ...overrides,
  }
}

function dbMessage(
  id: string,
  role: 'user' | 'assistant',
  text: string,
): MastraDBMessage {
  return {
    id,
    role,
    createdAt: new Date('2026-01-01T00:00:00.000Z'),
    threadId: THREAD_ID,
    resourceId: RESOURCE_ID,
    content: { format: 2, parts: [{ type: 'text', text }] },
  } as MastraDBMessage
}

class FakeMemory implements ConversationMemory {
  thread: StorageThreadType | null = makeThread()
  messages: MastraDBMessage[] = [
    dbMessage('m1', 'user', '问题'),
    dbMessage('m2', 'assistant', '回答'),
  ]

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
    return { messages: this.messages, hasMore: false }
  }
}

function createFakeGenerator(outline = '# 生成标题\n## 章节') {
  const calls = {
    outline: 0,
    document: 0,
    outlineInputs: [] as Parameters<
      KnowledgeDocGenerator['generateOutline']
    >[0][],
    documentInputs: [] as Parameters<
      KnowledgeDocGenerator['generateDocument']
    >[0][],
  }
  const generator: KnowledgeDocGenerator = {
    async generateOutline(input) {
      calls.outline += 1
      calls.outlineInputs.push(input)
      return outline
    },
    async generateDocument(input) {
      calls.document += 1
      calls.documentInputs.push(input)
      return '# 生成标题\n生成正文'
    },
  }
  return { generator, calls }
}

const SAVE_RESULT = {
  documentId: 'document-a',
  savedAt: '2026-01-02T03:04:05.000Z',
}

function setup(options: { outline?: string; saveError?: Error } = {}) {
  const memory = new FakeMemory()
  const { generator, calls } = createFakeGenerator(options.outline)
  const saveCalls: Parameters<SaveKnowledgeDocument>[0][] = []
  const saveDocument = vi.fn(
    async (input: Parameters<SaveKnowledgeDocument>[0]) => {
      saveCalls.push(input)
      if (options.saveError) throw options.saveError
      return SAVE_RESULT
    },
  )
  const workflow = createKnowledgeDocWorkflow({
    getMemory: async () => memory,
    generator,
    saveDocument,
  })
  const storage = new InMemoryStore({
    id: `kd-test-${randomUUID()}`,
  })
  stores.push(storage)
  const mastra = new Mastra({
    storage,
    workflows: { knowledgeDoc: workflow },
  })
  return {
    memory,
    calls,
    saveCalls,
    saveDocument,
    workflow: mastra.getWorkflow('knowledgeDoc'),
  }
}

const stores: InMemoryStore[] = []

afterEach(async () => {
  for (const store of stores.splice(0)) {
    await store.close()
  }
})

const INPUT = { resourceId: RESOURCE_ID, threadId: THREAD_ID }

describe('knowledge doc workflow', () => {
  it('uses the same text-only conversation for the outline and the document', async () => {
    const { workflow, memory, calls } = setup()
    memory.messages[1]!.content.parts.unshift({
      type: 'tool-invocation',
      toolInvocation: {
        state: 'result',
        toolCallId: 'fetch',
        toolName: 'webFetchTool',
        args: { url: 'https://fetch.test' },
        result: { content: '不应发给文档模型的网页全文' },
      },
    })
    const run = await workflow.createRun()
    await run.start({ inputData: INPUT })
    await run.resume({
      step: 'generate-outline',
      resumeData: { outline: '# 已确认大纲' },
    })

    for (const input of [calls.outlineInputs[0], calls.documentInputs[0]]) {
      expect(input?.transcript).toBe('**用户**：问题\n**助手**：回答')
      expect(input).not.toHaveProperty('sources')
    }
    expect(calls.documentInputs[0]?.outline).toBe('# 已确认大纲')
  })

  it('suspends at generate-outline after one outline generation', async () => {
    const { workflow, calls } = setup()
    const run = await workflow.createRun()
    const result = await run.start({ inputData: INPUT })

    expect(result.status).toBe('suspended')
    if (result.status !== 'suspended') throw new Error('unreachable')
    expect(result.suspended[0]?.at(-1)).toBe('generate-outline')
    expect(result.suspendPayload).toEqual({
      'generate-outline': { outline: '# 生成标题\n## 章节' },
    })
    expect(calls.outline).toBe(1)
    expect(calls.document).toBe(0)
  })

  it('passes the thread runtime snapshot to both generator calls', async () => {
    const { workflow, calls } = setup()
    const run = await workflow.createRun()
    await run.start({ inputData: INPUT })
    await run.resume({
      step: 'generate-outline',
      resumeData: { outline: '# 新标题\n## A' },
    })

    expect(calls.outlineInputs[0]?.runtimeConfig).toEqual(RUNTIME_CONFIG)
    expect(calls.documentInputs[0]?.runtimeConfig).toEqual(RUNTIME_CONFIG)

    const state = await workflow.getWorkflowRunById(run.runId)
    const extracted = createWorkflowStateReader(state!).getStepOutput<{
      runtimeConfig: ConversationRuntimeConfig
    }>('extract-history')
    const single = Array.isArray(extracted) ? extracted.at(-1) : extracted
    expect(single?.runtimeConfig).toEqual(RUNTIME_CONFIG)
  })

  it('fails clearly when the thread has no runtime snapshot', async () => {
    const { workflow, memory, calls } = setup()
    memory.thread = makeThread({ metadata: { titleSource: 'auto' } })
    const run = await workflow.createRun()

    const result = await run.start({ inputData: INPUT })

    expect(result.status).toBe('failed')
    if (result.status !== 'failed') throw new Error('unreachable')
    expect(result.error.message).toContain('请先在设置页配置默认模型')
    expect(calls.outline).toBe(0)
  })

  it('accepts an explicit null anchor', async () => {
    const { workflow } = setup()
    const run = await workflow.createRun()
    const result = await run.start({
      inputData: { ...INPUT, anchorMessageId: null },
    })

    expect(result.status).toBe('suspended')
  })

  it('accepts an anchor message id and reports message count', async () => {
    const { workflow } = setup()
    const run = await workflow.createRun()
    await run.start({
      inputData: { ...INPUT, anchorMessageId: 'm2' },
    })

    const state = await workflow.getWorkflowRunById(run.runId)
    expect(state?.payload?.anchorMessageId).toBe('m2')
    const extracted = createWorkflowStateReader(state!).getStepOutput<{
      messageCount: number
    }>('extract-history')
    const single = Array.isArray(extracted) ? extracted.at(-1) : extracted
    expect(single?.messageCount).toBe(2)
  })

  it('resumes outline without regenerating and suspends at generate-document', async () => {
    const { workflow, calls } = setup()
    const run = await workflow.createRun()
    await run.start({ inputData: INPUT })

    const result = await run.resume({
      step: 'generate-outline',
      resumeData: { outline: '# 新标题\n## A' },
    })

    expect(result.status).toBe('suspended')
    if (result.status !== 'suspended') throw new Error('unreachable')
    expect(result.suspended[0]?.at(-1)).toBe('generate-document')
    expect(result.suspendPayload).toMatchObject({
      'generate-document': {
        document: '# 生成标题\n生成正文',
        title: '新标题',
      },
    })
    expect(calls.outline).toBe(1)
    expect(calls.document).toBe(1)
  })

  it('saves the edited document with run and conversation identity and returns repository result', async () => {
    const { workflow, saveCalls } = setup()
    const run = await workflow.createRun()
    await run.start({ inputData: INPUT })
    await run.resume({
      step: 'generate-outline',
      resumeData: { outline: '# 新标题\n## A' },
    })

    const result = await run.resume({
      step: 'generate-document',
      resumeData: { document: '# 最终标题\n编辑后正文' },
    })

    expect(result.status).toBe('success')
    if (result.status !== 'success') throw new Error('unreachable')
    expect(saveCalls).toEqual([
      {
        runId: run.runId,
        resourceId: RESOURCE_ID,
        threadId: THREAD_ID,
        title: '最终标题',
        content: '# 最终标题\n编辑后正文',
      },
    ])
    expect(result.result).toEqual(SAVE_RESULT)
    expect(result.result).not.toHaveProperty('filePath')
    expect(result.result).not.toHaveProperty('fileName')
  })

  it('fails when the document save callback throws', async () => {
    const { workflow } = setup({ saveError: new Error('database unavailable') })
    const run = await workflow.createRun()
    await run.start({ inputData: INPUT })
    await run.resume({
      step: 'generate-outline',
      resumeData: { outline: '# 新标题\n## A' },
    })

    const result = await run.resume({
      step: 'generate-document',
      resumeData: { document: '# 最终标题\n编辑后正文' },
    })

    expect(result.status).toBe('failed')
    if (result.status !== 'failed') throw new Error('unreachable')
    expect(result.error.message).toContain('database unavailable')
  })

  it('fails with a readable error for an empty conversation', async () => {
    const { workflow, memory } = setup()
    memory.messages = []
    const run = await workflow.createRun()
    const result = await run.start({ inputData: INPUT })

    expect(result.status).toBe('failed')
    if (result.status !== 'failed') throw new Error('unreachable')
    expect(result.error.message).toContain('会话暂无可生成的内容')
  })

  it('fails when the thread belongs to another resource', async () => {
    const { workflow } = setup()
    const run = await workflow.createRun()
    const result = await run.start({
      inputData: { resourceId: 'resource-b', threadId: THREAD_ID },
    })

    expect(result.status).toBe('failed')
    if (result.status !== 'failed') throw new Error('unreachable')
    expect(result.error.message).toContain('Conversation not found')
  })

  it('falls back to thread title when the outline has no H1', async () => {
    const { workflow, saveCalls } = setup({ outline: '## 只有章节' })
    const run = await workflow.createRun()
    await run.start({ inputData: INPUT })
    await run.resume({
      step: 'generate-outline',
      resumeData: { outline: '## 只有章节' },
    })
    const result = await run.resume({
      step: 'generate-document',
      resumeData: { document: '无标题正文' },
    })

    expect(result.status).toBe('success')
    if (result.status !== 'success') throw new Error('unreachable')
    expect(saveCalls[0]?.title).toBe('会话标题')
  })
})
