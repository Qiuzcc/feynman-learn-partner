// Use only a disposable test account with a known history. No messages are sent.
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { gzipBytes, summarize, scriptPaths } from './startup-metrics.mjs'
const {
  STARTUP_URL: home,
  STARTUP_STATE: storageState,
  STARTUP_THREAD: id,
  STARTUP_LAST_TEXT: last,
  STARTUP_LABEL: label,
  STARTUP_DOCUMENT: doc,
} = process.env
if (
  ![home, storageState, id, last, doc].every(Boolean) ||
  !['before', 'after'].includes(label)
)
  throw Error('Missing STARTUP_* settings')
const out = process.env.STARTUP_OUT_DIR
  ? pathToFileURL(process.env.STARTUP_OUT_DIR + '/' + label + '/')
  : new URL('../../../artifacts/web-startup/' + label + '/', import.meta.url)
mkdirSync(out, { recursive: true })
const browser = await chromium.launch()
const thread = '/#/chat/' + encodeURIComponent(id)
const runs = Number(process.env.STARTUP_RUNS || 10)
async function measure(name, path) {
  const guest = name === 'guest'
  const rows = []
  for (let i = 0; i < runs; i++) {
    const ctx = await browser.newContext({
      storageState: guest ? undefined : storageState,
    })
    const page = await ctx.newPage()
    page.setDefaultTimeout(12000)
    const client = await ctx.newCDPSession(page)
    await client.send('Network.enable')
    await client.send('Performance.enable')
    const metrics = async () =>
      Object.fromEntries(
        (await client.send('Performance.getMetrics')).metrics.map(m => [
          m.name,
          m.value,
        ]),
      )
    try {
      if (name === 'restore') {
        await page.goto(home + thread)
        await page.getByText(last, { exact: true }).last().waitFor()
      }
      await client.send('Network.clearBrowserCache')
      await client.send('Network.emulateNetworkConditions', {
        offline: false,
        latency: 80,
        downloadThroughput: 1250000,
        uploadThroughput: 625000,
      })
      for (const mode of ['cold', 'warm']) {
        const reload = mode === 'warm' && name !== 'restore'
        if (!reload) await page.goto('about:blank')
        const responses = new Map()
        const receive = r => {
          if (new URL(r.url()).pathname.endsWith('.js'))
            responses.set(r.url(), r)
        }
        if (!process.env.STARTUP_OUT_DIR) page.on('response', receive)
        const session = page.waitForResponse(
          r => r.url().endsWith('/auth/get-session') && r.ok(),
        )
        await Promise.all([
          reload
            ? page.reload({ waitUntil: 'commit' })
            : page.goto(home + path, { waitUntil: 'commit' }),
          session,
        ])
        const input = page
          .getByRole('textbox', { name: '消息输入框' })
          .and(page.locator(':enabled'))
        if (guest)
          await page
            .getByRole('button', { name: '游客', exact: true })
            .first()
            .waitFor()
        else {
          await page.waitForURL(home + (name === 'new' ? path : thread))
          await page
            .getByRole('button', { name: '游客', exact: true })
            .waitFor({ state: 'hidden' })
        }
        if (name === 'restore' || name === 'direct') {
          await page.getByText(last, { exact: true }).last().waitFor()
          await page
            .locator('[data-slot="aui_thread-history-skeleton"]')
            .waitFor({ state: 'hidden' })
          await page.waitForFunction(
            text =>
              Array.from(
                document.querySelectorAll(
                  '[data-slot="aui_assistant-message-content"]',
                ),
              ).some(e => {
                const r = e.getBoundingClientRect()
                return (
                  e.textContent.includes(text) &&
                  r.bottom > 0 &&
                  r.top < innerHeight
                )
              }),
            last,
          )
        }
        await input.fill('probe')
        if (!guest)
          await page
            .getByRole('button', { name: '发送消息' })
            .and(page.locator(':enabled'))
            .waitFor()
        const sample = await input.evaluate(async el => {
          await new Promise(requestAnimationFrame)
          if (el.value !== 'probe') throw Error('Input lost')
          const entries = [
            ...performance.getEntriesByType('navigation'),
            ...performance.getEntriesByType('resource'),
          ]
          return {
            ms: Math.round(performance.now()),
            idleStart:
              performance.getEntriesByName('web-idle-start')[0]?.startTime,
            fcp: performance.getEntriesByName('first-contentful-paint')[0]
              ?.startTime,
            requests: entries.map(r => ({
              path: new URL(r.name).pathname,
              start: r.startTime,
              end: r.responseEnd,
              bytes: r.transferSize,
              cache: r.deliveryType,
            })),
          }
        })
        const guestCreates = sample.requests.filter(r =>
          r.path.endsWith('/guest-sessions'),
        ).length
        const expectedCreates =
          guest && mode === 'cold' && label === 'after' ? 1 : 0
        if (guestCreates !== expectedCreates)
          throw Error(
            `Expected ${expectedCreates} guest creation requests, got ${guestCreates}`,
          )
        const { ScriptDuration, V8CompileDuration } = await metrics()
        page.off('response', receive)
        const files = new Map()
        // Chromium may discard a response body across reloads. In local comparison
        // runs, use the exact hashed files that Resource Timing saw complete.
        if (process.env.STARTUP_OUT_DIR) {
          for (const path of scriptPaths(sample.requests)) {
            files.set(path, readFileSync(new URL('out' + path, out)))
          }
          if (!files.size) throw Error('Missing startup scripts')
          sample.criticalGzip = gzipBytes(
            new Map(
              scriptPaths(sample.requests, sample.idleStart).map(path => [
                path,
                files.get(path),
              ]),
            ),
          )
        } else {
          for (const [url, response] of responses)
            files.set(url, await response.body())
        }
        rows.push({
          mode,
          ...sample,
          guestCreates,
          gzip: gzipBytes(files),
          bytes: sample.requests.reduce((sum, r) => sum + r.bytes, 0),
          scriptMs: ScriptDuration * 1000,
          compileMs: V8CompileDuration * 1000,
        })
        await input.fill('')
      }
      if (i === 0 && name === 'new') {
        for (const [route, selector] of [
          ['settings/appearance', '[role=tabpanel] input'],
          ['retellings', 'main input'],
          ['knowledge/' + encodeURIComponent(doc), '.ProseMirror'],
        ]) {
          const start = await page.evaluate(() => performance.now())
          await page.goto(home + '/#/' + route)
          await page.locator(selector).first().waitFor()
          const feature = route.split('/')[0]
          const elapsed = Math.round(
            (await page.evaluate(() => performance.now())) - start,
          )
          rows.at(-1)[feature] = elapsed
          console.log(feature, elapsed)
        }
      }
    } catch (error) {
      console.error(name, i, error.message.split('\n')[0])
      rows.push({ failed: i })
      break
    } finally {
      await ctx.close()
    }
  }
  writeFileSync(new URL(name + '.json', out), JSON.stringify(rows, null, 2))
  for (const mode of ['cold', 'warm']) {
    const samples = rows.filter(r => r.mode === mode)
    if (samples.length !== runs) process.exitCode = 1
    if (samples.length)
      console.log(
        name,
        mode,
        samples.length,
        summarize(samples.map(r => r.ms)),
        samples[0].gzip,
        samples[0].bytes,
      )
  }
}
try {
  console.log(browser.version())
  await Promise.all([
    measure('guest', '/#/'),
    measure('new', '/#/chat/new'),
    measure('restore', '/#/'),
    measure('direct', thread),
  ])
} finally {
  await browser.close()
}
