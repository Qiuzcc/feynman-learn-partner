import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { Mastra } from '@mastra/core/mastra'
import { registerApiRoute } from '@mastra/core/server'
import { MastraServer } from '@mastra/hono'
import { betterAuth } from 'better-auth'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { once } from 'node:events'
import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { streamSSE } from 'hono/streaming'

import { chromium } from 'playwright'
import { probe, verify } from '../../../desktop/scripts/identity.smoke.cjs'

const servers = []
async function listen(app) {
  const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 0 })
  servers.push(server)
  await once(server, 'listening')
  return `http://127.0.0.1:${server.address().port}`
}
const web = await listen(new Hono().get('/', c => c.html('<!doctype html>')))
const app = new Hono()
const api = await listen(app)
const origins = [web, 'app://mastra-shell']
const clients = new Set()
app.use('*', async (c, next) => {
  await next()
  if (c.req.method !== 'OPTIONS') return
  const origin = c.req.header('Origin')
  if (!origins.includes(origin)) return
  assert.equal(c.res.headers.get('access-control-allow-origin'), origin)
  assert.equal(c.res.headers.get('access-control-allow-credentials'), 'true')
  const electron = c.req.header('user-agent')?.includes('Electron/')
  if (origin === web && !electron) clients.add('web')
  if (origin === origins[1] && electron) clients.add('desktop')
})
app.use('*', cors({ origin: origins, credentials: true }))

const auth = betterAuth({
  baseURL: api, basePath: '/auth', trustedOrigins: origins, secret: randomBytes(32).toString('hex'),
  emailAndPassword: { enabled: true },
  advanced: { defaultCookieAttributes: { sameSite: 'none', secure: true, httpOnly: true } },
})
const apiRoutes = [
  ...['GET', 'POST'].map(method => registerApiRoute('/auth/*', {
    method, handler: c => auth.handler(c.req.raw),
  })),
  registerApiRoute('/identity-stream', {
    method: 'GET', handler: async c => {
      const session = await auth.api.getSession({ headers: c.req.raw.headers })
      if (!session) return c.body(null, 401)
      return streamSSE(c, async stream => {
        await stream.writeSSE({ data: session.user.id })
        await stream.writeSSE({ data: 'done' })
      })
    },
  }),
]
const mastra = new Mastra({ server: { apiRoutes }, logger: false })
await new MastraServer({ app, mastra }).init()

const script = fileURLToPath(new URL('../../../desktop/scripts/identity.smoke.cjs', import.meta.url))
const profile = await mkdtemp(join(tmpdir(), 'identity-'))
try {
  const rejected = await fetch(`${api}/auth/sign-up/email`, {
    method: 'POST', headers: { Origin: 'https://untrusted.invalid', 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Test', email: `${crypto.randomUUID()}@example.com`, password: crypto.randomUUID() }),
  })
  assert.equal(rejected.status, 403)
  assert.equal(rejected.headers.has('access-control-allow-origin'), false)
  const browser = await chromium.launch({ channel: process.env.IDENTITY_BROWSER_CHANNEL })
  try {
    const page = await browser.newPage()
    await page.goto(web)
    const result = await page.evaluate(probe, api)
    verify(`Chromium ${browser.version()}`, result, await page.context().cookies(api))
  } finally { await browser.close() }
  const child = spawn(createRequire(script)('electron'), [script, api, `--user-data-dir=${profile}`], { stdio: 'inherit', timeout: 30000 })
  const [code] = await once(child, 'exit')
  assert.deepEqual([...clients].sort(), ['desktop', 'web'])
  process.exitCode = code ?? 1
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  for (const server of servers) server.close()
  await rm(profile, { recursive: true, force: true })
}
