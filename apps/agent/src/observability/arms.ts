import { NodeSDK, type NodeSDKConfiguration } from '@loongsuite/cms_node_sdk'
import { SpanKind, SpanStatusCode } from '@opentelemetry/api'
import { readFileSync } from 'node:fs'
import { AsyncLocalStorage } from 'node:async_hooks'
import type { ApmDebug } from './debug'
import type { ApmConfig } from '../config/apm'
import { createTelemetry, type HttpObserver, type Telemetry } from './telemetry'
import { createSignalSink, customCounter } from './signals'

// 1.0.13 merges defaults. An empty object would enable automatic AI and HTTP capture.
const plugins =
  'http mongodb moogoose mongoose mysql mysql2 redis ioredis kafka undici pg express grpc dns socketio net koa next nuxt openai langchain langgraph vercel_ai claude_agent mastra mcp stagehand supermemory firecrawl n8n openclaw pi_agent genkit pino winston bunyan console runtime'.split(
    ' ',
  )
function release() {
  try {
    const value = readFileSync(
      new URL('./build-id', import.meta.url),
      'utf8',
    ).trim()
    if (/^[0-9a-f]{64}$/.test(value)) return value
  } catch {}
  return 'local'
}
export function armsOptions(c: ApmConfig): NodeSDKConfiguration {
  const { mode, rootPercent, ...connection } = c
  return {
    ...connection,
    remoteConfig: { mode: 'local' },
    content: { genai: { enabled: false } },
    openTelemetryCompatibility: { enabled: false },
    autoDetectResources: false,
    logging: {
      internal: { enabled: false, level: 'off', consoleOutput: false },
      traceInjection: { enabled: false },
    },
    resource: {
      deployment_mode: mode,
      'deployment.environment': mode === 'dev' ? 'local' : 'prod',
      'service.version': release(),
    },
    instrumentations: {
      ...Object.fromEntries(plugins.map(k => [k, { enabled: false }])),
      runtime: {
        enabled: true,
        collectV8HeapMetrics: true,
        collectGCMetrics: true,
        collectProcessMetrics: true,
      },
    },
    samplingStrategy: {
      strategy: 'parent-based',
      root:
        rootPercent === 0
          ? { strategy: 'always-off' }
          : { strategy: 'trace-id-ratio', ratio: rootPercent / 100 },
    },
    traceMaxQueueSize: 512,
    traceMaxExportBatchSize: 64,
    traceMaxSpanExportRetries: 1,
    traceMaxRetryQueueSize: 64,
    metricMaxRetryAttempts: 1,
    metricMaxSeriesPerInstrument: 256,
    metricEnableRuntimeStats: false,
  }
}
export function httpObserver(sdk: NodeSDK, debug?: ApmDebug): HttpObserver {
  const local = new AsyncLocalStorage<HttpObserver['complete']>()
  return {
    async run(input, next) {
      let execute = next,
        finish = () => {}
      try {
        const cm = sdk.getContextManager(),
          tm = sdk.getTracerManager(),
          root = tm.deleteSpan(cm.active())
        const parent = input.traceparent
          ? sdk
              .getPropagationManager()
              .extract(root, { traceparent: input.traceparent })
          : root
        const span = tm.getTracer('flp').startSpan(
          input.method + ' ' + input.route,
          {
            kind: SpanKind.SERVER,
            attributes: {
              'http.route': input.route,
              'http.request.method': input.method,
              'flp.request_id': input.requestId,
            },
          },
          parent,
        )
        debug?.(
          `HTTP span${input.route === '/chat/personalAssistant' ? ' chat.stream' : ''} recording=${span.isRecording()} parent=${!!input.traceparent}`,
        )
        const ctx = tm.setSpan(parent, span)
        let complete = false
        const close: HttpObserver['complete'] = (status, code) => {
          if (complete) return
          complete = true
          try {
            span.setAttribute('http.response.status_code', status)
            if (status >= 500) {
              span.setStatus({ code: SpanStatusCode.ERROR })
              span.addEvent('exception', {
                'exception.type': code ?? 'unknown',
              })
            }
          } catch {
          } finally {
            try {
              span.end()
            } catch {}
          }
        }
        finish = () => close(500)
        execute = () => local.run(close, () => cm.with(ctx, next))
      } catch {
        debug?.('HTTP span unavailable')
      }
      try {
        return await execute()
      } finally {
        finish()
      }
    },
    complete: (status, code) => local.getStore()?.(status, code),
  }
}
export async function createArmsTelemetry(
  config: ApmConfig,
  debug?: ApmDebug,
): Promise<Telemetry> {
  const sdk = new NodeSDK(armsOptions(config))
  try {
    sdk.start()
    const dropped = sdk.getMeter('flp').createCounter('flp.telemetry.dropped')
    const sink = createSignalSink(sdk, debug)
    const telemetry = createTelemetry(s => {
      try {
        sink(s)
      } catch {
        debug?.('metrics write_failed')
        dropped.add(1, { ...customCounter, reason: 'sink' })
      }
    })
    let closing: Promise<void> | undefined
    return {
      ...telemetry,
      http: httpObserver(sdk, debug),
      shutdown: () => (closing ??= sdk.shutdown()),
    }
  } catch {
    void sdk.shutdown().catch(() => {})
    throw Error('APM_INIT')
  }
}
