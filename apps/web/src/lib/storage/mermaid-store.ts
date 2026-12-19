export type Owner = { origin: string; userId: string }
export type StoredDiagram = { svg: string; width: number; height: number }
type Entry = StoredDiagram & { size: number; access: number; owner: string[] }
const budget = 256 * 1024 * 1024
const partition = ({ origin, userId }: Owner) => [origin, userId]

function connect() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('feynman-mermaid', 1)
    let expired = false
    const fail = () => {
      expired = true
      clearTimeout(timer)
      reject(new Error('Diagram cache unavailable'))
    }
    const timer = setTimeout(fail, 1000)
    request.onblocked = request.onerror = fail
    request.onupgradeneeded = () => {
      const entries = request.result.createObjectStore('entries')
      entries.createIndex('owner', 'owner')
      entries.createIndex('access', 'access')
      request.result.createObjectStore('meta')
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

export async function clearMermaidOwner(owner: Owner) {
  const id = partition(owner)
  const db = await connect().catch(() => null)
  if (!db) return
  try {
    await transact(
      db,
      new AbortController().signal,
      async ({ meta, entries }) => {
        // Serialize the generation change with deletion, including across tabs.
        meta.put(((await result(meta.get(id))) ?? 0) + 1, id)
        let total = (await result(meta.get('bytes'))) ?? 0
        const keys = await result(entries.index('owner').getAllKeys(id))
        for (const key of keys) {
          const entry: Entry = await result(entries.get(key))
          total -= entry.size
          entries.delete(key)
        }
        meta.put(Math.max(0, total), 'bytes')
      },
    )
  } catch {
    /* Logout must not depend on browser storage. */
  } finally {
    db.close()
  }
}

export function openMermaidStore(
  owner: Owner,
  signal: AbortSignal,
  limit = budget,
) {
  const id = partition(owner)
  const controller = new AbortController()
  const stop = AbortSignal.any([signal, controller.signal])
  const ready = connect()
    .then(async db => {
      try {
        const version = await transact(
          db,
          stop,
          async ({ meta }) => (await result(meta.get(id))) ?? 0,
        )
        stop.throwIfAborted()
        stop.addEventListener('abort', () => db.close(), { once: true })
        return { db, version }
      } catch (error) {
        db.close()
        throw error
      }
    })
    .catch(() => null)

  async function run<T>(fn: (stores: Stores) => Promise<T>) {
    const connection = await ready
    if (!connection || stop.aborted) return null
    return transact(connection.db, stop, async stores => {
      const current = (await result(stores.meta.get(id))) ?? 0
      if (current !== connection.version) return null
      return fn(stores)
    })
  }

  async function change(key: string, value?: StoredDiagram) {
    const size = value ? new Blob([...id, key, value.svg]).size : 0
    if (size > limit) return
    const pk = [...id, key]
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
            owner: id,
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
        const pk = [...id, key]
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
