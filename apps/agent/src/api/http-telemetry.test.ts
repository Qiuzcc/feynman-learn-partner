import { expect, it } from 'vitest'
import { safeRoute } from './http-telemetry'
it('limits request IDs to supported paths', () => {
  for (const p of [
    '/auth/login',
    '/settings',
    '/readyz',
    '/foo',
    '/documents/foo/bar/baz',
  ])
    expect(safeRoute('GET', p)).toBeNull()
  expect(safeRoute('GET', '/conversations/id/messages')).toBe(
    '/conversations/:id/messages',
  )
})
it('removes folder and thread ids', () => {
  expect(
    safeRoute('PATCH', '/conversations/organization/folders/private'),
  ).toBe('/conversations/organization/folders/:id')
  expect(safeRoute('PUT', '/conversations/private/organization')).toBe(
    '/conversations/:id/organization',
  )
})
