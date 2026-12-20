import { OpenAPIHono } from '@hono/zod-openapi'
import { it, expect, vi } from 'vitest'
import { mountApiDocs } from '../../dev/api-docs'
import { publicRoutes } from './routes/system.routes'
const base = 'http://127.0.0.1:4111'
function fixture() {
  const app = new OpenAPIHono<{}>()
  mountApiDocs(app, base)
  return app
}
it('only serves local assets on the configured host and rejects upgrades', async () => {
  const app = fixture()
  for (const path of ['/docs', '/docs/scalar.js', '/openapi.json']) {
    const url = base + path,
      headers = { host: '127.0.0.1:4111' }
    const page = await app.request(url, { headers })
    expect(page.status).toBe(200)
    expect(page.headers.get('cache-control')).toBe('no-store')
    expect(
      (await app.request(url, { headers: { host: 'example.com' } })).status,
    ).toBe(404)
    expect(
      (
        await app.request(url, {
          headers: { ...headers, upgrade: 'websocket' },
        })
      ).status,
    ).toBe(404)
    expect((await app.request(url, { method: 'POST', headers })).status).toBe(
      404,
    )
  }
})
it('generates after registration, retries failures and isolates caches', async () => {
  const app = fixture()
  const get = (target: typeof app) =>
    target.request(base + '/openapi.json', {
      headers: { host: '127.0.0.1:4111' },
    })
  app.route(
    '/',
    publicRoutes(async () => 200, true),
  )
  vi.spyOn(app, 'getOpenAPI31Document').mockImplementationOnce(() => {
    throw new Error('secret')
  })
  expect((await get(app)).status).toBe(500)
  expect(await (await get(app)).text()).toContain('/readyz')
  expect(await (await get(fixture())).text()).not.toContain('/readyz')
})
