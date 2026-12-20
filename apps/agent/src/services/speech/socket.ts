import WebSocket from 'ws'
import type { SpeechEvent, SpeechStream } from './types'

const MAX_PENDING_PCM_BYTES = 2 * 16000 * 2
const START_TIMEOUT_MS = 10_000
const FINISH_TIMEOUT_MS = 10_000

type TerminalEvent = Extract<SpeechEvent, { type: 'done' | 'error' }>
type ErrorCode = Extract<SpeechEvent, { type: 'error' }>['code']

interface SpeechProtocol {
  endpoint: string
  headers: Record<string, string>
  start(): string | Uint8Array
  audio(pcm: Uint8Array): Uint8Array
  finish(): string | Uint8Array
  receive(data: Buffer, binary: boolean, starting: boolean): SpeechEvent[]
}

export function openSpeechSocket(
  protocol: SpeechProtocol,
  emit: (event: SpeechEvent) => void,
  signal: AbortSignal,
): SpeechStream {
  let state: 'starting' | 'ready' | 'finishing' | 'closed' = 'starting'
  let pendingBytes = 0
  let socket: WebSocket | undefined
  let timer: NodeJS.Timeout
  let resolve!: () => void
  const finished = new Promise<void>(done => {
    resolve = done
  })

  function stop(event?: TerminalEvent) {
    if (state === 'closed') return
    state = 'closed'
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
    if (event?.type === 'done') socket?.close()
    else socket?.terminate()
    socket = undefined
    resolve()
    if (event) emit(event)
  }
  const abort = () => stop()
  const fail = (code: ErrorCode) => stop({ type: 'error', code })
  const timeout = () => fail('timeout')

  function write(data: string | Uint8Array, pcmBytes = 0) {
    pendingBytes += pcmBytes
    try {
      socket?.send(data, error => {
        pendingBytes -= pcmBytes
        if (error) fail('network')
      })
    } catch {
      fail('network')
    }
  }

  function dispatch(event: SpeechEvent) {
    if (state === 'closed') return
    if (event.type === 'error' || event.type === 'done') return stop(event)
    if (event.type === 'ready') {
      if (state !== 'starting') return
      clearTimeout(timer)
      state = 'ready'
    }
    if (state !== 'starting') emit(event)
  }

  function receive(data: WebSocket.RawData, binary: boolean) {
    if (state === 'closed') return
    if (!Buffer.isBuffer(data)) return fail('protocol')
    let events: SpeechEvent[]
    try {
      events = protocol.receive(data, binary, state === 'starting')
    } catch {
      return fail('protocol')
    }
    if (state !== 'finishing' && events.some(event => event.type === 'done'))
      return fail('protocol')
    events.forEach(dispatch)
  }

  const stream: SpeechStream = {
    send(pcm) {
      if (state !== 'ready') return
      // 火山包经过压缩，按写入回调尚未完成的原始音频长度限流。
      if (pendingBytes + pcm.byteLength > MAX_PENDING_PCM_BYTES)
        return fail('network')
      write(protocol.audio(pcm), pcm.byteLength)
    },
    finish() {
      if (state === 'starting') fail('protocol')
      if (state === 'ready') {
        state = 'finishing'
        timer = setTimeout(timeout, FINISH_TIMEOUT_MS)
        write(protocol.finish())
      }
      return finished
    },
    abort,
  }
  if (signal.aborted) {
    abort()
    return stream
  }

  signal.addEventListener('abort', abort, { once: true })
  timer = setTimeout(timeout, START_TIMEOUT_MS)
  try {
    socket = new WebSocket(protocol.endpoint, {
      headers: protocol.headers,
      maxPayload: 1024 * 1024,
    })
  } catch {
    fail('network')
    return stream
  }
  socket.on('open', () => {
    if (state === 'starting') write(protocol.start())
  })
  socket.on('message', receive)
  socket.on('unexpected-response', (_, { statusCode }) => {
    if (statusCode === 401 || statusCode === 403) return fail('auth')
    if (statusCode === 400 || statusCode === 404) return fail('provider')
    fail('network')
  })
  socket.on('error', () => fail('network'))
  socket.on('close', () => fail('network'))
  return stream
}
