import assert from 'node:assert/strict'
import test from 'node:test'
import { Mastra } from '@mastra/core/mastra'
import { createStep, createWorkflow } from '@mastra/core/workflows'
import { z } from 'zod'
import { createIsolatedStorage } from '../../helpers/isolated-storage'

type Validation = ReturnType<typeof createIsolatedStorage>
type Store = ReturnType<Validation['createStore']>

const threadId = 'lesson'
const resourceId = 'student'
const workflowName = 'review'
const runId = 'review-run'

async function verifyReopen(
  tables: string[],
  write: (store: Store) => Promise<void>,
  read: (store: Store) => Promise<void>,
) {
  const { appPool, observabilityPool, schema, createStore, close } =
    createIsolatedStorage()
  try {
    for (const operation of [write, read]) {
      const store = createStore()
      try {
        await store.init()
        await operation(store)
      } finally {
        await store.close()
      }
    }
    for (const table of tables) {
      const name = `${schema}.${table}`
      const { rows } = await appPool.query(
        `SELECT EXISTS (SELECT 1 FROM "${schema}"."${table}") AS populated`,
      )
      assert.equal(rows[0].populated, true, name)
      const obs = await observabilityPool.query(
        'SELECT to_regclass($1) AS relation',
        [name],
      )
      assert.equal(obs.rows[0].relation, null, name)
    }
  } finally {
    await close()
  }
}

test('重建 Store 后从业务库读取会话、时序消息和两类记忆', async () => {
  await verifyReopen(
    [
      'mastra_threads',
      'mastra_messages',
      'mastra_resources',
      'mastra_observational_memory',
    ],
    async writer => {
      const memory = await writer.getStore('memory')
      assert.ok(memory)
      const createdAt = new Date('2026-01-01T00:00:00Z')
      const answeredAt = new Date(createdAt.getTime() + 1000)
      await memory.saveThread({
        thread: {
          id: threadId,
          resourceId,
          title: '分数',
          createdAt,
          updatedAt: createdAt,
        },
      })
      await memory.saveMessages({
        messages: [
          {
            id: 'answer',
            threadId,
            resourceId,
            role: 'assistant',
            createdAt: answeredAt,
            content: { format: 2, parts: [{ type: 'text', text: '1/2' }] },
          },
          {
            id: 'question',
            threadId,
            resourceId,
            role: 'user',
            createdAt,
            content: {
              format: 2,
              parts: [{ type: 'text', text: '一半是多少？' }],
            },
          },
        ],
      })
      await memory.saveResource({
        resource: {
          id: resourceId,
          workingMemory: '偏好图解',
          createdAt,
          updatedAt: createdAt,
        },
      })
      const observation = await memory.initializeObservationalMemory({
        threadId,
        resourceId,
        scope: 'thread',
        config: {},
      })
      await memory.updateActiveObservations({
        id: observation.id,
        observations: '正在学习分数',
        tokenCount: 6,
        lastObservedAt: answeredAt,
      })
    },
    async reader => {
      const memory = await reader.getStore('memory')
      assert.ok(memory)
      const thread = await memory.getThreadById({ threadId })
      assert.equal(thread?.id, threadId)
      assert.equal(thread.resourceId, resourceId)
      assert.equal(thread.title, '分数')
      const { messages } = await memory.listMessages({
        threadId,
        resourceId,
        orderBy: { field: 'createdAt', direction: 'ASC' },
      })
      assert.deepEqual(
        messages.map(m => [
          m.id,
          m.threadId,
          m.resourceId,
          m.role,
          m.content.parts,
        ]),
        [
          [
            'question',
            threadId,
            resourceId,
            'user',
            [{ type: 'text', text: '一半是多少？' }],
          ],
          [
            'answer',
            threadId,
            resourceId,
            'assistant',
            [{ type: 'text', text: '1/2' }],
          ],
        ],
      )
      const resource = await memory.getResourceById({ resourceId })
      assert.equal(resource?.id, resourceId)
      assert.equal(resource.workingMemory, '偏好图解')
      const observation = await memory.getObservationalMemory(
        threadId,
        resourceId,
      )
      assert.equal(observation?.threadId, threadId)
      assert.equal(observation.resourceId, resourceId)
      assert.equal(observation.activeObservations, '正在学习分数')
    },
  )
})

function createReview(storage: Store) {
  const inputSchema = z.object({ topic: z.string() })
  const outputSchema = z.object({ result: z.string() })
  const review = createStep({
    id: 'grade',
    inputSchema,
    outputSchema,
    resumeSchema: z.object({ score: z.number() }),
    execute: async ({ inputData, resumeData, suspend }) => {
      if (!resumeData) return suspend({})
      return { result: `${inputData.topic}:${resumeData.score}` }
    },
  })
  const workflow = createWorkflow({
    id: workflowName,
    inputSchema,
    outputSchema,
  })
    .then(review)
    .commit()
  const mastra = new Mastra({
    storage,
    workflows: { review: workflow },
    logger: false,
  })
  return mastra.getWorkflow('review').createRun({ runId, resourceId })
}

test('新工作流实例从业务库的挂起快照继续执行', async () => {
  await verifyReopen(
    ['mastra_workflow_snapshot'],
    async writer => {
      const run = await createReview(writer)
      const started = await run.start({ inputData: { topic: '分数' } })
      assert.equal(started.status, 'suspended')
    },
    async reader => {
      const workflows = await reader.getStore('workflows')
      assert.ok(workflows)
      const saved = await workflows.getWorkflowRunById({ workflowName, runId })
      assert.equal(saved?.resourceId, resourceId)
      const snapshot = await workflows.loadWorkflowSnapshot({
        workflowName,
        runId,
      })
      assert.equal(snapshot?.status, 'suspended')
      const run = await createReview(reader)
      const resumed = await run.resume({
        step: 'grade',
        resumeData: { score: 95 },
      })
      assert.equal(resumed.status, 'success')
      assert.deepEqual(resumed.result, { result: '分数:95' })
    },
  )
})
