import { uploadKind } from './upload-kind'
import type { NodeSDK, NodeSDKConfiguration } from '@loongsuite/cms_node_sdk'
import { SpanKind, type Span } from '@opentelemetry/api'

type RequestInfo = {
  path?: string
  url?: string
  hostname?: string
  host?: string
  origin?: string
  headers?: Record<string, unknown>
  method?: string
}
// Inspect before URL normalization: dot segments can hide credentials.
function safePath(req: RequestInfo) {
  const raw = req.path ?? req.url ?? '/'
  if (!raw.startsWith('/') || raw.startsWith('//')) return
  const path = raw.split(/[?#]/, 1)[0]!
  try {
    const decoded = decodeURIComponent(path)
    if (
      /[%\\?#\x00-\x1f]|(?:^|[/;])(?:reset-password|password|secret|token|access[_-]?token|api[_-]?key|signature|signed|auth[_-]?key|bearer|invite|verify-email)(?:[/=;]|$)|\/sk-[\w-]{10,}/i.test(
        decoded,
      )
    )
      return
    return path
  } catch {
    return
  }
}
function ignoreOutgoing(req: RequestInfo) {
  const path = safePath(req)
  if (!path || uploadKind(path) || req.headers?.upgrade) return true
  try {
    const host = req.origin
      ? new URL(req.origin).hostname
      : (req.hostname ?? req.host ?? '')
    return (
      host.endsWith('.log.aliyuncs.com') &&
      (/^\/apm\//.test(path) || path.startsWith('/agentconfig'))
    )
  } catch {
    return true
  }
}
function initial(req: RequestInfo) {
  const path = safePath(req) ?? '/'
  // Both legacy and stable conventions are set by the pinned SDK.
  return {
    'url.path': path,
    'url.query': '',
    'url.full': path,
    'http.url': path,
    'http.target': path,
  }
}
function nameSpan(span: Pick<Span, 'updateName'>, req: RequestInfo) {
  span.updateName((req.method ?? 'GET') + ' ' + (safePath(req) ?? '/'))
}

const routes = [
  '/conversations/{id}/messages',
  '/conversations/{id}/forks',
  '/conversations/{id}/model-config',
  '/conversations/{id}',
  '/knowledge-docs/runs/{id}/cancel',
  '/knowledge-docs/runs/{id}/resume',
  '/knowledge-docs/runs/{id}/draft',
  '/knowledge-docs/runs/{id}',
  '/knowledge-docs/{id}/visit',
  '/knowledge-docs/{id}/favorite',
  '/knowledge-docs/{id}',
  '/retellings/{id}/reports',
  '/retellings/{id}/finish',
  '/retellings/{id}',
  '/settings/models/{id}',
  '/openai/deployments/{id}/chat/completions',
  '/v1/models/{id}',
]
// Keep named endpoints distinct from the adjacent dynamic segments.
const fixed = [
  '/knowledge-docs/import',
  '/knowledge-docs/runs',
  '/retellings/history',
  '/retellings/overview',
]
export function networkPolicy(): Pick<
  NodeSDKConfiguration,
  'metrics' | 'instrumentations' | 'requests'
> {
  const pathNormalizationRules = [...fixed, ...routes].flatMap(pathTemplate =>
    (['server', 'client'] as const).map(direction => ({
      protocol: 'http' as const,
      direction,
      pathTemplate,
      normalizedPath: pathTemplate.replace('{id}', ':id'),
    })),
  )
  return {
    metrics: { interface: { pathNormalizationRules } },
    instrumentations: {
      http: {
        enabled: true,
        ignoreIncomingRequestHook(req: RequestInfo) {
          const path = safePath(req)
          return (
            !path ||
            path === '/readyz' ||
            req.method === 'OPTIONS' ||
            !!req.headers?.upgrade
          )
        },
        ignoreOutgoingRequestHook: ignoreOutgoing,
        startIncomingSpanHook: initial,
        startOutgoingSpanHook: initial,
        requestHook: nameSpan,
        applyCustomAttributesOnSpan: nameSpan,
      },
      undici: {
        enabled: true,
        ignoreRequestHook: ignoreOutgoing,
        startSpanHook: initial,
        requestHook: nameSpan,
      },
    },
  }
}
// In 1.0.13 a socket error skips response hooks. The SDK calls configured
// processors synchronously before its batch exporter with the same attributes.
// Never forward the original exception message, stack or HTTP reason phrase.
export const networkErrors: NonNullable<
  NodeSDKConfiguration['spanProcessors']
>[number] = {
  setContextManager() {},
  onStart() {},
  async shutdown() {},
  async forceFlush() {},
  onEnd(span) {
    if (span.kind !== SpanKind.SERVER && span.kind !== SpanKind.CLIENT) return
    delete span.status.message
    for (const key of [
      'http.status_text',
      'error.type',
      'excep.message',
      'excep.stack',
      'excep.name',
    ])
      delete span.attributes[key]
    for (const event of span.events) {
      if (event.name === 'exception' && event.attributes) {
        for (const key of Object.keys(event.attributes))
          delete event.attributes[key]
        event.attributes['exception.type'] = 'network'
      }
    }
  },
}

// CMS 1.0.13 sets error.type to the full Undici abort reason, independently
// of span hooks. Decorate only these SDK-owned meters, before ARMS encodes
// the labels. Preserve collection window callbacks and histogram compaction.
export function protectNetworkMetrics(sdk: NodeSDK) {
  for (const scope of ['http', 'undici']) {
    const meter = sdk.getMeter(scope)
    const collect = meter.collectAndReset.bind(meter)
    meter.collectAndReset = async (...args) => {
      const records = await collect(...args)
      for (const { attributes } of records) {
        if (!attributes) continue
        if ('error.type' in attributes) attributes['error.type'] = 'network'
        if ('excepName' in attributes) attributes.excepName = 'NetworkError'
        delete attributes.excepInfo
      }
      return records
    }
  }
}
