import { aiLabels, aiSpans } from './ai-policy'
import { protectMetrics } from './metric-policy'
import { createRequire, syncBuiltinESMExports } from 'node:module'
import { NodeSDK, type NodeSDKConfiguration } from '@loongsuite/cms_node_sdk'
import {
  networkPolicy,
  networkErrors,
  protectNetworkMetrics,
} from './http-policy'
import { readFileSync } from 'node:fs'
import { registerAiHooks } from './ai-hooks'
import type { ApmDebug } from './debug'
import type { ApmConfig } from '../config/apm'
import { createTelemetry, type Telemetry } from './telemetry'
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
export function armsOptions(
  c: ApmConfig & Pick<NodeSDKConfiguration, 'spanProcessors'>,
  aiEnabled: boolean,
): NodeSDKConfiguration {
  const { mode, rootPercent, ...connection } = c
  const policy = networkPolicy()
  return {
    ...connection,
    spanProcessors: [networkErrors, aiSpans, ...(c.spanProcessors ?? [])],
    ...policy,
    remoteConfig: { mode: 'local' },
    content: { genai: { enabled: false } },
    openTelemetryCompatibility: { enabled: false },
    autoDetectResources: false,
    logging: {
      internal: { enabled: false, level: 'off', consoleOutput: false },
      traceInjection: { enabled: true },
    },
    resource: {
      deployment_mode: mode,
      'deployment.environment': mode === 'dev' ? 'local' : 'prod',
      'service.version': release(),
    },
    instrumentations: {
      ...Object.fromEntries(plugins.map(k => [k, { enabled: false }])),
      ...policy.instrumentations,
      mastra: { enabled: aiEnabled, contentCapture: { mode: 'none' } },
      vercel_ai: {
        enabled: aiEnabled,
        captureContent: 'NO_CONTENT',
        emitEvents: false,
      },
      console: { enabled: true },
      pino: { enabled: true },
      winston: { enabled: true },
      bunyan: { enabled: true },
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
export async function createArmsTelemetry(
  config: ApmConfig,
  debug?: ApmDebug,
): Promise<Telemetry> {
  const sdk = new NodeSDK(armsOptions(config, registerAiHooks()))
  try {
    protectNetworkMetrics(sdk)
    protectMetrics(sdk, ['mastra', 'vercel_ai'], aiLabels)
    sdk.start()
    // The SDK wraps the default HTTP(S) exports. Refresh named ESM bindings
    // before the application imports them.
    const load = createRequire(import.meta.url)
    load('http')
    load('https')
    syncBuiltinESMExports()
    const dropped = sdk.getMeter('flp').createCounter('flp.telemetry.dropped')
    const sink = createSignalSink(sdk, debug)
    const telemetry = createTelemetry(s => {
      try {
        sink(s)
      } catch {
        debug?.('metrics write_failed')
        dropped.add(1, { ...customCounter, reason: 'sink' })
      }
    }, sdk)
    let closing: Promise<void> | undefined
    return {
      ...telemetry,
      bindRequest(id) {
        const span = sdk
          .getTracerManager()
          .getSpan(sdk.getContextManager().active())
        span?.setAttribute('flp.request_id', id)
        debug?.(`HTTP span recording=${span?.isRecording() ?? false}`)
      },
      withoutBaggage(next) {
        // Do not let inbound W3C baggage flow to third-party providers.
        const cm = sdk.getContextManager()
        const pm = sdk.getPropagationManager()
        const current = cm.active()
        return pm.getBaggage(current)
          ? cm.with(pm.deleteBaggage(current), next)
          : next()
      },
      shutdown: () =>
        (closing ??= sdk.shutdown().finally(syncBuiltinESMExports)),
    }
  } catch {
    void sdk
      .shutdown()
      .finally(syncBuiltinESMExports)
      .catch(() => {})
    throw Error('APM_INIT')
  }
}
