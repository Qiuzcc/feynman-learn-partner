import type { NodeSDK } from '@loongsuite/cms_node_sdk'
import type { OperationContext } from './operation'
import type { SpeechSummary } from './speech-quality'
import { safely } from './retelling-trace'
import { customCounter } from './signals'

export type DisconnectReason =
  'normal' | 'connection' | 'protocol' | 'timeout' | 'shutdown' | 'unknown'
export type Rejection = 'auth' | 'protocol' | 'timeout'

export function createSpeechMetrics(sdk: NodeSDK) {
  const meter = sdk.getMeter('flp')
  const quality = meter.createCounter('flp.speech.quality')
  const disconnect = meter.createCounter('flp.speech.disconnect')
  const rejected = meter.createCounter('flp.speech.rejected')
  const durations = [
    ['readyMs', 'ready'],
    ['firstPartialMs', 'first_partial'],
    ['firstFinalMs', 'first_final'],
    ['finalizeMs', 'finalize'],
    ['audioMs', 'audio_duration'],
  ] as const
  const histograms = durations.map(([field, name]) => ({
    field,
    instrument: meter.createHistogram('flp.speech.' + name, {
      unit: 'ms',
      boundaries: [
        0, 50, 100, 250, 500, 1000, 2000, 3000, 5000, 10000, 15000, 30000,
        60000, 120000, 300000, 600000, 1800000,
      ],
    }),
  }))
  let active = 0
  safely(() =>
    meter
      .createObservableGauge('flp.speech.connections.active')
      .addCallback(result => result.observe(active, customCounter)),
  )
  return {
    opened() {
      active++
      let closed = false
      return (reason: DisconnectReason) => {
        if (closed) return
        closed = true
        active--
        safely(() => disconnect.add(1, { ...customCounter, reason }))
      }
    },
    reject(reason: Rejection) {
      safely(() => rejected.add(1, { ...customCounter, reason }))
    },
    record(value: SpeechSummary, ctx: OperationContext) {
      if (!value.ready) return
      const provider = ctx.provider ?? 'unknown'
      safely(() =>
        quality.add(1, {
          ...customCounter,
          provider,
          actor: ctx.actor ?? 'unknown',
          quality: value.quality,
        }),
      )
      for (const { field, instrument } of histograms) {
        const ms = value[field]
        if (ms !== undefined) safely(() => instrument.record(ms, { provider }))
      }
    },
  }
}
