import { startCapacityCleanup } from './capacity'
import { createStudioService } from './service'
import { createValidationStorage } from './storage'

const studio = createValidationStorage('studio')
const service = await createStudioService(studio.createStore())
export const mastra = service.mastra
export const stopCapacityCleanup = service.observability
  ? startCapacityCleanup({ schema: studio.schema, pool: studio.observabilityPool })
  : async () => {}
