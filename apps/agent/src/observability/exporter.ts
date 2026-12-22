import { MastraStorageExporter, Observability } from '@mastra/observability'
import type { initStorageWithObservability } from './lifecycle'

const sensitiveFields = [
  'transcript',
  'markdown',
  'audio',
  'report',
  'publicServices',
  'password',
  'passwd',
  'apiKey',
  'accessToken',
  'refreshToken',
  'clientSecret',
  'privateKey',
  'authorization',
  'bearerToken',
  'secret',
  'token',
  'cookie',
  'set-cookie',
  'proxy-authorization',
]
const sensitiveKeys = new Set(
  [...sensitiveFields, 'workingMemory', 'learningProgress'].map(field =>
    field.replace(/[\s_-]/g, '').toLowerCase(),
  ),
)

export function createBackendObservability(
  lifecycle: Awaited<ReturnType<typeof initStorageWithObservability>>,
  serviceName = 'feynman-learn-partner-agent',
) {
  return new Observability({
    sensitiveDataFilter: { sensitiveFields },
    configs: {
      default: {
        serviceName,
        exporters: [new StudioExporter(lifecycle)],
        serializationOptions: {
          maxStringLength: Number.MAX_SAFE_INTEGER,
          maxArrayLength: Number.MAX_SAFE_INTEGER,
          maxObjectKeys: Number.MAX_SAFE_INTEGER,
          maxDepth: 64,
        },
      },
    },
  })
}

const memoryKey = /"(?:memory|workingMemory|learningProgress)\\*"\s*:/

function maskText(text: string): string {
  // 观测中的模型消息和工具参数有时已经序列化，甚至嵌套在另一层 JSON 中。
  if (
    /^\s*["{\[]/.test(text) &&
    (memoryKey.test(text) ||
      text.includes('<working_memory_data>') ||
      text.includes('updateWorkingMemory'))
  ) {
    try {
      return JSON.stringify(maskEvent(JSON.parse(text)))
    } catch {
      // 被截断的内容仍需按下方文本规则遮盖。
    }
  }
  // 用户资料本身也可能包含结束标签，只信任最后一个结束标签。
  const start = text.indexOf('<working_memory_data>')
  if (start >= 0) {
    const tag = '</working_memory_data>'
    const end = text.lastIndexOf(tag)
    text =
      text.slice(0, start) +
      '[REDACTED]' +
      (end > start ? text.slice(end + tag.length) : '')
  }
  if (memoryKey.test(text)) return '[REDACTED]'
  return text
    .replace(
      /\b(?:sk-[\w-]{16,}|gh[pousr]_[\w]{20,}|github_pat_[\w]{22,}|AKIA[A-Z0-9]{16}|AIza[\w-]{35})/g,
      '[REDACTED]',
    )
    .replace(/(\b(?:set-)?cookie[ \t]*:[ \t]*)[^\r\n]+/gi, '$1[REDACTED]')
    .replace(
      /(\b(?:proxy-)?authorization[ \t]*:[ \t]*Basic[ \t]+)[\w+/=-]+/gi,
      '$1[REDACTED]',
    )
    .replace(/(\bBearer\s+)[\w.~+/=-]{8,}/gi, '$1[REDACTED]')
    .replace(/(\b[a-z][\w+.-]*:\/\/)[^\s/@:]+:[^\s/@]+@/gi, '$1[REDACTED]@')
    .replace(
      /-----BEGIN ([A-Z ]*PRIVATE KEY)-----[\s\S]*?-----END \1-----/g,
      '[REDACTED]',
    )
    .replace(
      /((?:\b|_)(?:password|passwd|api[_-]?key|(?:client[_-]?)?secret|(?:(?:access|refresh|bearer)[_-]?)?token)["']?\s*[:=]\s*)("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s,;&}()"'\x60]+(?=\s|[,;&}]|$))/gi,
      (
        match,
        prefix: string,
        value: string,
        offset: number,
        source: string,
      ) => {
        if (/^(?:string|number|boolean|undefined)$/i.test(value)) return match
        if (/^(?:process|import\.meta)\.env\.[A-Z_][A-Z0-9_]*$/.test(value))
          return match
        if (
          /^[a-z_$][\w$]*(?:\.[a-z_$][\w$]*)+$/i.test(value) &&
          /\b(?:const|let|var)[ \t]+$/.test(
            source.slice(Math.max(0, offset - 32), offset),
          )
        )
          return match
        const quote = /^["']/.test(value) ? value[0] : ''
        return `${prefix}${quote}[REDACTED]${quote}`
      },
    )
}

function maskEvent<T>(value: T): T {
  if (typeof value === 'string') return maskText(value) as T
  if (!value || typeof value !== 'object' || value instanceof Date) return value
  if (Array.isArray(value)) return value.map(maskEvent) as T
  const record = value as Record<string, unknown>
  const memoryTool =
    record.toolName === 'updateWorkingMemory' ||
    record.name === 'updateWorkingMemory'
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      sensitiveKeys.has(key.replace(/[\s_-]/g, '').toLowerCase()) ||
      (memoryTool &&
        ['input', 'args', 'toolInput', 'arguments'].includes(key)) ||
      (key === 'memory' &&
        item &&
        typeof item === 'object' &&
        ['name', 'preferences', 'learningTopics', 'learningProgress'].some(
          field => field in item,
        ))
        ? '[REDACTED]'
        : maskEvent(item),
    ]),
  ) as T
}

export class StudioExporter extends MastraStorageExporter {
  constructor(
    private readonly lifecycle: Awaited<
      ReturnType<typeof initStorageWithObservability>
    >,
  ) {
    super({ maxRetries: 0, maxBufferSize: 1000 })
  }

  override async shutdown() {
    try {
      await super.shutdown()
    } finally {
      await this.lifecycle.stop()
    }
  }

  override onTracingEvent(
    event: Parameters<MastraStorageExporter['onTracingEvent']>[0],
  ) {
    if (!this.lifecycle.isReady()) return Promise.resolve()
    return super.onTracingEvent(maskEvent(event))
  }

  override onMetricEvent(
    event: Parameters<MastraStorageExporter['onMetricEvent']>[0],
  ) {
    if (!this.lifecycle.isReady()) return Promise.resolve()
    return super.onMetricEvent(maskEvent(event))
  }

  override onLogEvent(
    event: Parameters<MastraStorageExporter['onLogEvent']>[0],
  ) {
    if (!this.lifecycle.isReady()) return Promise.resolve()
    return super.onLogEvent(maskEvent(event))
  }
}
