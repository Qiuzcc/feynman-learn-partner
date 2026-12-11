import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

const DATA_DIR_NAMES = ['data', 'knowledge-docs', 'logs']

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
  port: number
  userDataDir: string
  corsOrigins: string
}

export function buildAgentEnv(
  input: BuildAgentEnvInput,
): Record<string, string> {
  return {
    PORT: String(input.port),
    CORS_ORIGINS: input.corsOrigins,
    MASTRA_STORAGE_URL: `file:${join(input.userDataDir, 'data', 'mastra.db')}`,
    KNOWLEDGE_DOCS_DIR: join(input.userDataDir, 'knowledge-docs'),
  }
}
