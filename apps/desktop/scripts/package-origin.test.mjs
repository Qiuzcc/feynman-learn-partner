import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished } from 'vitest'

import { resolvePackageOrigin } from './package-origin.mjs'

function fixture(contents) {
  const root = mkdtempSync(join(tmpdir(), 'desktop-origin-'))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  writeFileSync(
    join(root, '.env'),
    'VITE_BACKEND_BASE_URL=http://localhost:4111',
  )
  if (contents) writeFileSync(join(root, '.env.production.local'), contents)
  return root
}

it('uses only the production domain when the override is blank', () => {
  const root = fixture(
    'VITE_BACKEND_BASE_URL=http://localhost:4111\nSELFHOST_DOMAIN=APP.example',
  )
  expect(resolvePackageOrigin(' ', root)).toBe('https://app.example')
})

it('prioritizes and validates explicit overrides', () => {
  const root = fixture('SELFHOST_DOMAIN=app.example')
  expect(resolvePackageOrigin('https://other.example/', root)).toBe(
    'https://other.example',
  )
  expect(() => resolvePackageOrigin('http://other.example', root)).toThrow()
})

it.each([
  undefined,
  'SELFHOST_DOMAIN=',
  'SELFHOST_DOMAIN=https://app.example',
  'SELFHOST_DOMAIN=app.example/api',
])('rejects missing or invalid domains (%s) without using .env', contents => {
  expect(() => resolvePackageOrigin(undefined, fixture(contents))).toThrow()
})
