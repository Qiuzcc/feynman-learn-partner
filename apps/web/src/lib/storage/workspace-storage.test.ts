import { it, expect } from 'vitest'
import { testScope } from '@/test/scope'
import {
  readPosition,
  writePosition,
  clearPositions,
} from './workspace-storage'
it('isolates expanded folders and clears them on logout', () => {
  writePosition(testScope, 'folders', '["a"]')
  expect(readPosition({ ...testScope, userId: 'other' }, 'folders')).toBeNull()
  clearPositions(testScope)
  expect(readPosition(testScope, 'folders')).toBeNull()
})
