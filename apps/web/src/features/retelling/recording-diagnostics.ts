import type { RecordingTrace, RecordingFailure } from '@/lib/telemetry'
import type { ClientSpeechSummary } from '@feynman-learn-partner/contracts'
export type RecordingDiagnostics = ReturnType<typeof createRecordingDiagnostics>
export function createRecordingDiagnostics(
  trace: RecordingTrace,
  now: () => number,
) {
  const summary: ClientSpeechSummary = {
    permissionBefore: 'unknown',
    permissionAfter: 'unknown',
    captureResult: 'not_started',
    captureMs: 0,
    sentFrames: 0,
    sentBytes: 0,
    receivedPartial: 0,
    receivedFinal: 0,
    rendered: false,
  }
  let failureReason: RecordingFailure | undefined
  let errorRendered = false
  let start: number | undefined,
    ended: number | undefined,
    done = false
  let visible = false,
    mounted = false,
    opportunity: number | undefined
  const received = () =>
    summary.receivedPartial > 0 || summary.receivedFinal > 0
  function updateOpportunity() {
    if (visible && mounted && received()) opportunity ??= now()
    else opportunity = undefined
  }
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
    failure(reason: RecordingFailure) {
      if (active()) failureReason ??= reason
    },
    errorMounted() {
      if (active() && failureReason) errorRendered = true
    },
    awaitingFeedback() {
      return Boolean(failureReason)
    },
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
    captureResult(state: 'failed' | 'timeout' | 'pending' | 'interrupted') {
      if (active()) summary.captureResult = state
    },
    capture() {
      summary.captureResult = 'started'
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
      updateOpportunity()
    },
    observeDisplay(show: boolean, present: boolean) {
      visible = show
      mounted = present
      updateOpportunity()
    },
    rendered() {
      if (!active() || opportunity === undefined || summary.rendered) return
      summary.rendered = true
      if (start !== undefined)
        summary.firstRenderMs = Math.max(0, Math.round(now() - start))
    },
    finish() {
      const value = snapshot()
      if (!value) return
      done = true
      // 失败诊断只随最终 RUM 上报，保持 WebSocket v2 停止帧兼容。
      if (failureReason === 'permission_denied')
        value.permissionAfter = 'denied'
      if (failureReason === 'permission_restricted')
        value.permissionAfter = 'restricted'
      trace.finish(
        failureReason ? { ...value, failureReason, errorRendered } : value,
        summary.rendered
          ? 'rendered'
          : !received()
            ? 'not_received'
            : mounted && !visible
              ? 'hidden'
              : opportunity !== undefined && now() - opportunity >= 1000
                ? 'render_missing'
                : 'unknown',
      )
    },
  }
}
