import { createMiddleware } from 'hono/factory'
import { z } from '@hono/zod-openapi'
import type { Context } from 'hono'

export class InvalidOutput extends Error {
  constructor() {
    super('Internal server error')
  }
}

export function parseOutput<S extends z.ZodType>(
  schema: S,
  value: unknown,
  operationId: string,
  status: number,
): z.output<S> {
  const result = schema.safeParse(value)
  if (!result.success) {
    console.error(
      'Invalid API response',
      operationId,
      status,
      result.error.issues.map(issue =>
        issue.path
          .map(key => (typeof key === 'number' ? '[]' : String(key)))
          .join('.'),
      ),
    )
    throw new InvalidOutput()
  }
  return result.data
}

export function json<S extends z.ZodType>(
  schema: S,
  description: string,
  example?: NoInfer<z.input<S>>,
) {
  return {
    description,
    content: {
      'application/json': {
        schema,
        ...(example === undefined ? {} : { example }),
      },
    },
  }
}

export const forbidden = {
  description: '来源未获许可，请检查 Origin（空响应）',
}
export const unauthenticated = { description: '请重新登录（空响应）' }
export const unavailable = { description: '身份服务暂时不可用（空响应）' }
export const failure = json(
  z.strictObject({ error: z.string() }),
  '服务端错误，请检查操作结果后再重试',
)
export const internalError = (c: Context) =>
  c.json({ error: 'Internal server error' }, 500)

export const apiError = z.strictObject({
  error: z.string(),
  code: z.string().optional(),
})
export const invalidRequest = json(apiError, '参数或请求体格式错误')
export const notFound = json(apiError, '资源不存在或不可访问')
export const conflict = json(
  apiError,
  '身份已切换时请重新登录，业务冲突时请刷新数据',
)
export const commonResponses = {
  400: invalidRequest,
  401: unauthenticated,
  403: forbidden,
  409: conflict,
  500: failure,
  503: unavailable,
}
export function operation(
  tag: string,
  operationId: string,
  summary: string,
  versioned = false,
) {
  const parameters = [
    {
      in: 'header' as const,
      name: 'X-Expected-User-Id',
      required: true,
      schema: { type: 'string' as const },
      description: 'GET /identity 的 userId',
    },
  ]
  if (versioned)
    parameters.push({
      in: 'header',
      name: 'If-Match',
      required: true,
      schema: { type: 'string' },
      description: '带双引号的设置版本，例如 "3"',
    })
  return {
    tags: [tag],
    operationId,
    summary,
    security: [{ session: [] }],
    parameters,
  }
}
export function body<S extends z.ZodType>(schema: S) {
  return {
    required: true as const,
    content: { 'application/json': { schema } },
  }
}
export function output<S extends z.ZodType>(
  route: {
    operationId: string
    responses: { 200: { content: { 'application/json': { schema: S } } } }
  },
  data: z.input<S>,
) {
  return parseOutput(
    route.responses[200].content['application/json'].schema,
    data,
    route.operationId,
    200,
  )
}
export function statusOutput<N extends number, S extends z.ZodType>(
  route: {
    operationId: string
    responses: Record<
      NoInfer<N>,
      { content: { 'application/json': { schema: S } } }
    >
  },
  status: N,
  data: z.input<S>,
) {
  return parseOutput(
    route.responses[status].content['application/json'].schema,
    data,
    route.operationId,
    status,
  )
}
// 旧客户端可能不发 Content-Type，旧路由仍按 JSON 解析。在受保护的 JSON 操作内兼容此行为。
export const acceptJson = createMiddleware(async (c, next) => {
  c.req.raw.headers.set('content-type', 'application/json')
  await next()
})
