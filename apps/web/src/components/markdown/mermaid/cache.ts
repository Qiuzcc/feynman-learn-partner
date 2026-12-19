export type Theme = 'light' | 'dark'
export type Request = { source: string; theme: Theme }
export type Diagram = { svg: string; width: number; height: number }
const version = ['11.17.2', 1]
const normalized = (s: string) => s.replace(/\r\n/g, '\n')
export function memoryKey(origin: string, { source, theme }: Request) {
  return JSON.stringify([origin, ...version, theme, normalized(source)])
}
export async function persistentKey({ source, theme }: Request) {
  try {
    const bytes = new TextEncoder().encode(normalized(source))
    const digest = await crypto.subtle.digest('SHA-256', bytes)
    const hex = Array.from(new Uint8Array(digest), n =>
      n.toString(16).padStart(2, '0'),
    ).join('')
    return JSON.stringify([...version, theme, hex])
  } catch {
    return null
  }
}
export function createMemoryCache(limit = 16 * 1024 * 1024) {
  const entries = new Map<string, { value: Diagram; size: number }>()
  let total = 0
  function remove(key: string) {
    const old = entries.get(key)
    if (old) {
      total -= old.size
      entries.delete(key)
    }
  }
  return {
    get(key: string) {
      const item = entries.get(key)
      if (item) {
        entries.delete(key)
        entries.set(key, item)
      }
      return item?.value
    },
    set(key: string, value: Diagram) {
      const size = new Blob([key, value.svg]).size
      if (size > limit) return
      remove(key)
      entries.set(key, { value, size })
      total += size
      if (total > limit)
        for (const k of entries.keys()) {
          remove(k)
          if (total <= limit * 0.8) break
        }
    },
    remove,
    clear() {
      entries.clear()
      total = 0
    },
  }
}
