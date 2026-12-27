import type { ClientSpeechSummary } from '@feynman-learn-partner/contracts'
import type { NodeSDK } from '@loongsuite/cms_node_sdk'
import { SpanKind, SpanStatusCode } from '@opentelemetry/api'
import {
  begin,
  type OperationContext,
  type SignalSink,
  type Signal,
} from './operation'
import type { SpeechSummary } from './speech-quality'

type Span = ReturnType<
  ReturnType<ReturnType<NodeSDK['getTracerManager']>['getTracer']>['startSpan']
>
type Phase = 'prepare' | 'save' | 'seal'
type Milestone =
  'ready' | 'first_audio' | 'first_partial' | 'first_final' | 'finish' | 'done'
export type RetellingTrace = ReturnType<typeof startRetelling>
export function safely<T>(fn: () => T) {
  try {
    return fn()
  } catch {
    return undefined
  }
}

export function startRetelling(
  ctx: OperationContext,
  sink: SignalSink,
  sdk?: NodeSDK,
  record?: (value: SpeechSummary, ctx: OperationContext) => void,
) {
  const common = {
    'flp.actor_kind': ctx.actor ?? 'unknown',
    ...(ctx.operationId && { 'flp.operation_id': ctx.operationId }),
  }
  // WS callbacks can run under unrelated active requests. Keep the parent local to this operation.
  const scope =
    sdk &&
    safely(() => {
      const manager = sdk.getTracerManager()
      const tracer = manager.getTracer('flp')
      const base = manager.deleteSpan(sdk.getContextManager().active())
      const root = tracer.startSpan(
        'retelling.stream',
        {
          kind: SpanKind.SERVER,
          attributes: { ...common, 'flp.operation': 'retelling.stream' },
        },
        base,
      )
      return { root, tracer, parent: manager.setSpan(base, root) }
    })
  let providerName: OperationContext['provider']
  let recognition: Span | undefined, summary: SpeechSummary | undefined
  let saves = 0,
    total = 0,
    max = 0,
    errors = 0
  const seen = new Set<Milestone>()
  function settle(span: Span | undefined, s: Signal) {
    if (s.operation === 'retelling.stream' && summary) {
      const value = summary
      safely(() =>
        record?.(
          value,
          providerName ? { ...ctx, provider: providerName } : ctx,
        ),
      )
    }
    safely(() =>
      sink({
        ...s,
        liveTrace: true,
        ...(s.operation === 'retelling.stream' &&
          summary && { speech: summary }),
      }),
    )
    if (!span) return
    safely(() =>
      span.setAttributes({
        'flp.phase': s.stage,
        'flp.outcome': s.outcome,
        ...(s.code && { 'flp.code': s.code }),
      }),
    )
    if (s.outcome === 'failed')
      safely(() => span.setStatus({ code: SpanStatusCode.ERROR }))
    safely(() => span.end())
  }
  return {
    stream: begin('retelling.stream', ctx, s => settle(scope?.root, s)),
    recognize(
      provider: NonNullable<OperationContext['provider']>,
      endpoint = '',
    ) {
      const address =
        provider === 'bailian' &&
        /^wss:\/\/[a-z0-9-]+\.cn-beijing\.maas\.aliyuncs\.com\/api-ws\/v1\/inference$/i.test(
          endpoint,
        )
          ? 'cn-beijing.maas.aliyuncs.com'
          : provider === 'volcengine' &&
              endpoint ===
                'wss://openspeech.bytedance.com/api/v3/sauc/bigmodel_async'
            ? 'openspeech.bytedance.com'
            : undefined
      providerName = provider
      recognition =
        scope &&
        safely(() =>
          scope.tracer.startSpan(
            'speech.recognize',
            {
              kind: SpanKind.CLIENT,
              attributes: {
                ...common,
                'flp.operation': 'speech.recognize',
                'flp.provider': provider,
                'peer.service': provider,
                ...(address && { 'server.address': address }),
              },
            },
            scope.parent,
          ),
        )
      return begin('speech.recognize', { ...ctx, provider }, s =>
        settle(recognition, s),
      )
    },
    phase(name: Phase) {
      const start = performance.now(),
        wall = Date.now()
      const child = () =>
        scope &&
        safely(() =>
          scope.tracer.startSpan(
            name === 'prepare'
              ? 'retelling.prepare'
              : name === 'seal'
                ? 'retelling.session.seal'
                : 'retelling.transcript.save',
            { kind: SpanKind.INTERNAL, startTime: wall, attributes: common },
            scope.parent,
          ),
        )
      let span = name !== 'save' || !saves ? child() : undefined
      let closed = false
      return (ok: boolean) => {
        if (closed) return
        closed = true
        if (name === 'save') {
          saves++
          const elapsed = performance.now() - start
          total += elapsed
          max = Math.max(max, elapsed)
          if (!ok && ++errors === 1) span ??= child()
        }
        if (!ok) safely(() => span?.setStatus({ code: SpanStatusCode.ERROR }))
        safely(() => span?.end())
      }
    },
    event(name: Milestone) {
      if (seen.has(name)) return
      seen.add(name)
      safely(() => recognition?.addEvent(name))
    },
    client(v: ClientSpeechSummary) {
      safely(() =>
        scope?.root.setAttributes({
          'flp.client.permission_before': v.permissionBefore,
          'flp.client.permission_after': v.permissionAfter,
          'flp.client.sent_frames': v.sentFrames,
          'flp.client.sent_bytes': v.sentBytes,
          'flp.client.capture_ms': v.captureMs,
          'flp.client.capture_result': v.captureResult,
          'flp.client.received_partial': v.receivedPartial,
          'flp.client.received_final': v.receivedFinal,
          'flp.client.rendered': v.rendered,
          'flp.client.first_render_ms': v.firstRenderMs,
        }),
      )
    },
    summary(value: SpeechSummary) {
      summary = value
      safely(() =>
        scope?.root.setAttributes({
          'flp.quality': value.quality,
          'flp.audio_ms': value.audioMs,
          'flp.received_bytes': value.receivedBytes,
          'flp.forwarded_bytes': value.forwardedBytes,
          'flp.received_frames': value.receivedFrames,
          'flp.forwarded_frames': value.forwardedFrames,
          'flp.forward_gap': value.receivedBytes > value.forwardedBytes,
          'flp.partial_count': value.partials,
          'flp.final_count': value.finals,
          'flp.saved_count': value.saved,
          'flp.confirmed_sent': value.confirmed,
          'flp.provider_done': value.done,
          'flp.quota_stop': value.quotaStop,
          'flp.save_attempts': saves,
          'flp.save_errors': errors,
          'flp.save_ms': total,
          'flp.save_max_ms': max,
          'flp.zero_ratio': value.zeroRatio,
          'flp.low_energy_ratio': value.lowEnergyRatio,
          'flp.peak': value.peak,
          'flp.ready_ms': value.readyMs,
          'flp.first_partial_ms': value.firstPartialMs,
          'flp.first_final_ms': value.firstFinalMs,
          'flp.finalize_ms': value.finalizeMs,
        }),
      )
    },
  }
}
