import { randomBytes, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { request, type APIRequestContext } from 'playwright'
import { prepareIdentityDatabase } from '../../tests/helpers/postgres'
import { startServer } from './server'

export function credentials() {
  return {
    name: 'Test',
    email: `${randomUUID()}@example.com`,
    password: randomUUID(),
  }
}

export async function startFixture(
  registrationOpen = false,
  origins: string[] = [],
) {
  const listener = createServer().listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const address = listener.address()
  listener.close()
  if (!address || typeof address === 'string') throw new Error('缺少测试端口')
  const url = `http://127.0.0.1:${address.port}`
  const pools = await prepareIdentityDatabase()
  const options = {
    baseURL: url,
    secret: randomBytes(32).toString('hex'),
    db: pools.db,
    registrationOpen,
    origins: [url, ...origins],
  }
  let server = await startServer(options).catch(async e => {
    await pools.close()
    throw e
  })
  const contexts: APIRequestContext[] = []
  const emails = new Set<string>()
  return {
    url,
    pools,
    options,
    emails,
    async client() {
      const context = await request.newContext({
        baseURL: url,
        extraHTTPHeaders: { Origin: url, Connection: 'close' },
      })
      contexts.push(context)
      const failed = () => {
        throw new Error('认证测试请求失败，已省略请求头')
      }
      const http = {
        get: (path: string) => context.get(path).catch(failed),
        post: (path: string, options: { data: Record<string, unknown> }) =>
          context.post(path, options).catch(failed),
      }
      return {
        http,
        post(path: string, data: Record<string, unknown>) {
          if (path === 'sign-up/email' && typeof data.email === 'string')
            emails.add(data.email)
          return http.post('/auth/' + path, { data })
        },
        async current() {
          return (await http.get('/auth/get-session')).json()
        },
      }
    },
    async restart() {
      await server.close()
      server = await startServer(options)
    },
    async close() {
      try {
        await Promise.all(contexts.map(ctx => ctx.dispose()))
        await server.close()
        await pools.appPool.query(
          'delete from auth."user" where email=any($1::text[])',
          [[...emails]],
        )
      } finally {
        await pools.close()
      }
    },
  }
}
