import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import {
  DEFAULT_SETTINGS,
  buildAgentEnv,
  ensureDataDirs,
  loadSettings,
  parseSettings,
} from './settings'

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

describe('parseSettings', () => {
  it('fills defaults for missing fields', () => {
    expect(parseSettings({})).toEqual(DEFAULT_SETTINGS)
  })

  it('keeps valid fields and defaults mistyped ones', () => {
    const settings = parseSettings({ openaiApiKey: 'sk-x', modelId: 3 })
    expect(settings.openaiApiKey).toBe('sk-x')
    expect(settings.modelId).toBe(DEFAULT_SETTINGS.modelId)
  })
})

describe('loadSettings', () => {
  it('writes the template on first run', () => {
    const file = join(tempDir(), 'settings.json')
    expect(loadSettings(file)).toEqual(DEFAULT_SETTINGS)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(DEFAULT_SETTINGS)
  })

  it('returns defaults without overwriting a corrupt file', () => {
    const file = join(tempDir(), 'settings.json')
    writeFileSync(file, '{ not json')
    expect(loadSettings(file)).toEqual(DEFAULT_SETTINGS)
    expect(readFileSync(file, 'utf8')).toBe('{ not json')
  })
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
  const settings = {
    ...DEFAULT_SETTINGS,
    openaiApiKey: 'sk-from-file',
    modelId: 'deepseek-chat',
    deepseekApiKey: 'ds-from-file',
  }

  it('maps settings to agent environment with absolute data paths', () => {
    const env = buildAgentEnv({
      settings,
      port: 14111,
      userDataDir: '/tmp/userdata',
      corsOrigins: 'app://mastra-shell',
      env: {},
    })
    expect(env.PORT).toBe('14111')
    expect(env.CORS_ORIGINS).toBe('app://mastra-shell')
    expect(env.MASTRA_STORAGE_URL).toBe('file:/tmp/userdata/data/mastra.db')
    expect(env.KNOWLEDGE_DOCS_DIR).toBe('/tmp/userdata/knowledge-docs')
    expect(env.OPENAI_API_KEY).toBe('sk-from-file')
    expect(env.MODEL_ID).toBe('deepseek-chat')
    expect(env.DEEPSEEK_API_KEY).toBe('ds-from-file')
  })

  it('lets process env override file settings', () => {
    const env = buildAgentEnv({
      settings,
      port: 14111,
      userDataDir: '/tmp/userdata',
      corsOrigins: 'app://mastra-shell',
      env: { OPENAI_API_KEY: 'sk-from-env', MODEL_ID: 'gpt-4o-mini' },
    })
    expect(env.OPENAI_API_KEY).toBe('sk-from-env')
    expect(env.MODEL_ID).toBe('gpt-4o-mini')
  })
})
