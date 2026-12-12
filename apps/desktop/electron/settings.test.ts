import {
  mkdtempSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { buildAgentEnv, ensureDataDirs } from './settings'

const dirs: string[] = []

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'desktop-settings-'))
  dirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of dirs.splice(0))
    rmSync(dir, { recursive: true, force: true })
})

describe('ensureDataDirs', () => {
  it('creates data, knowledge-docs and logs directories', () => {
    const dir = tempDir()
    ensureDataDirs(dir)
    for (const name of ['data', 'knowledge-docs', 'logs']) {
      expect(statSync(join(dir, name)).isDirectory()).toBe(true)
    }
  })

  it('reports the path when the directory cannot be created', () => {
    const file = join(tempDir(), 'blocker')
    writeFileSync(file, '')
    expect(() => ensureDataDirs(join(file, 'sub'))).toThrow(
      /cannot create data directory/,
    )
  })
})

describe('buildAgentEnv', () => {
  it('builds only runtime infrastructure environment with absolute data paths', () => {
    const env = buildAgentEnv({
      port: 14111,
      userDataDir: '/tmp/userdata',
      corsOrigins: 'app://mastra-shell',
    })
    expect(env).toEqual({
      PORT: '14111',
      CORS_ORIGINS: 'app://mastra-shell',
      MASTRA_STORAGE_URL: 'file:/tmp/userdata/data/mastra.db',
      KNOWLEDGE_DOCS_DIR: '/tmp/userdata/knowledge-docs',
    })
  })
})
