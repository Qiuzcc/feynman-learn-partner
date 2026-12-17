import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

const electron = vi.hoisted(() => ({
  fromPartition: vi.fn(() => ({
    partition: 'flp-test',
    protocol: { handle: electron.handle },
  })),
  handle: vi.fn(),
}))

vi.mock('electron', () => ({ session: electron }))

import { createAppProtocolHandler } from './app-protocol'
import { createAppSession, partitionFor, resolveBackendOrigin } from './service'

const dirs: string[] = []
const desktopRoot = join(import.meta.dirname, '..')
const nodeWithoutTypeStripping = process.allowedNodeEnvironmentFlags.has(
  '--no-strip-types',
)
  ? ['--no-strip-types']
  : []

function runDesktopScript(script: string, env: NodeJS.ProcessEnv): void {
  execFileSync(process.execPath, [...nodeWithoutTypeStripping, script], {
    cwd: desktopRoot,
    env,
    stdio: 'pipe',
  })
}

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'desktop-service-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  vi.clearAllMocks()
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true })
})

describe('partitionFor', () => {
  it('isolates different service origins', () => {
    expect(partitionFor('https://one.example')).not.toBe(
      partitionFor('https://two.example'),
    )
  })

  it('normalizes equivalent service origins', () => {
    expect(partitionFor('https://ONE.example:443/')).toBe(
      partitionFor('https://one.example'),
    )
  })
})

describe('createAppSession', () => {
  it('registers and loads static resources in the selected partition', async () => {
    const root = tempDir()
    writeFileSync(join(root, 'index.html'), '<html>shell</html>')
    const serviceSession = createAppSession('https://one.example', root)

    expect(serviceSession).toBe(electron.fromPartition.mock.results[0]?.value)
    expect(electron.fromPartition).toHaveBeenCalledWith(
      partitionFor('https://one.example'),
    )
    const handler = electron.handle.mock.calls[0]?.[1] as (
      request: Request,
    ) => Promise<Response>
    const response = await handler(new Request('app://mastra-shell/'))
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('<html>shell</html>')
  })

  it('rejects missing and invalid service addresses', () => {
    expect(() => resolveBackendOrigin(undefined)).toThrow(
      'VITE_BACKEND_BASE_URL is required',
    )
    expect(() => resolveBackendOrigin('http://service.example')).toThrow(
      'VITE_BACKEND_BASE_URL must be an HTTPS or loopback HTTP origin',
    )
  })

  it('builds the main process without native TypeScript loading', () => {
    expect(() =>
      runDesktopScript('scripts/build-main.mjs', {
        ...process.env,
        VITE_BACKEND_BASE_URL: 'http://127.0.0.1:4111',
      }),
    ).not.toThrow()
  })

  it('fails the main build without a service address before native TypeScript loading', () => {
    const env = { ...process.env }
    delete env.VITE_BACKEND_BASE_URL
    expect(() => runDesktopScript('scripts/build-main.mjs', env)).toThrow(
      'VITE_BACKEND_BASE_URL is required',
    )
  })

  it('loads resource packaging without native TypeScript loading', () => {
    const env = { ...process.env }
    delete env.VITE_BACKEND_BASE_URL
    expect(() =>
      runDesktopScript('scripts/package-resources.mjs', env),
    ).toThrow('VITE_BACKEND_BASE_URL is required')
  })
})

describe('static resources', () => {
  it('returns not found when an asset is missing', async () => {
    const handler = createAppProtocolHandler(tempDir())
    expect(
      (await handler(new Request('app://mastra-shell/missing.js'))).status,
    ).toBe(404)
  })
})
