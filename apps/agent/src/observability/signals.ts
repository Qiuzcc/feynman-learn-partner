import type { NodeSDK } from '@loongsuite/cms_node_sdk'
import { SpanStatusCode } from '@opentelemetry/api'
import type { ApmDebug } from './debug'
import { operations, outcomes, type SignalSink } from './operation'
// CMS 1.0.13 filters unknown application counters. Its exporter consumes this
// routing attribute before writing the label set. Histograms use a separate path.
export const customCounter = { 'cms.apm.metric.type': 'custom' } as const
export function createSignalSink(sdk: NodeSDK, debug?: ApmDebug): SignalSink {
  const m = sdk.getMeter('flp')
  const count = m.createCounter('flp.operation.total'),
    duration = m.createHistogram('flp.operation.duration', { unit: 'ms' }),
    first = m.createHistogram('flp.chat.first_text', {
      unit: 'ms',
      // Preserve a bucket edge at the alert threshold, even across replicas.
      boundaries: [
        0, 50, 100, 250, 500, 750, 1000, 2500, 5000, 7500, 8000, 10000, 15000,
        30000, 60000,
      ],
    }),
    failure = m.createCounter('flp.failure.total'),
    issue = m.createCounter('flp.public.issue')
  return s => {
    const { operation, outcome, stage, actor = 'unknown', code = 'unknown' } = s
    for (const { service, code, scope } of s.issues ?? [])
      issue.add(1, { ...customCounter, service, code, scope: scope ?? 'other' })
    const provider =
      operation === 'speech.recognize' &&
      (s.provider === 'bailian' || s.provider === 'volcengine')
        ? s.provider
        : undefined
    const dimensions = provider ? { provider } : {}
    count.add(1, { ...customCounter, operation, outcome, actor, ...dimensions })
    duration.record(s.durationMs, { operation, outcome, ...dimensions })
    if (s.firstTextMs !== undefined) first.record(s.firstTextMs, { actor })
    if (outcome === 'failed')
      failure.add(1, {
        ...customCounter,
        operation,
        stage,
        code,
        ...dimensions,
      })
    const label =
      debug && operations.includes(operation) ? operation : 'unknown'
    if (debug) {
      const metrics = ['flp.operation.total', 'flp.operation.duration']
      if (s.firstTextMs !== undefined) metrics.push('flp.chat.first_text')
      if (outcome === 'failed') metrics.push('flp.failure.total')
      if (s.issues?.length) metrics.push('flp.public.issue')
      const result = outcomes.includes(outcome) ? outcome : 'unknown'
      debug(`metrics recorded ${label} ${result} ${metrics.join(' ')}`)
    }
    if (s.liveTrace) return
    try {
      const span = sdk
        .getTracerManager()
        .getTracer('flp')
        .startSpan(operation, {
          attributes: {
            'flp.operation': operation,
            ...(provider && { 'flp.provider': provider }),
            ...(s.deletedCount !== undefined && {
              'flp.deleted_count': s.deletedCount,
            }),
            'flp.phase': stage,
            'flp.outcome': outcome,
            'flp.actor_kind': actor,
            ...(s.code && { 'flp.code': code }),
            ...(s.requestId && { 'flp.request_id': s.requestId }),
            ...(s.operationId && { 'flp.operation_id': s.operationId }),
            ...(s.recovered && { 'flp.recovered': true }),
          },
          startTime: Date.now() - s.durationMs,
        })
      if (outcome === 'failed') span.setStatus({ code: SpanStatusCode.ERROR })
      debug?.(`span ${label} recording=${span.isRecording()}`)
      span.end()
    } catch {
      debug?.('operation span unavailable')
    }
  }
}
