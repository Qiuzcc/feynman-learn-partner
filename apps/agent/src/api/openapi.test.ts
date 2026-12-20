import { it, expect, vi } from 'vitest'
import { z } from 'zod'
import { parseOutput } from './openapi'
it('rejects unexpected credentials without exposing them', () => {
  const log = vi.spyOn(console, 'error').mockImplementation(() => {})
  expect(() =>
    parseOutput(
      z.strictObject({ id: z.string() }),
      { id: '1', apiKey: 'fake-sensitive-value' },
      'identity',
      200,
    ),
  ).toThrow('Internal server error')
  expect(JSON.stringify(log.mock.calls)).not.toContain('fake-sensitive-value')
})
