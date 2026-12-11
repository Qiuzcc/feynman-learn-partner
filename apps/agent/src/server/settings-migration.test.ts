import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createClient, type Client } from '@libsql/client'
import { LibSQLStore } from '@mastra/libsql'
import { Memory } from '@mastra/memory'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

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
  vi.restoreAllMocks()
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

  it('loads the workspace root .env when run from the agent package', () => {
    const cliDirectory = mkdtempSync(join(tmpdir(), 'settings-import-cli-'))
    const databasePath = join(cliDirectory, 'package-cwd.db')
    const cliEnv: NodeJS.ProcessEnv = {
      ...process.env,
      MASTRA_STORAGE_URL: `file:${databasePath}`,
    }
    delete cliEnv.OPENAI_API_KEY
    delete cliEnv.MODEL_ID
    try {
      const result = spawnSync(process.execPath, [tsxCli, cliPath], {
        cwd: fileURLToPath(new URL('../..', import.meta.url)),
        env: cliEnv,
        encoding: 'utf8',
      })
      expect(result.status, result.stderr).toBe(0)
      expect(result.stdout).toContain('imported=true, backfilledThreads=0')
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

  it('exits nonzero without changing thread metadata when settings already exist', async () => {
    const created = await repository.createModels({
      providerId: 'existing',
      providerName: 'Existing',
      baseUrl: 'https://existing.example.com/v1',
      apiKey: 'sk-existing',
      models: [{ modelId: 'existing-model' }],
    })
    await repository.saveConversationDefaults({
      modelEntryId: created.models[0]!.id,
    })
    const historicalBefore = await memory.getThreadById({
      threadId: 'historical-thread',
    })
    const snapshottedBefore = await memory.getThreadById({
      threadId: 'snapshotted-thread',
    })
    const cliDirectory = mkdtempSync(join(tmpdir(), 'settings-import-cli-'))
    writeFileSync(
      join(cliDirectory, '.env'),
      [
        `MASTRA_STORAGE_URL=${url}`,
        `OPENAI_API_KEY=${env.OPENAI_API_KEY}`,
        `MODEL_ID=${env.MODEL_ID}`,
      ].join('\n'),
    )

    try {
      const result = runCli(cliDirectory)

      expect(result.status).not.toBe(0)
      expect(result.stderr).toContain('Settings migration failed')
      expect(
        await memory.getThreadById({ threadId: 'historical-thread' }),
      ).toEqual(historicalBefore)
      expect(
        await memory.getThreadById({ threadId: 'snapshotted-thread' }),
      ).toEqual(snapshottedBefore)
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

  it('refuses immediately without changing thread metadata when settings are non-empty', async () => {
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
    const historicalBefore = await memory.getThreadById({
      threadId: 'historical-thread',
    })
    const snapshottedBefore = await memory.getThreadById({
      threadId: 'snapshotted-thread',
    })

    await expect(
      runSettingsMigration({ repository, memory, env }),
    ).rejects.toThrow(/already configured/i)

    expect(await repository.getSnapshot()).toEqual(snapshot)
    expect(
      await memory.getThreadById({ threadId: 'historical-thread' }),
    ).toEqual(historicalBefore)
    expect(
      await memory.getThreadById({ threadId: 'snapshotted-thread' }),
    ).toEqual(snapshottedBefore)
  })

  it('leaves settings empty and can retry after thread backfill fails', async () => {
    await memory.createThread({
      threadId: 'second-historical-thread',
      resourceId: 'resource-a',
      metadata: { existing: 'second' },
    })
    const updateThread = memory.updateThread.bind(memory)
    let updates = 0
    vi.spyOn(memory, 'updateThread').mockImplementation(async input => {
      updates += 1
      if (updates === 2) throw new Error('forced backfill failure')
      return updateThread(input)
    })

    await expect(
      runSettingsMigration({ repository, memory, env }),
    ).rejects.toThrow(/forced backfill failure/i)

    expect(await repository.isEmpty()).toBe(true)
    const threadIds = ['historical-thread', 'second-historical-thread']
    const metadata = await Promise.all(
      threadIds.map(async threadId =>
        (await memory.getThreadById({ threadId }))?.metadata,
      ),
    )
    expect(metadata.filter(item => item?.runtimeConfig != null)).toHaveLength(1)
    expect(metadata.filter(item => item?.runtimeConfig == null)).toHaveLength(1)

    await expect(
      runSettingsMigration({ repository, memory, env }),
    ).resolves.toEqual({ imported: true, backfilledThreads: 1 })
    expect(await repository.isEmpty()).toBe(false)
  })

  it('rolls back a failed initial import and can retry safely', async () => {
    await repository.getSnapshot()
    await client.execute(`
      CREATE TRIGGER reject_initial_defaults
      BEFORE UPDATE OF default_model_id ON app_settings
      WHEN NEW.default_model_id IS NOT NULL
      BEGIN SELECT RAISE(ABORT, 'forced initial import failure'); END
    `)

    await expect(
      runSettingsMigration({ repository, memory, env }),
    ).rejects.toThrow(/forced initial import failure/i)

    expect(await repository.isEmpty()).toBe(true)
    expect((await repository.getSnapshot()).models).toEqual([])
    expect((await repository.getSnapshot()).connections).toEqual([])
    expect(
      (await memory.getThreadById({ threadId: 'historical-thread' }))
        ?.metadata?.runtimeConfig,
    ).toBeDefined()

    await client.execute('DROP TRIGGER reject_initial_defaults')

    await expect(
      runSettingsMigration({ repository, memory, env }),
    ).resolves.toEqual({ imported: true, backfilledThreads: 0 })
    expect(await repository.isEmpty()).toBe(false)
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
