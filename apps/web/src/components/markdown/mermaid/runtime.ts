import type { Scope } from '@/lib/workspace'
import { openMermaidStore } from '@/lib/storage/mermaid-store'
import {
  createMemoryCache,
  memoryKey,
  persistentKey,
  type Request,
  type Diagram,
} from './cache'
import { renderDiagram } from './engine'
import { validateSvg } from './svg'

export type Demand = 'none' | 'near' | 'visible' | 'active'
type Consumer = {
  demand: Demand
  scrolling: boolean
  notify: (result: Diagram | Error) => void
}
type Job = { priority: number; run: () => Promise<void> }
// Mermaid configuration is global. Even a retiring workspace must release
// the engine before a new workspace changes its theme.
const queue = new Set<Job>()
let busy = false
function pump() {
  if (busy || !queue.size) return
  const job = Array.from(queue).sort((a, b) => b.priority - a.priority)[0]
  queue.delete(job)
  busy = true
  void job.run().finally(() =>
    setTimeout(() => {
      busy = false
      pump()
    }, 0),
  )
}
function idle(callback: () => void) {
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(callback, { timeout: 500 })
    return () => window.cancelIdleCallback(id)
  }
  const id = window.setTimeout(callback, 16)
  return () => clearTimeout(id)
}
function priority(c: Consumer) {
  if (c.demand === 'active') return 3
  if (c.scrolling) return 0
  return c.demand === 'visible' ? 2 : c.demand === 'near' ? 1 : 0
}

// Only finished diagrams outlive a workspace. Requests and connections do not.
const cache = createMemoryCache()

export function createDiagramRuntime(scope: Scope) {
  let store: ReturnType<typeof openMermaidStore> | undefined
  const jobs = new Map<string, ReturnType<typeof createJob>>()
  let disposed = false
  function live() {
    return !disposed && !scope.signal.aborted
  }
  function disk() {
    return (store ??= openMermaidStore(scope.origin, scope.signal))
  }
  function createJob(input: Request, key: string) {
    const consumers = new Set<Consumer>()
    let phase: 'new' | 'reading' | 'waiting' | 'running' = 'new'
    let cancelIdle: (() => void) | undefined
    let diskKey: string | null = null
    const job: Job = { priority: 0, run }
    const current = () => live() && jobs.get(key)?.consumers === consumers
    const wanted = () =>
      current() && Array.from(consumers).some(c => c.demand !== 'none')
    function cancel() {
      cancelIdle?.()
      cancelIdle = undefined
      queue.delete(job)
      if (current()) jobs.delete(key)
    }
    function finish(result: Diagram | Error, write = false) {
      if (!wanted()) {
        cancel()
        return
      }
      cancel()
      if (!(result instanceof Error)) cache.set(key, result)
      for (const c of consumers)
        if (c.demand !== 'none' && live()) c.notify(result)
      if (write && diskKey && live() && !(result instanceof Error))
        void disk().write(diskKey, result)
    }
    async function run() {
      if (!wanted() || job.priority === 0) return
      phase = 'running'
      try {
        finish(await renderDiagram(input), true)
      } catch (error) {
        finish(error instanceof Error ? error : new Error('Diagram failed'))
      }
    }
    async function lookup() {
      phase = 'reading'
      diskKey = await persistentKey(input)
      if (!wanted()) return
      if (diskKey) {
        const item = await disk().read(diskKey)
        if (!wanted()) return
        if (item) {
          const diagram = validateSvg(item.svg)
          if (diagram) {
            finish(diagram)
            return
          }
          void disk().remove(diskKey)
        }
      }
      phase = 'waiting'
      schedule()
    }
    function enqueue() {
      if (!current() || !job.priority) return
      queue.add(job)
      pump()
    }
    function schedule() {
      if (!current()) return
      if (!wanted()) {
        if (phase !== 'running') cancel()
        return
      }
      if (phase === 'new') {
        void lookup()
        return
      }
      if (phase !== 'waiting') return
      const next = Math.max(0, ...Array.from(consumers, priority))
      if (next === job.priority) return
      cancelIdle?.()
      cancelIdle = undefined
      queue.delete(job)
      job.priority = next
      if (next === 1) cancelIdle = idle(enqueue)
      else if (next > 1) enqueue()
    }
    return { consumers, schedule, cancel }
  }
  function dispose() {
    disposed = true
    scope.signal.removeEventListener('abort', dispose)
    for (const j of jobs.values()) j.cancel()
    jobs.clear()
    store?.close()
  }
  return {
    peek: (input: Request) =>
      live() ? cache.get(memoryKey(scope.origin, input)) : undefined,
    subscribe(input: Request, notify: Consumer['notify']) {
      const key = memoryKey(scope.origin, input)
      const consumer: Consumer = { demand: 'none', scrolling: false, notify }
      let released = false
      if (!store && live())
        scope.signal.addEventListener('abort', dispose, { once: true })
      function leave() {
        const j = jobs.get(key)
        if (j?.consumers.delete(consumer)) j.schedule()
      }
      return {
        update(demand: Demand, scrolling: boolean) {
          if (!live() || released) return
          if (demand === 'none') {
            leave()
            return
          }
          const hit = cache.get(key)
          if (hit) {
            notify(hit)
            return
          }
          consumer.demand = demand
          consumer.scrolling = scrolling
          let j = jobs.get(key)
          if (!j) {
            j = createJob(input, key)
            jobs.set(key, j)
          }
          j.consumers.add(consumer)
          j.schedule()
        },
        release() {
          released = true
          leave()
        },
      }
    },
    invalidate(input: Request) {
      if (!live()) return
      const key = memoryKey(scope.origin, input)
      cache.remove(key)
      jobs.get(key)?.cancel()
      void persistentKey(input).then(k => {
        if (k && live()) void disk().remove(k)
      })
    },
    dispose,
  }
}
