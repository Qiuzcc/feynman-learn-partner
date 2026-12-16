import { serve } from '@hono/node-server'
import { resolveIdentity } from './identity'
import { streamSSE } from 'hono/streaming'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { once } from 'node:events'
import { Mastra } from '@mastra/core/mastra'
import { registerApiRoute } from '@mastra/core/server'
import { MastraServer } from '@mastra/hono'
import { createAuth, type AuthOptions } from './auth'

export async function startServer(options: AuthOptions) {
  const app = new Hono()
  const auth = createAuth(options)
  app.use('*', cors({ origin: options.origins, credentials: true }))
  const paths = ['/identity', '/identity-stream'] as const
  const allowed = new Set([
    ...paths.map(path => `GET ${path}`),
    'GET /auth/get-session',
    'GET /auth/list-sessions',
    'POST /auth/sign-up/email',
    'POST /auth/sign-in/email',
    'POST /auth/sign-out',
    'POST /auth/revoke-session',
    'POST /auth/revoke-other-sessions',
    'POST /auth/update-user',
    'POST /auth/change-password',
  ])
  app.use('*', async (c, next) =>
    allowed.has(`${c.req.method} ${c.req.path}`) ? next() : c.body(null, 404),
  )
  const apiRoutes = (['GET', 'POST'] as const).map(method =>
    registerApiRoute('/auth/*', {
      method,
      handler: c => auth.handler(c.req.raw),
    }),
  )
  for (const path of paths)
    apiRoutes.push(
      registerApiRoute(path, {
        method: 'GET',
        handler: async c => {
          let identity
          try {
            identity = await resolveIdentity(auth, c.req.raw.headers)
          } catch {
            return c.body(null, 503)
          }
          if (!identity) return c.body(null, 401)
          const context = c.get('requestContext')
          context.set('userId', identity.userId)
          context.set('resourceId', identity.resourceId)
          if (path === '/identity') return c.json(identity)
          const { userId } = identity
          return streamSSE(c, async stream => {
            await stream.writeSSE({ data: userId })
            await stream.writeSSE({ data: 'done' })
          })
        },
      }),
    )
  const mastra = new Mastra({ server: { apiRoutes }, logger: false })
  const routes = new Hono()
  await new MastraServer({ app: routes, mastra }).init()
  app.all('*', async c => {
    const response = await routes.fetch(c.req.raw)
    if (c.req.header('connection') === 'close')
      response.headers.set('Connection', 'close')
    return response
  })
  const server = serve({
    fetch: app.fetch,
    hostname: '127.0.0.1',
    port: Number(new URL(options.baseURL).port),
  })
  await once(server, 'listening')
  return {
    url: options.baseURL,
    async close() {
      await new Promise<void>((resolve, reject) =>
        server.close(e => (e ? reject(e) : resolve())),
      )
    },
  }
}
