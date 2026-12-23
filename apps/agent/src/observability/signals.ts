import type { NodeSDK } from '@loongsuite/cms_node_sdk'
import { SpanStatusCode } from '@opentelemetry/api'
import type { SignalSink } from './operation'
export function createSignalSink(sdk: NodeSDK): SignalSink {
  const m = sdk.getMeter('flp')
  const count = m.createCounter('flp.operation.total'),
    duration = m.createHistogram('flp.operation.duration', { unit: 'ms' }),
    first = m.createHistogram('flp.chat.first_text', { unit: 'ms' }),
    failure = m.createCounter('flp.failure.total'),
    issue = m.createCounter('flp.public.issue')
  return s => {
    const { operation, outcome, stage, actor = 'unknown', code = 'unknown' } = s
    for (const { service, code, scope } of s.issues ?? [])
      issue.add(1, { service, code, scope: scope ?? 'other' })
    count.add(1, { operation, outcome, actor })
    duration.record(s.durationMs, { operation, outcome })
    if (s.firstTextMs !== undefined) first.record(s.firstTextMs, { actor })
    if (outcome === 'failed') failure.add(1, { operation, stage, code })
    try {
      const span = sdk
        .getTracerManager()
        .getTracer('flp')
        .startSpan(operation, {
          attributes: {
            'flp.operation': operation,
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
      span.end()
    } catch {
      /* Independent of metrics. */
    }
  }
}
