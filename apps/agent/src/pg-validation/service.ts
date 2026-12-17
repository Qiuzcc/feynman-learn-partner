import { Agent } from '@mastra/core/agent'
import { Mastra } from '@mastra/core/mastra'
import { MastraStorageExporter, Observability } from '@mastra/observability'
import type { PostgresStoreVNext } from '@mastra/pg'
import { convertArrayToReadableStream } from 'ai/test'
import { initStudioStorage, type StartCleanup, type StudioStore } from './storage'

const sensitiveFields = [
  'password', 'passwd', 'apiKey', 'accessToken', 'refreshToken', 'clientSecret',
  'privateKey', 'authorization', 'bearerToken', 'secret', 'token', 'cookie', 'set-cookie', 'proxy-authorization',
]
const sensitiveKeys = new Set(sensitiveFields.map(field => field.replace(/[\s_-]/g, '').toLowerCase()))

export function createBackendObservability(lifecycle: Awaited<ReturnType<typeof initStudioStorage>>) {
  return new Observability({
    sensitiveDataFilter: { sensitiveFields },
    configs: {
      default: {
        serviceName: 'feynman-learn-partner-agent', exporters: [new StudioExporter(lifecycle)],
        serializationOptions: {
          maxStringLength: Number.MAX_SAFE_INTEGER, maxArrayLength: Number.MAX_SAFE_INTEGER,
          maxObjectKeys: Number.MAX_SAFE_INTEGER, maxDepth: 64,
        },
      },
    },
  })
}

export async function createStudioService(storage: StudioStore, timeoutMs?: number, startCleanup?: StartCleanup) {
  const lifecycle = await initStudioStorage(storage, timeoutMs, startCleanup)
  const service = buildService(storage, new Observability({
    sensitiveDataFilter: { sensitiveFields },
    configs: {
      default: {
        serviceName: 'pg-validation', exporters: [new StudioExporter(lifecycle)],
        serializationOptions: {
          maxStringLength: Number.MAX_SAFE_INTEGER, maxArrayLength: Number.MAX_SAFE_INTEGER,
          maxObjectKeys: Number.MAX_SAFE_INTEGER, maxDepth: 64,
        },
      },
    },
  }))
  return { ...service, isReady: lifecycle.isReady }
}

function maskText(text: string) {
  return text
    .replace(/\b(?:sk-[\w-]{16,}|gh[pousr]_[\w]{20,}|github_pat_[\w]{22,}|AKIA[A-Z0-9]{16}|AIza[\w-]{35})/g, '[REDACTED]')
    .replace(/(\b(?:set-)?cookie[ \t]*:[ \t]*)[^\r\n]+/gi, '$1[REDACTED]')
    .replace(/(\b(?:proxy-)?authorization[ \t]*:[ \t]*Basic[ \t]+)[\w+/=-]+/gi, '$1[REDACTED]')
    .replace(/(\bBearer\s+)[\w.~+/=-]{8,}/gi, '$1[REDACTED]')
    .replace(/(\b[a-z][\w+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi, '$1[REDACTED]@')
    .replace(/-----BEGIN ([A-Z ]*PRIVATE KEY)-----[\s\S]*?-----END \1-----/g, '[REDACTED]')
    .replace(
      /((?:\b|_)(?:password|passwd|api[_-]?key|(?:client[_-]?)?secret|(?:(?:access|refresh|bearer)[_-]?)?token)["']?\s*[:=]\s*)("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;&}()"'\x60]+(?=\s|[,;&}]|$))/gi,
      (match, prefix: string, value: string, offset: number, source: string) => {
        if (/^(?:string|number|boolean|undefined)$/i.test(value)) return match
        if (/^(?:process|import\.meta)\.env\.[A-Z_][A-Z0-9_]*$/.test(value)) return match
        if (/^[a-z_$][\w$]*(?:\.[a-z_$][\w$]*)+$/i.test(value)
          && /\b(?:const|let|var)[ \t]+$/.test(source.slice(Math.max(0, offset - 32), offset))) return match
        const quote = /^["']/.test(value) ? value[0] : ''
        return `${prefix}${quote}[REDACTED]${quote}`
      },
    )
}

function maskEvent<T>(value: T): T {
  if (typeof value === 'string') return maskText(value) as T
  if (!value || typeof value !== 'object' || value instanceof Date) return value
  if (Array.isArray(value)) return value.map(maskEvent) as T
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [
    key, sensitiveKeys.has(key.replace(/[\s_-]/g, '').toLowerCase())
      ? '[REDACTED]' : maskEvent(item),
  ])) as T
}

export class StudioExporter extends MastraStorageExporter {
  constructor(private readonly lifecycle: Awaited<ReturnType<typeof initStudioStorage>>) {
    super({ maxRetries: 0, maxBufferSize: 1000 })
  }

  override async shutdown() {
    try { await super.shutdown() } finally { await this.lifecycle.stop() }
  }

  override onTracingEvent(event: Parameters<MastraStorageExporter['onTracingEvent']>[0]) {
    if (!this.lifecycle.isReady()) return Promise.resolve()
    return super.onTracingEvent(maskEvent(event))
  }

  override onMetricEvent(event: Parameters<MastraStorageExporter['onMetricEvent']>[0]) {
    if (!this.lifecycle.isReady()) return Promise.resolve()
    return super.onMetricEvent(maskEvent(event))
  }

  override onLogEvent(event: Parameters<MastraStorageExporter['onLogEvent']>[0]) {
    if (!this.lifecycle.isReady()) return Promise.resolve()
    return super.onLogEvent(maskEvent(event))
  }
}

// 裸库特征测试使用默认导出器，不代表 Studio 配置。
export function createValidationService(storage: PostgresStoreVNext) {
  return buildService(storage, new Observability({
    configs: { default: { serviceName: 'pg-validation', exporters: [new MastraStorageExporter()] } },
  }))
}

function buildService<T extends Observability | undefined>(storage: PostgresStoreVNext, observability: T) {
  const finish = {
    finishReason: { unified: 'stop', raw: 'stop' },
    usage: {
      inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
      outputTokens: { total: 1, text: 1, reasoning: 0 },
    },
  } as const
  const pgValidation = new Agent({
    id: 'pgValidation', name: 'PG Validation', instructions: 'Reply with pong.',
    model: {
      specificationVersion: 'v3', provider: 'local', modelId: 'pg-mock', supportedUrls: {},
      doGenerate: async () => ({ ...finish, content: [{ type: 'text', text: 'pong' }], warnings: [] }),
      doStream: async () => ({
        stream: convertArrayToReadableStream([
          { type: 'text-start', id: '1' },
          { type: 'text-delta', id: '1', delta: 'pong' },
          { type: 'text-end', id: '1' },
          { type: 'finish', ...finish },
        ]),
      }),
    },
    inputProcessors: [{
      id: 'pg-validation-input',
      processInput({ messages, metrics, loggerVNext }) {
        metrics?.gauge('pg_validation.input_messages').set(messages.length)
        loggerVNext?.warn('pg_validation.received')
        return messages
      },
    }],
  })
  const mastra = new Mastra({
    agents: { pgValidation }, storage,
    ...(observability && { observability }),
    server: { host: '127.0.0.1', port: 4199 },
  })
  return { mastra, observability }
}
