import { createServer } from 'vite'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { observeRequests } from './observe-requests.mjs'
const desktop = process.env.DESKTOP_BUILD === '1'
const endpoint =
  'https://fixture.log.aliyuncs.com/rum/web/v2?workspace=w&service_id=x@y'
Object.assign(process.env, {
  DEPLOYMENT_MODE: 'dev',
  TELEMETRY_ENABLED: 'true',
  RUM_WEB_ENABLED: 'true',
  RUM_WEB_ENDPOINT: endpoint,
  VITE_BACKEND_BASE_URL: desktop ? 'http://127.0.0.1:4111' : '',
})
const server = await createServer({
  logLevel: 'error',
  server: { host: '127.0.0.1', port: 0, strictPort: false, hmr: false },
})
let browser, requests
try {
  await server.listen()
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port
  browser = await chromium.launch({ args: ['--disable-background-networking'] })
  const page = await browser.newPage({ serviceWorkers: 'block' })
  requests = observeRequests(page)
  const wire = []
  await page.addInitScript(
    ({ endpoint, desktop }) => {
      localStorage.setItem('diagnostics.v1', 'true')
      window.reads = 0
      window.ipc = []
      if (desktop) {
        window.diagnostics = {
          read() {
            window.reads++
            return {
              enabled: true,
              origin: 'http://127.0.0.1:4111',
              deploymentMode: 'dev',
              endpoint,
              sessionPercent: 100,
              tracePercent: 100,
              release: 'desktop-1234567890abcdef',
            }
          },
          onDisabled(fn) {
            window.disable = fn
            return () => {}
          },
        }
        window.ArmsEventBridge = {
          send(raw) {
            window.ipc.push(...JSON.parse(raw))
          },
        }
      }
    },
    { endpoint, desktop },
  )
  await page.route('**/*', async r => {
    const url = r.request().url()
    if (url === endpoint) {
      wire.push(...JSON.parse(r.request().postData()).events)
      return r.fulfill({
        status: 204,
        headers: { 'Access-Control-Allow-Origin': '*' },
      })
    }
    if (new URL(url).origin !== origin) return r.abort()
    if (
      /^\/(identity|auth|guest-sessions|public-services)/.test(
        new URL(url).pathname,
      )
    )
      return r.fulfill({ status: 401, json: {} })
    return r.continue()
  })
  await page.goto(origin)
  await page.waitForFunction(() => !!window.RumSDK, null, { timeout: 20000 })
  await page.waitForTimeout(500)
  assert.equal(requests.count('GET', '/rum-config.json'), desktop ? 0 : 1)
  assert.equal(await page.evaluate(() => window.reads), desktop ? 1 : 0)
  const fail = () =>
    page.evaluate(() => {
      const e = new Error('PRIVATE_TEST_SENTINEL')
      for (let n = 0; n < 2; n++)
        dispatchEvent(new ErrorEvent('error', { error: e }))
    })
  await fail()
  await page.evaluate(async () => {
    const { router } = await import('/src/app/router.tsx')
    const navigate = async options => {
      const resolved = new Promise((resolve, reject) => {
        const off = router.subscribe('onResolved', () => {
          clearTimeout(timeout)
          off()
          resolve()
        })
        const timeout = setTimeout(() => {
          off()
          reject(Error('router did not resolve'))
        }, 5000)
      })
      await router.navigate(options)
      await resolved
    }
    await navigate({ to: '/knowledge' })
    await navigate({ to: '/knowledge', search: { fromRetelling: true } })
    await navigate({ to: '/retellings', replace: true })
  })
  await fail()
  await page.waitForTimeout(1500)
  const events = desktop ? await page.evaluate(() => window.ipc) : wire
  assert.deepEqual(
    events.filter(e => e.type === 'pv').map(e => e.url),
    ['/', '/knowledge', '/retellings'],
  )
  assert.equal(
    events.filter(e => e.message === 'script.client_error').length,
    2,
  )
  assert.ok(!JSON.stringify(events).includes('PRIVATE_TEST_SENTINEL'))
  console.log(
    'StrictMode ' +
      (desktop ? 'renderer' : 'web') +
      ' one read, route PV, dedup and retry OK',
  )
} finally {
  requests?.dispose()
  await browser?.close()
  await server.close()
}
