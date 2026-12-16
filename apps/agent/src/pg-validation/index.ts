import { createValidationService } from './service'
import { createValidationStorage } from './storage'

const studio = createValidationStorage('studio')
export const mastra = createValidationService(studio.createStore()).mastra
