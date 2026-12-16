import { randomUUID } from 'node:crypto'
import { PostgresStoreVNext } from '@mastra/pg'
import type { Pool, PoolClient } from 'pg'
import { createDatabasePools } from '../db/pools'

const validationPool = Symbol('validationPool')
export type StudioStore = PostgresStoreVNext & { [validationPool]: Pool }
export type StartCleanup = () => () => Promise<void>

export async function initStudioStorage(store: StudioStore, timeoutMs = 2000, startCleanup?: StartCleanup) {
  const { observability: domain } = store.stores
  if (!domain) throw new Error('缺少独立观测域')
  delete store.stores.observability
  await store.init()
  store.stores.observability = domain

  const initialize = () => domain.init()
  const pool = store[validationPool]
  let stopCleanup: ReturnType<StartCleanup> | undefined
  let draining: Promise<void> | undefined
  Object.assign(pool.options, {
    connectionTimeoutMillis: timeoutMs, query_timeout: timeoutMs, statement_timeout: timeoutMs,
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
  function acquire(client: PoolClient) { client.on('error', down) }
  function release(_: unknown, client: PoolClient) { client.off('error', down) }
  pool.on('error', down).on('acquire', acquire).on('release', release)

  // 超时只放行业务，底层初始化真正结束后才能调度下一次尝试。
  function attempt(started?: () => void) {
    let expired = false
    deadline = setTimeout(() => {
      expired = true
      down()
      started?.()
    }, timeoutMs)
    pending = Promise.resolve(draining).then(() => {
      if (!expired && state !== 'closed') return initialize()
    }).then(() => {
      if (expired || state === 'closed') return
      stopCleanup = startCleanup?.()
      if (state === 'down') console.warn('Studio 观测状态', 'recovered')
      state = 'ready'
      delay = 250
    }, down).finally(() => {
      clearTimeout(deadline)
      pending = undefined
      schedule()
      started?.()
    })
  }

  function guarded<T>(write: (args: T) => Promise<void>) {
    return async (args: T) => {
      if (!isReady()) return
      try { await write(args) } catch { down() }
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

export function createPostgresStorage(pools: Pick<ReturnType<typeof createDatabasePools>, 'appPool' | 'observabilityPool'>, schema = 'mastra', observabilityPool = pools.observabilityPool) {
  const store = new PostgresStoreVNext({
    id: schema,
    schemaName: schema,
    pool: pools.appPool,
    observability: { pool: observabilityPool },
  })
  return Object.assign(store, { [validationPool]: observabilityPool }) as StudioStore
}

export function createValidationStorage(mode: 'temporary' | 'studio' = 'temporary') {
  const pools = createDatabasePools({
    DATABASE_URL:
      'postgresql://feynman_app:test_app@127.0.0.1:5433/feynman_app',
    OBSERVABILITY_DATABASE_URL:
      'postgresql://feynman_observability:test_observability@127.0.0.1:5433/feynman_observability',
  })
  const schema = mode === 'studio' ? 'mastra_validation_studio' : `v_${randomUUID().replaceAll('-', '')}`
  return {
    ...pools,
    schema,
    createStore(observabilityPool = pools.observabilityPool) {
      const store = new PostgresStoreVNext({
        id: schema,
        schemaName: schema,
        pool: pools.appPool,
        observability: { pool: observabilityPool },
      })
      return Object.assign(store, { [validationPool]: observabilityPool })
    },
    async close() {
      try {
        if (mode !== 'temporary') return
        const results = await Promise.allSettled(
          [pools.appPool, pools.observabilityPool].map(async pool =>
            pool.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`),
          ),
        )
        const errors = results.flatMap(result => result.status === 'rejected' ? [result.reason] : [])
        if (errors.length) throw new AggregateError(errors, `清理临时 schema ${schema} 失败`)
      } finally {
        await pools.close()
      }
    },
  }
}
