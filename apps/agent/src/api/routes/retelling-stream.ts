import type { DisconnectReason } from '../../observability/speech-metrics'
import { randomUUID } from 'node:crypto'
import {
  createSpeechQuality,
  type SpeechQuality,
} from '../../observability/speech-quality'
import type { RetellingTrace } from '../../observability/retelling-trace'
import { observeSpeech } from '../../observability/speech-operation'
import { classifyPublicIssue } from '../../observability/public-issue'
import type { Telemetry } from '../../observability/telemetry'
import type { OperationHandle, Result } from '../../observability/operation'
import { upgradeWebSocket, type WebSocketServerLike } from '@hono/node-server'
import { Hono } from 'hono'
import type { WSContext, WSMessageReceive } from 'hono/ws'
import { setTimeout as delay } from 'node:timers/promises'
import { WebSocketServer } from 'ws'
import {
  StreamClientMessageSchema,
  StreamClientMessageV2Schema,
  streamProtocols,
  type StreamEvent,
} from '@feynman-learn-partner/contracts'
import type { Owner } from '../../auth/identity'
import type { BackendPools } from '../../db/pools'
import { RetellingError, sessionsFor } from '../../services/retelling/sessions'
import { SettingsError } from '../../services/settings/settings-types'
import type { createSpeechResolver } from '../../services/settings/speech'
import type { openSpeech } from '../../services/speech'
import type { SpeechEvent, SpeechStream } from '../../services/speech/types'
import { HttpError } from '../middleware/access'

type Code = Extract<StreamEvent, { type: 'error' }>['code']
import { createSpeechUsage } from '../../services/guest/speech-usage'
import type { Usage } from '../../services/guest/usage'
import { publicError } from '../../services/guest/errors'
import { limits, acquireSlot } from '../../services/guest/limits'
type Dependencies = {
  telemetry?: Telemetry
  usage: Usage
  db: BackendPools['db']
  requireOwner: (headers: Headers) => Promise<Owner>
  resolveSpeech: ReturnType<typeof createSpeechResolver>
  openSpeech: typeof openSpeech
}

function errorCode(error: unknown): Code {
  const issue = publicError(error)
  if (issue)
    return issue.code === 'public_service_busy' ? 'unavailable' : issue.code
  if (error instanceof SettingsError) return 'not_configured'
  if (error instanceof HttpError && error.status === 401)
    return 'authentication_required'
  if (error instanceof RetellingError) {
    if (error.status === 404) return 'not_found'
    if (error.status === 409) return 'conflict'
  }
  return 'unavailable'
}

function connect(
  ws: WSContext,
  id: string,
  owner: Owner,
  headers: Headers,
  deps: Dependencies,
  release: () => void,
) {
  const v2 = ws.protocol === streamProtocols[1]
  let operationId: string | undefined
  const disconnected = deps.telemetry?.openedStream()
  let op: OperationHandle | undefined
  let trace: RetellingTrace | undefined
  let quality: SpeechQuality | undefined
  function settle(result: Result) {
    if (quality) trace?.summary(quality.finish(result.outcome))
    op?.finish(result)
  }
  async function persist<T>(name: 'save' | 'seal', action: () => Promise<T>) {
    const end = trace?.phase(name)
    try {
      const result = await action()
      end?.(true)
      return result
    } catch (error) {
      end?.(false)
      if (!(error instanceof RetellingError))
        cause ??= { outcome: 'failed', code: 'storage' }
      throw error
    }
  }
  let recognition: ReturnType<typeof observeSpeech> | undefined
  let cause: Result | undefined
  function recordIssue(code: string, scope?: 'global' | 'user') {
    const issue = classifyPublicIssue({
      service: 'speech',
      error: code,
      code,
      scope,
    })
    if (issue) op?.issue(issue)
    return issue
  }
  const sessions = sessionsFor(owner, deps.db)
  const controller = new AbortController()
  const keys = new Set<string>()
  let phase: 'waiting' | 'starting' | 'ready' | 'stopping' | 'closed' =
    'waiting'
  let epoch: number | undefined
  let speech: SpeechStream | undefined
  let done = false
  let bytes = 0,
    started = 0,
    lastFrame = 0
  let releaseSlot: (() => void) | undefined
  let renewal: ReturnType<typeof setTimeout> | undefined
  const meter =
    owner.kind === 'anonymous'
      ? createSpeechUsage(owner, deps.usage, Date.now)
      : undefined
  // 续额与 WS 收帧并发，最多暂存两秒 PCM，未获授权的音频不能送往上游。
  const buffered: Uint8Array[] = []
  let bufferedBytes = 0
  let pendingStop: 'pause' | 'segment' | undefined
  function forward(frame: Uint8Array) {
    bytes += frame.byteLength
    speech!.send(frame)
    if (!controller.signal.aborted) {
      quality?.forwarded(frame)
      trace?.event('first_audio')
    }
  }
  function scheduleRenewal() {
    if (!meter) return
    renewal = setTimeout(() => {
      enqueue(async () => {
        if (phase !== 'ready') return
        if (Date.now() - lastFrame > 30000) return fail('timeout')
        await verify()
        if (controller.signal.aborted || phase !== 'ready') return
        if (!(await meter!.renew())) return stop('pause', true)
        if (controller.signal.aborted || phase !== 'ready') return
        if (meter!.remaining()) {
          for (const frame of buffered) {
            if (controller.signal.aborted) return
            forward(frame)
          }
          buffered.length = bufferedBytes = 0
          if (pendingStop) return stop(pendingStop)
        }
        scheduleRenewal()
      })
    }, meter.remaining())
  }
  let pending = Promise.resolve()
  let timer = setTimeout(() => fail('timeout'), 5000)

  function send(event: StreamEvent) {
    if (ws.readyState !== 1) return
    if (event.type === 'ready') {
      quality?.mark('ready')
      trace?.event('ready')
    }
    ws.send(
      JSON.stringify(
        v2 && event.type === 'ready' && operationId
          ? { ...event, operationId }
          : event,
      ),
    )
    if (event.type === 'confirmed') quality?.mark('confirmed')
  }
  function close(reason: DisconnectReason = 'normal') {
    disconnected?.(reason)
    clearTimeout(timer)
    phase = 'closed'
    controller.abort()
    clearTimeout(renewal)
    releaseSlot?.()
    ws.close()
    release()
  }

  async function sealInterrupted() {
    if (epoch === undefined) return
    const end = trace?.phase('seal')
    for (const waitMs of [0, 100, 300]) {
      if (waitMs) await delay(waitMs)
      try {
        await sessions.seal(id, epoch, 'interrupted')
        end?.(true)
        return
      } catch (error) {
        // 已封存或被新代接管时，无需再次修改会话。
        if (error instanceof RetellingError && error.status === 409) {
          end?.(true)
          return
        }
      }
    }
    end?.(false)
    // 数据库错误可能含有查询参数，仅记录固定诊断。
    console.error('Failed to seal interrupted retelling stream')
  }

  // 中断可与 begin 或 append 并发。等已接收的确认句处理完，且仅封存本代。
  function fail(code: Code, scope?: 'global' | 'user') {
    if (phase === 'closed') return
    const beforeStart = phase === 'waiting'
    if (beforeStart && code !== 'network')
      deps.telemetry?.rejectStream(
        code === 'timeout'
          ? 'timeout'
          : code === 'identity_changed'
            ? 'auth'
            : 'protocol',
      )
    phase = 'closed'
    const issue = recordIssue(code, scope)
    cause ??=
      issue ??
      (code === 'timeout'
        ? { outcome: 'failed', code: 'SPEECH_TIMEOUT' }
        : code === 'identity_changed' || code === 'authentication_required'
          ? { outcome: 'cancelled', code: 'identity_changed' }
          : ['conflict', 'protocol', 'not_found', 'not_configured'].includes(
                code,
              )
            ? { outcome: 'rejected', code: 'validation' }
            : { outcome: 'failed', code: 'provider' })
    recognition?.stop(
      cause.outcome === 'cancelled' ? 'cancelled' : 'interrupted',
    )
    clearTimeout(timer)
    controller.abort()
    pending = pending
      .then(sealInterrupted)
      .then(() => meter?.close())
      .catch(() => {})
      .finally(() => {
        settle(cause ?? { outcome: 'interrupted' })
        send({ type: 'error', code, ...(scope && { scope }) })
        close(
          cause?.code === 'shutdown'
            ? 'shutdown'
            : cause?.code === 'connection'
              ? 'connection'
              : code === 'timeout'
                ? 'timeout'
                : code === 'protocol'
                  ? 'protocol'
                  : 'unknown',
        )
      })
  }

  function enqueue(operation: () => Promise<void>) {
    pending = pending.then(operation).catch(error => {
      const issue = publicError(error)
      if (issue) cause ??= recordIssue(issue.code, issue.scope) ?? undefined
      fail(errorCode(error), issue?.scope)
    })
  }

  async function verify() {
    const current = await deps.requireOwner(new Headers(headers))
    if (current.userId !== owner.userId)
      throw new HttpError(401, 'authentication_required')
  }
  function scheduleCheck() {
    timer = setTimeout(() => {
      enqueue(async () => {
        await verify()
        if (phase !== 'closed') scheduleCheck()
      })
    }, 30_000)
  }

  function receive(event: SpeechEvent) {
    if (phase === 'closed' || done) return
    switch (event.type) {
      case 'ready':
        if (phase !== 'starting') return fail('protocol')
        if (!meter) {
          phase = 'ready'
          return send({ type: 'ready', epoch: epoch! })
        }
        return enqueue(async () => {
          if (phase !== 'starting') return
          await meter.markSent()
          if (controller.signal.aborted) return
          started = lastFrame = Date.now()
          phase = 'ready'
          scheduleRenewal()
          send({ type: 'ready', epoch: epoch! })
        })
      case 'partial':
        if (event.text.trim()) {
          quality?.mark('partial')
          trace?.event('first_partial')
        }
        // 同帧可能先确认上一句再给出下一句字幕，不能越过待落库的确认事件。
        return enqueue(async () => {
          if (phase !== 'closed') send(event)
        })
      case 'error':
        recognition?.event('error', event.code)
        return fail(
          meter && event.code === 'auth'
            ? 'public_service_unavailable'
            : event.code,
        )
      case 'done':
        quality?.mark('done')
        trace?.event('done')
        recognition?.event('done')
        done = true
        return
      case 'final': {
        if (keys.has(event.key)) return
        keys.add(event.key)
        const nonempty = !!event.text.trim()
        if (nonempty) {
          quality?.mark('final')
          trace?.event('first_final')
        }
        const key = keys.size
        const durationMs = Math.floor(bytes / 32)
        enqueue(async () => {
          await verify()
          const saved = await persist('save', () =>
            sessions.append(id, epoch!, key, event.text, durationMs),
          )
          if (nonempty) quality?.mark('saved')
          if (phase !== 'closed')
            send({
              type: 'confirmed',
              segment: saved.segments.at(-1)!,
              revision: saved.revision,
              transcriptVersion: saved.transcriptVersion,
            })
        })
      }
    }
  }

  function stop(reason: 'pause' | 'segment', exhausted = false) {
    if (phase !== 'ready' || !speech) return
    clearTimeout(renewal)
    phase = 'stopping'
    if (exhausted) quality?.mark('quota_stop')
    trace?.event('finish')
    // finish 等待厂商终态，尾句可能在等待中到达。仅 done 后才把封存排在所有写入之后。
    void speech!
      .finish()
      .then(() => {
        if (phase !== 'stopping') return
        if (!done) return fail('network')
        enqueue(async () => {
          if (controller.signal.aborted) return
          await verify()
          if (controller.signal.aborted) return
          op?.mark('seal')
          const session = await persist('seal', () =>
            sessions.seal(id, epoch!, reason),
          )
          quality?.mark('sealed')
          await meter?.close()
          if (controller.signal.aborted) return
          if (exhausted)
            recordIssue('public_quota_exhausted', meter?.exhaustedScope())
          settle({ outcome: 'succeeded' })
          if (!controller.signal.aborted)
            send({
              type: 'stopped',
              session,
              ...(exhausted && {
                reason: 'public_quota_exhausted' as const,
                scope: meter?.exhaustedScope(),
              }),
            })
          close()
        })
      })
      .catch(() => fail('network'))
  }
  function message(data: WSMessageReceive) {
    if (phase === 'closed') return
    try {
      if (phase === 'waiting' && typeof data === 'string') {
        const input = StreamClientMessageSchema.parse(JSON.parse(data))
        if (input.type !== 'start') return fail('protocol')
        if (input.expectedUserId !== owner.userId)
          return fail('identity_changed')
        phase = 'starting'
        if (deps.telemetry) {
          quality = createSpeechQuality(() => performance.now())
          operationId = randomUUID()
          trace = deps.telemetry.startRetelling({
            actor: owner.kind,
            operationId,
          })
          op = trace.stream
        }
        clearTimeout(timer)
        enqueue(async () => {
          const prepared = trace?.phase('prepare')
          try {
            await verify()
            const config = await deps.resolveSpeech(owner)
            if (controller.signal.aborted) return
            if (meter) {
              const current = await sessions.get(id)
              if (
                current.revision !== input.revision ||
                current.status !== 'draft'
              )
                return fail('conflict')
              releaseSlot = acquireSlot('speech:' + owner.userId, limits.speech)
              await meter.start()
              if (controller.signal.aborted) return
            }
            epoch = (await sessions.begin(id, input.revision, input.action))
              .epoch
            if (controller.signal.aborted) return
            scheduleCheck()
            prepared?.(true)
            if (trace)
              recognition = observeSpeech(
                trace.recognize(config.provider, config.endpoint),
              )
            try {
              speech = deps.openSpeech(config, receive, controller.signal)
            } catch (error) {
              recognition?.event('error', 'network')
              throw error
            }
          } finally {
            prepared?.(false)
          }
        })
        return
      }
      if (phase === 'stopping' || pendingStop) return
      if (phase !== 'ready' || !speech) return fail('protocol')
      if (data instanceof ArrayBuffer) {
        if (!data.byteLength || data.byteLength % 2) return fail('protocol')
        const frame = new Uint8Array(data)
        quality?.received(frame.byteLength)
        if (meter) {
          lastFrame = Date.now()
          if (
            bytes + bufferedBytes + data.byteLength >
            32000 + (lastFrame - started) * 32
          )
            return fail('protocol')
          if (buffered.length || !meter.remaining()) {
            bufferedBytes += frame.byteLength
            if (bufferedBytes > 64000) return fail('timeout')
            buffered.push(frame)
            return
          }
        }
        forward(frame)
        return
      }
      if (typeof data !== 'string') return fail('protocol')
      const raw: unknown = JSON.parse(data)
      const input = StreamClientMessageV2Schema.parse(
        v2 ? raw : StreamClientMessageSchema.parse(raw),
      )
      if (input.type !== 'stop') return fail('protocol')
      if (input.diagnostics) trace?.client(input.diagnostics)
      quality?.mark('stop')
      const { reason } = input
      if (buffered.length) pendingStop = reason
      else stop(reason)
    } catch {
      fail('protocol')
    }
  }
  return {
    message,
    interrupt(shutdown = false) {
      cause ??= shutdown
        ? { outcome: 'cancelled', code: 'shutdown' }
        : { outcome: 'interrupted', code: 'connection' }
      fail('network')
      return pending
    },
  }
}

export function mountRetellingStream(app: Hono, deps: Dependencies) {
  const server = new WebSocketServer({
    noServer: true,
    maxPayload: 3200,
    handleProtocols: offered =>
      offered.has(streamProtocols[1])
        ? streamProtocols[1]
        : offered.has(streamProtocols[0])
          ? streamProtocols[0]
          : false,
  })
  const active = new Set<ReturnType<typeof connect>>()
  let closing = false
  const routes = new Hono().get(
    '/retellings/:id/stream',
    upgradeWebSocket(async c => {
      const headers = c.req.raw.headers
      const owner = await deps.requireOwner(headers).catch(error => {
        if (error instanceof HttpError && error.status === 401)
          deps.telemetry?.rejectStream('auth')
        throw error
      })
      const id = c.req.param('id')!
      let connection: ReturnType<typeof connect> | undefined
      return {
        onOpen(_, ws) {
          if (closing) return ws.close()
          connection = connect(ws, id, owner, headers, deps, () =>
            active.delete(connection!),
          )
          active.add(connection)
        },
        onMessage({ data }) {
          connection?.message(data)
        },
        onError() {
          void connection?.interrupt()
        },
        onClose() {
          void connection?.interrupt()
        },
      }
    }),
  )
  app.route('/', routes)
  return {
    routes,
    server: server as WebSocketServerLike,
    async close() {
      closing = true
      const drained = [...active].map(stream => stream.interrupt(true))
      for (const ws of server.clients) ws.terminate()
      await Promise.all(drained)
    },
  }
}
