// Run only against a disposable account. Each visit gets a fresh HTTP cache.
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { idlePhase, summarize } from './startup-metrics.mjs'

const {
  STARTUP_URL: home,
  STARTUP_STATE: storageState,
  STARTUP_DOCUMENT: doc,
  STARTUP_LABEL: label,
  STARTUP_OUT_DIR: root,
} = process.env
if (
  ![home, storageState, doc, root].every(Boolean) ||
  !['before', 'after'].includes(label)
)
  throw Error('Missing STARTUP_* settings')
const out = join(root, label)
mkdirSync(out, { recursive: true })
const runs = Number(process.env.STARTUP_RUNS || 10)
const features = [
  ['settings/appearance', '[role=tabpanel] input', 'appearance-settings'],
  ['retellings', 'main input', 'overview-page'],
  ['knowledge/' + encodeURIComponent(doc), '.ProseMirror', 'markdown-editor'],
]
const phases = label === 'before' ? ['baseline'] : ['before', 'during', 'after']
const browser = await chromium.launch()

async function sample(phase, feature) {
  const context = await browser.newContext({ storageState })
  try {
    const page = await context.newPage()
    page.setDefaultTimeout(15000)
    const client = await context.newCDPSession(page)
    await client.send('Network.enable')
    await client.send('Performance.enable')
    await client.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: 80,
      downloadThroughput: 1250000,
      uploadThroughput: 625000,
    })
    const heap = async () =>
      (await client.send('Performance.getMetrics')).metrics.find(
        m => m.name === 'JSHeapUsedSize',
      ).value
    await page.addInitScript(() => {
      performance.setResourceTimingBufferSize(2000)
      window.longTasks = []
      new PerformanceObserver(list => {
        for (const item of list.getEntries())
          window.longTasks.push({ start: item.startTime, ms: item.duration })
      }).observe({ type: 'longtask' })
    })
    await page.goto(home + '/#/chat/new', { waitUntil: 'commit' })
    // Timestamp and navigate in the same animation frame so Playwright's own
    // actionability checks cannot turn a before-queue visit into a later one.
    const start = await (
      await page.waitForFunction(
        ({ phase, route }) => {
          const el = document.querySelector(
            'main [aria-busy="false"] [data-slot="aui_composer-shell"] textarea:enabled',
          )
          if (
            !el?.checkVisibility() ||
            el.closest('[inert]') ||
            document.querySelector('[data-slot="aui_thread-history-skeleton"]')
          )
            return false
          const idle =
            performance.getEntriesByName('web-idle-start')[0]?.startTime
          const end = performance.getEntriesByName('web-idle-end')[0]?.startTime
          const at = performance.now()
          if (phase === 'during' && (idle === undefined || at - idle < 140))
            return false
          if (phase === 'after' && end === undefined) return false
          if (route) location.hash = '/' + route
          return { at, idle, end }
        },
        { phase, route: feature?.[0] },
      )
    ).jsonValue()
    let heapBefore
    if (feature)
      await page.waitForFunction(selector => {
        const target = document.querySelector(selector)
        return (
          target?.checkVisibility({ visibilityProperty: true }) &&
          target.getClientRects().length > 0
        )
      }, feature[1])
    else {
      heapBefore = await heap()
      await page.waitForFunction(at => performance.now() >= at + 6000, start.at)
      if (label === 'after')
        await page.waitForFunction(
          () => performance.getEntriesByName('web-idle-end').length,
        )
    }
    const result = await page.evaluate(
      at => ({
        ms: Math.round(performance.now() - at),
        start: performance.getEntriesByName('web-idle-start')[0]?.startTime,
        end: performance.getEntriesByName('web-idle-end')[0]?.startTime,
        tasks: window.longTasks.filter(task => task.start >= at),
        requests: performance.getEntriesByType('resource').map(r => ({
          path: new URL(r.name).pathname,
          start: r.startTime,
          end: r.responseEnd,
          bytes: r.transferSize,
        })),
      }),
      start.at,
    )
    const requests = result.requests.filter(r => r.start >= start.at)
    const js = requests.filter(r => r.path.endsWith('.js'))
    const bytes = requests.reduce((n, r) => n + r.bytes, 0)
    if (!feature) {
      return {
        ...result,
        at: start.at,
        heapDelta: (await heap()) - heapBefore,
        bytes,
        js: js.length,
      }
    }
    const actual =
      phase === 'baseline' ? phase : idlePhase(start.at, start.idle, start.end)
    const loaded = result.requests.find(
      r => r.path.includes('/' + feature[2] + '-') && r.path.endsWith('.js'),
    )
    return {
      phase,
      actual,
      feature: feature[2],
      ...start,
      ms: result.ms,
      bytes,
      js: js.map(r => r.path),
      prepared: !!loaded && loaded.end <= start.at,
    }
  } finally {
    await context.close()
  }
}

const rows = []
async function record(phase, feature) {
  try {
    const row = await sample(phase, feature)
    rows.push(row)
    if (phase === 'after' && row.js.length)
      console.warn('Review post-queue scripts', row.js)
  } catch (error) {
    const reason = error.message.split('\n')[0]
    rows.push({ phase, feature: feature?.[2], failed: reason })
    console.error(phase, feature?.[2], reason)
    process.exitCode = 1
  }
}
try {
  for (const phase of phases) {
    for (let i = 0; i < runs; i++) {
      await Promise.all(features.map(feature => record(phase, feature)))
      writeFileSync(join(out, 'visits.json'), JSON.stringify(rows, null, 2))
      if (process.exitCode) break
    }
    for (const [, , name] of features) {
      const visits = rows.filter(
        r => r.phase === phase && r.feature === name && r.actual === phase,
      )
      console.log(
        phase,
        name,
        visits.length,
        visits.length && summarize(visits.map(r => r.ms)),
        'prepared',
        visits.filter(r => r.prepared).length,
      )
      if (visits.length !== runs) process.exitCode = 1
    }
    if (process.exitCode) break
  }
  if (!process.exitCode) {
    const costs = []
    for (let i = 0; i < Math.min(3, runs); i++) costs.push(await sample('cost'))
    writeFileSync(join(out, 'costs.json'), JSON.stringify(costs, null, 2))
    console.log(
      costs.map(({ bytes, js, tasks, heapDelta, start, end }) => ({
        bytes,
        js,
        tasks,
        heapDelta,
        elapsed: end === undefined ? null : end - start,
      })),
    )
  }
} finally {
  await browser.close()
}
