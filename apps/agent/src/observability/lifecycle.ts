import type { PoolClient } from 'pg'
import {
  observabilityPoolKey,
  type PostgresStorage,
} from '../mastra/storage/postgres'

export type StartCleanup = () => () => Promise<void>

export async function initStorageWithObservability(
  store: PostgresStorage,
  timeoutMs = 2000,
  startCleanup?: StartCleanup,
) {
  const { observability: domain } = store.stores
  if (!domain) throw new Error('缺少独立观测域')
  delete store.stores.observability
  await store.init()
  store.stores.observability = domain

  const initialize = () => domain.init()
  const pool = store[observabilityPoolKey]
  let stopCleanup: ReturnType<StartCleanup> | undefined
  let draining: Promise<void> | undefined
  Object.assign(pool.options, {
    connectionTimeoutMillis: timeoutMs,
    query_timeout: timeoutMs,
    statement_timeout: timeoutMs,
  })
  let state: 'starting' | 'ready' | 'down' | 'closed' = 'starting'
  let delay = 250
  let retry: NodeJS.Timeout | undefined
  let deadline: NodeJS.Timeout | undefined
  let pending: Promise<void> | undefined
  const isReady = () => state === 'ready'

  function schedule() {
    if (state !== 'down' || retry || pending) return
    retry = setTimeout(() => {
      retry = undefined
      attempt()
    }, delay)
    retry.unref()
    delay = Math.min(10000, delay * 2)
  }
  function down() {
    if (state === 'closed' || state === 'down') return
    state = 'down'
    draining = stopCleanup?.()
    stopCleanup = undefined
    console.warn('Studio 观测状态', 'down')
    schedule()
  }
  function acquire(client: PoolClient) {
    client.on('error', down)
  }
  function release(_: unknown, client: PoolClient) {
    client.off('error', down)
  }
  pool.on('error', down).on('acquire', acquire).on('release', release)

  // 超时只放行业务，底层初始化真正结束后才能调度下一次尝试。
  function attempt(started?: () => void) {
    let expired = false
    deadline = setTimeout(() => {
      expired = true
      down()
      started?.()
    }, timeoutMs)
    pending = Promise.resolve(draining)
      .then(() => {
        if (!expired && state !== 'closed') return initialize()
      })
      .then(() => {
        if (expired || state === 'closed') return
        stopCleanup = startCleanup?.()
        if (state === 'down') console.warn('Studio 观测状态', 'recovered')
        state = 'ready'
        delay = 250
      }, down)
      .finally(() => {
        clearTimeout(deadline)
        pending = undefined
        schedule()
        started?.()
      })
  }

  function guarded<T>(write: (args: T) => Promise<void>) {
    return async (args: T) => {
      if (!isReady()) return
      try {
        await write(args)
      } catch {
        down()
      }
    }
  }
  domain.batchCreateSpans = guarded(domain.batchCreateSpans.bind(domain))
  domain.batchCreateLogs = guarded(domain.batchCreateLogs.bind(domain))
  domain.batchCreateMetrics = guarded(domain.batchCreateMetrics.bind(domain))
  await new Promise<void>(resolve => attempt(resolve))
  return {
    isReady,
    async stop() {
      state = 'closed'
      clearTimeout(retry)
      clearTimeout(deadline)
      await Promise.all([pending, draining, stopCleanup?.()])
      stopCleanup = undefined
      pool.off('error', down).off('acquire', acquire).off('release', release)
    },
  }
}
