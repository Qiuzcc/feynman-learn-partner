import { capacityConfig, startCapacityCleanup } from '../../src/observability/capacity'
import { createStudioService } from './service'
import { createIsolatedStorage } from './storage'

const config = capacityConfig()
const studio = createIsolatedStorage('studio')
const service = await createStudioService(studio.createStore(), undefined, () =>
  startCapacityCleanup({ schema: studio.schema, pool: studio.observabilityPool }, config),
)
export const mastra = service.mastra
