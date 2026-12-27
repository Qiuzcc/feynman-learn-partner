import type { PublicServiceIssue } from '@feynman-learn-partner/contracts'
import { ConversationApiError } from '@/lib/http/request'
import { useContext, useEffect, useState } from 'react'
import type {
  AccessMode,
  Report,
  SessionView,
  StreamEvent,
} from '@feynman-learn-partner/contracts'
import type { PatchRetellingInput } from '@/lib/http/rpc-types'
import { useWorkspaceScope } from '@/components/workspace/workspace-scope'
import type { Scope } from '@/lib/workspace'
import { AssessmentContext } from './assessment-provider'
import { reviewFailure, type ReviewFailure } from './assessment-errors'
import { retellingApi } from './api'
import { MicrophoneError, startCapture } from './audio/capture'
import { useClientTelemetry, type ClientTelemetry } from '@/lib/telemetry'
import {
  createRecordingDiagnostics,
  type RecordingDiagnostics,
} from './recording-diagnostics'
import { connectStream } from './stream'

type Phase =
  | 'idle'
  | 'connecting'
  | 'recording'
  | 'draining'
  | 'paused'
  | 'segmented'
  | 'error'
type Intent = 'assess' | 'history' | 'finish'
type State = {
  issue?: PublicServiceIssue
  session?: SessionView
  review?:
    | { intent: Intent; phase: 'loading' }
    | { intent: 'assess'; phase: 'assessing' }
    | { intent: Intent; phase: 'ready'; reportId?: string }
    | {
        intent: Intent
        phase: 'failed'
        issue?: PublicServiceIssue
        failure: ReviewFailure
        reportId?: string
      }
  phase: Phase
  mode?: AccessMode
  evidence?: { diagnostics: RecordingDiagnostics; confirmedVersion?: number }
  noInput: boolean
  partial: string
  errorEvidence?: RecordingDiagnostics
  error?: string
  saving: boolean
  segment: number
  elapsed: number
  startedAt?: number
}
type Recording = {
  diagnostics?: RecordingDiagnostics
  controller: AbortController
  permissionTimer?: ReturnType<typeof setTimeout>
  final?: SessionView
  modeFailed?: boolean
  unconfirmed?: boolean
  capture?: Awaited<ReturnType<typeof startCapture>>
  stream?: Awaited<ReturnType<typeof connectStream>>
}
const initial: State = {
  phase: 'idle',
  noInput: false,
  partial: '',
  saving: false,
  segment: 1,
  elapsed: 0,
}
const interrupted = '录音中断，未识别的部分需要补讲。'
const conflict = '草稿可能已在别处更新，请重新加载后再试。'

// 每次挂载独占一个控制器。异步回调用当前录音对象判代，不能触及下一次录音。
function createRoom(
  scope: Scope,
  signal: AbortSignal,
  id: string,
  telemetry: ClientTelemetry,
  notify: (state: State) => void,
) {
  let state = initial
  let active: Recording | undefined
  let draining: Promise<SessionView> | undefined
  let saving: Promise<void> | undefined
  let editing: Promise<boolean> | undefined
  let reviewing: AbortController | undefined
  let assessment: Promise<Report> | undefined
  let loading = false
  function update(changes: Partial<State>) {
    if (signal.aborted) return
    state = { ...state, ...changes }
    notify(state)
  }
  function release() {
    const recording = active
    active = undefined
    const diagnostics = recording?.diagnostics
    if (diagnostics) {
      diagnostics.stopCapture()
      // stopped may be batched with the last confirmed React update.
      const value = diagnostics.snapshot()
      if (
        diagnostics.awaitingFeedback() ||
        (value &&
          value.receivedFinal + value.receivedPartial > 0 &&
          !value.rendered)
      )
        setTimeout(() => diagnostics.finish(), 100)
      else diagnostics.finish()
    }
    clearTimeout(recording?.permissionTimer)
    recording?.controller.abort()
    recording?.stream?.abort()
  }
  signal.addEventListener(
    'abort',
    () => {
      release()
      reviewing?.abort()
    },
    { once: true },
  )
  function api() {
    return retellingApi({
      ...scope,
      signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
    })
  }
  function restore(session: SessionView, error?: string) {
    const { streamState, segments } = session
    const phase =
      streamState === 'idle'
        ? 'idle'
        : streamState === 'segment'
          ? 'segmented'
          : 'paused'
    update({
      ...initial,
      session,
      mode: session.mode,
      phase,
      segment: Math.max(
        1,
        segments.length + Number(!!session.emptyCurrentSegment),
      ),
      elapsed: segments.reduce((sum, s) => sum + s.durationMs, 0),
      startedAt: undefined,
      error:
        error ??
        (streamState === 'interrupted' || streamState === 'recording'
          ? interrupted
          : undefined),
    })
  }
  async function reload(message?: string) {
    if (active || editing || loading || signal.aborted) return
    loading = true
    update({
      phase: 'draining',
      partial: '',
      startedAt: undefined,
      error: message,
    })
    try {
      await saving
      signal.throwIfAborted()
      restore(await api().get(id), message)
    } catch {
      update({
        phase: 'error',
        errorEvidence: undefined,
        error: '无法读取草稿，请重新加载。未识别的部分需要补讲。',
      })
    } finally {
      loading = false
    }
  }
  function recover(recording: Recording, message = interrupted) {
    if (active !== recording) return
    update({ errorEvidence: recording.diagnostics })
    release()
    void reload(message)
  }
  function receive(recording: Recording, event: StreamEvent) {
    if (active !== recording || !state.session) return
    const session = state.session
    if (event.type === 'partial') {
      // 空尾帧撤下临时字幕，但没有确认文字，仍需在暂停时提示补讲。
      if (event.text) recording.unconfirmed = true
      update({ partial: event.text })
    }
    if (
      event.type === 'confirmed' &&
      event.transcriptVersion > session.transcriptVersion
    ) {
      // 确认事件携带整段最新文字。查阅方式更新可能先于较早的确认到达。
      recording.unconfirmed = false
      const segments = session.segments.slice()
      const index = segments.findIndex(s => s.id === event.segment.id)
      segments[index < 0 ? segments.length : index] = event.segment
      update({
        partial: '',
        ...(recording.diagnostics &&
          event.segment.text.trim() && {
            evidence: {
              diagnostics: recording.diagnostics,
              confirmedVersion: event.transcriptVersion,
            },
          }),
        segment: segments.length,
        session: {
          ...session,
          segments,
          emptyCurrentSegment: false,
          revision: Math.max(event.revision, session.revision),
          transcriptVersion: event.transcriptVersion,
        },
      })
    }
    if (event.type === 'stopped' && event.reason) {
      recording.final = event.session
      release()
      restore(event.session)
      update({
        issue: {
          error: event.reason,
          code: event.reason,
          service: 'speech',
          scope: event.scope,
        },
      })
    }
    if (event.type === 'error') {
      if (event.code === 'network') recording.diagnostics?.failure('network')
      if (
        scope.kind === 'anonymous' &&
        [
          'public_quota_exhausted',
          'public_service_unavailable',
          'rate_limited',
          'not_configured',
          'unavailable',
        ].includes(event.code)
      ) {
        const code =
          event.code === 'public_quota_exhausted' ||
          event.code === 'rate_limited'
            ? event.code
            : event.code === 'unavailable'
              ? 'public_service_busy'
              : 'public_service_unavailable'
        release()
        update({
          issue: { code, service: 'speech', scope: event.scope, error: code },
        })
        void reload()
        return
      }
      recover(
        recording,
        event.code === 'conflict'
          ? conflict
          : event.code === 'not_configured'
            ? '请先在设置中配置语音识别。'
            : interrupted,
      )
    }
  }
  async function start(action: 'resume' | 'new' = 'resume') {
    const { session, phase } = state
    if (
      signal.aborted ||
      session?.status !== 'draft' ||
      state.saving ||
      !['idle', 'paused', 'segmented'].includes(phase)
    )
      return
    const next = phase === 'idle' || phase === 'segmented' || action === 'new'
    const recording: Recording = { controller: new AbortController() }
    const trace = telemetry.beginRecording?.(scope.signal)
    if (trace)
      recording.diagnostics = createRecordingDiagnostics(trace, () =>
        performance.now(),
      )
    active = recording
    update({
      errorEvidence: undefined,
      evidence: recording.diagnostics
        ? { diagnostics: recording.diagnostics }
        : undefined,
      phase: 'connecting',
      noInput: false,
      issue: undefined,
      error: undefined,
      segment: Math.max(
        1,
        session.segments.length + Number(next || !!session.emptyCurrentSegment),
      ),
    })
    const local = recording.controller.signal
    try {
      const stream = await connectStream(
        { ...scope, signal: local },
        session,
        next ? 'new' : 'resume',
        event => receive(recording, event),
        recording.diagnostics,
      )
      if (local.aborted) {
        stream.abort()
        return
      }
      recording.stream = stream
      recording.permissionTimer = setTimeout(() => {
        recording.diagnostics?.failure('permission_timeout')
        recording.diagnostics?.captureResult('timeout')
        recover(recording, '等待麦克风授权超时，请重试。')
      }, 45_000)
      recording.diagnostics?.captureResult('pending')
      recording.diagnostics?.samplePermission('before')
      // 只检查开头的全零 PCM。正常停顿不告警，出现声音后立即停止检测。
      let silentBytes = 0
      let heard = false
      const capture = await startCapture(frame => {
        if (active !== recording) return
        stream.send(frame)
        if (heard) return
        if (new Uint8Array(frame).some(byte => byte !== 0)) {
          heard = true
          if (state.noInput) update({ noInput: false })
        } else {
          silentBytes += frame.byteLength
          if (!state.noInput && silentBytes >= 5 * 16000 * 2)
            update({ noInput: true })
        }
      }, local).finally(() => recording.diagnostics?.samplePermission('after'))
      if (local.aborted) return
      recording.diagnostics?.capture()
      clearTimeout(recording.permissionTimer)
      recording.capture = capture
      void capture.interrupted.then(reason => {
        if (reason) {
          recording.diagnostics?.failure('capture_interrupted')
          recording.diagnostics?.captureResult('interrupted')
          recover(recording)
        }
      })
      // begin 在 ready 前推进一次 revision，确认句只推进 transcriptVersion。
      const current = state.session!
      update({
        phase: 'recording',
        startedAt: Date.now(),
        session: {
          ...current,
          streamState: 'recording',
          revision: Math.max(current.revision, session.revision + 1),
        },
      })
    } catch (error) {
      if (!local.aborted && recording.stream) {
        recording.diagnostics?.failure(
          error instanceof MicrophoneError ? error.reason : 'capture_failed',
        )
        recording.diagnostics?.captureResult('failed')
      }
      recover(
        recording,
        error instanceof MicrophoneError
          ? error.message
          : recording.stream
            ? '无法启动录音，请检查麦克风权限和设备后重试。'
            : interrupted,
      )
    }
  }
  async function stop(reason: 'pause' | 'segment') {
    const recording = active
    if (!recording) {
      await Promise.all([saving, editing])
      signal.throwIfAborted()
      if (!state.session || loading || state.phase === 'error')
        throw new Error('unavailable')
      return state.session
    }
    if (!recording.capture || !recording.stream) {
      release()
      await reload()
      signal.throwIfAborted()
      if (!state.session || state.phase === 'error')
        throw new Error('unavailable')
      return state.session
    }
    update({
      phase: 'draining',
      startedAt: undefined,
      elapsed: state.elapsed + Date.now() - state.startedAt!,
    })
    try {
      await recording.capture.stop()
      recording.diagnostics?.stopCapture()
      await saving
      recording.controller.signal.throwIfAborted()
      const saved = await recording.stream.stop(reason)
      recording.controller.signal.throwIfAborted()
      release()
      const { elapsed, noInput } = state
      restore(
        saved,
        recording.unconfirmed ? '未确认的文字没有保存，请补讲。' : undefined,
      )
      update({ noInput, elapsed: Math.max(state.elapsed, elapsed) })
      if (recording.modeFailed) {
        update({ phase: 'error', error: conflict })
        throw new Error('conflict')
      }
      return saved
    } catch (error) {
      if (recording.final) return recording.final
      recover(recording)
      throw error
    }
  }
  function drain(reason: 'pause' | 'segment' = 'pause') {
    draining ??= stop(reason).finally(() => {
      draining = undefined
    })
    return draining
  }
  function closeReview() {
    reviewing?.abort()
    reviewing = undefined
    assessment = undefined
    update({ review: undefined })
  }
  function detachAssessment() {
    if (!assessment || signal.aborted) return
    const pending = assessment
    // 后台继续使用同一份请求，卸载房间只取消仍由房间持有的请求。
    reviewing = undefined
    assessment = undefined
    update({ review: undefined })
    return pending
  }
  function receiveReport(report: Report) {
    const session = state.session
    if (
      !session ||
      session.status !== 'draft' ||
      session.transcriptVersion !== report.transcriptVersion ||
      session.reports.some(r => r.id === report.id)
    )
      return
    update({ session: { ...session, reports: [...session.reports, report] } })
  }
  async function review(intent: Intent, reportId?: string) {
    if (reviewing || signal.aborted || !state.session) return
    const request = new AbortController()
    reviewing = request
    const local = AbortSignal.any([scope.signal, request.signal])
    const client = retellingApi({
      ...scope,
      signal: AbortSignal.any([local, AbortSignal.timeout(180_000)]),
    })
    function fail(failure: ReviewFailure, issue?: PublicServiceIssue) {
      if (!local.aborted && reviewing === request)
        update({
          review: { intent, phase: 'failed', failure, reportId, issue },
        })
    }
    update({ review: { intent, phase: 'loading' } })
    try {
      const wasRecording = Boolean(active)
      const saved = await drain()
      local.throwIfAborted()
      if (wasRecording && state.error) return fail('unconfirmed')
      const { reports, transcriptVersion } = saved
      const latest = reports.at(-1)
      let expected = latest
      if (
        intent === 'assess' &&
        latest?.transcriptVersion !== transcriptVersion
      ) {
        if (saved.status !== 'draft') return fail('conflict')
        if (!saved.segments.some(s => s.text.trim())) return fail('unconfirmed')
        assessment = client.assess(id, transcriptVersion)
        update({ review: { intent, phase: 'assessing' } })
        expected = await assessment
        if (reviewing !== request) return
        local.throwIfAborted()
        assessment = undefined
        update({ review: { intent, phase: 'loading' } })
      }
      // 封段和纠错只返回报告摘要。阅读旧轮次时使用当时保存的转写。
      if (expected !== latest || reports.some(r => !('transcript' in r))) {
        const detail = await client.get(id)
        local.throwIfAborted()
        if (
          state.session !== saved ||
          detail.transcriptVersion !== transcriptVersion ||
          detail.reports.at(-1)?.id !== expected?.id
        )
          return fail('conflict')
        restore(detail, state.error)
      }
      if (reportId && !state.session?.reports.some(r => r.id === reportId))
        return fail('conflict')
      update({ review: { intent, phase: 'ready', reportId } })
    } catch (error) {
      fail(
        state.error === conflict ? 'conflict' : reviewFailure(error),
        error instanceof ConversationApiError ? error.issue : undefined,
      )
    } finally {
      if (reviewing === request) {
        reviewing = undefined
        assessment = undefined
      }
    }
  }
  async function saveModes() {
    try {
      while (state.session && state.mode !== state.session.mode) {
        const saved = await api().patch(id, {
          mode: state.mode,
          revision: state.session.revision,
        })
        signal.throwIfAborted()
        const current = state.session
        // HTTP 响应可能晚于之后的 WebSocket 确认，不得回退已收到的转写。
        update({
          session: {
            ...current,
            mode: saved.mode,
            revision: Math.max(current.revision, saved.revision),
          },
        })
      }
    } catch {
      if (active) active.modeFailed = true
      update({
        mode: state.session?.mode,
        error: conflict,
        phase: active ? state.phase : 'error',
      })
    } finally {
      saving = undefined
      update({ saving: false })
    }
  }
  function setMode(mode: AccessMode) {
    if (
      signal.aborted ||
      !state.session ||
      state.mode === mode ||
      editing ||
      active?.modeFailed ||
      ['connecting', 'draining', 'error'].includes(state.phase)
    )
      return
    update({ mode })
    if (state.session.status === 'finished') return
    update({ saving: true })
    saving ??= saveModes()
  }
  async function saveEdits(edits: NonNullable<PatchRetellingInput['edits']>) {
    const { session, phase } = state
    if (
      signal.aborted ||
      session?.status !== 'draft' ||
      state.saving ||
      !['paused', 'segmented'].includes(phase)
    )
      return false
    update({ saving: true, error: undefined })
    try {
      const saved = await api().patch(id, { edits, revision: session.revision })
      signal.throwIfAborted()
      update({ session: saved, saving: false })
      return true
    } catch {
      update({ phase: 'error', saving: false, error: conflict })
      return false
    }
  }
  return {
    start,
    reviewSession: review,
    detachAssessment,
    receiveReport,
    closeReview,
    pause: () => drain().catch(() => {}),
    endSegment: () => drain('segment').catch(() => {}),
    drain: () => drain(),
    edit(edits: NonNullable<PatchRetellingInput['edits']>) {
      editing ??= saveEdits(edits).finally(() => {
        editing = undefined
      })
      return editing
    },
    setMode,
    reload: () => reload(),
  }
}

export function useRetelling(id: string) {
  const scope = useWorkspaceScope()
  const telemetry = useClientTelemetry()
  const [current, setCurrent] = useState<{
    scope: Scope
    id: string
    state: State
    room: ReturnType<typeof createRoom>
  }>()
  useEffect(() => {
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, scope.signal])
    const room = createRoom(scope, signal, id, telemetry, state =>
      setCurrent({ scope, id, state, room }),
    )
    void room.reload()
    return () => controller.abort()
  }, [scope, id, telemetry])
  const result =
    current?.scope === scope && current.id === id ? current : undefined
  const assessments = useContext(AssessmentContext)
  const job = assessments?.jobs.find(j => j.id === id)
  const room = result?.room
  const session = result?.state.session
  const review = result?.state.review
  const saving = result?.state.saving
  useEffect(() => {
    if (!room || !session || !job || !assessments) return
    if (job.phase === 'failed' && review?.phase === 'assessing') {
      assessments.dismiss(id)
      return
    }
    if (job.phase !== 'done') return
    room.receiveReport(job.report)
    if (
      review?.phase === 'ready' &&
      session.reports.at(-1)?.id === job.report.id
    ) {
      assessments.dismiss(id)
    } else if (job.opening && !review && !saving) {
      assessments.dismiss(id)
      void room.reviewSession('history', job.report.id)
    }
  }, [job, id, room, session, review, saving, assessments])

  return {
    ...(result?.state ?? initial),
    assessing: job?.phase === 'pending',
    background:
      assessments && session && room
        ? () => {
            const pending = room.detachAssessment()
            if (pending) assessments.track(session, pending)
          }
        : undefined,
    ...result?.room,
    drain:
      result?.room.drain ??
      (() => Promise.reject<SessionView>(new Error('unavailable'))),
  }
}
