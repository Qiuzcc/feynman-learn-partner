import type { SpeechSummary } from './speech-quality'
import type { PublicIssue } from './public-issue'
export const operations = [
  'guest.status',
  'guest.create',
  'guest.cleanup',
  'chat.stream',
  'document.generate',
  'retelling.stream',
  'speech.recognize',
  'retelling.assess',
] as const
export type Operation = (typeof operations)[number]
export type Stage =
  | 'accepted'
  | 'generation'
  | 'first_text'
  | 'save'
  | 'recognition'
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
  | 'SPEECH_AUTH'
  | 'SPEECH_PROTOCOL'
  | 'SPEECH_TIMEOUT'
  | 'provider'
  | 'stream'
  | 'memory'
  | 'storage'
  | 'shutdown'
  | 'connection'
  | 'validation'
export const outcomes = [
  'succeeded',
  'failed',
  'cancelled',
  'rejected',
  'interrupted',
] as const
export type Result = {
  deletedCount?: number
  outcome: (typeof outcomes)[number]
  code?: FailureCode
}
export type OperationContext = {
  provider?: 'bailian' | 'volcengine'
  actor?: 'anonymous' | 'member' | 'unknown'
  requestId?: string
  operationId?: string
  recovered?: boolean
}
export type OperationHandle = {
  issue(value: PublicIssue): void
  mark(stage: Stage): void
  finish(result: Result): void
}
export type Signal = Result &
  OperationContext & {
    liveTrace?: boolean
    speech?: SpeechSummary
    operation: Operation
    stage: Stage
    durationMs: number
    issues?: PublicIssue[]
    firstTextMs?: number
  }
export type SignalSink = (signal: Signal) => void
export function begin(
  operation: Operation,
  context: OperationContext,
  sink: SignalSink,
): OperationHandle {
  const issues = new Map<string, PublicIssue>()
  const start = performance.now()
  let stage: Stage = 'accepted',
    done = false,
    firstTextMs: number | undefined
  return {
    issue(value) {
      if (!done)
        issues.set([value.service, value.code, value.scope].join('/'), value)
    },
    mark(next) {
      if (done) return
      if (next === 'first_text') {
        firstTextMs ??= performance.now() - start
        return
      }
      stage = next
    },
    finish({ outcome, code, deletedCount }) {
      if (done) return
      done = true
      const { actor = 'unknown', requestId, operationId, recovered } = context
      try {
        sink({
          operation,
          ...(issues.size && { issues: [...issues.values()] }),
          ...(deletedCount !== undefined &&
            Number.isSafeInteger(deletedCount) &&
            deletedCount >= 0 && { deletedCount }),
          actor,
          ...(operation === 'speech.recognize' &&
            context.provider && { provider: context.provider }),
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
