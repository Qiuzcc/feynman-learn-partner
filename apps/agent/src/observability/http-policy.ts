import type { IncomingMessage, ServerResponse } from 'node:http'
import { uploadKind } from './upload-kind'
import type { NodeSDK, NodeSDKConfiguration } from '@loongsuite/cms_node_sdk'
import { SpanKind, type Attributes, type Span } from '@opentelemetry/api'

type RequestInfo = {
  path?: string
  url?: string
  hostname?: string
  host?: string
  origin?: string
  headers?: Record<string, unknown> | string | (string | string[])[]
  method?: string
}
// Only fixed API suffixes can be trusted on authenticated provider POSTs.
// With a query or fragment in the base URL, Fetch may see no API suffix at all.
const searchEndpoint =
  /\/(?:v1\/tools\/(?:search|fetch)|search_api\/(?:web_search|fetch)|api\/v1\/mcp\/servers\/(?:WebSearch|WebFetch)\/tools\/call)$/

// Inspect before URL normalization: dot segments can hide credentials.
function safePath(req: RequestInfo) {
  const raw = req.path ?? req.url ?? '/'
  if (!raw.startsWith('/') || raw.startsWith('//')) return
  const path = raw.split(/[?#]/, 1)[0]!
  try {
    const decoded = decodeURIComponent(path)
    // The gateway prefix of a custom model base URL is opaque and may itself
    // contain a credential. Only the API suffix is known to be safe.
    if (req.path !== undefined) {
      const chat = decoded.match(/\/(?:v1\/)?chat\/completions\/?$/i)
      if (chat) return chat[0].toLowerCase().replace(/\/$/, '')
      if (
        req.origin &&
        req.method === 'POST' &&
        hasHeader(req, 'authorization')
      )
        return decoded.match(searchEndpoint)?.[0] ?? '/:custom'
    }

    if (
      /[%\\?#\x00-\x1f]|(?:^|[/;])(?:reset-password|password|secret|token|access[_-]?token|(?:(?:api|access)[_-]?)?key|signature|signed|auth[_-]?key|bearer|invite|verify-email)(?:[/=;]|$)|\/sk-[\w-]{10,}/i.test(
        decoded,
      )
    )
      return
    return path
  } catch {
    return
  }
}
// Node options preserve header casing. Undici can use a serialized or flat list.
function hasHeader(
  { headers }: RequestInfo,
  name: 'upgrade' | 'authorization',
) {
  if (!headers) return false
  if (typeof headers === 'string')
    return headers
      .split('\r\n')
      .some(line => line.slice(0, name.length + 1).toLowerCase() === name + ':')
  if (Array.isArray(headers))
    return headers.some(
      (part, i) =>
        i % 2 === 0 && typeof part === 'string' && part.toLowerCase() === name,
    )
  return Object.keys(headers).some(key => key.toLowerCase() === name)
}
function ignoreOutgoing(req: RequestInfo) {
  // Match the collector on the actual path, before masking a provider prefix.
  const path = req.path ?? req.url ?? '/'
  if (uploadKind(path) || hasHeader(req, 'upgrade') || !safePath(req))
    return true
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
    ...(req.path !== undefined && { endpoint: path }),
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
            hasHeader(req, 'upgrade')
          )
        },
        ignoreOutgoingRequestHook: ignoreOutgoing,
        startIncomingSpanHook: initial,
        startOutgoingSpanHook: initial,
        requestHook: nameSpan,
        // CMS 1.0.13 only adds the native client status to metrics. Server
        // responses get their final status from the SDK when the stream ends.
        responseHook(
          span: Pick<Span, 'setAttributes'>,
          response: IncomingMessage | ServerResponse,
        ) {
          if (
            !('headers' in response) ||
            typeof response.statusCode !== 'number'
          )
            return
          span.setAttributes({
            'http.response.status_code': response.statusCode,
            'http.status_code': response.statusCode,
          })
        },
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

// The SDK derives prpc and ppid from untrusted EagleEye headers and sets
// error.type to the raw Undici abort reason. Clean before aggregation so
// different untrusted values cannot split one series or exhaust its budget.
function networkLabels(attributes?: Attributes) {
  if (
    !attributes ||
    !(
      'prpc' in attributes ||
      'ppid' in attributes ||
      'error.type' in attributes ||
      'excepName' in attributes ||
      'excepInfo' in attributes
    )
  )
    return attributes
  const labels = { ...attributes }
  delete labels.prpc
  delete labels.ppid
  delete labels.excepInfo
  if ('error.type' in labels) labels['error.type'] = 'network'
  if ('excepName' in labels) labels.excepName = 'NetworkError'
  return labels
}

// Only decorate the two SDK-owned meters, before sdk.start creates instruments.
export function protectNetworkMetrics(sdk: NodeSDK) {
  for (const scope of ['http', 'undici']) {
    const meter = sdk.getMeter(scope)
    const createCounter = meter.createCounter.bind(meter)
    const createHistogram = meter.createHistogram.bind(meter)
    meter.createCounter = (name, options) => {
      const counter = createCounter(name, options)
      return {
        add(value, attrs, context) {
          counter.add(value, networkLabels(attrs), context)
        },
      }
    }
    meter.createHistogram = (name, options) => {
      const histogram = createHistogram(name, options)
      return {
        record(value, attrs, context) {
          histogram.record(value, networkLabels(attrs), context)
        },
      }
    }
  }
}
