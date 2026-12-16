import { createStudioService } from './service'
import { createValidationStorage } from './storage'

const studio = createValidationStorage('studio')
export const mastra = (await createStudioService(studio.createStore())).mastra
