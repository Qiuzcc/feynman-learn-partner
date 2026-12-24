import { expect, it, vi } from 'vitest'
import { createTelemetry } from './telemetry'
import { observeSpeech } from './speech-operation'
function setup() {
  const sink = vi.fn()
  const handle = createTelemetry(sink).beginOperation('speech.recognize', {
    provider: 'bailian',
    operationId: 'id',
  })
  return { sink, observer: observeSpeech(handle) }
}
it('settles once even when a local save fails after done', () => {
  const { sink, observer } = setup()
  observer.event('done')
  observer.stop('interrupted')
  expect(sink).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      operation: 'speech.recognize',
      stage: 'recognition',
      operationId: 'id',
      provider: 'bailian',
      outcome: 'succeeded',
    }),
  )
})
it.each([
  ['auth', 'SPEECH_AUTH'],
  ['timeout', 'SPEECH_TIMEOUT'],
  ['provider', 'provider'],
  ['network', 'connection'],
  ['protocol', 'SPEECH_PROTOCOL'],
] as const)('keeps %s even when followed by abort', (error, code) => {
  const { sink, observer } = setup()
  observer.event('error', error)
  observer.stop('cancelled')
  expect(sink).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ outcome: 'failed', code }),
  )
})
it.each(['cancelled', 'interrupted'] as const)(
  'does not turn %s into a provider error',
  outcome => {
    const { sink, observer } = setup()
    observer.stop(outcome)
    observer.event('error', 'network')
    expect(sink).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ outcome }),
    )
  },
)
