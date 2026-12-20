import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { SpeechConfig } from '../settings/settings-types'
import { openSpeechSocket } from './socket'
import type { SpeechEvent, SpeechStream } from './types'

const envelope = z.object({
  header: z.object({
    task_id: z.string(),
    event: z.string(),
    error_code: z.unknown().optional(),
  }),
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

export function openBailian(
  config: Extract<SpeechConfig, { provider: 'bailian' }>,
  emit: (event: SpeechEvent) => void,
  signal: AbortSignal,
): SpeechStream {
  const taskId = randomUUID().replaceAll('-', '')
  const { model } = config
  const confirmed = new Set<number>()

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

    return JSON.stringify({
      header: { action, task_id: taskId, streaming: 'duplex' },
      payload,
    })
  }

  return openSpeechSocket(
    {
      endpoint: config.endpoint,
      headers: { Authorization: `${config.auth} ${config.apiKey}` },
      start: () => command('run-task'),
      audio: pcm => pcm,
      finish: () => command('finish-task'),
      receive(data, binary, starting) {
        if (binary) return [{ type: 'error', code: 'protocol' }]
        const { header, payload } = envelope.parse(JSON.parse(data.toString()))
        if (header.task_id !== taskId) return []
        switch (header.event) {
          case 'task-started':
            return [{ type: 'ready' }]
          case 'result-generated': {
            if (starting) return []
            const sentence = result.parse(payload).output.sentence
            if (sentence.heartbeat) return []
            const { sentence_id: id, text, sentence_end } = sentence
            if (!text.trim() || confirmed.has(id)) return []
            if (!sentence_end) return [{ type: 'partial', text }]
            confirmed.add(id)
            return [{ type: 'final', key: String(id), text }]
          }
          case 'task-finished':
            return [{ type: 'done' }]
          case 'task-failed':
            if (
              header.error_code === 'InvalidApiKey' ||
              header.error_code === 'invalid_api_key'
            )
              return [{ type: 'error', code: 'auth' }]
            return [{ type: 'error', code: 'provider' }]
          default:
            return [{ type: 'error', code: 'protocol' }]
        }
      },
    },
    emit,
    signal,
  )
}
