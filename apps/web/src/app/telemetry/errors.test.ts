import { expect, it, vi } from 'vitest'
import { createCapture } from './errors'
it('deduplicates one failure across callbacks and keeps explicit retries', () => {
  const reportError = vi.fn(),
    capture = createCapture({ reportError })
  const error = Error('PRIVATE_TEST_SENTINEL')
  capture(error, 'react')
  capture(error, 'script')
  capture(Error(error.message), 'react')
  expect(reportError).toHaveBeenCalledTimes(2)
  expect(JSON.stringify(reportError.mock.calls)).not.toContain(error.message)
})
