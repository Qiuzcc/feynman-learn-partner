export type StoredDiagram = { svg: string; width: number; height: number }
type Entry = StoredDiagram & { size: number; access: number }
const budget = 256 * 1024 * 1024

function connect() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('feynman-mermaid', 2)
    let expired = false
    const fail = () => {
      expired = true
      clearTimeout(timer)
      reject(new Error('Diagram cache unavailable'))
    }
    const timer = setTimeout(fail, 1000)
    request.onblocked = request.onerror = fail
    request.onupgradeneeded = event => {
      const db = request.result
      // v1 stored user-specific keys and logout generations. Rebuild only this cache.
      if (event.oldVersion === 1) {
        db.deleteObjectStore('entries')
        db.deleteObjectStore('meta')
      }
      const entries = db.createObjectStore('entries')
      entries.createIndex('access', 'access')
      db.createObjectStore('meta')
    }
    request.onsuccess = () => {
      clearTimeout(timer)
      const db = request.result
      db.onversionchange = () => db.close()
      if (expired) db.close()
      else resolve(db)
    }
  })
}
function result<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}
type Stores = { meta: IDBObjectStore; entries: IDBObjectStore }
async function transact<T>(
  db: IDBDatabase,
  signal: AbortSignal,
  run: (stores: Stores) => Promise<T>,
) {
  signal.throwIfAborted()
  const tx = db.transaction(['entries', 'meta'], 'readwrite')
  const abort = () => {
    try {
      tx.abort()
    } catch {
      /* transaction already finished */
    }
  }
  const done = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () =>
      reject(tx.error ?? new Error('Cache transaction aborted'))
  })
  signal.addEventListener('abort', abort, { once: true })
  const timer = setTimeout(abort, 2000)
  try {
    const [value] = await Promise.all([
      run({ entries: tx.objectStore('entries'), meta: tx.objectStore('meta') }),
      done,
    ])
    return value
  } catch (error) {
    abort()
    throw error
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', abort)
  }
}

async function trim({ entries, meta }: Stores, total: number, target: number) {
  if (total > target)
    await new Promise<void>((resolve, reject) => {
      const req = entries.index('access').openCursor()
      req.onerror = () => reject(req.error)
      req.onsuccess = () => {
        const cursor = req.result
        if (!cursor || total <= target) {
          resolve()
          return
        }
        total -= cursor.value.size
        cursor.delete()
        cursor.continue()
      }
    })
  meta.put(Math.max(0, total), 'bytes')
}

export function openMermaidStore(
  origin: string,
  signal: AbortSignal,
  limit = budget,
) {
  const controller = new AbortController()
  const stop = AbortSignal.any([signal, controller.signal])
  const ready = connect()
    .then(db => {
      if (stop.aborted) {
        db.close()
        return null
      }
      stop.addEventListener('abort', () => db.close(), { once: true })
      return db
    })
    .catch(() => null)

  async function run<T>(fn: (stores: Stores) => Promise<T>) {
    const db = await ready
    if (!db || stop.aborted) return null
    return transact(db, stop, fn)
  }

  async function change(key: string, value?: StoredDiagram) {
    const size = value ? new Blob([origin, key, value.svg]).size : 0
    if (size > limit) return
    const pk = [origin, key]
    const write = () =>
      run(async stores => {
        const { entries, meta } = stores
        const old: Entry | undefined = await result(entries.get(pk))
        const total =
          ((await result(meta.get('bytes'))) ?? 0) - (old?.size ?? 0) + size
        if (value) {
          const entry: Entry = {
            ...value,
            size,
            access: performance.timeOrigin + performance.now(),
          }
          await result(entries.put(entry, pk))
        } else entries.delete(pk)
        await trim(stores, total, total > limit ? limit * 0.8 : total)
      })
    try {
      await write()
    } catch (error) {
      if ((error as DOMException)?.name !== 'QuotaExceededError') return
      try {
        await run(async stores => {
          const total = (await result(stores.meta.get('bytes'))) ?? 0
          await trim(stores, total, total * 0.8)
        })
        await write()
      } catch {
        /* Memory results remain usable. */
      }
    }
  }
  return {
    async read(key: string): Promise<StoredDiagram | null> {
      return run(async ({ entries }) => {
        const pk = [origin, key]
        const item: Entry | undefined = await result(entries.get(pk))
        if (!item) return null
        item.access = performance.timeOrigin + performance.now()
        entries.put(item, pk)
        return { svg: item.svg, width: item.width, height: item.height }
      }).catch(() => null)
    },
    write: change,
    remove: (key: string) => change(key),
    close: () => controller.abort(),
  }
}
