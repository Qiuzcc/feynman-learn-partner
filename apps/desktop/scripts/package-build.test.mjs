import { vi, expect, it, afterEach } from 'vitest'
import { buildMain } from './build-main.mjs'
import { buildResources } from './package-resources.mjs'
import { readSelfhostConfig } from './package-config.mjs'
vi.mock('./build-main.mjs', () => ({ buildMain: vi.fn() }))
vi.mock('./package-resources.mjs', () => ({ buildResources: vi.fn() }))
vi.mock('./package-config.mjs', async importOriginal => ({
  ...(await importOriginal()),
  readSelfhostConfig: vi.fn(),
}))
afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
  vi.clearAllMocks()
})
it('stops before cleaning resources on invalid local configuration', async () => {
  readSelfhostConfig.mockImplementationOnce(() => {
    throw Error('bad selfhost')
  })
  await expect(import('./package.mjs')).rejects.toThrow('bad selfhost')
  expect(buildResources).not.toHaveBeenCalled()
})
it('rejects calls outside GitHub Actions', async () => {
  vi.stubEnv('GITHUB_ACTIONS', 'false')
  await expect(import('./package-ci.mjs')).rejects.toThrow(/GitHub Actions/)
  expect(buildResources).not.toHaveBeenCalled()
})
it('builds both targets from the same origin without logging the endpoint', async () => {
  const origin = 'https://app.example'
  const endpoint =
    'https://test.log.aliyuncs.com/rum/web/v2?workspace=hidden&service_id=x'
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  for (const [key, value] of Object.entries({
    GITHUB_ACTIONS: 'true',
    VITE_BACKEND_BASE_URL: origin,
    TELEMETRY_ENABLED: 'true',
    RUM_ELECTRON_ENABLED: 'true',
    RUM_ELECTRON_ENDPOINT: endpoint,
  }))
    vi.stubEnv(key, value)
  await import('./package-ci.mjs')
  expect(buildResources).toHaveBeenCalledWith(origin)
  expect(buildMain).toHaveBeenCalledWith(
    expect.objectContaining({ origin, mode: 'cloud' }),
  )
  expect(buildResources).toHaveBeenCalledBefore(buildMain)
  expect(JSON.stringify(log.mock.calls)).not.toContain('hidden')
})

it('passes the renderer only its origin and system environment', async () => {
  const execFileSync = vi.fn()
  vi.doMock('node:child_process', () => ({ execFileSync }))
  vi.doMock('node:fs', () => ({
    rmSync: vi.fn(),
    mkdirSync: vi.fn(),
    cpSync: vi.fn(),
  }))
  vi.stubEnv('BACKEND_SECRET', 'private')
  vi.stubEnv('RUM_ELECTRON_ENDPOINT', 'private')
  const resources = await vi.importActual('./package-resources.mjs')
  resources.buildResources('https://app.example')
  const env = execFileSync.mock.calls[0][2].env
  expect(env.VITE_BACKEND_BASE_URL).toBe('https://app.example')
  expect(env).not.toHaveProperty('BACKEND_SECRET')
  expect(env).not.toHaveProperty('RUM_ELECTRON_ENDPOINT')
})
