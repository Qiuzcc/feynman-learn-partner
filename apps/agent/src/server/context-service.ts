import { ConversationNotFoundError } from './conversation-service'

export type ContextUsage = {
  enabled: boolean
  messageTokens: number
  messageThreshold: number
  observationTokens: number
  observationThreshold: number
  isCompacting: boolean
  canCompact: boolean
  lastObservedAt: string | null
  generationCount: number
}

export type ContextCompactResult = {
  usage: ContextUsage
  observed: boolean
  reflected: boolean
}

export type ContextOmStatus = {
  pendingTokens: number
  threshold: number
  effectiveObservationTokensThreshold: number
  record: {
    observationTokenCount: number
    isObserving: boolean
    isReflecting: boolean
    lastObservedAt?: Date
    generationCount: number
  }
}

export type ContextOmEngine = {
  getStatus(opts: {
    threadId: string
    resourceId?: string
  }): Promise<ContextOmStatus>
  observe(opts: {
    threadId: string
    resourceId?: string
    force?: boolean
  }): Promise<{ observed: boolean; reflected: boolean }>
}

export type ContextMemory = {
  getThreadById(args: {
    threadId: string
  }): Promise<{ id: string; resourceId: string } | null>
  omEngine?: Promise<ContextOmEngine | null>
}

export class ContextUnavailableError extends Error {
  readonly status = 503

  constructor() {
    super('Observational memory is not configured')
    this.name = 'ContextUnavailableError'
  }
}

function toUsage(status: ContextOmStatus): ContextUsage {
  const isCompacting = status.record.isObserving || status.record.isReflecting

  return {
    enabled: true,
    messageTokens: status.pendingTokens,
    messageThreshold: status.threshold,
    observationTokens: status.record.observationTokenCount,
    observationThreshold: status.effectiveObservationTokensThreshold,
    isCompacting,
    canCompact: status.pendingTokens > 0 && !isCompacting,
    lastObservedAt:
      status.record.lastObservedAt === undefined
        ? null
        : new Date(status.record.lastObservedAt).toISOString(),
    generationCount: status.record.generationCount,
  }
}

export class ContextService {
  constructor(private readonly memory: ContextMemory) {}

  async usage(resourceId: string, threadId: string): Promise<ContextUsage> {
    const engine = await this.engine(resourceId, threadId)
    return toUsage(await engine.getStatus({ threadId, resourceId }))
  }

  async compact(
    resourceId: string,
    threadId: string,
  ): Promise<ContextCompactResult> {
    const engine = await this.engine(resourceId, threadId)
    const result = await engine.observe({
      threadId,
      resourceId,
      force: true,
    })
    const status = await engine.getStatus({ threadId, resourceId })

    return {
      usage: toUsage(status),
      observed: result.observed,
      reflected: result.reflected,
    }
  }

  private async engine(
    resourceId: string,
    threadId: string,
  ): Promise<ContextOmEngine> {
    const thread = await this.memory.getThreadById({ threadId })
    if (!thread || thread.resourceId !== resourceId) {
      throw new ConversationNotFoundError()
    }

    const engine = await this.memory.omEngine
    if (!engine) throw new ContextUnavailableError()

    return engine
  }
}
