import { LibSQLStore } from '@mastra/libsql'
import { Memory } from '@mastra/memory'

import { resolveStorageUrl } from '../mastra/storage-url'
import { runSettingsMigration } from '../server/settings-migration'
import { SettingsRepository } from '../server/settings-repository'

async function main(): Promise<void> {
  process.loadEnvFile('.env')
  const storageUrl = resolveStorageUrl(
    process.env.MASTRA_STORAGE_URL ?? 'file:./data/mastra.db',
  )
  const storage = new LibSQLStore({
    id: 'settings-migration-storage',
    url: storageUrl,
  })
  const memory = new Memory({ storage, vector: false })
  const repository = new SettingsRepository({ url: storageUrl })

  try {
    const result = await runSettingsMigration({
      repository,
      memory,
      env: process.env,
    })
    console.log(
      `Settings migration complete: imported=${result.imported}, backfilledThreads=${result.backfilledThreads}`,
    )
  } finally {
    repository.close()
    await memory.settled()
    await storage.close()
  }
}

main().catch(error => {
  console.error(
    'Settings migration failed:',
    error instanceof Error ? error.message : error,
  )
  process.exitCode = 1
})
