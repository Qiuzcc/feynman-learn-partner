import type { OperationHandle } from './operation'

const failures = {
  auth: 'SPEECH_AUTH',
  timeout: 'SPEECH_TIMEOUT',
  network: 'connection',
  provider: 'provider',
  protocol: 'SPEECH_PROTOCOL',
} as const

export function observeSpeech(handle: OperationHandle) {
  handle.mark('recognition')
  return {
    event(type: 'done' | 'error', code: keyof typeof failures = 'provider') {
      handle.finish(
        type === 'done'
          ? { outcome: 'succeeded' }
          : { outcome: 'failed', code: failures[code] },
      )
    },
    stop(outcome: 'cancelled' | 'interrupted') {
      handle.finish({ outcome })
    },
  }
}
