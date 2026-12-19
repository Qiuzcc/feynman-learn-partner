import { afterEach, expect, it, vi } from 'vitest'

import { MASTRA_URL, resolveServiceOrigin } from './config'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

it('defaults to the web origin', () => {
  expect(MASTRA_URL).toBe(location.origin)
  expect(resolveServiceOrigin(undefined, false, 'https://learn.test')).toBe(
    'https://learn.test',
  )
})

it('uses only the normalized build address on desktop', async () => {
  vi.stubEnv('VITE_DESKTOP_BUILD', '1')
  vi.stubEnv('VITE_BACKEND_BASE_URL', 'https://API.test:443/')
  vi.resetModules()
  const config = await import('./config')
  expect(config.IS_DESKTOP).toBe(true)
  expect(config.MASTRA_URL).toBe('https://api.test')
})

it.each([
  undefined,
  '',
  '  ',
  'ftp://localhost',
  'http://learn.test',
  'http://127.example.org',
  'https://u:p@api.test',
  'https://api.test/path',
  'https://api.test/..',
  'https://api.test?',
  'https://api.test#',
  'https://api.test?q=1',
  'https://api.test/#fragment',
])('rejects missing or invalid desktop origin %s', value => {
  expect(() =>
    resolveServiceOrigin(value, true, 'app://mastra-shell'),
  ).toThrow()
})

it.each(['localhost', '127.0.0.1', '[::1]'])(
  'allows loopback HTTP on %s',
  host => {
    const origin = `http://${host}:3001`
    expect(
      resolveServiceOrigin(`${origin}/`, false, 'https://learn.test'),
    ).toBe(origin)
  },
)
