import {
  createWorkflowStateReader,
  type WorkflowState,
} from '@mastra/core/workflows'

import type { KnowledgeDocWorkflow } from '../mastra/workflows/knowledge-doc'
import {
  ConversationNotFoundError,
  ConversationValidationError,
  type ConversationMemory,
} from './conversation-service'

export type KnowledgeDocStepStatus =
  'pending' | 'running' | 'waiting_user' | 'done' | 'failed'

export type KnowledgeDocStep = {
  id:
    | 'extract-history'
    | 'generate-outline'
    | 'review-outline'
    | 'generate-document'
    | 'review-document'
    | 'save-document'
  status: KnowledgeDocStepStatus
}

export type KnowledgeDocRun = {
  runId: string
  threadId: string
  status: 'running' | 'suspended' | 'success' | 'failed'
  stage: 'outline' | 'document' | 'saved' | null
  outline: string | null
  document: string | null
  title: string | null
  draft: string | null
  result: { filePath: string; fileName: string } | null
  error: string | null
  anchorMessageId: string | null
  // false 表示该 run 早于锚点方案创建（payload 中没有 anchor 字段），对话区不应渲染。
  hasAnchor: boolean
  steps: KnowledgeDocStep[]
  stats: { messageCount: number | null; sourceCount: number }
}

export class KnowledgeDocConflictError extends Error {
  readonly status = 409

  constructor() {
    super('Workflow run is not suspended')
    this.name = 'KnowledgeDocConflictError'
  }
}

const MAX_CONTENT_CHARACTERS = 200_000
const DRAFT_METADATA_KEY = 'knowledgeDocDraft'

type KnowledgeDocServiceDeps = {
  getMemory: () => Promise<ConversationMemory>
  // Workflow exposes a builder `.then`, so it must never be returned from an
  // async function: promise assimilation would call workflow.then(resolve).
  getWorkflow: () => KnowledgeDocWorkflow
  revealPath: (filePath: string) => void
}

type DraftMetadata = { runId: string; content: string }

function readDraft(
  metadata: Record<string, unknown> | undefined,
): DraftMetadata | null {
  const value = metadata?.[DRAFT_METADATA_KEY]
  if (
    typeof value === 'object' &&
    value !== null &&
    'runId' in value &&
    'content' in value &&
    typeof value.runId === 'string' &&
    typeof value.content === 'string'
  ) {
    return { runId: value.runId, content: value.content }
  }
  return null
}

function assertContent(content: string): void {
  const length = Array.from(content).length
  if (length < 1 || length > MAX_CONTENT_CHARACTERS) {
    throw new ConversationValidationError(
      `Content must contain 1-${MAX_CONTENT_CHARACTERS} characters`,
    )
  }
}

export class KnowledgeDocService {
  constructor(private readonly deps: KnowledgeDocServiceDeps) {}

  async start(
    resourceId: string,
    threadId: string,
  ): Promise<{ runId: string }> {
    await this.ownedThread(resourceId, threadId)
    const memory = await this.deps.getMemory()
    const { messages } = await memory.recall({
      threadId,
      perPage: false,
      orderBy: { field: 'createdAt', direction: 'ASC' },
    })
    const anchorMessageId =
      [...messages].sort(
        (left, right) => left.createdAt.getTime() - right.createdAt.getTime(),
      )[messages.length - 1]?.id ?? null

    const workflow = this.deps.getWorkflow()
    const run = await workflow.createRun({ resourceId })
    // 空会话也要写入显式 null：与早于锚点方案的旧 run（payload 无该字段）区分。
    await run.startAsync({
      inputData: { resourceId, threadId, anchorMessageId },
    })
    return { runId: run.runId }
  }

  async get(resourceId: string, runId: string): Promise<KnowledgeDocRun> {
    const state = await this.ownedRun(resourceId, runId)
    return this.toRun(state)
  }

  async list(resourceId: string, threadId: string): Promise<KnowledgeDocRun[]> {
    await this.ownedThread(resourceId, threadId)
    const workflow = this.deps.getWorkflow()
    const { runs } = await workflow.listWorkflowRuns({ resourceId })

    const states: WorkflowState[] = []
    for (const run of runs) {
      const state = await workflow.getWorkflowRunById(run.runId)
      if (state?.payload?.threadId === threadId) states.push(state)
    }

    const mapped = await Promise.all(states.map(state => this.toRun(state)))
    const order = new Map(
      states.map(state => [state.runId, state.createdAt.getTime()]),
    )
    return mapped.sort(
      (left, right) =>
        (order.get(right.runId) ?? 0) - (order.get(left.runId) ?? 0),
    )
  }

  async resume(
    resourceId: string,
    runId: string,
    payload: { outline?: string; document?: string },
  ): Promise<{ runId: string }> {
    const state = await this.ownedRun(resourceId, runId)
    if (state.status !== 'suspended') throw new KnowledgeDocConflictError()

    const reader = createWorkflowStateReader(state)
    const suspendedStep = reader.getSuspendedStep()
    const key =
      suspendedStep?.stepId === 'generate-outline'
        ? 'outline'
        : suspendedStep?.stepId === 'generate-document'
          ? 'document'
          : null
    const content = key === 'outline' ? payload.outline : payload.document
    const other = key === 'outline' ? payload.document : payload.outline
    if (!key || other !== undefined || typeof content !== 'string') {
      throw new ConversationValidationError(
        'Resume payload must match the suspended stage',
      )
    }
    assertContent(content)

    const workflow = this.deps.getWorkflow()
    const run = await workflow.createRun({ runId })
    void run.resume({ resumeData: { [key]: content } }).catch(() => {})
    await this.clearDraft(state)
    return { runId }
  }

  async saveDraft(
    resourceId: string,
    runId: string,
    content: string,
  ): Promise<void> {
    const state = await this.ownedRun(resourceId, runId)
    if (state.status !== 'suspended') throw new KnowledgeDocConflictError()
    assertContent(content)

    const threadId = String(state.payload?.threadId ?? '')
    const memory = await this.deps.getMemory()
    const thread = await memory.getThreadById({ threadId })
    if (!thread) throw new ConversationNotFoundError()
    await memory.updateThread({
      id: threadId,
      metadata: {
        ...thread.metadata,
        [DRAFT_METADATA_KEY]: { runId, content },
      },
    })
  }

  async reveal(resourceId: string, runId: string): Promise<void> {
    const state = await this.ownedRun(resourceId, runId)
    if (state.status !== 'success') throw new KnowledgeDocConflictError()

    const filePath = state.result?.filePath
    if (typeof filePath !== 'string' || filePath === '') {
      throw new ConversationNotFoundError()
    }
    this.deps.revealPath(filePath)
  }

  private async ownedThread(
    resourceId: string,
    threadId: string,
  ): Promise<void> {
    const memory = await this.deps.getMemory()
    const thread = await memory.getThreadById({ threadId })
    if (!thread || thread.resourceId !== resourceId) {
      throw new ConversationNotFoundError()
    }
  }

  private async ownedRun(
    resourceId: string,
    runId: string,
  ): Promise<WorkflowState> {
    const workflow = this.deps.getWorkflow()
    const state = await workflow.getWorkflowRunById(runId)
    if (!state || state.resourceId !== resourceId) {
      throw new ConversationNotFoundError()
    }
    return state
  }

  private async clearDraft(state: WorkflowState): Promise<void> {
    const threadId = String(state.payload?.threadId ?? '')
    const memory = await this.deps.getMemory()
    const thread = await memory.getThreadById({ threadId })
    if (!thread) return
    await memory.updateThread({
      id: threadId,
      metadata: { ...thread.metadata, [DRAFT_METADATA_KEY]: null },
    })
  }

  private buildSteps(state: WorkflowState): KnowledgeDocStep[] {
    const raw: Record<string, string | undefined> = {}
    for (const [id, result] of Object.entries(state.steps ?? {})) {
      const single = Array.isArray(result) ? result.at(-1) : result
      raw[id] = single?.status
    }

    const mapReal = (id: string): KnowledgeDocStepStatus => {
      switch (raw[id]) {
        case 'running':
        case 'waiting':
          return 'running'
        case 'suspended':
          return 'done'
        case 'success':
          return 'done'
        case 'failed':
          return 'failed'
        default:
          return 'pending'
      }
    }

    const mapReview = (id: string): KnowledgeDocStepStatus => {
      switch (raw[id]) {
        case 'suspended':
          return 'waiting_user'
        case 'success':
          return 'done'
        case 'failed':
          return 'failed'
        default:
          return 'pending'
      }
    }

    const saveStatus: KnowledgeDocStepStatus =
      raw['save-document'] === 'success'
        ? 'done'
        : raw['save-document'] === 'failed'
          ? 'failed'
          : raw['save-document'] === 'running'
            ? 'running'
            : 'pending'

    return [
      { id: 'extract-history', status: mapReal('extract-history') },
      { id: 'generate-outline', status: mapReal('generate-outline') },
      { id: 'review-outline', status: mapReview('generate-outline') },
      { id: 'generate-document', status: mapReal('generate-document') },
      { id: 'review-document', status: mapReview('generate-document') },
      { id: 'save-document', status: saveStatus },
    ]
  }

  private async toRun(state: WorkflowState): Promise<KnowledgeDocRun> {
    const reader = createWorkflowStateReader(state)
    const status =
      state.status === 'suspended' ||
      state.status === 'success' ||
      state.status === 'failed'
        ? state.status
        : 'running'

    const suspendedStep = reader.getSuspendedStep()
    const suspendedId = suspendedStep?.stepId ?? null
    const outlineOutput = reader.getStepOutput('generate-outline') as
      { outline?: string } | undefined
    const documentOutput = reader.getStepOutput('generate-document') as
      { document?: string; title?: string } | undefined
    const suspendPayload = (suspendedStep?.suspendPayload ?? {}) as {
      outline?: string
      document?: string
      title?: string
    }

    const stage: KnowledgeDocRun['stage'] =
      status === 'success'
        ? 'saved'
        : status === 'failed'
          ? null
          : suspendedId === 'generate-outline'
            ? 'outline'
            : suspendedId === 'generate-document'
              ? 'document'
              : outlineOutput?.outline !== undefined
                ? 'document'
                : 'outline'

    const outline =
      suspendedId === 'generate-outline'
        ? (suspendPayload.outline ?? null)
        : (outlineOutput?.outline ?? null)
    const document =
      suspendedId === 'generate-document'
        ? (suspendPayload.document ?? null)
        : (documentOutput?.document ?? null)
    const title =
      documentOutput?.title ??
      (suspendedId === 'generate-document'
        ? (suspendPayload.title ?? null)
        : null)

    const threadId = String(state.payload?.threadId ?? '')
    const extracted = reader.getStepOutput<{
      sources?: unknown[]
      messageCount?: number
    }>('extract-history')
    const singleExtracted = Array.isArray(extracted)
      ? extracted.at(-1)
      : extracted
    const stats = {
      messageCount:
        typeof singleExtracted?.messageCount === 'number'
          ? singleExtracted.messageCount
          : null,
      sourceCount: Array.isArray(singleExtracted?.sources)
        ? singleExtracted.sources.length
        : 0,
    }
    const anchorMessageId =
      typeof state.payload?.anchorMessageId === 'string'
        ? state.payload.anchorMessageId
        : null
    const hasAnchor =
      state.payload !== undefined &&
      state.payload !== null &&
      'anchorMessageId' in state.payload

    let draft: string | null = null
    if (status === 'suspended' && threadId) {
      const memory = await this.deps.getMemory()
      const thread = await memory.getThreadById({ threadId })
      const stored = readDraft(thread?.metadata)
      if (stored?.runId === state.runId) draft = stored.content
    }

    return {
      runId: state.runId,
      threadId,
      status,
      stage,
      outline,
      document,
      title,
      draft,
      result:
        status === 'success' && state.result
          ? {
              filePath: String(state.result.filePath ?? ''),
              fileName: String(state.result.fileName ?? ''),
            }
          : null,
      error:
        status === 'failed'
          ? (state.error?.message ?? 'Workflow failed')
          : null,
      anchorMessageId,
      hasAnchor,
      steps: this.buildSteps(state),
      stats,
    }
  }
}
