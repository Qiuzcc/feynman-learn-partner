import type { MiddlewareHandler } from 'hono'
import { randomUUID } from 'node:crypto'
import { noopTelemetry, type Telemetry } from '../observability/telemetry'
import type { OperationContext } from '../observability/operation'

const contexts = new WeakMap<Request, OperationContext>()
export const requestContext = (req: Request): OperationContext =>
  contexts.get(req) ?? {}
const routes = [
  '/conversations/organization/sidebar',
  '/conversations/organization/threads',
  '/conversations/organization/folders',

  '/chat/personalAssistant',
  '/public-services/status',
  '/guest-sessions',
  '/knowledge-docs',
  '/knowledge-docs/import',
  '/knowledge-docs/runs',
  '/retellings',
  '/retellings/overview',
  '/retellings/history',
  '/suggestions/welcome',
  '/conversations',
]
export function safeRoute(method: string, path: string): string | null {
  if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) return null
  if (routes.includes(path)) return path
  if (/^\/conversations\/organization\/folders\/[a-zA-Z0-9_-]+$/.test(path))
    return '/conversations/organization/folders/:id'
  if (/^\/conversations\/[a-zA-Z0-9_-]+\/organization$/.test(path))
    return '/conversations/:id/organization'
  const match = path.match(
    /^\/(knowledge-docs\/runs|knowledge-docs|retellings|conversations)\/[a-zA-Z0-9_-]+(\/(?:visit|favorite|cancel|resume|draft|reports|finish|messages))?$/,
  )
  return match ? '/' + match[1] + '/:id' + (match[2] ?? '') : null
}
export function httpTelemetry(telemetry: Telemetry): MiddlewareHandler {
  return async (c, next) => {
    if (telemetry === noopTelemetry) return next()
    return telemetry.withoutBaggage(async () => {
      if (!safeRoute(c.req.method, c.req.path)) return next()
      const requestId = randomUUID()
      contexts.set(c.req.raw, { requestId })
      try {
        telemetry.bindRequest(requestId)
      } catch {
        /* optional */
      }
      await next()
      c.header('X-Request-Id', requestId)
    })
  }
}
