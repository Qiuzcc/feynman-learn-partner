import type { RecordingTrace } from '@/lib/telemetry'
import type { ClientSpeechSummary } from '@feynman-learn-partner/contracts'
export type RecordingDiagnostics = ReturnType<typeof createRecordingDiagnostics>
export function createRecordingDiagnostics(
  trace: RecordingTrace,
  now: () => number,
) {
  const summary: ClientSpeechSummary = {
    permissionBefore: 'unknown',
    permissionAfter: 'unknown',
    captureMs: 0,
    sentFrames: 0,
    sentBytes: 0,
    receivedPartial: 0,
    receivedFinal: 0,
    rendered: false,
  }
  let start: number | undefined,
    ended: number | undefined,
    done = false
  const active = () => !done && trace.active()
  function snapshot() {
    if (!active()) return
    return {
      ...summary,
      captureMs:
        start === undefined
          ? 0
          : Math.max(0, Math.round((ended ?? now()) - start)),
    }
  }
  return {
    active,
    snapshot,
    bind(id: string) {
      if (active()) trace.bind(id)
    },
    samplePermission(when: 'before' | 'after') {
      if (!active()) return
      const requested = now()
      void trace
        .permission()
        .then(value => {
          if (active() && now() - requested <= 1500)
            summary[
              when === 'before' ? 'permissionBefore' : 'permissionAfter'
            ] = value
        })
        .catch(() => {})
    },
    capture() {
      start ??= now()
    },
    stopCapture() {
      ended ??= now()
    },
    sent(bytes: number) {
      if (active()) {
        summary.sentFrames++
        summary.sentBytes += bytes
      }
    },
    received(kind: 'partial' | 'confirmed') {
      if (!active()) return
      if (kind === 'partial') summary.receivedPartial++
      else summary.receivedFinal++
    },
    finish() {
      const value = snapshot()
      if (!value) return
      done = true
      trace.finish(
        value,
        summary.receivedPartial || summary.receivedFinal
          ? 'unknown'
          : 'not_received',
      )
    },
  }
}
