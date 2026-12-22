import { createRoute, OpenAPIHono, z } from '@hono/zod-openapi'
import {
  failure,
  forbidden,
  json,
  parseOutput,
  unauthenticated,
  unavailable,
  internalError,
} from '../openapi'

const registrationSchema = z
  .strictObject({ open: z.boolean() })
  .openapi({ example: { open: true } })
const identitySchema = z
  .strictObject({
    kind: z.enum(['anonymous', 'member']),
    userId: z.string(),
    resourceId: z.string(),
  })
  .openapi({ example: { kind: 'member', userId: 'demo', resourceId: 'demo' } })
const tags = ['服务与身份']
const health = createRoute({
  method: 'get',
  path: '/readyz',
  tags,
  operationId: 'readiness',
  summary: '检查数据库就绪状态',
  responses: {
    200: { description: '已就绪（空响应）' },
    403: forbidden,
    503: { description: '探测失败或超时（空响应）' },
  },
})
const registration = createRoute({
  method: 'get',
  path: '/auth/registration-status',
  tags,
  operationId: 'registrationStatus',
  summary: '查询是否开放注册',
  responses: {
    200: json(registrationSchema, '注册状态'),
    403: forbidden,
    500: failure,
  },
})
const identity = createRoute({
  method: 'get',
  path: '/identity',
  tags,
  operationId: 'identity',
  summary: '获取当前用户和资源标识',
  security: [{ session: [] }],
  responses: {
    200: json(identitySchema, '当前身份'),
    401: unauthenticated,
    403: forbidden,
    500: failure,
    503: unavailable,
  },
})

export function publicRoutes(probe: () => Promise<200 | 503>, open: boolean) {
  const routes = new OpenAPIHono()
  routes.onError((_error, c) => internalError(c))
  return routes
    .openapi(health, async c => c.body(null, await probe()))
    .openapi(registration, c => {
      c.header('Cache-Control', 'no-store')
      return c.json(
        parseOutput(
          registrationSchema,
          { open },
          registration.operationId,
          200,
        ),
        200,
      )
    })
}
export function identityRoutes(
  requireOwner: (headers: Headers) => Promise<z.input<typeof identitySchema>>,
) {
  return new OpenAPIHono().openapi(identity, async c => {
    let owner
    try {
      owner = await requireOwner(c.req.raw.headers)
    } catch (error) {
      return c.body(
        null,
        error instanceof Error && 'status' in error && error.status === 401
          ? 401
          : 503,
      )
    }
    try {
      return c.json(
        parseOutput(identitySchema, owner, identity.operationId, 200),
        200,
      )
    } catch {
      return internalError(c)
    }
  })
}
