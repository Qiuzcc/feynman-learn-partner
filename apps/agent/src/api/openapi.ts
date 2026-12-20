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

export function json<S extends z.ZodType>(schema: S, description: string) {
  return { description, content: { 'application/json': { schema } } }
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
