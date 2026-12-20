import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Memory } from '@mastra/memory'
import type { RequestContext } from '@mastra/core/request-context'
import type { RunFence, WorkflowsStorage } from '@mastra/core/storage'
import {
  createWorkflowStateReader,
  type WorkflowState,
} from '@mastra/core/workflows'
import type { KnowledgeDocRun } from '@feynman-learn-partner/contracts'
import {
  KnowledgeDocService,
  lastVisibleMessageId,
} from './knowledge-doc-service'
import type { KnowledgeDocWorkflow } from '../../mastra/workflows/knowledge-doc'
import { documentsFor, type RunRecord } from './documents'
import {
  ExecutionError,
  releaseOwnership,
  renewOwnership,
  withExecutionFence,
  withRunFence,
  type Execution,
  type executionFor,
} from '../execution/execution'
import { memoryFor } from '../conversation/memory'
import type { BackendRuntime } from '../../runtime/runtime'
import type { Owner } from '../../auth/identity'
import type { BackendPools } from '../../db/pools'

const contentSchema = z
  .string()
  .refine(
    value =>
      Array.from(value).length >= 1 && Array.from(value).length <= 200000,
    'Invalid content length',
  )
const resumeSchema = z
  .object({
    outline: contentSchema.optional(),
    document: contentSchema.optional(),
  })
  .strict()
  .refine(
    value =>
      Number(value.outline !== undefined) +
        Number(value.document !== undefined) ===
      1,
    'Exactly one resume field is required',
  )

type WorkflowDeps = {
  memory: Memory
  execution: ReturnType<typeof executionFor>
  runtime: BackendRuntime
  workflow: KnowledgeDocWorkflow
  workflows: WorkflowsStorage
  db: BackendPools['db']
}
type WorkflowRun = Awaited<ReturnType<KnowledgeDocWorkflow['createRun']>>
type RunResult = { status: string }
type RunState = WorkflowState

export class KnowledgeWorkflowError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
  ) {
    super(message)
  }
}

function deferred<T>() {
  let resolve!: (value: T | PromiseLike<T>) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}

function parseResume(value: unknown): {
  key: 'outline' | 'document'
  content: string
} {
  const parsed = resumeSchema.safeParse(value)
  if (!parsed.success)
    throw new KnowledgeWorkflowError(400, 'Invalid resume payload')
  if (parsed.data.outline !== undefined)
    return { key: 'outline', content: parsed.data.outline }
  return { key: 'document', content: parsed.data.document! }
}

function stepIdForKey(key: 'outline' | 'document') {
  return key === 'outline' ? 'generate-outline' : 'generate-document'
}

const invalidModelMessage =
  '本次生成使用的模型已失效，请重新选择模型后再次生成。'

function invalidModelError() {
  return new KnowledgeWorkflowError(
    409,
    invalidModelMessage,
    'MODEL_REFERENCE_INVALID',
  )
}

function failedView(run: RunRecord): KnowledgeDocRun {
  return {
    runId: run.id,
    threadId: run.threadId,
    status: 'failed',
    stage: null,
    outline: null,
    document: null,
    title: null,
    draft: null,
    result: null,
    error:
      !run.modelEntryId || !run.connectionId
        ? invalidModelMessage
        : 'Workflow run is not recoverable',
    anchorMessageId: run.anchorMessageId,
    hasAnchor: true,
    steps: [],
    stats: { messageCount: null },
  }
}

function runningView(run: RunRecord): KnowledgeDocRun {
  return {
    runId: run.id,
    threadId: run.threadId,
    status: 'running',
    stage: null,
    outline: null,
    document: null,
    title: null,
    draft: null,
    result: null,
    error: null,
    anchorMessageId: run.anchorMessageId,
    hasAnchor: true,
    steps: [],
    stats: { messageCount: null },
  }
}

function savedView(
  run: RunRecord,
  document: { id: string; title: string },
): KnowledgeDocRun {
  return {
    runId: run.id,
    threadId: run.threadId,
    status: 'success',
    stage: 'saved',
    outline: null,
    document: null,
    title: document.title,
    draft: null,
    result: { documentId: document.id },
    error: null,
    anchorMessageId: run.anchorMessageId,
    hasAnchor: true,
    steps: [
      { id: 'extract-history', status: 'done' },
      { id: 'generate-outline', status: 'done' },
      { id: 'review-outline', status: 'done' },
      { id: 'generate-document', status: 'done' },
      { id: 'review-document', status: 'done' },
      { id: 'save-document', status: 'done' },
    ],
    stats: { messageCount: null },
  }
}

export function workflowFor(owner: Owner, deps: WorkflowDeps) {
  const scoped = memoryFor(deps)
  const store = documentsFor(owner, deps.db)
  const legacy = new KnowledgeDocService({
    getMemory: async () => deps.memory,
    getWorkflow: () => deps.workflow,
  })

  async function registration(runId: string): Promise<RunRecord> {
    const run = await store.getRun(runId)
    if (!run) throw new KnowledgeWorkflowError(404, 'Run not found')
    return run
  }

  async function stateFor(run: RunRecord): Promise<RunState | null> {
    const state = await deps.workflow.getWorkflowRunById(run.id)
    if (!state) return null
    const candidate = state as unknown as RunState
    const payload = candidate.payload as { threadId?: unknown } | undefined
    if (candidate.resourceId !== owner.resourceId)
      throw new KnowledgeWorkflowError(404, 'Run not found')
    if (payload?.threadId !== undefined && payload.threadId !== run.threadId)
      throw new KnowledgeWorkflowError(404, 'Run not found')
    return candidate
  }

  async function clearDraft(threadId: string, runId: string) {
    const thread = await deps.memory.getThreadById({ threadId })
    const draft = thread?.metadata?.knowledgeDocDraft
    if (
      !thread ||
      !draft ||
      typeof draft !== 'object' ||
      !('runId' in draft) ||
      draft.runId !== runId
    )
      return
    await deps.memory.updateThread({
      id: threadId,
      metadata: { ...thread.metadata, knowledgeDocDraft: null },
    })
  }

  async function finishCancellation(run: RunRecord, execution: Execution) {
    await withExecutionFence(execution, () => clearDraft(run.threadId, run.id))
    await store.updateRun(
      run.id,
      { status: 'cancelled', suspendedStep: null, updatedAt: new Date() },
      execution.generation,
    )
  }

  async function cancel(
    runId: string,
    discardDraft: boolean,
  ): Promise<KnowledgeDocRun> {
    const initial = await registration(runId)
    await scoped.ownedThread(owner, initial.threadId)
    if (initial.status === 'running')
      await store.requestCancellation(runId, 'running')
    const current = await registration(runId)
    if (['completed', 'failed', 'cancelled'].includes(current.status))
      return get(runId)
    try {
      await deps.execution.withExecution(
        owner,
        current.threadId,
        async execution => {
          const run = await registration(runId)
          if (run.status === 'suspended') {
            const view = await legacy.get(owner.resourceId, runId)
            const original =
              view.stage === 'outline' ? view.outline : view.document
            if (
              !discardDraft &&
              view.draft !== null &&
              view.draft !== original
            ) {
              throw new KnowledgeWorkflowError(
                409,
                'Draft confirmation required',
                'DRAFT_CONFIRMATION_REQUIRED',
              )
            }
            if (!(await store.requestCancellation(runId, 'suspended'))) return
          } else if (run.status === 'running') {
            if (!(await store.requestCancellation(runId, 'running'))) return
          } else if (run.status !== 'cancelling') return
          await finishCancellation(run, execution)
        },
      )
    } catch (error) {
      // 其他实例会在停止模型请求后收尾。草稿写入占锁时不冒充已取消。
      if (!(
        error instanceof ExecutionError &&
        error.status === 409 &&
        current.status === 'cancelling'
      ))
        throw error
    }
    return get(runId)
  }

  async function syncResult(
    runId: string,
    threadId: string,
    result: RunResult,
    generation: number,
  ) {
    if (result.status === 'success') {
      const document = await store.savedDocument(runId)
      if (!document) {
        await store.updateRun(
          runId,
          { status: 'failed', suspendedStep: null, updatedAt: new Date() },
          generation,
        )
        return
      }
      await store.updateRun(
        runId,
        { status: 'completed', suspendedStep: null, updatedAt: new Date() },
        generation,
      )
      await clearDraft(threadId, runId)
      return
    }
    if (result.status === 'suspended') {
      const run = await registration(runId)
      const state = await stateFor(run)
      const suspendedStep = state
        ? createWorkflowStateReader(state).getSuspendedStep()
        : null
      if (!suspendedStep) {
        await store.updateRun(
          runId,
          { status: 'failed', suspendedStep: null, updatedAt: new Date() },
          generation,
        )
        return
      }
      await store.updateRun(
        runId,
        {
          status: 'suspended',
          suspendedStep: suspendedStep.stepId,
          updatedAt: new Date(),
        },
        generation,
      )
      if (suspendedStep.stepId === 'generate-document')
        await clearDraft(threadId, runId)
      return
    }
    await store.updateRun(
      runId,
      { status: 'failed', suspendedStep: null, updatedAt: new Date() },
      generation,
    )
  }

  async function executeRun(
    runId: string,
    threadId: string,
    execution: Execution,
    launch: (
      run: WorkflowRun,
      requestContext: RequestContext,
    ) => Promise<RunResult>,
    requestContext: RequestContext,
  ) {
    let fence: RunFence | undefined
    let renewTimer: ReturnType<typeof setInterval> | undefined
    let stopTimer: ReturnType<typeof setInterval> | undefined
    let run: WorkflowRun | undefined
    let cancel = () => {}
    try {
      const current = await deps.workflows.getRunOwnership({ runId })
      if (current?.live)
        throw new KnowledgeWorkflowError(409, 'Workflow run is busy')
      const ownerId = randomUUID()
      const claim = await deps.workflows.claimRunOwnership({
        runId,
        ownerId,
        leaseMs: 300000,
        expectedGeneration: current?.generation ?? 0,
      })
      if (!claim.acquired)
        throw new KnowledgeWorkflowError(409, 'Workflow run is busy')
      fence = { runId, generation: claim.record.generation, ownerId }
      const claimedFence = fence
      let renewing = false
      cancel = () => {
        if (!run) return
        void withRunFence(claimedFence, () => run!.cancel()).catch(() => {})
      }
      renewTimer = setInterval(() => {
        if (renewing || execution.signal.aborted) return
        renewing = true
        void renewOwnership(deps.workflows, claimedFence, 300000)
          .catch(cancel)
          .finally(() => {
            renewing = false
          })
      }, 60000)
      renewTimer.unref()
      execution.signal.addEventListener('abort', cancel, { once: true })
      run = await deps.workflow.createRun({
        runId,
        resourceId: owner.resourceId,
      })
      if ((await registration(runId)).status === 'cancelling') return
      if (execution.signal.aborted) {
        cancel()
        throw new ExecutionError(409, 'Execution stopped')
      }
      let checking = false
      stopTimer = setInterval(async () => {
        if (checking) return
        checking = true
        try {
          if ((await store.getRun(runId))?.status === 'cancelling' && stopTimer)
            cancel()
        } catch {
          // 临时读取失败时由下一轮继续检查，执行权失效仍由续租逻辑中断。
        } finally {
          checking = false
        }
      }, 500)
      stopTimer.unref()
      const result = await withRunFence(claimedFence, () =>
        launch(run!, requestContext),
      )
      await syncResult(runId, threadId, result, execution.generation)
    } catch {
      const document = await store.savedDocument(runId)
      if (document)
        await store.updateRun(
          runId,
          { status: 'completed', suspendedStep: null, updatedAt: new Date() },
          execution.generation,
        )
      else
        await store.updateRun(
          runId,
          { status: 'failed', suspendedStep: null, updatedAt: new Date() },
          execution.generation,
        )
    } finally {
      clearInterval(stopTimer)
      stopTimer = undefined
      if (renewTimer) clearInterval(renewTimer)
      execution.signal.removeEventListener('abort', cancel)
      if (fence) await releaseOwnership(deps.workflows, fence, 300000)
      const latest = await registration(runId)
      if (latest.status === 'cancelling')
        await finishCancellation(latest, execution)
    }
  }

  async function start(threadId: string): Promise<{ runId: string }> {
    await scoped.ownedThread(owner, threadId)
    const ready = deferred<{ runId: string }>()
    let responded = false
    let runId: string | undefined
    const work = deps.execution.withExecution(
      owner,
      threadId,
      async execution => {
        try {
          await scoped.ownedThread(owner, threadId)
          await scoped.assertNoActiveKnowledgeRun(owner, threadId)
          const { messages } = await deps.memory.recall({
            threadId,
            perPage: false,
            orderBy: { field: 'createdAt', direction: 'ASC' },
          })
          const anchorMessageId = lastVisibleMessageId(messages)
          const models = await deps.runtime.bindWorkflowModels(owner, threadId)
          runId = randomUUID()
          await store.register(
            { runId, threadId, anchorMessageId, ...models },
            execution.generation,
          )
          const requestContext = deps.runtime.requestContext({
            owner,
            binding: models.outline,
            threadId,
            generation: execution.generation,
          })
          ready.resolve({ runId })
          responded = true
          await executeRun(
            runId,
            threadId,
            execution,
            async run =>
              run.start({
                inputData: {
                  resourceId: owner.resourceId,
                  threadId,
                  anchorMessageId,
                },
                requestContext,
              }),
            requestContext,
          )
          return { runId }
        } catch (error) {
          ready.reject(error)
          throw error
        }
      },
    )
    void work.catch(error => {
      if (!responded) ready.reject(error)
      else
        console.error('Knowledge workflow background failure', {
          runId,
          error: error instanceof Error ? error.name : 'UnknownError',
        })
    })
    return ready.promise
  }

  async function resume(
    runId: string,
    payload: unknown,
  ): Promise<{ runId: string }> {
    const resume = parseResume(payload)
    const initial = await registration(runId)
    const ready = deferred<{ runId: string }>()
    let responded = false
    const work = deps.execution.withExecution(
      owner,
      initial.threadId,
      async execution => {
        try {
          const run = await registration(runId)
          if (
            run.status === 'failed' &&
            (!run.modelEntryId || !run.connectionId)
          )
            throw invalidModelError()
          if (run.status !== 'suspended')
            throw new KnowledgeWorkflowError(409, 'Run is not resumable')
          const state = await stateFor(run)
          if (!state || state.status !== 'suspended')
            throw new KnowledgeWorkflowError(409, 'Run is not suspended')
          const suspendedStep =
            createWorkflowStateReader(state).getSuspendedStep()
          if (!suspendedStep)
            throw new KnowledgeWorkflowError(409, 'Run is not suspended')
          if (suspendedStep.stepId !== stepIdForKey(resume.key))
            throw new KnowledgeWorkflowError(409, 'Resume step is stale')
          if (!run.modelEntryId || !run.connectionId) {
            await store.updateRun(
              runId,
              { status: 'failed', suspendedStep: null, updatedAt: new Date() },
              execution.generation,
            )
            throw invalidModelError()
          }
          // 旧任务只有一组引用。新任务在确认大纲后使用启动时固定的正文配置。
          const binding = {
            modelEntryId: run.documentModelEntryId ?? run.modelEntryId,
            connectionId: run.documentConnectionId ?? run.connectionId,
            ...(run.documentReasoningLevel && {
              reasoningLevel: run.documentReasoningLevel,
            }),
            contextUsageLimit: null,
          }
          try {
            await deps.runtime.resolveModel(owner, binding)
          } catch {
            await store.updateRun(
              runId,
              { status: 'failed', suspendedStep: null, updatedAt: new Date() },
              execution.generation,
            )
            throw invalidModelError()
          }
          await store.updateRun(
            runId,
            { status: 'running', suspendedStep: null, updatedAt: new Date() },
            execution.generation,
          )
          await clearDraft(run.threadId, runId)
          const requestContext = deps.runtime.requestContext({
            owner,
            binding,
            threadId: run.threadId,
            generation: execution.generation,
          })
          ready.resolve({ runId })
          responded = true
          await executeRun(
            runId,
            run.threadId,
            execution,
            async workflowRun =>
              workflowRun.resume({
                step: suspendedStep.stepId,
                resumeData: { [resume.key]: resume.content },
                requestContext,
              }),
            requestContext,
          )
          return { runId }
        } catch (error) {
          ready.reject(error)
          throw error
        }
      },
    )
    void work.catch(error => {
      if (!responded) ready.reject(error)
      else
        console.error('Knowledge workflow background failure', {
          runId,
          error: error instanceof Error ? error.name : 'UnknownError',
        })
    })
    return ready.promise
  }

  async function saveDraft(
    runId: string,
    content: string,
  ): Promise<{ ok: true }> {
    if (!contentSchema.safeParse(content).success)
      throw new KnowledgeWorkflowError(400, 'Invalid draft content')
    const run = await registration(runId)
    return deps.execution.withExecution(
      owner,
      run.threadId,
      async execution => {
        const current = await registration(runId)
        if (current.status !== 'suspended')
          throw new KnowledgeWorkflowError(409, 'Draft step is stale')
        const state = await stateFor(current)
        if (!state || state.status !== 'suspended')
          throw new KnowledgeWorkflowError(409, 'Draft step is stale')
        const suspendedStep =
          createWorkflowStateReader(state).getSuspendedStep()
        if (
          !suspendedStep ||
          !['generate-outline', 'generate-document'].includes(
            suspendedStep.stepId,
          )
        )
          throw new KnowledgeWorkflowError(409, 'Draft step is stale')
        await withExecutionFence(execution, () =>
          legacy.saveDraft(owner.resourceId, runId, content),
        )
        return { ok: true as const }
      },
    )
  }

  async function get(runId: string): Promise<KnowledgeDocRun> {
    const run = await registration(runId)
    const document = await store.savedDocument(runId)
    if (document) return savedView(run, document)
    if (run.status === 'failed') return failedView(run)
    if (run.status === 'cancelling' || run.status === 'cancelled')
      return { ...runningView(run), status: run.status }
    const state = await stateFor(run)
    if (!state)
      return run.status === 'running' ? runningView(run) : failedView(run)
    const payload = state.payload as { threadId?: unknown } | undefined
    if (payload?.threadId === undefined && run.status === 'running')
      return runningView(run)
    const view = await legacy.get(owner.resourceId, runId)
    // 确认大纲后，卡片会在下次轮询前切换到正文生成。
    if (
      view.status === 'running' ||
      (view.status === 'suspended' && view.stage === 'outline')
    ) {
      view.generationModels = await store.generationModels(run)
    }
    return view
  }

  async function list(threadId: string): Promise<KnowledgeDocRun[]> {
    await scoped.ownedThread(owner, threadId)
    const runs = await store.listRuns(threadId)
    return Promise.all(runs.map(run => get(run.id)))
  }

  async function reconcile(runId: string): Promise<void> {
    const run = await registration(runId)
    if (['completed', 'failed', 'cancelled'].includes(run.status)) return
    await deps.execution.withExecution(owner, run.threadId, async execution => {
      const current = await registration(runId)
      if (['completed', 'failed', 'cancelled'].includes(current.status)) return
      if (current.status === 'cancelling')
        return finishCancellation(current, execution)
      const document = await store.savedDocument(runId)
      if (document || current.savedAt) {
        await store.updateRun(
          runId,
          { status: 'completed', suspendedStep: null, updatedAt: new Date() },
          execution.generation,
        )
        return
      }
      if (!current.modelEntryId || !current.connectionId) {
        await store.updateRun(
          runId,
          { status: 'failed', suspendedStep: null, updatedAt: new Date() },
          execution.generation,
        )
        return
      }
      const state = await stateFor(current)
      if (state?.status === 'suspended') {
        const suspendedStep =
          createWorkflowStateReader(state).getSuspendedStep()
        if (suspendedStep) {
          await store.updateRun(
            runId,
            {
              status: 'suspended',
              suspendedStep: suspendedStep.stepId,
              updatedAt: new Date(),
            },
            execution.generation,
          )
          return
        }
      }
      await store.updateRun(
        runId,
        { status: 'failed', suspendedStep: null, updatedAt: new Date() },
        execution.generation,
      )
    })
  }

  return { start, resume, cancel, saveDraft, get, list, reconcile }
}

export type BackendWorkflow = ReturnType<typeof workflowFor>
