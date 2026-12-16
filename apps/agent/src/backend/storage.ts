import type { ApiRoute } from '@mastra/core/server'
import { Mastra } from '@mastra/core/mastra'
import type { createDatabasePools } from '../db/pools'
import { createPostgresStorage, initStudioStorage } from '../pg-validation/storage'
import { createBackendObservability } from '../pg-validation/service'

export type BackendPools = ReturnType<typeof createDatabasePools>

export async function createBackendStorage(pools: BackendPools, apiRoutes: ApiRoute[] = []) {
  const store = createPostgresStorage(pools)
  const lifecycle = await initStudioStorage(store)
  const observability = createBackendObservability(lifecycle)
  const mastra = new Mastra({ storage: store, observability, logger: false, server: { apiRoutes } })
  return {
    mastra,
    store,
    async close() {
      await observability.shutdown()
    },
  }
}
