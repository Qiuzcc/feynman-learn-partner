import type { SpeechConfig } from '../settings/settings-types'
import { openBailian } from './bailian'
import type { SpeechEvent, SpeechStream } from './types'
import { openVolcengine } from './volcengine'

export function openSpeech(
  config: SpeechConfig,
  emit: (event: SpeechEvent) => void,
  signal: AbortSignal,
): SpeechStream {
  switch (config.provider) {
    case 'bailian':
      return openBailian(config, emit, signal)
    case 'volcengine':
      return openVolcengine(config, emit, signal)
  }
}
