import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export type DesktopSettings = {
  openaiBaseUrl: string
  openaiProviderName: string
  openaiApiKey: string
  modelId: string
  deepseekApiKey: string
}

export const DEFAULT_SETTINGS: DesktopSettings = {
  openaiBaseUrl: 'https://api.openai.com/v1',
  openaiProviderName: 'openai-compatible',
  openaiApiKey: '',
  modelId: 'gpt-4o-mini',
  deepseekApiKey: '',
}

const SETTINGS_KEYS = Object.keys(DEFAULT_SETTINGS) as (keyof DesktopSettings)[]

const SETTING_TO_ENV: Record<keyof DesktopSettings, string> = {
  openaiBaseUrl: 'OPENAI_BASE_URL',
  openaiProviderName: 'OPENAI_PROVIDER_NAME',
  openaiApiKey: 'OPENAI_API_KEY',
  modelId: 'MODEL_ID',
  deepseekApiKey: 'DEEPSEEK_API_KEY',
}

const DATA_DIR_NAMES = ['data', 'knowledge-docs', 'logs']

export function parseSettings(raw: unknown): DesktopSettings {
  const settings: DesktopSettings = { ...DEFAULT_SETTINGS }
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return settings
  }
  const record = raw as Record<string, unknown>
  for (const key of SETTINGS_KEYS) {
    const value = record[key]
    if (typeof value === 'string') settings[key] = value
  }
  return settings
}

export function loadSettings(filePath: string): DesktopSettings {
  if (!existsSync(filePath)) {
    mkdirSync(dirname(filePath), { recursive: true })
    writeFileSync(filePath, `${JSON.stringify(DEFAULT_SETTINGS, null, 2)}\n`)
    return { ...DEFAULT_SETTINGS }
  }
  try {
    return parseSettings(JSON.parse(readFileSync(filePath, 'utf8')))
  } catch {
    return { ...DEFAULT_SETTINGS }
  }
}

export function ensureDataDirs(userDataDir: string): void {
  for (const name of DATA_DIR_NAMES) {
    const target = join(userDataDir, name)
    try {
      mkdirSync(target, { recursive: true })
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      throw new Error(`cannot create data directory: ${target}: ${message}`)
    }
  }
}

export type BuildAgentEnvInput = {
  settings: DesktopSettings
  port: number
  userDataDir: string
  corsOrigins: string
  env: NodeJS.ProcessEnv
}

export function buildAgentEnv(
  input: BuildAgentEnvInput,
): Record<string, string> {
  const env: Record<string, string> = {
    PORT: String(input.port),
    CORS_ORIGINS: input.corsOrigins,
    MASTRA_STORAGE_URL: `file:${join(input.userDataDir, 'data', 'mastra.db')}`,
    KNOWLEDGE_DOCS_DIR: join(input.userDataDir, 'knowledge-docs'),
  }
  for (const key of SETTINGS_KEYS) {
    const envName = SETTING_TO_ENV[key]
    const fromProcess = input.env[envName]
    env[envName] =
      fromProcess !== undefined && fromProcess !== ''
        ? fromProcess
        : input.settings[key]
  }
  return env
}
