import type { RecordingDiagnostics } from './recording-diagnostics'
import { streamClient } from '@/lib/http/rpc'
import {
  StreamEventSchema,
  streamProtocols,
  StreamEventV2Schema,
  type StreamClientMessage,
  type SessionView,
  type StreamEvent,
} from '@feynman-learn-partner/contracts'
import type { Scope } from '@/lib/workspace'

// 16 kHz 单声道 PCM16，最多积压两秒。
const maxBufferedBytes = 64_000

type Stream = {
  send(frame: ArrayBuffer): void
  stop(reason: 'pause' | 'segment'): Promise<SessionView>
  abort(): void
}

export async function connectStream(
  scope: Scope,
  session: Pick<SessionView, 'id' | 'revision'>,
  action: 'new' | 'resume',
  onEvent: (event: StreamEvent) => void,
  diagnostics?: RecordingDiagnostics,
): Promise<Stream> {
  scope.signal.throwIfAborted()
  const socket = (negotiate: boolean) =>
    streamClient(
      scope.origin,
      negotiate ? streamProtocols : undefined,
    ).retellings[':id'].stream.$ws({
      param: { id: encodeURIComponent(session.id) },
    })
  let ws: ReturnType<typeof socket>
  const ready = Promise.withResolvers<Stream>()
  let stopping: PromiseWithResolvers<SessionView> | undefined
  let phase: 'starting' | 'ready' | 'stopping' | 'closed' = 'starting'
  let timer = setTimeout(() => fail('timeout'), 15_000)
  function close() {
    phase = 'closed'
    clearTimeout(timer)
    scope.signal.removeEventListener('abort', abort)
    ws?.close()
  }
  function fail(
    code?: Extract<StreamEvent, { type: 'error' }>['code'],
    scopeOfLimit?: 'global' | 'user',
  ) {
    if (phase === 'closed') return
    close()
    const error = new Error(code ?? 'aborted')
    ready.reject(error)
    stopping?.reject(error)
    if (code === 'identity_changed' || code === 'authentication_required')
      scope.onInvalid?.()
    if (code)
      onEvent({
        type: 'error',
        code,
        ...(scopeOfLimit && { scope: scopeOfLimit }),
      })
  }
  function abort() {
    fail()
  }
  scope.signal.addEventListener('abort', abort, { once: true })
  function write(data: string | ArrayBuffer) {
    try {
      if (
        ws.readyState !== WebSocket.OPEN ||
        (typeof data !== 'string' &&
          ws.bufferedAmount + data.byteLength > maxBufferedBytes)
      )
        return fail('network')
      ws.send(data)
      if (typeof data !== 'string') diagnostics?.sent(data.byteLength)
    } catch {
      fail('network')
    }
  }
  function open(negotiate: boolean) {
    try {
      ws = socket(negotiate)
    } catch {
      if (negotiate && !scope.signal.aborted) return open(false)
      return fail('network')
    }
    const current = ws
    let started = false,
      v2 = false
    ws.onopen = () => {
      if (ws !== current || started) return
      started = true
      v2 = negotiate && ws.protocol === streamProtocols[1]
      if (phase === 'starting')
        write(
          JSON.stringify({
            type: 'start',
            expectedUserId: scope.userId,
            revision: session.revision,
            action,
          } satisfies StreamClientMessage),
        )
    }
    ws.onerror = ws.onclose = (event: Event) => {
      if (ws !== current || phase === 'closed') return
      if (
        negotiate &&
        !started &&
        !scope.signal.aborted &&
        !(
          event &&
          'code' in event &&
          [1008, 4001, 4401, 4403].includes(Number(event.code))
        )
      ) {
        current.onmessage =
          current.onopen =
          current.onerror =
          current.onclose =
            null
        current.close()
        return open(false)
      }
      fail('network')
    }
    ws.onmessage = ({ data }) => {
      if (phase === 'closed' || ws !== current) return
      try {
        const event = (v2 ? StreamEventV2Schema : StreamEventSchema).parse(
          JSON.parse(data),
        )
        switch (event.type) {
          case 'ready':
            if (phase !== 'starting') return fail('protocol')
            clearTimeout(timer)
            phase = 'ready'
            if ('operationId' in event && typeof event.operationId === 'string')
              diagnostics?.bind(event.operationId)
            ready.resolve({
              send(frame) {
                if (phase === 'ready') write(frame)
              },
              stop(reason) {
                if (stopping) return stopping.promise
                if (phase !== 'ready')
                  return Promise.reject(new Error('closed'))
                phase = 'stopping'
                stopping = Promise.withResolvers<SessionView>()
                timer = setTimeout(() => fail('timeout'), 15_000)
                write(
                  JSON.stringify({
                    type: 'stop',
                    reason,
                    ...(v2 && { diagnostics: diagnostics?.snapshot() }),
                  } satisfies StreamClientMessage),
                )
                return stopping.promise
              },
              abort,
            })
            break
          case 'confirmed':
          case 'partial':
            if (phase === 'starting') return fail('protocol')
            break
          case 'stopped':
            if (
              phase === 'starting' ||
              (!stopping && !event.reason) ||
              event.session.id !== session.id
            )
              return fail('protocol')
            close()
            stopping?.resolve(event.session)
            break
          case 'error':
            return fail(event.code, event.scope)
          default:
            return fail('protocol')
        }
        if (event.type === 'partial' && event.text.trim())
          diagnostics?.received('partial')
        if (event.type === 'confirmed' && event.segment.text.trim())
          diagnostics?.received('confirmed')
        onEvent(event)
      } catch {
        fail('protocol')
      }
    }
  }
  open(!!diagnostics?.active())
  return ready.promise
}
