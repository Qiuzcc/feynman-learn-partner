import { strict as assert } from 'node:assert'
import { chromium } from 'playwright'
import { createServer } from 'vite'
const server = await createServer({
  configFile: false,
  appType: 'custom',
  server: { host: '127.0.0.1', port: 0 },
  optimizeDeps: { noDiscovery: true },
})
server.middlewares.use((_, res) => res.end('test'))
await server.listen()
const browser = await chromium.launch()
try {
  const context = await browser.newContext()
  async function open(origin = 'service', limit = 300) {
    const page = await context.newPage()
    await page.goto(server.resolvedUrls.local[0] + 'blank.html')
    await page.evaluate(
      async ({ origin, limit }) => {
        const { openMermaidStore } =
          await import('/src/lib/storage/mermaid-store.ts')
        window.controller = new AbortController()
        window.store = openMermaidStore(origin, controller.signal, limit)
      },
      { origin, limit },
    )
    return {
      page,
      write: (key, svg) =>
        page.evaluate(
          ([key, svg]) => store.write(key, { svg, width: 1, height: 1 }),
          [key, svg],
        ),
      read: key =>
        page.evaluate(async key => (await store.read(key))?.svg ?? null, key),
    }
  }
  const a = await open()
  await a.write('key', 'original')
  const b = await open()
  assert.equal(await b.read('key'), 'original')
  const other = await open('elsewhere')
  assert.equal(await other.read('key'), null)
  await a.page.evaluate(() => controller.abort())
  await a.write('key', 'late')
  assert.equal(await b.read('key'), 'original')
  await b.write('key', 'new')
  await b.page.close()
  const cache = await open()
  assert.equal(await cache.read('key'), 'new')
  const value = '数'.repeat(33)
  await cache.write('a', value)
  await cache.write('b', value)
  assert.equal(await cache.read('a'), value)
  await cache.write('c', value)
  assert.equal(await cache.read('b'), null)
  assert.equal(await cache.read('a'), value)
  await cache.write('c', 'small')
  await cache.write('d', 'x'.repeat(350))
  assert.equal(await cache.read('c'), 'small')
  assert.equal(
    await cache.page.evaluate(async () => {
      const original = IDBObjectStore.prototype.put
      let attempts = 0
      IDBObjectStore.prototype.put = function (...args) {
        if (this.name === 'entries') {
          attempts++
          throw new DOMException('Full', 'QuotaExceededError')
        }
        return original.apply(this, args)
      }
      try {
        await store.write('quota', { svg: 'x', width: 1, height: 1 })
      } finally {
        IDBObjectStore.prototype.put = original
      }
      return attempts
    }),
    2,
  )
  await cache.page.evaluate(() => controller.abort())
  await cache.write('c', 'late')
  assert.equal(await (await open()).read('c'), 'small')
  // An existing v1 database must not keep per-user keys or byte counters.
  const legacy = await browser.newContext()
  const page = await legacy.newPage()
  await page.goto(server.resolvedUrls.local[0] + 'blank.html')
  await page.evaluate(async () => {
    await new Promise((resolve, reject) => {
      const request = indexedDB.open('feynman-mermaid', 1)
      request.onupgradeneeded = () => {
        const db = request.result
        const entries = db.createObjectStore('entries')
        entries.createIndex('owner', 'owner')
        entries.createIndex('access', 'access')
        entries.put({ owner: ['service', 'A'], access: 0, size: 25 }, [
          'service',
          'A',
          'key',
        ])
        const meta = db.createObjectStore('meta')
        meta.put(25, 'bytes')
        meta.put(1, ['service', 'A'])
      }
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        request.result.close()
        resolve()
      }
    })
    const { openMermaidStore } =
      await import('/src/lib/storage/mermaid-store.ts')
    window.store = openMermaidStore('service', new AbortController().signal)
    await store.write('key', { svg: 'shared', width: 1, height: 1 })
  })
  const keys = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('feynman-mermaid')
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
    const tx = db.transaction(['entries', 'meta'])
    const entries = tx.objectStore('entries').getAllKeys()
    const meta = tx.objectStore('meta').getAllKeys()
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve
      tx.onabort = reject
    })
    db.close()
    return [entries.result, meta.result]
  })
  assert.deepEqual(keys, [[['service', 'key']], ['bytes']])
  await legacy.close()
  console.log(
    'IndexedDB sharing, service isolation, reopen, abort, LRU and v1 upgrade passed',
  )
} finally {
  await browser.close()
  await server.close()
}
