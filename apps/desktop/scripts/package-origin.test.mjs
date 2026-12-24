import { it, expect } from 'vitest'
import { cloudOrigin, selfhostOrigin } from './package-origin.mjs'
it.each([
  'https://localhost',
  'https://127.0.0.2',
  'https://[::1]',
  'https://[::ffff:127.0.0.1]',
])('allows %s only for selfhost', address => {
  expect(() => cloudOrigin(address)).toThrow()
  expect(selfhostOrigin({ VITE_BACKEND_BASE_URL: address }).origin).toBe(
    new URL(address).origin,
  )
})
it.each([
  'a.example/path',
  'user@a.example',
  'https://a.example',
  'a.example?token',
  'a.example#test',
])('rejects invalid domain %s', domain => {
  expect(() =>
    selfhostOrigin({
      COMPOSE_FILE: 'compose.https.yaml',
      SELFHOST_DOMAIN: domain,
    }),
  ).toThrow(/SELFHOST_DOMAIN/)
})
