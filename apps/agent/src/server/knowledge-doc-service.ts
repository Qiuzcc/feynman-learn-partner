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
    const workflow = this.deps.getWorkflow()
    const run = await workflow.createRun({ resourceId })
    await run.startAsync({ inputData: { resourceId, threadId } })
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
    }
  }
}
