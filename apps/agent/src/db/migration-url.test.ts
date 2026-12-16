import { expect, it } from 'vitest'
import { migrationUrl } from './migration-url'

it('accepts the business database without observability credentials', () => {
  const url = 'postgresql://feynman_app@localhost:5433/feynman_app'
  expect(migrationUrl(url)).toBe(url)
})

it.each([
  undefined,
  'postgres://localhost/feynman_observability',
  'postgres://localhost/other',
  'postgres://localhost/feynman_app?database=other',
  'postgres://localhost/feynman_app?dbname=other',
  'postgres://localhost/feynman_app?host=other',
  'file:///feynman_app',
])('rejects missing or non-business migration targets: %s', value => {
  expect(() => migrationUrl(value)).toThrow(/DATABASE_URL/)
})
