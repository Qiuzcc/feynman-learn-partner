import { capacityConfig, startCapacityCleanup } from './capacity'
import { createStudioService } from './service'
import { createValidationStorage } from './storage'

const config = capacityConfig()
const studio = createValidationStorage('studio')
const service = await createStudioService(studio.createStore(), undefined, () =>
  startCapacityCleanup({ schema: studio.schema, pool: studio.observabilityPool }, config),
)
export const mastra = service.mastra
