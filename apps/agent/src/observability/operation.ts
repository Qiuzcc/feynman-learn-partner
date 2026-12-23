export type Operation =
  | 'guest.status'
  | 'guest.create'
  | 'guest.cleanup'
  | 'chat.stream'
  | 'document.generate'
  | 'retelling.stream'
  | 'retelling.assess'
export type Stage =
  | 'accepted'
  | 'generation'
  | 'first_text'
  | 'save'
  | 'seal'
  | 'assessment'
  | 'cleanup'
export type FailureCode =
  | 'unknown'
  | 'identity_changed'
  | 'public_quota_exhausted'
  | 'public_service_busy'
  | 'rate_limited'
  | 'public_service_unavailable'
  | 'SPEECH_TIMEOUT'
  | 'provider'
  | 'stream'
  | 'memory'
  | 'storage'
  | 'shutdown'
  | 'connection'
  | 'validation'
export type Result = {
  outcome: 'succeeded' | 'failed' | 'cancelled' | 'rejected' | 'interrupted'
  code?: FailureCode
}
export type OperationContext = {
  actor?: 'anonymous' | 'member' | 'unknown'
  requestId?: string
  operationId?: string
  recovered?: boolean
}
export type OperationHandle = {
  mark(stage: Stage): void
  finish(result: Result): void
}
export type Signal = Result &
  OperationContext & {
    operation: Operation
    stage: Stage
    durationMs: number
    firstTextMs?: number
  }
export type SignalSink = (signal: Signal) => void
export function begin(
  operation: Operation,
  context: OperationContext,
  sink: SignalSink,
): OperationHandle {
  const start = performance.now()
  let stage: Stage = 'accepted',
    done = false,
    firstTextMs: number | undefined
  return {
    mark(next) {
      if (done) return
      if (next === 'first_text') {
        firstTextMs ??= performance.now() - start
        return
      }
      stage = next
    },
    finish({ outcome, code }) {
      if (done) return
      done = true
      const { actor = 'unknown', requestId, operationId, recovered } = context
      try {
        sink({
          operation,
          actor,
          stage,
          outcome,
          durationMs: performance.now() - start,
          ...(requestId && { requestId }),
          ...(operationId && { operationId }),
          ...(recovered && { recovered }),
          ...(code && { code }),
          ...(firstTextMs !== undefined && { firstTextMs }),
        })
      } catch {
        /* Export failure cannot change business results. */
      }
    },
  }
}
