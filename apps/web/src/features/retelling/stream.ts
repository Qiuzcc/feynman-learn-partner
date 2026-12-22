import { streamClient } from '@/lib/http/rpc'
import {
  StreamEventSchema,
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
): Promise<Stream> {
  scope.signal.throwIfAborted()
  const ws = streamClient(scope.origin).retellings[':id'].stream.$ws({
    param: { id: encodeURIComponent(session.id) },
  })
  const ready = Promise.withResolvers<Stream>()
  let stopping: PromiseWithResolvers<SessionView> | undefined
  let phase: 'starting' | 'ready' | 'stopping' | 'closed' = 'starting'
  let timer = setTimeout(() => fail('timeout'), 15_000)
  function close() {
    phase = 'closed'
    clearTimeout(timer)
    scope.signal.removeEventListener('abort', abort)
    ws.close()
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
    } catch {
      fail('network')
    }
  }
  ws.onopen = () => {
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
  ws.onerror = ws.onclose = () => fail('network')
  ws.onmessage = ({ data }) => {
    if (phase === 'closed') return
    try {
      const event = StreamEventSchema.parse(JSON.parse(data))
      switch (event.type) {
        case 'ready':
          if (phase !== 'starting') return fail('protocol')
          clearTimeout(timer)
          phase = 'ready'
          ready.resolve({
            send(frame) {
              if (phase === 'ready') write(frame)
            },
            stop(reason) {
              if (stopping) return stopping.promise
              if (phase !== 'ready') return Promise.reject(new Error('closed'))
              phase = 'stopping'
              stopping = Promise.withResolvers<SessionView>()
              timer = setTimeout(() => fail('timeout'), 15_000)
              write(
                JSON.stringify({
                  type: 'stop',
                  reason,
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
      onEvent(event)
    } catch {
      fail('protocol')
    }
  }
  return ready.promise
}
