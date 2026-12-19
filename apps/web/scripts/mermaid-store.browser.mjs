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
  async function open(userId, origin = 'service', limit = 300) {
    const page = await context.newPage()
    await page.goto(server.resolvedUrls.local[0] + 'blank.html')
    await page.evaluate(
      async ({ userId, origin, limit }) => {
        const { openMermaidStore, clearMermaidOwner } =
          await import('/src/lib/storage/mermaid-store.ts')
        const owner = { origin, userId }
        window.controller = new AbortController()
        window.store = openMermaidStore(owner, controller.signal, limit)
        window.clearOwner = () => clearMermaidOwner(owner)
      },
      { userId, origin, limit },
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
  const a = await open('A'),
    b = await open('B'),
    other = await open('A', 'elsewhere')
  await a.write('key', 'original')
  const second = await open('A')
  assert.equal(await second.read('key'), 'original')
  assert.equal(await b.read('key'), null)
  assert.equal(await other.read('key'), null)
  await b.write('key', 'other')
  await second.page.evaluate(() => clearOwner())
  await a.write('key', 'late')
  const fresh = await open('A')
  assert.equal(await fresh.read('key'), null)
  assert.equal(await b.read('key'), 'other')
  await fresh.write('key', 'new')
  await fresh.page.close()
  assert.equal(await (await open('A')).read('key'), 'new')
  const cache = await open('C')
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
  assert.equal(await (await open('C')).read('c'), 'small')
  console.log('IndexedDB reopen, scope, stale writes, abort and LRU passed')
} finally {
  await browser.close()
  await server.close()
}
