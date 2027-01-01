import { it, expect, vi } from 'vitest'
import { testScope } from '@/test/scope'
import {
  readPosition,
  writePosition,
  clearPositions,
  clearPositionIfMatches,
} from './workspace-storage'
it('isolates expanded folders and clears them on logout', () => {
  writePosition(testScope, 'folders', '["a"]')
  expect(readPosition({ ...testScope, userId: 'other' }, 'folders')).toBeNull()
  clearPositions(testScope)
  expect(readPosition(testScope, 'folders')).toBeNull()
})

it.each([false, true])(
  'clears only the matching saved position, blocked=%s',
  blocked => {
    const scope = { ...testScope, userId: 'cleanup' }
    const spy = blocked
      ? vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
          throw Error('blocked')
        })
      : null
    try {
      writePosition(scope, 'folders', 'folder')
      writePosition(scope, 'thread', 'B')
      clearPositionIfMatches(scope, 'thread', 'A')
      expect(readPosition(scope, 'thread')).toBe('B')
      clearPositionIfMatches(scope, 'thread', 'B')
      expect(readPosition(scope, 'thread')).toBeNull()
      expect(readPosition(scope, 'folders')).toBe('folder')
    } finally {
      spy?.mockRestore()
      clearPositions(scope)
    }
  },
)
