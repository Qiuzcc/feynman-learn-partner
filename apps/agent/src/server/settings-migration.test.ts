import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createClient, type Client } from '@libsql/client'
import { LibSQLStore } from '@mastra/libsql'
import { Memory } from '@mastra/memory'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { runSettingsMigration } from './settings-migration'
import { SettingsRepository } from './settings-repository'

let directory: string
let url: string
let repository: SettingsRepository
let storage: LibSQLStore
let memory: Memory
let client: Client

const env = {
  OPENAI_BASE_URL: 'https://api.openai.com/v1',
  OPENAI_API_KEY: 'sk-openai-secret',
  MODEL_ID: 'gpt-4o-mini',
  DEEPSEEK_API_KEY: 'sk-deepseek-secret',
}

beforeEach(async () => {
  directory = mkdtempSync(join(tmpdir(), 'settings-migration-'))
  url = `file:${join(directory, 'mastra.db')}`
  repository = new SettingsRepository({ url })
  storage = new LibSQLStore({ id: 'migration-storage', url })
  memory = new Memory({ storage, vector: false })
  client = createClient({ url })
  await memory.createThread({
    threadId: 'historical-thread',
    resourceId: 'resource-a',
    title: 'Historical conversation',
    metadata: { existing: 'preserved' },
  })
  await memory.createThread({
    threadId: 'snapshotted-thread',
    resourceId: 'resource-a',
    metadata: {
      runtimeConfig: {
        modelEntryId: 'old-entry',
        connectionId: 'old-connection',
        providerId: 'old-provider',
        providerName: 'Old Provider',
        baseUrl: 'https://old.example.com/v1',
        modelId: 'old-model',
        contextUsageLimit: null,
      },
    },
  })
})

afterEach(async () => {
  await memory.settled()
  await storage.close()
  repository.close()
  client.close()
  rmSync(directory, { recursive: true, force: true })
})

describe('settings import CLI', () => {
  const tsxCli = join(
    process.cwd(),
    'node_modules/tsx/dist/cli.mjs',
  )
  const cliPath = fileURLToPath(
    new URL('../scripts/import-settings-from-env.ts', import.meta.url),
  )

  function runCli(cwd: string) {
    const cliEnv = { ...process.env }
    delete cliEnv.MASTRA_STORAGE_URL
    return spawnSync(process.execPath, [tsxCli, cliPath], {
      cwd,
      env: cliEnv,
      encoding: 'utf8',
    })
  }

  it('loads the database location and settings from .env', async () => {
    const cliDirectory = mkdtempSync(join(tmpdir(), 'settings-import-cli-'))
    const databasePath = join(cliDirectory, 'configured.db')
    writeFileSync(
      join(cliDirectory, '.env'),
      [
        `MASTRA_STORAGE_URL=file:${databasePath}`,
        `OPENAI_BASE_URL=${env.OPENAI_BASE_URL}`,
        `OPENAI_API_KEY=${env.OPENAI_API_KEY}`,
        `MODEL_ID=${env.MODEL_ID}`,
        `DEEPSEEK_API_KEY=${env.DEEPSEEK_API_KEY}`,
      ].join('\n'),
    )

    try {
      const result = runCli(cliDirectory)
      expect(result.status, result.stderr).toBe(0)
      expect(result.stdout).toContain(
        'imported=true, backfilledThreads=0',
      )
      const cliClient = createClient({ url: `file:${databasePath}` })
      try {
        await expect(
          cliClient.execute('SELECT model_id FROM model_entries'),
        ).resolves.toMatchObject({ rows: [{ model_id: env.MODEL_ID }] })
      } finally {
        cliClient.close()
      }
    } finally {
      rmSync(cliDirectory, { recursive: true, force: true })
    }
  })

  it('exits with a nonzero status when .env cannot be loaded', () => {
    const cliDirectory = mkdtempSync(join(tmpdir(), 'settings-import-cli-'))
    try {
      const result = runCli(cliDirectory)
      expect(result.status).not.toBe(0)
      expect(result.stderr).toContain('Settings migration failed')
    } finally {
      rmSync(cliDirectory, { recursive: true, force: true })
    }
  })
})

describe('runSettingsMigration', () => {
  it('imports all model and web search settings from the environment', async () => {
    const result = await runSettingsMigration({ repository, memory, env })

    expect(result).toEqual({ imported: true, backfilledThreads: 1 })
    expect(await repository.isEmpty()).toBe(false)
    expect(await repository.getSnapshot()).toMatchObject({
      connections: [
        {
          providerId: 'openai-compatible',
          providerName: 'OpenAI Compatible',
          baseUrl: env.OPENAI_BASE_URL,
          apiKeyConfigured: true,
        },
      ],
      models: [
        {
          modelId: env.MODEL_ID,
          reasoningLevels: [],
          status: 'untested',
        },
      ],
      webSearch: {
        provider: 'deepseek',
        apiKeyConfigured: true,
        status: 'untested',
      },
      conversationDefaults: {
        reasoningLevel: 'standard',
        contextUsageLimit: 200_000,
      },
    })
    const connectionId = (await repository.getSnapshot()).connections[0]!.id
    expect(await repository.getConnectionApiKey(connectionId)).toBe(
      env.OPENAI_API_KEY,
    )
    expect(JSON.stringify(await repository.getSnapshot())).not.toContain(
      env.OPENAI_API_KEY,
    )
    const webSearchKey = await client
      .execute('SELECT web_search_api_key FROM app_settings WHERE id = 1')
      .then(result => result.rows[0]?.web_search_api_key)
    expect(webSearchKey).toBe(env.DEEPSEEK_API_KEY)
  })

  it('refuses to overwrite non-empty settings', async () => {
    const created = await repository.createModels({
      providerId: 'existing',
      providerName: 'Existing',
      baseUrl: 'https://existing.example.com/v1',
      apiKey: 'sk-existing',
      models: [{ modelId: 'existing-model' }],
    })
    await repository.saveConversationDefaults({
      modelEntryId: created.models[0]!.id,
      reasoningLevel: 'deep',
      contextUsageLimit: 400_000,
    })
    const snapshot = await repository.getSnapshot()

    const result = await runSettingsMigration({ repository, memory, env })

    expect(result).toEqual({ imported: false, backfilledThreads: 1 })
    expect(await repository.getSnapshot()).toEqual(snapshot)
  })

  it('backfills historical threads with the imported default runtime config', async () => {
    await runSettingsMigration({ repository, memory, env })

    const historical = await memory.getThreadById({
      threadId: 'historical-thread',
    })
    expect(historical?.metadata).toEqual({
      existing: 'preserved',
      runtimeConfig: await repository.getConversationRuntimeConfig(),
    })
  })

  it('preserves existing runtime config snapshots', async () => {
    await runSettingsMigration({ repository, memory, env })

    const snapshotted = await memory.getThreadById({
      threadId: 'snapshotted-thread',
    })
    expect(snapshotted?.metadata?.runtimeConfig).toMatchObject({
      modelEntryId: 'old-entry',
      modelId: 'old-model',
    })
  })
})
