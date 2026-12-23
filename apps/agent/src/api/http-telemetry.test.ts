import { expect, it } from 'vitest'
import { safeRoute, validParent } from './http-telemetry'
it('drops excluded paths and invalid contexts', () => {
  for (const p of [
    '/auth/login',
    '/settings',
    '/readyz',
    '/foo',
    '/documents/foo/bar/baz',
  ])
    expect(safeRoute('GET', p)).toBeNull()
  for (const p of [
    '00-' + '0'.repeat(32) + '-aaaaaaaaaaaaaaaa-01',
    'too long'.repeat(100),
    '00-123',
  ])
    expect(validParent(p)).toBeUndefined()
})
