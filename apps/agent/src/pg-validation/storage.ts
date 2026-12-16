import { randomUUID } from 'node:crypto'
import { PostgresStoreVNext } from '@mastra/pg'
import { createDatabasePools } from '../db/pools'

export async function initStudioStorage(store: PostgresStoreVNext, timeoutMs = 2000) {
  // 保留 VNext 对业务域的单连接初始化，仅独立启动观测域。
  const { observability } = store.stores
  delete store.stores.observability
  await store.init()
  if (!observability) return false

  let timer: NodeJS.Timeout | undefined
  try {
    await Promise.race([
      observability.init(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('观测初始化超时')), timeoutMs)
      }),
    ])
    store.stores.observability = observability
    return true
  } catch {
    console.warn('Studio 观测初始化失败或超时，已停用观测导出')
    return false
  } finally {
    clearTimeout(timer)
  }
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
      return new PostgresStoreVNext({
        id: schema,
        schemaName: schema,
        pool: pools.appPool,
        observability: { pool: observabilityPool },
      })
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
