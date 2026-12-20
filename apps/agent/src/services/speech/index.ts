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

// 复用识别流的启动超时和协议确认。验证不发送音频，也不等待转写结束。
export async function testSpeechConnection(
  config: SpeechConfig,
  signal: AbortSignal,
  open = openSpeech,
) {
  type Failure = Extract<SpeechEvent, { type: 'error' }>['code']
  let resolve!: (failure?: Failure) => void
  const promise = new Promise<Failure | undefined>(done => {
    resolve = done
  })
  const cancel = () => resolve('network')
  let stream: SpeechStream | undefined
  signal.throwIfAborted()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    stream = open(
      config,
      event => {
        if (event.type === 'ready') resolve(undefined)
        else if (event.type === 'error') resolve(event.code)
        else if (event.type === 'done') resolve('protocol')
      },
      signal,
    )
    return await promise
  } catch {
    return 'network' as const
  } finally {
    signal.removeEventListener('abort', cancel)
    stream?.abort()
  }
}
