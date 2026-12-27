import type { Result } from './operation'

type Quality =
  | 'unknown'
  | 'normal'
  | 'partial_only'
  | 'no_audio'
  | 'silent_audio'
  | 'no_transcript'
type Mark =
  | 'ready'
  | 'stop'
  | 'partial'
  | 'final'
  | 'sealed'
  | 'saved'
  | 'done'
  | 'confirmed'
  | 'quota_stop'
export type SpeechQuality = ReturnType<typeof createSpeechQuality>
export type SpeechSummary = ReturnType<SpeechQuality['finish']>

export function createSpeechQuality(now: () => number) {
  const start = now()
  let ready: number | undefined,
    stop: number | undefined,
    first: number | undefined
  let sealed: number | undefined
  let partial: number | undefined, final: number | undefined
  let samples = 0,
    zeros = 0,
    peak = 0,
    quiet = 0,
    size = 0,
    squares = 0
  const counts = {
    receivedBytes: 0,
    receivedFrames: 0,
    forwardedBytes: 0,
    forwardedFrames: 0,
    partials: 0,
    finals: 0,
    saved: 0,
    confirmed: 0,
    done: false,
    quotaStop: false,
  }
  // PCM16LE, 20 ms at 16 kHz. Compare mean square with −60 dBFS.
  function flush() {
    if (squares < size * 32.768 ** 2) quiet += size
    size = squares = 0
  }
  function classify(outcome: Result['outcome'], ended: number): Quality {
    if (outcome !== 'succeeded' || ready === undefined || stop === undefined)
      return 'unknown'
    if (counts.saved) return 'normal'
    if (counts.finals) return 'unknown'
    if (counts.partials) return 'partial_only'
    if (stop - ready < 3000 || ended < stop) return 'unknown'
    if (counts.receivedBytes > counts.forwardedBytes) return 'unknown'
    if (!samples) return 'no_audio'
    if (samples < 48000) return 'unknown'
    return quiet / samples >= 0.99 ? 'silent_audio' : 'no_transcript'
  }
  function summarize(outcome: Result['outcome']) {
    flush()
    const end = now()
    return {
      ...counts,
      ready: ready !== undefined,
      quality: classify(outcome, end),
      audioMs: samples / 16,
      ...(samples
        ? { zeroRatio: zeros / samples, lowEnergyRatio: quiet / samples, peak }
        : {}),
      ...(ready !== undefined ? { readyMs: ready - start } : {}),
      ...(first !== undefined && partial !== undefined && partial >= first
        ? { firstPartialMs: partial - first }
        : {}),
      ...(first !== undefined && final !== undefined && final >= first
        ? { firstFinalMs: final - first }
        : {}),
      ...(stop !== undefined && outcome === 'succeeded'
        ? { finalizeMs: (sealed ?? end) - stop }
        : {}),
    }
  }
  let result: ReturnType<typeof summarize> | undefined
  return {
    mark(event: Mark) {
      switch (event) {
        case 'ready':
          ready ??= now()
          break
        case 'quota_stop':
          counts.quotaStop = true
          stop ??= now()
          break
        case 'stop':
          stop ??= now()
          break
        case 'partial':
          counts.partials++
          partial ??= now()
          break
        case 'final':
          counts.finals++
          final ??= now()
          break
        case 'sealed':
          sealed ??= now()
          break
        case 'saved':
          counts.saved++
          break
        case 'confirmed':
          counts.confirmed++
          break
        case 'done':
          counts.done = true
          break
      }
    },
    received(bytes: number) {
      counts.receivedBytes += bytes
      counts.receivedFrames++
    },
    forwarded(pcm: Uint8Array) {
      first ??= now()
      counts.forwardedBytes += pcm.byteLength
      counts.forwardedFrames++
      for (let i = 0; i + 1 < pcm.length; i += 2) {
        const value = ((pcm[i]! | (pcm[i + 1]! << 8)) << 16) >> 16
        if (!value) zeros++
        peak = Math.max(peak, Math.abs(value))
        squares += value * value
        samples++
        if (++size === 320) flush()
      }
    },
    finish(outcome: Result['outcome']) {
      return (result ??= summarize(outcome))
    },
  }
}
