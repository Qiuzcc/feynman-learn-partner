import { PublicServiceError } from './errors'
export const limits = {
  creation: 10,
  writes: 90,
  generation: 2,
  speech: 1,
  documents: 5,
  characters: 20000,
}
const slots = new Map<string, number>()
const windows = new Map<string, { until: number; count: number }>()
function reject(): never {
  throw new PublicServiceError('model', 'rate_limited')
}
export function checkRate(key: string, limit: number, windowMs: number) {
  const now = Date.now()
  let entry = windows.get(key)
  if (!entry || entry.until <= now) {
    if (windows.size >= 10000) {
      for (const [k, v] of windows) if (v.until <= now) windows.delete(k)
      if (windows.size >= 10000) reject()
    }
    entry = { until: now + windowMs, count: 0 }
    windows.set(key, entry)
  }
  if (++entry.count > limit) reject()
}
export function acquireSlot(key: string, max: number) {
  const count = slots.get(key) ?? 0
  if (count >= max || slots.size >= 10000) reject()
  slots.set(key, count + 1)
  let released = false
  return () => {
    if (released) return
    released = true
    const left = (slots.get(key) ?? 1) - 1
    if (left) slots.set(key, left)
    else slots.delete(key)
  }
}
