import { expect, it } from 'vitest'
import { installerName } from './ci-package.mjs'

const env = {
  VITE_BACKEND_BASE_URL: 'https://learn.example.org',
  GITHUB_EVENT_NAME: 'push',
  GITHUB_REF: 'refs/tags/desktop-v0.1.0',
}

it.each([
  ['darwin', 'arm64', 'mac-arm64.dmg'],
  ['darwin', 'x64', 'mac-x64.dmg'],
  ['win32', 'x64', 'win-x64.exe'],
])('names the installer for %s %s', (platform, arch, suffix) => {
  expect(installerName(env, '0.1.0', platform, arch)).toBe(
    'Feynman-0.1.0-' + suffix,
  )
})

it('allows a manual branch build without a release tag', () => {
  expect(
    installerName(
      {
        ...env,
        GITHUB_EVENT_NAME: 'workflow_dispatch',
        GITHUB_REF: 'refs/heads/main',
      },
      '0.1.0',
      'darwin',
      'arm64',
    ),
  ).toContain('0.1.0')
})

it('rejects mismatched tags, missing origins and unsupported runners', () => {
  expect(() => installerName(env, '0.2.0', 'darwin', 'arm64')).toThrow()
  expect(() =>
    installerName(
      { ...env, VITE_BACKEND_BASE_URL: '' },
      '0.1.0',
      'win32',
      'x64',
    ),
  ).toThrow()
  expect(() => installerName(env, '0.1.0', 'win32', 'arm64')).toThrow()
})

it('rejects loopback targets for official installers', () => {
  expect(() =>
    installerName(
      { ...env, VITE_BACKEND_BASE_URL: 'http://localhost:8080' },
      '0.1.0',
      'darwin',
      'arm64',
    ),
  ).toThrow()
})
