import type { NodeSDKConfiguration } from '@loongsuite/cms_node_sdk'
import type { Span } from '@opentelemetry/api'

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
  '/conversations/{id}/favorite',
  '/conversations/{id}',
  '/knowledge-docs/runs/{id}/cancel',
  '/knowledge-docs/runs/{id}/resume',
  '/knowledge-docs/runs/{id}',
  '/knowledge-docs/{id}/visit',
  '/knowledge-docs/{id}',
  '/retellings/{id}/reports',
  '/retellings/{id}',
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
export function uploadKind(path: string) {
  if (path.startsWith('/apm/trace/api/v1/arms/otel/')) return 'traces'
  if (
    path.startsWith('/apm/metric/collector/arms/ot/') ||
    path.startsWith('/apm/metric/arms/v1/metric_log/')
  )
    return 'metrics'
  if (path.startsWith('/apm/meta/api/v2/arms/metadata/')) return 'metadata'
  if (path.startsWith('/apm/meta/arms/v1/logs/')) return 'logs'
}
