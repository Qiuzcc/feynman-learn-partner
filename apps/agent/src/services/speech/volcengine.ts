import { randomUUID } from 'node:crypto'
import type { SpeechConfig } from '../settings/settings-types'
import { openSpeechSocket } from './socket'
import type { SpeechEvent, SpeechStream } from './types'
import { audioFrame, decodeFrame, startFrame } from './volcengine-codec'

export function openVolcengine(
  config: Extract<SpeechConfig, { provider: 'volcengine' }>,
  emit: (event: SpeechEvent) => void,
  signal: AbortSignal,
): SpeechStream {
  const id = randomUUID()
  const confirmed = new Set<string>()
  let hasPartial = false
  return openSpeechSocket(
    {
      endpoint: config.endpoint,
      headers: {
        [config.auth]: config.apiKey,
        'X-Api-Resource-Id': config.resourceId,
        'X-Api-Request-Id': id,
        'X-Api-Connect-Id': id,
      },
      start: () => startFrame(config.model, id),
      audio: audioFrame,
      finish: () => audioFrame(Buffer.alloc(0), true),
      receive(data, binary, starting) {
        if (!binary) return [{ type: 'error', code: 'protocol' }]
        const frame = decodeFrame(data)
        if (frame.error) return [{ type: 'error', code: 'provider' }]
        const events: SpeechEvent[] = []
        if (starting) events.push({ type: 'ready' })
        let tail = ''
        for (const sentence of frame.utterances) {
          const { start_time, end_time, text, definite } = sentence
          const key = `${start_time}-${end_time}`
          if (!text.trim() || confirmed.has(key)) continue
          if (!definite) {
            tail += text
            continue
          }
          confirmed.add(key)
          hasPartial = false
          events.push({ type: 'final', key, text })
        }
        if (tail || hasPartial) events.push({ type: 'partial', text: tail })
        hasPartial = Boolean(tail)
        if (frame.last) events.push({ type: 'done' })
        return events
      },
    },
    emit,
    signal,
  )
}
