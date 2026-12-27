import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.doUnmock('electron')
  vi.resetModules()
})

it.for([false, true])(
  'selects the user data directory before locking (packaged=%s)',
  async (isPackaged, { onTestFinished }) => {
    const root = mkdtempSync(join(tmpdir(), 'desktop-profile-'))
    onTestFinished(() => rmSync(root, { recursive: true, force: true }))
    const name = '费曼学习搭档'
    const profile = join(root, name)
    const paths = { appData: root, userData: profile, sessionData: profile }
    let lockedPath: string | undefined
    vi.stubGlobal('__DIAGNOSTICS__', { enabled: false })
    vi.stubEnv('VITE_BACKEND_BASE_URL', 'http://localhost:4111')
    vi.stubEnv('DESKTOP_RENDERER_URL', 'http://localhost:3000')
    vi.doMock('electron', () => ({
      app: {
        isPackaged,
        getName: () => name,
        getPath: (key: keyof typeof paths) => paths[key],
        setPath: (key: keyof typeof paths, value: string) => {
          paths[key] = value
        },
        requestSingleInstanceLock: () => {
          lockedPath = paths.userData
          return false
        },
        quit: vi.fn(),
      },
    }))
    await import('./main')
    expect(lockedPath).toBe(join(root, isPackaged ? name : name + '-dev'))
    expect(paths.sessionData).toBe(lockedPath)
  },
)
