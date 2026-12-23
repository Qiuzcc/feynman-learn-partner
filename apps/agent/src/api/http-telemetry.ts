import type { MiddlewareHandler } from 'hono'
import { randomUUID } from 'node:crypto'
import { noopTelemetry, type Telemetry } from '../observability/telemetry'
import type { OperationContext } from '../observability/operation'

const contexts = new WeakMap<Request, OperationContext>()
export const requestContext = (req: Request): OperationContext =>
  contexts.get(req) ?? {}
export function validParent(value: string | undefined) {
  const parts = value?.match(/^00-([0-9a-f]{32})-([0-9a-f]{16})-[0-9a-f]{2}$/)
  return parts && !/^0+$/.test(parts[1]!) && !/^0+$/.test(parts[2]!)
    ? value
    : undefined
}
const routes = [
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
  const match = path.match(
    /^\/(knowledge-docs\/runs|knowledge-docs|retellings|conversations)\/[a-zA-Z0-9_-]+(\/(?:visit|favorite|cancel|resume|draft|reports|finish|messages))?$/,
  )
  return match ? '/' + match[1] + '/:id' + (match[2] ?? '') : null
}
export function httpTelemetry(telemetry: Telemetry): MiddlewareHandler {
  return async (c, next) => {
    if (telemetry === noopTelemetry) return next()
    const method = c.req.method,
      route = safeRoute(method, c.req.path)
    if (!route) return next()
    const requestId = randomUUID(),
      traceparent = validParent(c.req.header('traceparent'))
    contexts.set(c.req.raw, { requestId })
    return telemetry.http.run(
      { method, route, requestId, ...(traceparent && { traceparent }) },
      async () => {
        await next()
        c.header('X-Request-Id', requestId)
        telemetry.http.complete(c.res.status)
      },
    )
  }
}
