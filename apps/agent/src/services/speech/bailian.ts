import { randomUUID } from 'node:crypto'
import WebSocket from 'ws'
import { z } from 'zod'
import type { SpeechConfig } from '../settings/settings-types'
import type { SpeechEvent, SpeechStream } from './types'

const START_TIMEOUT_MS = 10_000
const FINISH_TIMEOUT_MS = 10_000

const envelope = z.object({
  header: z.object({ task_id: z.string(), event: z.string() }),
  payload: z.unknown(),
})
const result = z.object({
  output: z.object({
    sentence: z.union([
      z.object({ heartbeat: z.literal(true) }),
      z.object({
        heartbeat: z.literal(false).optional(),
        sentence_id: z.int().positive(),
        sentence_end: z.boolean(),
        text: z.string(),
      }),
    ]),
  }),
})

type TerminalEvent = Extract<SpeechEvent, { type: 'done' | 'error' }>
type ErrorCode = Extract<SpeechEvent, { type: 'error' }>['code']

export function openBailian(
  config: Extract<SpeechConfig, { provider: 'bailian' }>,
  emit: (event: SpeechEvent) => void,
  signal: AbortSignal,
): SpeechStream {
  const taskId = randomUUID().replaceAll('-', '')
  const { model } = config
  const confirmed = new Set<number>()
  let state: 'starting' | 'ready' | 'finishing' | 'closed' = 'starting'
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
    confirmed.clear()
    resolve()
    if (event) emit(event)
  }
  const abort = () => stop()
  const fail = (code: ErrorCode) => stop({ type: 'error', code })
  const timeout = () => fail('timeout')

  function write(data: string | Uint8Array) {
    try {
      socket?.send(data, error => {
        if (error) fail('network')
      })
    } catch {
      fail('network')
    }
  }

  function command(action: 'run-task' | 'finish-task') {
    const payload =
      action === 'run-task'
        ? {
            task_group: 'audio',
            task: 'asr',
            function: 'recognition',
            model,
            parameters: { format: 'pcm', sample_rate: 16000 },
            input: {},
          }
        : { input: {} }
    write(
      JSON.stringify({
        header: { action, task_id: taskId, streaming: 'duplex' },
        payload,
      }),
    )
  }

  function transcript(payload: unknown) {
    const parsed = result.safeParse(payload)
    if (!parsed.success) return fail('protocol')
    const sentence = parsed.data.output.sentence
    if (sentence.heartbeat) return
    const { sentence_id: id, text, sentence_end } = sentence
    if (!text.trim() || confirmed.has(id)) return
    if (!sentence_end) return emit({ type: 'partial', text })
    confirmed.add(id)
    emit({ type: 'final', key: String(id), text })
  }

  function receive(data: WebSocket.RawData, binary: boolean) {
    if (state === 'closed') return
    if (binary) return fail('protocol')
    let value: unknown
    try {
      value = JSON.parse(data.toString())
    } catch {
      return fail('protocol')
    }
    const message = envelope.safeParse(value)
    if (!message.success) return fail('protocol')
    const { header, payload } = message.data
    if (header.task_id !== taskId) return
    switch (header.event) {
      case 'task-started':
        if (state !== 'starting') return
        clearTimeout(timer)
        state = 'ready'
        return emit({ type: 'ready' })
      case 'result-generated':
        if (state !== 'starting') transcript(payload)
        return
      case 'task-finished':
        if (state !== 'finishing') return fail('protocol')
        return stop({ type: 'done' })
      case 'task-failed':
        return fail('provider')
      default:
        return fail('protocol')
    }
  }

  const stream: SpeechStream = {
    send(pcm) {
      if (state === 'ready') write(pcm)
    },
    finish() {
      if (state === 'starting') fail('protocol')
      if (state === 'ready') {
        state = 'finishing'
        timer = setTimeout(timeout, FINISH_TIMEOUT_MS)
        command('finish-task')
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
    socket = new WebSocket(config.endpoint, {
      headers: { Authorization: `${config.auth} ${config.apiKey}` },
      maxPayload: 1024 * 1024,
    })
  } catch {
    fail('network')
    return stream
  }
  socket.on('open', () => {
    if (state === 'starting') command('run-task')
  })
  socket.on('message', receive)
  socket.on('unexpected-response', (_, { statusCode }) =>
    fail(statusCode === 401 || statusCode === 403 ? 'auth' : 'network'),
  )
  socket.on('error', () => fail('network'))
  socket.on('close', () => fail('network'))
  return stream
}
