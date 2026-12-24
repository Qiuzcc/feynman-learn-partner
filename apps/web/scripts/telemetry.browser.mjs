import { chromium } from 'playwright'
import { readFile, readdir } from 'node:fs/promises'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { observeRequests } from './observe-requests.mjs'
import { createProbe } from '../../agent/tests/smoke/telemetry.smoke.mjs'
const origin = 'http://127.0.0.1:4111'
const path = '/chat/personalAssistant'
const endpoint =
  'https://fixture.log.aliyuncs.com/rum/web/v2?workspace=w&service_id=x@y'
export async function exercise(
  target,
  { off = false, mode = 'selfhost', fault = 204 },
) {
  const renderer = target === 'renderer'
  const probe = await createProbe()
  const dir = 'apps/web/out'
  const files = await readdir(dir, { recursive: true })
  const release = (await readFile(join(dir, 'build-id'), 'utf8')).trim()
  const config = off
    ? { enabled: false }
    : {
        enabled: true,
        deploymentMode: mode,
        endpoint,
        release: renderer ? 'desktop-1234567890abcdef' : release,
        origin,
        sessionPercent: 100,
        tracePercent: 100,
      }
  const browser = await chromium.launch({
    args: [
      '--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND',
    ],
  })
  const page = await browser.newPage({ serviceWorkers: 'block' })
  const requests = observeRequests(page)
  const reports = [],
    spans = [],
    modules = new Set()
  let reads = 0
  try {
    await page.addInitScript(
      ({ renderer, config }) => {
        if (renderer) {
          window.diagnostics = {
            onDisabled(fn) {
              window.disableDiagnostics = fn
              return () => {}
            },
            read() {
              return config
            },
          }
          window.ArmsEventBridge = {
            send(payload) {
              window.wire.push(JSON.parse(payload))
            },
          }
          window.wire = []
        }
      },
      { renderer, config },
    )
    await page.route('**/*', async route => {
      const req = route.request(),
        url = new URL(req.url())
      if (req.url() === endpoint) {
        reports.push(JSON.parse(req.postData()))
        if (fault === 'timeout') return
        return fault === 'abort'
          ? route.abort()
          : route.fulfill({
              status: fault,
              headers: { 'Access-Control-Allow-Origin': '*' },
            })
      }
      if (url.origin !== origin) return route.abort()
      if (url.pathname === '/rum-config.json') {
        reads++
        return route.fulfill({ json: config })
      }
      if (url.pathname === path && req.method() === 'POST') {
        const span = await probe(req.headers())
        spans.push(span)
        return route.fulfill({
          status: 500,
          body: 'PRIVATE_TEST_SENTINEL',
          headers: { 'X-Request-Id': span.requestId },
        })
      }
      const file = url.pathname === '/' ? 'index.html' : url.pathname.slice(1)
      if (!files.includes(file)) return route.fulfill({ status: 401, json: {} })
      if (file.endsWith('.js')) {
        const text = await readFile(join(dir, file), 'utf8')
        if (text.includes('uploadBlankImage')) modules.add('rum-browser')
        if (
          text.includes('ArmsEventBridge') &&
          text.includes('browser-reporter')
        )
          modules.add('rum-electron')
      }
      return route.fulfill({ path: join(dir, file) })
    })
    await page.goto(origin + '/#/chat/PRIVATE_TEST_SENTINEL')
    if (!off)
      await page.waitForFunction(() => !!window.RumSDK, null, { timeout: 5000 })
    await page.waitForTimeout(300)
    assert.equal(reads, renderer ? 0 : 1)
    const count = requests.count('POST', path)
    const action = () =>
      page.evaluate(async path => {
        const res = await fetch(path, {
          method: 'POST',
          redirect: 'error',
          body: 'PRIVATE_TEST_SENTINEL',
        })
        setTimeout(() => {
          throw Error('PRIVATE_TEST_SENTINEL')
        })
        return res.status
      }, path)
    assert.equal(await action(), 500)
    assert.equal(requests.count('POST', path) - count, 1)
    await page.waitForTimeout(1900)
    const events = renderer
      ? await page.evaluate(() => window.wire.flat())
      : reports.flatMap(r => r.events)
    assert.ok(
      !JSON.stringify([reports, events]).includes('PRIVATE_TEST_SENTINEL'),
    )
    if (!off)
      assert.equal(
        events.filter(
          e =>
            e.event_type === 'exception' && e.message === 'script.client_error',
        ).length,
        1,
      )
    const event = events.find(
      e => e.event_type === 'resource' && e.url?.endsWith(path),
    )
    const client = event?.trace_data
      ? JSON.parse(event.trace_data).spanId
      : undefined
    const parent = spans[0]?.parent
    const posts = renderer
      ? await page.evaluate(() => window.wire.length)
      : reports.length
    if (renderer) assert.equal(reports.length, 0)
    if (!off) {
      await page.evaluate(renderer => {
        if (renderer) window.disableDiagnostics()
        else {
          localStorage.clear()
          dispatchEvent(new StorageEvent('storage'))
        }
      }, renderer)
      await action()
      if (renderer) {
        await page.waitForTimeout(1050)
        assert.equal(spans[1].parent, undefined)
        assert.equal(await page.evaluate(() => window.wire.length), posts)
      } else {
        assert.ok(spans[1].parent, 'clearing storage must not stop Web tracing')
      }
    }
    return {
      target,
      off,
      modules: [...modules],
      events,
      client,
      parent,
      posts,
      files,
    }
  } finally {
    requests.dispose()
    await Promise.all([browser.close(), probe.close()])
  }
}
